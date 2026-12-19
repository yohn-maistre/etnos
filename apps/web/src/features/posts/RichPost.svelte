<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  import { intlLocale } from '../../lib/i18n.ts'
  import { eventWhen } from '../events/event-time'
  import {
    ExternalLink,
    CalendarDays,
    MapPin,
    Check,
    LockKeyhole,
    Languages,
    FileText,
  } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import PostText from './PostText.svelte'
  import SourcesPanel from './SourcesPanel.svelte'
  import { splitSources } from '../../shared/sources'
  import { CARD_FENCE } from '../../shared/fence'
  import PostMedia from './PostMedia.svelte'
  import VoicePlayer from './VoicePlayer.svelte'
  import VideoPreview from './VideoPreview.svelte'
  import LinkPreview from './LinkPreview.svelte'
  import { videoEmbed, directVideo } from '../../lib/video-links'
  import { renderMarkdown as markdown } from '../../lib/markdown-lazy.svelte.ts'
  import { request, ApiError, type Post } from '../../lib/api'
  import { translateNode, checkTranslate, postTarget, fetchTranslation, type Translation } from './translate.svelte.ts'
  import KamusBody from '../kamus/KamusBody.svelte'
  import { kamus, want } from '../kamus/kamus-posts.svelte.ts'
  let {
    post,
    detail = false,
    canVote = false,
    onError,
    externalPreview = false,
    loggedIn = false,
    onAnswered,
    skipFirstMedia = false,
  }: {
    post: Post
    detail?: boolean
    canVote?: boolean
    onError: (s: string) => void
    externalPreview?: boolean
    loggedIn?: boolean
    onAnswered?: () => void
    skipFirstMedia?: boolean
  } = $props()
  // An agent's closing "Sumber:" sections fold into the panel; the body reads without them.
  // An agent post may carry one composed card (OpenUI Lang in a fenced block); it renders under the text.
  const card = $derived(post.author.kind === 'agent' ? post.text.match(CARD_FENCE)?.[1]?.trim() || '' : '')
  const text = $derived(card ? post.text.replace(CARD_FENCE, '').trim() : post.text)
  const folded = $derived(post.author.kind === 'agent' && !post.content?.sources?.length ? splitSources(text) : null)
  const body = $derived(folded?.body ?? text)
  const answerLabel = { wrong: m.rich_answer_wrong(), more: m.rich_answer_more() } as const
  let revealed = $state(false),
    expanded = $state(false),
    longTextExpanded = $state(false),
    busy = $state(false)
  let mediaViewer = $state<PostMedia | undefined>()
  const inlineIds = $derived(post.content?.inlineMedia?.ids ?? [])
  const inlineImages = $derived(
    post.media?.filter((m) => inlineIds.includes(m.id)) ?? [],
  )
  const displayMedia = $derived.by(() => {
    const list = post.media ?? []
    if (!skipFirstMedia) return list
    const firstCover = list.find((item) => !inlineIds.includes(item.id))
    return firstCover ? list.filter((item) => item.id !== firstCover.id) : list
  })
  const embed = $derived(
    videoEmbed(post.content?.url ?? '') || directVideo(post.content?.url ?? ''),
  )
  const truncated = $derived(!detail && !expanded && body.length > 900)
  // In a community with a Kamus, people's posts get question underlines, the word card and Artinya.
  $effect(() => { void kamus.tick; if (post.author.kind === 'human' && !post.deleted) want(post.id) })
  const words = $derived(post.author.kind === 'human' && !post.deleted ? kamus.annotations[post.id] ?? null : null)
  // Translate (part 2 of docs/english-interface.md): public posts in the other interface language.
  const target = $derived(postTarget(post))
  $effect(() => { if (target) checkTranslate() })
  let translation = $state<Translation | null>(null),
    translatedFor = $state(''),
    showTranslation = $state(false),
    translating = $state(false),
    translateHint = $state('')
  const shownTranslation = $derived(showTranslation && translation && translatedFor === post.id + ':' + post.revision ? translation : null)
  async function translate() {
    if (translation && translatedFor === post.id + ':' + post.revision) { showTranslation = true; return }
    if (!target || translating) return
    translating = true
    translateHint = ''
    try {
      const found = await fetchTranslation(post.id, target, loggedIn)
      if (found) {
        translation = found
        translatedFor = post.id + ':' + post.revision
        showTranslation = true
      } else translateHint = m.translate_sign_in()
    } catch (e) {
      onError(e instanceof ApiError && e.status === 429 ? m.translate_limit() : e instanceof Error ? e.message : m.common_not_saved())
    } finally {
      translating = false
    }
  }
  async function act(route: string, b: unknown) {
    if (busy) return
    busy = true
    try {
      Object.assign(
        post,
        await request<Post>(`/v1/posts/${post.id}/${route}`, b),
      )
    } catch (e) {
      onError(e instanceof Error ? e.message : m.common_not_saved())
    } finally {
      busy = false
    }
  }
