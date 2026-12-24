<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  import { intlLocale } from '../../lib/i18n.ts'
  import {avatarTone} from '../../lib/avatar-tone'
  import {autosizeText} from '../../lib/autosize-text'
  import { currentOfflineActor, enqueueMutation } from '../../lib/offline-store.ts'
  import { notify } from '../../lib/notifications.svelte.ts'
  import {
    ArrowUp,
    ArrowDown,
    MessageCircle,
    Bookmark,
    Share2,
    Flag,
    LockKeyhole,
    Globe,
    LoaderCircle,
    GitPullRequest,
    Sprout,
    Leaf,
    MapPin,
    BookOpen,
    Sparkle,
    Sparkles,
    ChevronRight,
  } from '@lucide/svelte'
  import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js'
  import WorkLine from '../community/WorkLine.svelte'
  import RichPost from './RichPost.svelte'
  import { saveTags, type Tag } from './tentang.svelte.ts'
  import * as Card from '$lib/components/ui/card/index.js'
  import * as Avatar from '$lib/components/ui/avatar/index.js'
  import * as Dropdown from '$lib/components/ui/dropdown-menu/index.js'
  import * as Dialog from '$lib/components/ui/dialog/index.js'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Badge } from '$lib/components/ui/badge/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import { Ellipsis } from '@lucide/svelte'
  import {
    request,
    relativeDate,
    initials,
    type Post,
    type Community,
  } from '../../lib/api'
  let {
    post,
    community,
    onError,
    loggedIn = false,
    canVote = false,
    detail = false,
    onSaved,
    onReply,
    reply = false,
    authorBadge = false,
    onKnowledge,
    onAnswered,
  }: {
    post: Post
    community?: Community
    onError: (message: string) => void
    loggedIn?: boolean
    canVote?: boolean
    detail?: boolean
    onSaved?: () => void
    onReply?: (post: Post) => void
    reply?: boolean
    onKnowledge?: () => void
    onAnswered?: () => void
    authorBadge?: boolean
  } = $props()
  // Percakapan: the author changes what an opening public post is about; the card refreshes after any change.
  const canTag = $derived(!!post.permissions?.edit && post.author.kind === 'human' && !post.parent_id && !post.deleted && community?.visibility === 'public')
  const tagsOf = (p: Post): Tag[] => [...(p.contexts ?? []).map((c) => ({ slug: c.slug, title: c.title, label: '' })), ...(p.entries ?? [])]
  const isPlaceEntry = (label?: string) => /^(tempat|bentang|danau|sungai|gunung|pulau|teluk|lembah|tanjung|selat|pegunungan|pantai|rawa|hutan|wilayah|kabupaten|kota|provinsi|distrik|kampung)/i.test(label ?? '')
  let tagging = $state(false), draftTags = $state<Tag[]>([])
  async function refresh() {
    try { Object.assign(post, await request<Post>('/v1/posts/' + post.id)) } catch { /* The card keeps what it shows. */ }
  }
  $effect(() => {
    const on = (e: Event) => { if ((e as CustomEvent<{ postId: string }>).detail?.postId === post.id) void refresh() }
    window.addEventListener('etnos:tentang', on)
    return () => window.removeEventListener('etnos:tentang', on)
  })
  async function saveTagging() {
    if (busy) return
    busy = true
    try {
      await saveTags(post.id, draftTags.map((t) => t.slug))
      tagging = false
    } catch (e) {
      onError(e instanceof Error ? e.message : m.common_not_saved())
    } finally {
      busy = false
    }
  }
  let menuOpen = $state(false),
    discardEdit = $state(false),
    extraEdit = $state(false)
  function closeEdit() {
    if (busy) return
    if (editDirty) discardEdit = true
    else editing = false
  }
  function submitEdit(){const form=document.getElementById('edit-form-'+post.id);if(form instanceof HTMLFormElement)form.requestSubmit()}
  let busy = $state(false),
    reporting = $state(false),
    editing = $state(false),
    removing = $state(false),
    editText = $state(''),
    editTitle = $state(''),
    editUrl = $state(''),
    editWarning = $state(''),
    modAction = $state(''),
    modReason = $state(''),
    reason = $state(''),
    saluranOpen = $state(false),
    saluranMode = $state<'usulan' | 'plant'>('usulan'),
    saluranLoaded = $state(false)
  function openSaluran(mode: 'usulan' | 'plant') {
    if (mode === 'plant' && community?.visibility !== 'public') return
    saluranMode = mode
    saluranLoaded = true
    saluranOpen = true
  }
  const editLimit=$derived(community?.publication==='atproto'?6000:20000)
  const editDirty = $derived(
    editText !== post.text ||
      editTitle !== (post.content?.title ?? '') ||
      editUrl !== (post.content?.url ?? '') ||
      editWarning !== (post.content?.warning ?? ''),
  )
  function edit() {
    editText = post.text
    editTitle = post.content?.title ?? ''
    editUrl = post.content?.url ?? ''
    editWarning = post.content?.warning ?? ''
    extraEdit = !!(editTitle || editUrl || editWarning)
    editing = true
  }
  async function mutate(route: string, body: unknown) {
    if (busy) return
    busy = true
    try {
      const saved = await request<Post>(`/v1/posts/${post.id}/${route}`, body)
      if (route === 'moderate') {
        location.reload()
        return
      }
      Object.assign(post, saved)
      editing = false
      removing = false
    } catch (e) {
      onError(e instanceof Error ? e.message : m.common_not_saved())
    } finally {
      busy = false
    }
  }
  let voteSeq = 0
  let saveSeq = 0
  async function vote(value: number) {
    if (!canVote) {
      onError(
        loggedIn
          ? m.post_vote_join()
          : m.post_vote_login(),
      )
      return
    }
    const prevVote = post.myVote
    const prevScore = post.score
    const nextVote = prevVote === value ? 0 : value
    const path = `/v1/posts/${post.id}/vote`
    const seq = ++voteSeq
    post.myVote = nextVote
    post.score = prevScore + (nextVote - prevVote)
    try {
      const saved = await request<Post>(path, { value: nextVote })
      if (seq === voteSeq) Object.assign(post, saved)
    } catch (e) {
      const status = typeof (e as { status?: unknown })?.status === 'number' ? (e as { status: number }).status : -1
      const actorId = currentOfflineActor()
      if (status === 0 && actorId) {
        await enqueueMutation(actorId, path, { value: nextVote })
        return
      }
      if (seq === voteSeq) {
        post.myVote = prevVote
        post.score = prevScore
      }
      onError(e instanceof Error ? e.message : m.post_vote_failed())
    }
  }
  async function save() {
    if (!loggedIn) {
      onError(m.post_save_login())
      return
    }
    const prevBookmarked = post.bookmarked
    const nextBookmarked = !prevBookmarked
    const path = `/v1/posts/${post.id}/bookmark`
    const seq = ++saveSeq
    post.bookmarked = nextBookmarked
    try {
      await request(path, { save: nextBookmarked })
      if (seq === saveSeq) onSaved?.()
    } catch (e) {
      const status = typeof (e as { status?: unknown })?.status === 'number' ? (e as { status: number }).status : -1
      const actorId = currentOfflineActor()
      if (status === 0 && actorId) {
        await enqueueMutation(actorId, path, { save: nextBookmarked })
        return
      }
      if (seq === saveSeq) post.bookmarked = prevBookmarked
      onError(e instanceof Error ? e.message : m.common_not_saved())
    }
  }
  async function report() {
    if (!reason.trim() || busy) return
    busy = true
    try {
      await request(`/v1/posts/${post.id}/report`, { reason })
      reporting = false
      reason = ''
      notify(m.post_report_sent())
    } catch (e) {
      onError(e instanceof Error ? e.message : m.post_report_failed())
    } finally {
      busy = false
    }
  }
  async function share() {
    const url = new URL('/square/' + post.id, location.origin).href
    try {
      if (navigator.share) await navigator.share({ title: 'etnos', url })
      else {
        await navigator.clipboard.writeText(url)
        notify(m.post_link_copied())
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError'))
        onError(m.post_link({ url }))
    }
  }
</script>

<Card.Root
  role="article"
  class={'cx-post' + (detail ? ' detail' : '') + (reply ? ' reply' : '') + (post.author.kind === 'agent' && !post.parent_id && post.content?.title ? ' agent-piece' : '')}
  id={'post-' + post.id}
  data-post={post.id}
>
  <a
    class="cx-post-avatar"
    href={'/people/' + post.author.id}
    aria-label={post.author.name}
  >
    <Avatar.Root class="size-10">
      {#if post.author.kind === 'agent'}
        <Avatar.Fallback class="avatar-agent"><Sparkle size={18} aria-hidden="true" /></Avatar.Fallback>
      {:else}
        <Avatar.Fallback class="avatar-tinted" style={avatarTone(post.author.id)}>{initials(post.author.name)}</Avatar.Fallback>
      {/if}
    </Avatar.Root>
  </a>
  <div class="cx-post-content">
    <div class="cx-post-meta" class:agent-meta={post.author.kind==='agent'}>
      <a
        href={'/people/' + post.author.id}
        class="cx-author"
        title={post.author.name}
      >
        {post.author.name}
      </a>
      {#if post.author.kind === 'agent'}<Badge variant="secondary" class="post-agent-badge">
          {post.author.agent?.role === 'guest' ? m.profile_guest_ai() : 'AI'}
        </Badge>{/if}
      {#if !reply}<span class="cx-meta-sep" aria-hidden="true"><ChevronRight size={13} /></span><a
          class="cx-post-community cx-post-community-inline"
          href={'/communities/' + post.community_id}
          title={community?.title ?? m.shell_nav_communities()}
        >
          {#if community?.visibility !== 'public'}<LockKeyhole
              size={11}
              aria-hidden="true"
            />{/if}<span>{community?.title ?? m.shell_nav_communities()}</span>
        </a><span class="cx-meta-dot" aria-hidden="true">·</span>{/if}
      <a
        class="cx-meta-secondary post-permalink"
        href={'/square/' + post.id}
        title={new Date(post.created).toLocaleString(intlLocale())}
      >
        {relativeDate(post.created)}{#if post.updated}
          · {m.post_edited()}{/if}
      </a>
      {#if post.pinned}<span class="post-state">{m.post_pinned()}</span>{/if}
      {#if authorBadge}<span class="reply-author-badge">{m.post_author()}</span>{/if}
      <Dropdown.Root bind:open={menuOpen}>
        <Dropdown.Trigger class="cx-post-more" aria-label={m.post_options()}>
          <Ellipsis size={18} />
        </Dropdown.Trigger><Dropdown.Content align="end">
          {#if post.permissions?.edit}<Dropdown.Item onSelect={edit}>
              {m.post_edit()}
            </Dropdown.Item>{#if canTag}<Dropdown.Item onSelect={() => { draftTags = tagsOf(post); tagging = true }}>
                {m.post_change_about()}
              </Dropdown.Item>{/if}<Dropdown.Item onSelect={() => (removing = true)}>
              {m.post_delete()}
            </Dropdown.Item><Dropdown.Separator />{/if}
          {#if post.permissions?.moderate && !post.deleted}<Dropdown.Item
              onSelect={() => (modAction = 'hide')}
            >
              {m.post_hide()}
            </Dropdown.Item>{#if !post.parent_id}<Dropdown.Item
                onSelect={() => (modAction = post.locked ? 'unlock' : 'lock')}
              >
                {post.locked ? m.post_unlock() : m.post_lock()}
              </Dropdown.Item><Dropdown.Item
                onSelect={() => (modAction = post.pinned ? 'unpin' : 'pin')}
              >
                {post.pinned ? m.post_unpin() : m.post_pin()}
              </Dropdown.Item>{/if}<Dropdown.Separator />{/if}
          {#if loggedIn && !post.deleted && community?.visibility === 'public' && (onKnowledge || post.permissions?.moderate)}
            {#if onKnowledge}<Dropdown.Item onSelect={onKnowledge}>
                <GitPullRequest size={15} />{m.post_review_wiki()}
              </Dropdown.Item>
            {:else}<Dropdown.Item>
                {#snippet child({ props })}<a
                    {...props}
                    href={'/square/' + post.id + '?review=wiki'}
                  >
                    <GitPullRequest size={15} />{m.post_review_wiki()}
                  </a>{/snippet}
              </Dropdown.Item>{/if}
            <Dropdown.Separator />
          {/if}
          {#if canVote && !post.deleted}
            <Dropdown.Item onSelect={() => openSaluran('usulan')}>
              <Sparkles size={15} />{m.sal_usulan_open()}
            </Dropdown.Item>
            {#if community?.visibility === 'public' && post.media?.length}
              <Dropdown.Item onSelect={() => openSaluran('plant')}>
                <Leaf size={15} />{m.sal_plant_action()}
              </Dropdown.Item>
            {/if}
            <Dropdown.Separator />
          {/if}
          <Dropdown.Item onSelect={share}>
            <Share2 size={15} />{m.post_share()}
          </Dropdown.Item>{#if loggedIn}<Dropdown.Item onSelect={save}>
              <Bookmark size={15} />{post.bookmarked
                ? m.post_unsave()
                : m.post_save()}
            </Dropdown.Item><Dropdown.Separator /><Dropdown.Item
              onSelect={() => (reporting = true)}
            >
              <Flag size={15} />{m.post_report()}
            </Dropdown.Item>{/if}
        </Dropdown.Content>
      </Dropdown.Root>
    </div>
    <RichPost
      {post}
      {detail}
      {canVote}
      {onError}
      {loggedIn}
      {onAnswered}
      externalPreview={community?.visibility === 'public'}
      skipFirstMedia={!!post.offering && !post.deleted && !!(post.media ?? []).some((item) => !(post.content?.inlineMedia?.ids ?? []).includes(item.id))}
    />
    {#if post.work}<WorkLine work={post.work} />{/if}
    {#if post.offering}{#await import('../community/OfferingCard.svelte') then offering}<offering.default {post} {community} {loggedIn} onUpdated={value=>post=value} {onError}/>{/await}{/if}
    {#if post.contexts?.length || post.entries?.length || post.season}{@const firstSubject = post.contexts?.[0] ?? post.entries?.[0]}{@const contextSlugs = new Set((post.contexts ?? []).map((c) => c.slug))}<div class="context-links mt-3">
        {#if firstSubject}
          <a class="post-recorded-pill" href={'/wiki/' + encodeURIComponent(firstSubject.slug)}>
            {m.post_recorded_in()} · {firstSubject.title}
          </a>
        {/if}
        {#if post.season}<span class="post-season" title={m.post_season_title()}><Sprout size={13} aria-hidden="true" />{post.season.name}</span>{/if}
        {#each (post.contexts ?? []).filter((c) => c.slug !== firstSubject?.slug) as context (context.slug)}<Badge
            href={'/wiki/' + context.slug}
            variant="secondary"
            class={context.kind === 'place' || context.kind === 'region' ? 'context-pill-place' : ''}
          >
            {#if context.kind === 'place' || context.kind === 'region'}<MapPin size={12} aria-hidden="true" />{/if}{context.title}
          </Badge>{/each}{#each (post.entries ?? []).filter((e) => e.slug !== firstSubject?.slug && !contextSlugs.has(e.slug)) as entry (entry.slug)}<Badge
            href={'/wiki/' + encodeURIComponent(entry.slug)}
            variant="secondary"
            class={isPlaceEntry(entry.label) ? 'context-pill-place' : ''}
          >{#if isPlaceEntry(entry.label)}<MapPin size={12} aria-hidden="true" />{/if}{entry.title}</Badge>{/each}
      </div>{/if}
    {#if post.uri}<div class="etnos-publication mt-3">
        <Globe size={12} />{#if post.publicationState === 'delivered'}<a
            href={'https://atproto-browser.vercel.app/at/' + post.uri.slice(5)}
            target="_blank"
            rel="noreferrer"
          >
            {m.post_published_at()}
          </a>{:else if post.publicationState === 'uncertain'}{m.post_publish_check()}{:else}{m.post_publish_pending()}{/if}
      </div>{/if}
    <div class="cx-post-actions">
      <span class="cx-vote">
        <Button
          variant="ghost"
          size="icon"
          aria-label={m.post_upvote()}
          aria-pressed={post.myVote === 1}
          onclick={() => vote(1)}
          disabled={busy}
        >
          <ArrowUp size={19} />
        </Button>
        <span>{post.score}</span>
        <Button
          variant="ghost"
          size="icon"
          aria-label={m.post_downvote()}
          aria-pressed={post.myVote === -1}
          onclick={() => vote(-1)}
          disabled={busy}
        >
          <ArrowDown size={19} />
        </Button>
      </span>
      <Button
        variant="ghost"
        class="cx-action"
        href={onReply ? undefined : '/square/' + post.id + '#replies'}
        onclick={onReply ? () => onReply(post) : undefined}
        aria-label={reply
          ? m.post_reply_to({ name: post.author.name })
          : m.post_replies({ count: post.replies })}
      >
        <MessageCircle size={19} />{(reply
          ? post.directReplies
          : post.replies) || ''}
      </Button><Button
        variant="ghost"
        size="icon"
        class="cx-action"
        aria-label={m.post_save()}
        aria-pressed={post.bookmarked}
        onclick={save}
        disabled={busy}
      >
        <Bookmark size={19} fill={post.bookmarked ? 'currentColor' : 'none'} />
      </Button><Button
        variant="ghost"
        size="icon"
        class="cx-action cx-share"
        aria-label={m.post_share()}
        onclick={share}
      >
        <Share2 size={19} />
      </Button>
    </div>
  </div>
</Card.Root>
<Dialog.Root bind:open={reporting}>
  <Dialog.Content class="platform-dialog">
    <Dialog.Header>
      <Dialog.Title>{m.post_report()}</Dialog.Title><Dialog.Description>
        {m.post_report_hint()}
      </Dialog.Description>
    </Dialog.Header>
    <form
      class="cx-form"
      onsubmit={(e) => {
        e.preventDefault()
        report()
      }}
    >
      <Label for={'reason-' + post.id}>{m.post_report_reason()}</Label><Textarea
        id={'reason-' + post.id}
        bind:value={reason}
        maxlength={2000}
        required
        placeholder={m.post_report_placeholder()}
      /><Button type="submit" disabled={busy || !reason.trim()}>
        {#if busy}<LoaderCircle size={15} class="animate-spin" />{/if}{m.post_report_send()}
      </Button>
    </form>
  </Dialog.Content>
</Dialog.Root>

<Dialog.Root
  open={editing}
  onOpenChange={(v) => {
    if (!v) closeEdit()
  }}
>
  <Dialog.Content
    class="platform-dialog edit-dialog"
    showCloseButton={false}
    onEscapeKeydown={(event) => {
      event.preventDefault()
      closeEdit()
    }}
    onInteractOutside={(event) => {
      event.preventDefault()
      if (!discardEdit) closeEdit()
    }}
  >
    <Dialog.Header class="edit-dialog-header">
      <Button variant="ghost" onclick={closeEdit} disabled={busy}>{m.common_cancel()}</Button>
      <Dialog.Title>{m.post_edit()}</Dialog.Title>
      <Button
        type="submit"
        form={'edit-form-' + post.id}
        disabled={busy || !editDirty || editText.length>editLimit}
      >
        {#if busy}<LoaderCircle size={15} class="animate-spin" />{/if}{m.common_save()}
      </Button>
      <Dialog.Description class="sr-only">
        {m.post_edit_description()}
      </Dialog.Description>
    </Dialog.Header>
    <form
      id={'edit-form-' + post.id}
      class="edit-form"
      onsubmit={(event) => {
        event.preventDefault()
        if(editText.length>editLimit)return
        void mutate('edit', {
          revision: post.revision,
          text: editText,
          content: {
            title: editTitle,
            url: editUrl,
            warning: editWarning,
            format: post.content?.format ?? 'plain',
            ...(post.content?.inlineMedia
              ? { inlineMedia: post.content.inlineMedia }
              : {}),
          },
        })
      }}
    >
      <div class="edit-author">
        <Avatar.Root>
          <Avatar.Fallback class="avatar-tinted" style={avatarTone(post.author.id)}>{initials(post.author.name)}</Avatar.Fallback>
        </Avatar.Root>
        <span>
          <strong>{post.author.name}</strong>
          <small>{community?.title ?? m.page_conversation()}</small>
        </span>
      </div>
      {#if post.content?.format==='markdown'}{#await import('./DocumentEditor.svelte') then module}<module.default bind:value={editText} label={m.post_label()} max={editLimit} disabled={busy} placeholder={m.home_compose_prompt()} onSubmit={submitEdit}/>{/await}
      {:else}<Label class="sr-only" for={'edit-text-' + post.id}>
        {m.post_label()}
      </Label><textarea data-slot="textarea"
        id={'edit-text-' + post.id}
        bind:value={editText}
        maxlength={editLimit}
        class="edit-writing"
        placeholder={m.home_compose_prompt()}
        use:autosizeText={editText}
      ></textarea>{/if}
      <div class="edit-tools">
        <Button
          variant="ghost"
          type="button"
          aria-expanded={extraEdit}
          onclick={() => (extraEdit = !extraEdit)}
        >
          {m.post_details()}
        </Button>
        <small>{editText.length.toLocaleString(intlLocale())} / {editLimit.toLocaleString(intlLocale())}</small>
      </div>
      {#if extraEdit}<div class="edit-details">
          <Label for={'edit-title-' + post.id}>{m.post_title_optional()}</Label><Input
            id={'edit-title-' + post.id}
            bind:value={editTitle}
            maxlength={180}
          />
          <Label for={'edit-link-' + post.id}>{m.post_link_label()}</Label><Input
            id={'edit-link-' + post.id}
            bind:value={editUrl}
            type="url"
            maxlength={2048}
            placeholder="https://"
          />
          <Label for={'edit-cw-' + post.id}>{m.post_content_warning()}</Label><Input
            id={'edit-cw-' + post.id}
            bind:value={editWarning}
            maxlength={160}
          />
        </div>{/if}
    </form>
  </Dialog.Content>
</Dialog.Root>
<AlertDialog.Root bind:open={discardEdit}>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>
        {m.post_discard_title()}
      </AlertDialog.Title><AlertDialog.Description>
        {m.post_discard_text()}
      </AlertDialog.Description>
    </AlertDialog.Header><AlertDialog.Footer>
      <AlertDialog.Cancel>
        {m.post_keep_editing()}
      </AlertDialog.Cancel><AlertDialog.Action
        onclick={() => {
          editing = false
          discardEdit = false
        }}
      >
        {m.post_discard()}
      </AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
<Dialog.Root bind:open={tagging}>
  <Dialog.Content class="platform-dialog">
    <Dialog.Header>
      <Dialog.Title>{m.post_about_title()}</Dialog.Title><Dialog.Description>
        {m.post_about_text()}
      </Dialog.Description>
    </Dialog.Header>
    {#await import('./TentangPicker.svelte') then picker}<picker.default bind:value={draftTags} text={(post.content?.title ?? '') + '\n' + post.text} disabled={busy} />{/await}
    <Dialog.Footer>
      <Button variant="ghost" disabled={busy} onclick={() => (tagging = false)}>{m.common_cancel()}</Button>
      <Button disabled={busy} onclick={saveTagging}>{#if busy}<LoaderCircle size={16} class="animate-spin" />{/if}{m.common_save()}</Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
<Dialog.Root bind:open={removing}>
  <Dialog.Content class="platform-dialog">
    <Dialog.Header>
      <Dialog.Title>{m.post_delete_title()}</Dialog.Title><Dialog.Description>
        {m.post_delete_text()}
      </Dialog.Description>
    </Dialog.Header>
    <Dialog.Footer>
      <Button variant="ghost" disabled={busy} onclick={() => (removing = false)}>{m.common_cancel()}</Button>
      <Button
        variant="destructive"
        disabled={busy}
        onclick={() => mutate('delete', { revision: post.revision })}
      >
        {m.post_delete()}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
<Dialog.Root
  open={!!modAction}
  onOpenChange={(open) => {
    if (!open) {
      modAction = ''
      modReason = ''
    }
  }}
>
  <Dialog.Content class="platform-dialog">
    <Dialog.Header>
      <Dialog.Title>{m.post_moderate()}</Dialog.Title><Dialog.Description>
        {(
          {
            hide: m.post_hide(),
            lock: m.post_lock(),
            unlock: m.post_unlock(),
            pin: m.post_pin(),
            unpin: m.post_unpin(),
          } as Record<string, string>
        )[modAction]}
      </Dialog.Description>
    </Dialog.Header>
    <form
      class="cx-form"
      onsubmit={(e) => {
        e.preventDefault()
        void mutate('moderate', { action: modAction, reason: modReason })
      }}
    >
      <Label for={'mod-reason-' + post.id}>
        {m.post_mod_reason()}
      </Label><Textarea
        id={'mod-reason-' + post.id}
        bind:value={modReason}
        maxlength={500}
        required
      /><Button type="submit" disabled={busy || !modReason.trim()}>
        {m.common_apply()}
      </Button>
    </form>
  </Dialog.Content>
</Dialog.Root>
{#if saluranLoaded}
  {#await import('../knowledge/PostSaluranDialog.svelte') then dlg}
    <dlg.default bind:open={saluranOpen} mode={saluranMode} {post} isPublic={community?.visibility === 'public'} />
  {/await}
{/if}