</script>

<div
  class="rich-post"
  onclick={(event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>(
      'button[data-image-id]',
    )
    if (button) mediaViewer?.showImage(button.dataset.imageId!)
  }}
  role="presentation"
>
  {#if post.deleted}<p class="post-tombstone">
      {m.rich_deleted()}
    </p>{:else}
    {#if post.content?.warning && !revealed}<div class="content-warning">
        <span>{post.content.warning}</span>
        <Button variant="outline" size="sm" onclick={() => (revealed = true)}>
          {m.rich_show()}
        </Button>
      </div>{:else}
      {#if post.content?.title}<h2 class="post-title" lang={shownTranslation?.title ? shownTranslation.target : undefined}>
          <a href={'/square/' + post.id}>{shownTranslation?.title || post.content.title}</a>
        </h2>{/if}
      {#if post.content?.answer}<small class="post-answer-label">{answerLabel[post.content.answer]}</small>{/if}
      {#if body || shownTranslation}<div class="cx-post-body etnos-body" class:post-clamped={truncated} lang={shownTranslation ? shownTranslation.target : undefined}>
        {#if shownTranslation}{#if post.content?.format === 'markdown'}<div class="post-markdown">
            {@html markdown(shownTranslation.text, inlineImages)}
          </div>{:else}<PostText text={shownTranslation.text} permalink={!detail ? '/square/' + post.id : undefined} />{/if}{:else if words}<KamusBody postId={post.id} communityId={post.community_id} markdown={post.content?.format === 'markdown'} html={post.content?.format === 'markdown' ? markdown(body, inlineImages) : undefined} text={body} />{:else if post.content?.format === 'markdown'}<div class="post-markdown">
            {@html markdown(body, inlineImages)}
          </div>{:else}<PostText
            text={body}
            permalink={!detail ? '/square/' + post.id : undefined}
          />{/if}
      </div>{/if}
      {#if truncated}<button
          class="post-read-more"
          onclick={() => (expanded = true)}
        >
          {m.rich_read_more()}
        </button>{/if}
      {#if target && translateNode.available}<div class="post-translate">
          {#if shownTranslation}<span class="post-translate-note">{m.translate_note()}</span>
            <button type="button" onclick={() => (showTranslation = false)}>{m.translate_show_original()}</button>
          {:else}<button type="button" onclick={translate} disabled={translating} aria-busy={translating}>
              <Languages size={14} aria-hidden="true" />{translating ? m.translate_working() : m.translate_action()}
            </button>{#if translateHint}<span class="post-translate-note">{translateHint}</span>{/if}{/if}
        </div>{/if}
      {#if words}{#await import('../kamus/KamusArtinya.svelte') then artinya}<artinya.default postId={post.id} count={words.a} member={canVote} viewer={kamus.viewer} />{/await}{/if}
      {#if card}{#await import('../aksara/cards/OpenCard.svelte') then m}<m.default source={card} />{/await}{/if}
      {#if post.content?.longText}
        {@const lt = post.content.longText}
        {@const longClamped = !detail && !longTextExpanded && lt.body.length > 360}
        <aside class="post-long-text" aria-label={lt.title || m.composer_long_text()}>
          <div class="post-long-text-head">
            <FileText size={15} aria-hidden="true" />
            <strong>{lt.title || m.composer_long_text()}</strong>
          </div>
          <div class="post-long-text-body" class:clamped={longClamped}>
            <PostText text={lt.body} />
          </div>
          {#if !detail && lt.body.length > 360}
            <button
              type="button"
              class="post-long-text-toggle"
              onclick={() => (longTextExpanded = !longTextExpanded)}
            >
              {longTextExpanded ? m.rich_long_text_close() : m.rich_long_text_open()}
            </button>
          {/if}
        </aside>
      {/if}
      {#if post.content?.gif}
        {@const gif = post.content.gif}
        <div class="post-gif-card">
          <img
            src={gif.url}
            alt={gif.alt || m.gif_alt_default()}
            width={gif.width}
            height={gif.height}
            loading="lazy"
            decoding="async"
            referrerpolicy="no-referrer"
          />
          <span class="post-gif-badge">GIF</span>
        </div>
      {/if}
      {#if displayMedia.length}<PostMedia
          bind:this={mediaViewer}
          images={displayMedia}
          {inlineIds}
          caption={post.text}
          author={post.author.name}
        />{/if}
      {#if post.voice?.length}
        <div class="post-voice-list">
          {#each post.voice as clip (clip.id)}
            <VoicePlayer {clip} canHelpWrite={canVote} canAutoTranscribe={externalPreview && clip.protocol !== 'restricted'} />
          {/each}
        </div>
      {/if}
      {#if post.content?.url}<div class="post-link-card">
          {#if embed}<VideoPreview url={post.content.url} />{/if}
          {#if !embed}<LinkPreview
              url={post.content.url}
              title={post.content.title}
              enabled={externalPreview}
            />{:else}<a
              class:video-link-label={!!embed}
              href={post.content.url}
              target="_blank"
              rel="noopener noreferrer nofollow"
              referrerpolicy="no-referrer"
            >
              <span>
                <small>{new URL(post.content.url).hostname}</small>
                {post.content.title || post.content.url}
              </span>
              <ExternalLink size={16} />
            </a>{/if}
        </div>{/if}
      <!-- The source panel sits under the card, so a post reads text, card, then where it came from. -->
      {#if post.content?.sources?.length || folded || post.answers}<SourcesPanel {post} tail={folded?.tail ?? ''} open={detail} {loggedIn} canAnswer={canVote} {onError} {onAnswered} />{/if}
      {#if post.poll}{@const poll = post.poll}<div
          class="post-poll"
          class:poll-pairwise={poll.mode === 'pilih-satu'}
          class:poll-guess={poll.mode === 'tebak-dulu'}
          aria-label={m.rich_poll()}
        >
          {#if (poll.mode && poll.mode !== 'standard') || poll.category || poll.entrySlug}
            <div class="poll-head-tags">
              {#if poll.mode === 'pilih-satu'}<span class="poll-tag">{m.poll_mode_pairwise()}</span>
              {:else if poll.mode === 'tebak-dulu'}<span class="poll-tag">{m.poll_mode_guess()}</span>{/if}
              {#if poll.category}
                <span class="poll-tag quiet">
                  {poll.category === 'bahasa' ? m.poll_cat_bahasa() : poll.category === 'budaya' ? m.poll_cat_budaya() : poll.category === 'layanan-publik' ? m.poll_cat_layanan() : m.poll_cat_riset()}
                </span>
              {/if}
              {#if poll.entrySlug}
                <a class="poll-entry-link" href={'/wiki/' + encodeURIComponent(poll.entrySlug)}>{m.poll_linked_entry({ slug: poll.entrySlug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) })}</a>
              {/if}
            </div>
          {/if}
          <div class="poll-options" class:pairwise={poll.mode === 'pilih-satu'}>
            {#each poll.options as option, i}<button
                class:chosen={poll.myVote === i}
                class:answer-match={poll.reveal?.answerIndex === i}
                disabled={busy || poll.closed || !canVote}
                onclick={() =>
                  act('poll', { choice: poll.myVote === i ? null : i })}
              >
                <span
                  class="poll-fill"
                  style={'width:' +
                    (poll.total && option.votes !== null
                      ? option.votes / poll.total
                      : 0) *
                      100 +
                    '%'}
                ></span>
                <span>
                  {option.label}{#if poll.myVote === i}<Check
                      size={14}
                    />{/if}
                </span>
                {#if option.votes !== null}<small>{option.votes}</small>{/if}
              </button>{/each}
          </div>
          {#if poll.mode === 'tebak-dulu'}
            {#if poll.reveal}
              <div class="poll-reveal" role="status">
                <strong>{m.poll_reveal_heading()}</strong>
                <p>{poll.reveal.stat}</p>
                <small>
                  {#if poll.reveal.sourceUrl}
                    <a href={poll.reveal.sourceUrl} target="_blank" rel="noreferrer">{poll.reveal.source}</a>
                  {:else}
                    {poll.reveal.source}
                  {/if}
                </small>
              </div>
            {:else if poll.hasReveal}
              <p class="poll-guess-hint">{m.poll_guess_locked()}</p>
            {/if}
          {/if}
          <small>
            {#if poll.results === 'shown'}{m.rich_poll_results({ count: poll.total ?? 0 })}{:else}{m.rich_poll_hidden()}{/if}
            {#if poll.diversity && (poll.diversity.communities > 1 || poll.diversity.places > 1)}
              · {m.poll_diversity({ communities: poll.diversity.communities, places: Math.max(1, poll.diversity.places) })}
            {/if}
            · {poll.closed
              ? m.rich_poll_closed()
              : new Date(poll.closesAt).toLocaleString(intlLocale())}{#if !canVote && !poll.closed}
              · {m.rich_poll_join()}{/if}
          </small>
          <small>{poll.consent === 'totals-only' ? m.poll_consent_note() : m.rich_poll_private()}</small>
        </div>{/if}
      {#if post.event}<div class="post-event">
          <CalendarDays size={20} />
          <div>
            <strong>{eventWhen(post.event.startsAt, post.event.endsAt)}</strong>
            {#if post.event.location}<span>
                <MapPin size={13} />{post.event.location}
              </span>{/if}
            <small>
              {m.rich_event_counts({ going: post.event.going, interested: post.event.interested })} ·
              <a class="post-event-ics" href={'/v1/posts/' + post.id + '/event.ics'} download>{m.rich_event_calendar()}</a>
            </small>
          </div>
          <Button
            variant={post.event.myResponse === 'going' ? 'default' : 'outline'}
            size="sm"
            disabled={!canVote || busy}
            onclick={() =>
              act('rsvp', {
                response: post.event?.myResponse === 'going' ? null : 'going',
              })}
          >
            {post.event.myResponse === 'going' ? m.rich_event_going() : m.rich_event_join()}
          </Button>
        </div>{/if}
      {#if post.content?.peluang}
        {@const pl = post.content.peluang}
        <aside class="post-structured-card" aria-label={m.rich_opportunity()}>
          <div class="psc-head">
            <span class="psc-badge">{pl.category === 'beasiswa' ? m.rich_scholarship() : pl.category === 'hibah' ? m.rich_grant() : pl.category === 'kerja' ? m.rich_job() : m.rich_training()}</span>
            <strong>{pl.organizer}</strong>
          </div>
          <div class="psc-meta">
            {#if pl.location}<span><MapPin size={13} />{pl.location}</span>{/if}
            {#if pl.deadline}<span>{m.rich_deadline({ date: new Date(pl.deadline).toLocaleDateString(intlLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) })}</span>{/if}
          </div>
          {#if pl.applyUrl}
            <a class="psc-link" href={pl.applyUrl} target="_blank" rel="noopener noreferrer nofollow" referrerpolicy="no-referrer">{m.rich_apply_link()} <ExternalLink size={13} /></a>
          {/if}
        </aside>
      {/if}
      {#if post.content?.bagasi}
        {@const bg = post.content.bagasi}
        <aside class="post-structured-card" aria-label={m.rich_baggage()}>
          <div class="psc-head">
            <span class="psc-badge">{bg.kind === 'bawa' ? m.rich_baggage_can_carry() : m.rich_baggage_looking()}</span>
            <strong>{bg.from} → {bg.to}</strong>
          </div>
          <div class="psc-meta">
            {#if bg.departAt}<span>{m.rich_departs({ date: new Date(bg.departAt).toLocaleDateString(intlLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) })}</span>{/if}
            {#if bg.capacity}<span>{m.rich_capacity({ capacity: bg.capacity })}</span>{/if}
          </div>
        </aside>
      {/if}
    {/if}
    {#if post.locked}<small class="post-state">
        <LockKeyhole size={12} />{m.rich_locked()}
      </small>{/if}
  {/if}
</div>

<style>
  .post-translate {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 12px;
    margin-top: 6px;
    font-size: 13px;
  }
  .post-translate button {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 32px;
    padding: 0;
    color: var(--brand);
    cursor: pointer;
  }
  .post-translate button:hover { text-decoration: underline; }
  .post-translate button:disabled { color: var(--muted-foreground); cursor: default; text-decoration: none; }
  .post-translate-note { color: var(--muted-foreground); }
  .post-structured-card {
    margin-top: 10px;
    padding: 12px 14px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface, var(--muted));
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .psc-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    font-size: 14px;
  }
  .psc-badge {
    font-size: 11px;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 999px;
    background: color-mix(in oklab, var(--brand) 14%, var(--background));
    color: var(--brand);
  }
  .psc-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    font-size: 12.5px;
    color: var(--muted-foreground);
  }
  .psc-meta span {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .psc-link {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 13px;
    font-weight: 600;
    color: var(--brand);
    text-decoration: none;
  }
  .psc-link:hover { text-decoration: underline; }
  .post-long-text {
    margin-top: 10px;
    padding: 14px 16px;
    border: 1px solid var(--reading-line, var(--border));
    border-radius: var(--r-card);
    background: color-mix(in oklab, var(--foreground) 2.5%, transparent);
    display: grid;
    gap: 8px;
  }
  .post-long-text-head {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 14.5px;
    line-height: 1.35;
    color: var(--foreground);
  }
  .post-long-text-head strong {
    font-weight: 700;
  }
  .post-long-text-body {
    font-size: 14.5px;
    line-height: 1.55;
    color: color-mix(in oklab, var(--foreground) 88%, transparent);
    overflow-wrap: anywhere;
  }
  .post-long-text-body.clamped {
    display: -webkit-box;
    -webkit-line-clamp: 6;
    line-clamp: 6;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .post-long-text-toggle {
    justify-self: start;
    min-height: 32px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--brand);
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
  }
  .post-long-text-toggle:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .post-gif-card {
    position: relative;
    display: inline-block;
    margin-top: 10px;
    max-width: min(440px, 100%);
    border: 1px solid var(--reading-line, var(--border));
    border-radius: var(--r-card);
    overflow: hidden;
    background: var(--muted);
  }
  .post-gif-card img {
    display: block;
    width: 100%;
    max-height: 380px;
    object-fit: contain;
  }
  .post-gif-badge {
    position: absolute;
    left: 8px;
    bottom: 8px;
    padding: 2px 7px;
    border-radius: var(--r-pill);
    background: #171717cc;
    color: #ffffff;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.04em;
  }
</style>
