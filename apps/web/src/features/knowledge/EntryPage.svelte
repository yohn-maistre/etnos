<script lang="ts">
  import '../../styles/screens/wiki.css'
  import { m } from '../../paraglide/messages.js'
  import { NC_LABEL } from './licence.ts'
  import { intlLocale } from '../../lib/i18n.ts'
  // One entry page for every kind (the internal note "one-page-system" §3), read from /v1/entri/<slug>: a place,
  // a wilayah adat, a language, a topic, a people, a species, a landform, an object or a page. Four tabs at most:
  // Tentang (the reviewed article with the kind's own module and the label basis at the foot), Percakapan, Riset dan
  // data (published research and datasets) and Riwayat (revisions and how the page grew). The Letak rail sits in the
  // shell's side rail on wide screens and folds into one row of chips under the title on narrow ones.
  // A section shows only when there is something in it.
  import { onDestroy, untrack } from 'svelte'
  import { SvelteURLSearchParams } from 'svelte/reactivity'
  import { ArrowUpRight, Bookmark, BookmarkCheck, BookOpen, Box, CheckCircle2, ChevronDown, Clock, Expand, Link2, MapPin, PenLine, RotateCcw, Tag, Users } from '@lucide/svelte'
  import { Switch } from '$lib/components/ui/switch/index.js'
  import LandscapePrint from '../../components/LandscapePrint.svelte'
  import JelajahCrumbs from './JelajahCrumbs.svelte'
  import PlaceLocator from '../maps/PlaceLocator.svelte'
  import LanguageSpecimen, { type SpecimenGroup } from '../kamus/LanguageSpecimen.svelte'
  import Literature from './Literature.svelte'
  import ThingData from './ThingData.svelte'
  import CoreSample from './CoreSample.svelte'
  import PostCard from '../posts/PostCard.svelte'
  import WikiSourceNotes from './wiki/WikiSourceNotes.svelte'
  import WikiViewerLinks from './wiki/WikiViewerLinks.svelte'
  import EntryRail from './EntryRail.svelte'
  import KiosPlace from '../community/KiosPlace.svelte'
  import PlaceEvents from '../events/PlaceEvents.svelte'
  import EntryStewardTools from './EntryStewardTools.svelte'
  import { communityArtwork } from '../../lib/site-branding'
  import { notify } from '../../lib/notifications.svelte'
  import { markdown } from '../../lib/markdown'
  import { languageName } from './wiki/wiki-diff'
  import { placeNews } from '../maps/place-layers'
  import { newsDate, type NewsItem } from '../news/news.svelte'
  import { loadAtlasLangs, loadContexts, regionTitle, type Ctx } from '../explore/explore-data'
  import { request, relativeDate, ApiError, type Auth, type Community, type Post } from '../../lib/api'
  import { loadEntry, type Entry } from './entri'
  import { entryRail } from './entry-rail.svelte'
  import { tabsFor, tabHref, type EntryTab } from './entry-routes.ts'
  import LanguageKamus from '../kamus/LanguageKamus.svelte'
  import { loadViewerObjects, viewerHref, KIND_LABEL as RECORD_KIND, type ViewerObject } from './viewer/viewer-data.ts'
  import { OBSERVATORY_NAME } from './observatory-name.ts'

  let {
    slug,
    initialTab = 'tentang',
    auth,
    communities,
    canVote,
    onError,
    onCompose,
  }: {
    slug: string
    initialTab?: EntryTab
    auth: Auth
    communities: Community[]
    canVote: (communityId: string) => boolean
    onError: (message: string) => void
    onCompose?: (place?: { id: string; title: string }) => void
  } = $props()

  const uid = $props.id()
  let entry = $state<Entry | null>(null),
    phase = $state<'loading' | 'ready' | 'missing' | 'failed'>('loading'),
    tab = $state<EntryTab>(untrack(() => initialTab)),
    railOpen = $state(false),
    reload = $state(0),
    reviewBusy = $state(false)
  $effect(() => { tab = initialTab })
  async function reviewArticle(accept: boolean) {
    const revId = entry?.article?.id
    if (!revId || reviewBusy) return
    if (!accept && !confirm(m.ep_revert_ask())) return
    reviewBusy = true
    try {
      await request('/v1/wiki-revisions/' + encodeURIComponent(revId) + '/review', { accept })
      reload++
    } catch (e) {
      onError(e instanceof Error ? e.message : m.ep_review_failed())
    } finally {
      reviewBusy = false
    }
  }

  $effect(() => {
    const asked = slug, abort = new AbortController()
    void reload
    phase = 'loading'
    loadEntry(asked, abort.signal)
      .then((e) => {
        if (abort.signal.aborted) return
        entry = e
        phase = 'ready'
        // An older address (a page id, a context id, a thing's own slug) shows the entry's own address.
        if (e.slug !== asked) history.replaceState(history.state, '', tabHref(e.slug, untrack(() => tab), location.search) + location.hash)
      })
      .catch((err) => {
        if (abort.signal.aborted) return
        entry = null
        phase = err instanceof ApiError && err.status === 404 ? 'missing' : 'failed'
      })
    return () => abort.abort()
  })
  $effect(() => { entryRail.entry = entry })
  onDestroy(() => { entryRail.entry = null })
  $effect(() => { if (entry) document.title = entry.title + ' · ' + OBSERVATORY_NAME + ' · etnos' })

  function choose(next: EntryTab) {
    tab = next
    // The tab is part of the address so it can be shared, without adding a step to Back.
    if (entry) history.replaceState(history.state, '', tabHref(entry.slug, next, location.search))
  }
  const tabs = $derived(tabsFor(entry?.kind))
  // Only a language has a Kamus tab; an old link with ?tab=kamus to any other entry opens Tentang.
  const shownTab = $derived<EntryTab>(tabs.some(([t]) => t === tab) ? tab : 'tentang')
  function keys(e: KeyboardEvent) {
    const i = tabs.findIndex(([t]) => t === shownTab), step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = tabs[(i + step + tabs.length) % tabs.length][0]
    choose(next)
    document.getElementById(uid + '-tab-' + next)?.focus()
  }

  const ctx = $derived(entry?.source.context ?? null)
  const isPlaceCtx = $derived(!!ctx && (ctx.kind === 'place' || ctx.kind === 'region'))
  const listKey = $derived(entry ? 'entri-' + entry.slug : '')

  // A language entry shows a few of its basic words from Peta Kata (published wordlists, not yet checked by speakers).
  type BasicWord = { concept: string; form: string; dataset: string; nc?: true }
  const glottocode = $derived(ctx?.kind === 'language' ? (ctx.aliases.find((a) => a.startsWith('glottocode:'))?.slice(11) ?? '') : '')
  let basic = $state<{ code: string; words: BasicWord[]; count: number } | null>(null)
  const BASIC_SHOWN = ['air', 'api', 'rumah', 'babi', 'matahari', 'batu', 'makan', 'satu']
  $effect(() => {
    const code = glottocode
    basic = null
    if (!/^[a-z0-9]{8}$/.test(code)) return
    request<{ words: BasicWord[] }>('/v1/peta-kata/bahasa/' + code, undefined, undefined, true)
      .then((r) => {
        if (glottocode !== code) return
        const first = new Map<string, BasicWord>()
        for (const w of r.words) if (!first.has(w.concept)) first.set(w.concept, w)
        basic = { code, count: first.size, words: BASIC_SHOWN.map((k) => first.get(k)).filter((w): w is BasicWord => !!w) }
      })
      .catch(() => { basic = null })
  })
  const kamusBooks = $derived((entry?.kamus ?? []).filter((k) => k.entries > 0))
  const viewerLink = (id: string) => viewerHref(id) + '?daftar=' + encodeURIComponent(listKey)

  // Media from the Penampil: the first photo of the entry's records as its picture, every record as a card.
  type EntryCapture = { id: string; viewerId: string; title: string; format: string; state: string; fileUrl: string | null }
  let records = $state<ViewerObject[]>([])
  let entryCaptures = $state<EntryCapture[]>([])
  $effect(() => {
    const ids = entry?.media.map((m) => m.id) ?? []
    records = []
    if (!ids.length) return
    let live = true
    void loadViewerObjects().then((all) => { if (live) records = ids.map((id) => all.find((o) => o.id === id)).filter((o): o is ViewerObject => !!o) })
    return () => { live = false }
  })
  $effect(() => {
    const slug = entry?.slug, abort = new AbortController()
    entryCaptures = []
    if (!slug) return
    request<{ captures: EntryCapture[] }>('/v1/captures?entry=' + encodeURIComponent(slug), undefined, abort.signal, true)
      .then((r) => { if (!abort.signal.aborted) entryCaptures = (r.captures ?? []).filter((c) => c.state === 'ready' && c.fileUrl) })
      .catch(() => { if (!abort.signal.aborted) entryCaptures = [] })
    return () => abort.abort()
  })
  const hero = $derived(records.flatMap((r) => (r.photos ?? []).slice(0, 1).map((p) => ({ record: r, photo: p })))[0] ?? null)
  const art = $derived(!hero && isPlaceCtx && ctx ? communityArtwork(ctx.id) : null)

  // Percakapan (the internal note "one-page-system" §4): public opening posts that the author tagged with this
  // entry, that come from a community labelled with it, or that link to it, read from the server as an anonymous
  // reader would see them. A place's posts can include what sits inside it.
  let items = $state<Post[]>([]), total = $state(0), insideCount = $state(0), cursor = $state<string | null>(null),
    inside = $state(false), convoReload = $state(0), convoPhase = $state<'loading' | 'ready' | 'failed'>('loading'), more = $state(false)
  const convoUrl = (slug: string, next?: string) => '/v1/entri/' + encodeURIComponent(slug) + '/percakapan?' + new SvelteURLSearchParams({ ...(inside ? { inside: '1' } : {}), ...(next ? { cursor: next } : {}) })
  $effect(() => {
    const slug = entry?.slug, abort = new AbortController()
    void inside
    void convoReload
    if (!slug) return
    convoPhase = 'loading'
    request<{ items: Post[]; total: number; inside: number; nextCursor: string | null }>(convoUrl(slug), undefined, abort.signal, true)
      .then((r) => { if (abort.signal.aborted) return; items = r.items; total = r.total; insideCount = r.inside; cursor = r.nextCursor; convoPhase = 'ready' })
      .catch(() => { if (!abort.signal.aborted) { items = []; convoPhase = 'failed' } })
    return () => abort.abort()
  })
  async function loadMore() {
    if (!entry || !cursor || more) return
    more = true
    try {
      const r = await request<{ items: Post[]; nextCursor: string | null }>(convoUrl(entry.slug, cursor), undefined, undefined, true)
      items = [...items, ...r.items.filter((p) => !items.some((q) => q.id === p.id))]
      cursor = r.nextCursor
    } catch {
      onError(m.ep_more_failed())
    } finally {
      more = false
    }
  }
  /** How a post reached this entry, in one short line. */
  function viaLine(p: Post) {
    const v = p.via?.[0]
    if (!v) return null
    if (v.source === 'community' && v.community) return { icon: Users, text: (v.entry ? m.ep_via_community_at({ community: v.community.title, entry: v.entry.title }) : m.ep_via_community({ community: v.community.title })), href: '/communities/' + v.community.id }
    if (v.entry) return { icon: MapPin, text: m.ep_about({ title: v.entry.title }), href: '/wiki/' + encodeURIComponent(v.entry.slug) }
    if (v.source === 'link') return { icon: Link2, text: m.ep_via_link(), href: '' }
    return { icon: Tag, text: m.ep_via_tag(), href: '' }
  }
  const compose = () => entry && onCompose?.({ id: entry.slug, title: entry.title })

  // Kabar for a place, three newest.
  let news = $state<NewsItem[]>([])
  $effect(() => {
    const list = isPlaceCtx ? entry?.newsPlaces ?? [] : [], abort = new AbortController()
    news = []
    if (list.length) void placeNews(list, abort.signal, 3).then((r) => { if (!abort.signal.aborted) news = r.items })
    return () => abort.abort()
  })

  // A language: the other languages that share its Glottolog reference point.
  let group = $state<SpecimenGroup | null>(null)
  $effect(() => {
    const s = ctx?.kind === 'language' ? ctx.slug : ''
    group = null
    if (!s) return
    let live = true
    void Promise.all([loadContexts(), loadAtlasLangs()]).then(([all, langs]) => {
      if (!live) return
      const region = all.find((c) => c.slug === langs.find((l) => l[0] === s)?.[3])
      if (!region) return
      group = { slug: region.slug, title: regionTitle(region), languages: langs.filter((l) => l[3] === region.slug).map((l) => all.find((c) => c.slug === l[0])).filter((c): c is Ctx => !!c).sort((a, b) => a.title.localeCompare(b.title, 'id')).map((c) => ({ slug: c.slug, title: c.title })) }
    }).catch(() => {})
    return () => { live = false }
  })

  // Riwayat: revisions of the article, and the public work about a place, loaded when the tab opens.
  type Rev = { id: string; created: number; perspective: string; language: string; author?: { name: string; kind: string }; reviewer?: { name: string } | null; review?: string }
  let revisions = $state<Rev[] | null>(null), works = $state<{ id: string; title: string; state: string; updated: number; sponsor: { title: string }; contexts: { id: string }[] }[]>([])
  $effect(() => {
    const page = tab === 'riwayat' ? entry?.history?.pageId : undefined, id = tab === 'riwayat' ? ctx?.id : undefined, abort = new AbortController()
    revisions = null
    if (page) request<Rev[]>('/v1/wiki/' + page + '/history', undefined, abort.signal, true).then((r) => { if (!abort.signal.aborted) revisions = r }).catch(() => { if (!abort.signal.aborted) revisions = [] })
    if (id) request<typeof works>('/v1/work', undefined, abort.signal, true).then((r) => { if (!abort.signal.aborted) works = r.filter((w) => w.contexts.some((c) => c.id === id)) }).catch(() => {})
    return () => abort.abort()
  })

  const showBlurb = $derived(!!entry?.description && !(entry.kind === 'bahasa' && /^Rumpun .+ menurut Glottolog/.test(entry.description)) && entry.kind !== 'halaman')
  const kindLine = $derived(entry ? [entry.kindLabel, entry.sub && entry.sub.label !== entry.kindLabel ? entry.sub.label : ''].filter(Boolean).join(' · ') : '')
  const childHeading = $derived(entry?.kind === 'topik' ? m.ep_branches() : entry?.children.every((c) => c.kind === 'tempat') ? m.ep_regencies() : m.ep_inside())
  const counts = $derived<Record<EntryTab, number>>({ tentang: 0, kamus: 0, silsilah: 0, percakapan: total, riset: entry?.research.datasets.length ?? 0, riwayat: entry?.history?.revisions ?? 0 })
  const chips = $derived(entry ? [...entry.overlay.map((o) => ({ ...o, label: m.ep_overlay({ title: o.title }) })), ...entry.related.slice(0, 6).map((r) => ({ ...r, label: r.title }))] : [])

  const followKey = $derived('etnos.followed-subjects.' + (auth.actor?.id ?? 'anon'))
  let followed = $state(false)
  $effect(() => {
    const currentSlug = entry?.slug
    if (!currentSlug) { followed = false; return }
    try {
      const list = JSON.parse(localStorage.getItem(followKey) ?? '[]') as string[]
      followed = Array.isArray(list) && list.includes(currentSlug)
    } catch { followed = false }
  })
  function toggleFollow() {
    if (!entry) return
    const next = !followed
    followed = next
    try {
      const raw = JSON.parse(localStorage.getItem(followKey) ?? '[]') as string[]
      const set = new Set(Array.isArray(raw) ? raw : [])
      if (next) set.add(entry.slug)
      else set.delete(entry.slug)
      localStorage.setItem(followKey, JSON.stringify([...set].slice(0, 200)))
    } catch { /* optional storage */ }
    notify(next ? m.ep_follow_saved({ title: entry.title }) : m.ep_unfollow_saved({ title: entry.title }))
  }
</script>

{#if phase === 'loading' && !entry}<div class="ep-hold" aria-hidden="true"><div></div><div></div><div></div></div><p class="sr-only" role="status">{m.common_loading_page()}</p>
{:else if phase === 'missing'}<div class="ep-missing">
    <h1>{m.ep_missing_title()}</h1>
    <p>{m.ep_missing({ name: OBSERVATORY_NAME })}</p>
    <p><a href="/wiki">{m.ep_back_to({ name: OBSERVATORY_NAME })}</a></p>
  </div>
{:else if phase === 'failed' && !entry}<div class="ep-missing">
    <h1>{m.ep_failed_title()}</h1>
    <p>{m.ep_disconnected()} <button type="button" class="ep-inline" onclick={() => reload++}>{m.common_retry()}</button></p>
  </div>
{:else if entry}
  <article class="ep" aria-labelledby={uid + '-title'}>
    <header class="ep-head">
      <JelajahCrumbs trail={entry.chain} />
      <div class="ep-title-row">
        <h1 id={uid + '-title'}>{entry.title}</h1>
        <button
          type="button"
          class="ep-follow-btn"
          class:following={followed}
          aria-pressed={followed}
          onclick={toggleFollow}
        >
          {#if followed}<BookmarkCheck size={15} strokeWidth={2.1} aria-hidden="true" /><span>{m.ep_following()}</span>{:else}<Bookmark size={15} strokeWidth={2.1} aria-hidden="true" /><span>{m.ep_follow()}</span>{/if}
        </button>
      </div>
      <p class="ep-kind">{kindLine}{entry.aliases.length ? ' · ' + entry.aliases.slice(0, 2).join(', ') : ''}</p>
    </header>

    {#if hero}<a class="ep-hero" href={viewerLink(hero.record.id)}>
        <img src={hero.photo.src} alt={hero.photo.alt} width={hero.photo.width} height={hero.photo.height} />
        <span class="ep-hero-open"><Expand size={15} aria-hidden="true" />{m.ep_open_viewer()}</span>
      </a>
      <p class="ep-credit">{hero.photo.credit} · {hero.photo.licence.name}</p>
    {:else if art}<div class="ep-cover" aria-hidden="true"><LandscapePrint artwork={art} decorative /></div>{/if}

    <div class="ep-chips">
      <button type="button" class="ep-chip ep-chip-main" aria-expanded={railOpen} aria-controls={uid + '-rail'} onclick={() => (railOpen = !railOpen)}>
        <MapPin size={15} aria-hidden="true" />{m.ep_location()}{#if entry.communities.length}<span>{m.ep_communities_count({ count: entry.communities.length })}</span>{/if}<ChevronDown size={15} aria-hidden="true" />
      </button>
      {#if entry.managedBy}<a class="ep-chip ep-chip-managed" href={'/groups/' + entry.managedBy.id}><span>{m.ep_managed_by({ title: entry.managedBy.title })}</span></a>{/if}
      {#each chips as c (c.slug)}<a class="ep-chip" href={c.href}>{c.label}</a>{/each}
    </div>
    {#if railOpen}<div id={uid + '-rail'} class="ep-inline-rail"><EntryRail {entry} inline /></div>{/if}

    <div class="ep-tabs section-tab-scroll" role="tablist" aria-label={m.ep_about({ title: entry.title })} tabindex="-1" onkeydown={keys}>
      {#each tabs as [value, label] (value)}<button role="tab" id={uid + '-tab-' + value} aria-selected={shownTab === value} aria-controls={uid + '-panel'} tabindex={shownTab === value ? 0 : -1} onclick={() => choose(value)}>{label}{#if counts[value]}<span>{counts[value]}</span>{/if}</button>{/each}
    </div>

    <div class="ep-panel" id={uid + '-panel'} role="tabpanel" aria-labelledby={uid + '-tab-' + shownTab}>
      {#if shownTab === 'kamus' && glottocode}
        <LanguageKamus code={glottocode} name={entry.title} kamus={entry.kamus} />
      {:else if shownTab === 'silsilah' && entry.kind === 'suku'}
        {#await import('../silsilah/SukuSilsilah.svelte') then mod}<mod.default slug={entry.slug} title={entry.title} />{/await}
      {:else if shownTab === 'tentang'}
        {#if showBlurb}<p class="ep-blurb">{entry.description}</p>{/if}
        {#await import('./SubjectStageExtras.svelte') then stage}
          <stage.default
            slug={entry.slug}
            kind={entry.kind}
            reviewedArticle={entry.article?.review === 'reviewed'}
            datasetCount={entry.research.datasets.length}
            viewerObjects={records}
            existingFacts={entry.facts}
          />
        {/await}
        {#if entry.facts.length || entry.localNames?.length}<dl class="ep-facts">
            {#each entry.localNames ?? [] as n (n.community.id + n.name)}<div><dt>{m.ep_local_name()}</dt><dd><strong>{n.name}</strong> {m.ep_local_name_in({ language: n.language })} <a href={'/communities/' + n.community.id}>{n.community.title}</a></dd></div>{/each}
            {#each entry.facts as f (f.label)}<div><dt>{f.label}</dt><dd>{#if f.href}<a href={f.href} target={f.href.startsWith('http') ? '_blank' : undefined} rel={f.href.startsWith('http') ? 'noreferrer' : undefined}>{f.value}{#if f.href.startsWith('http')}<ArrowUpRight size={13} aria-hidden="true" />{/if}</a>{:else}{f.value}{/if}</dd></div>{/each}
          </dl>{/if}

        {#if entry.article}<section class="ep-article" aria-label={m.ep_page_label({ title: entry.article.title })}>
            {#if entry.article.review === 'unreviewed'}
              <div class="ep-review-bar" data-state="unreviewed" role="status">
                <span class="ep-review-text"><Clock size={15} aria-hidden="true" /><span><strong>{m.ep_unreviewed()}</strong> {entry.article.author?.kind === 'agent' ? m.ep_by_aksara() : m.ep_published_unreviewed()}{entry.article.untranslated ? ' ' + m.ep_untranslated() : ''}</span></span>
                {#if auth.steward}<span class="ep-review-actions">
                    <button type="button" class="ep-review-ok" disabled={reviewBusy} onclick={() => void reviewArticle(true)}>{m.ep_mark_reviewed()}</button>
                    <button type="button" class="ep-review-undo" disabled={reviewBusy} onclick={() => void reviewArticle(false)}><RotateCcw size={13} aria-hidden="true" />{m.ep_revert()}</button>
                  </span>{/if}
              </div>
            {:else}
              <div class="ep-review-bar" data-state="reviewed">
                <span class="ep-review-text"><CheckCircle2 size={15} aria-hidden="true" /><span><strong>{entry.article.reviewer ? m.ep_reviewed_by({ name: entry.article.reviewer.name }) : m.ep_reviewed()}.</strong>{entry.article.author?.kind === 'agent' ? ' ' + m.ep_ai_draft() : ''}</span></span>
              </div>
            {/if}
            <p class="ep-byline">{languageName(entry.article.language)} · {relativeDate(entry.article.created)}{entry.article.author ? ' · ' + entry.article.author.name : ''}</p>
            <div class="ep-article-grid">
              <div class="wiki-body wiki-serif post-markdown">{@html markdown(entry.article.text, [], 'entri-' + entry.article.pageId)}</div>
              {#if entry.article.citations.length}
                <aside class="ep-margin-notes" aria-label={m.ep_margin_citations()}>
                  <WikiSourceNotes citations={entry.article.citations} />
                </aside>
              {/if}
            </div>
            <WikiViewerLinks text={entry.article.text} exclude={entry.media.map((m) => m.id)} />
            <p class="ep-article-foot"><button type="button" class="ep-inline" onclick={() => choose('riwayat')}><BookOpen size={15} aria-hidden="true" />{m.ep_history_link()}</button></p>
          </section>
        {:else}<div class="ep-empty">
            <p>{m.ep_no_article({ title: entry.title })}</p>
            <a class="ep-action" href={auth.actor ? '/wiki/notes/new' : '/login'}><PenLine size={15} aria-hidden="true" />{auth.actor ? m.ep_start_writing() : m.ep_sign_in_write()}</a>
          </div>{/if}

        {#if ctx && (isPlaceCtx || ctx.kind === 'language')}<PlaceLocator thing={{ slug: ctx.slug, title: entry.title, kind: ctx.kind, facet: ctx.facet, children: entry.children }} />{/if}

        {#if records.length || entryCaptures.length}<section class="ep-section" aria-labelledby={uid + '-media'}>
            <h2 id={uid + '-media'}>{m.ep_in_viewer()}</h2>
            <div class="ep-media">
              {#each records as r (r.id)}<a class="ep-media-card" href={viewerLink(r.id)}>
                  {#if r.thumb}<img src={r.thumb} alt="" loading="lazy" width="76" height="76" />{:else}<span class="ep-media-icon" aria-hidden="true"><Expand size={20} /></span>{/if}
                  <span><strong>{r.kind === 'landform' ? m.ep_relief({ title: r.title }) : r.kind === 'species' ? m.ep_photos_range() : r.title}</strong><small>{RECORD_KIND[r.kind]}{r.sources[0]?.licence ? ' · ' + r.sources[0].licence.name : ''}</small></span>
                </a>{/each}
              {#each entryCaptures as c (c.id)}<a class="ep-media-card" href={viewerHref(c.viewerId)}>
                  <span class="ep-media-icon" aria-hidden="true"><Box size={20} /></span>
                  <span><strong>{c.title}</strong><small>{m.cap_community_label()} · .{c.format}</small></span>
                </a>{/each}
            </div>
          </section>{/if}

        {#if news.length}<section class="ep-section" aria-labelledby={uid + '-news'}>
            <div class="ep-section-head"><h2 id={uid + '-news'}>{m.news_title()}</h2><a class="ep-more" href={'/news?place=' + encodeURIComponent(entry.newsPlaces[0])}>{m.ep_all_news()}</a></div>
            <div class="ep-rows">{#each news as n (n.id)}<a class="ep-row" href={'/news/' + n.id}><span class="ep-row-title">{n.title}</span><span class="ep-row-meta">{[newsDate(n.publishedAt), n.sourceCount ? m.news_sources({ count: n.sourceCount }) : ''].filter(Boolean).join(' · ')}</span></a>{/each}</div>
          </section>{/if}

        {#if (isPlaceCtx || entry.kind === 'tempat') && ((entry.events?.length ?? 0) > 0 || (entry.kios?.length ?? 0) > 0 || total > 0)}
          <section class="ep-section ep-pulse" aria-labelledby={uid + '-pulse'}>
            <h2 id={uid + '-pulse'}>{m.ep_pulse_heading({ title: entry.title })}</h2>
            <div class="ep-pulse-pills">
              {#if entry.events?.length}
                <a class="ep-pulse-pill" href={'#' + uid + '-events'}>{m.ep_pulse_events({ count: entry.events.length })}</a>
              {/if}
              {#if entry.kios?.length}
                <a class="ep-pulse-pill" href={'#' + uid + '-kios'}>{m.ep_pulse_kios({ count: entry.kios.length })}</a>
              {/if}
              {#if total > 0}
                <button type="button" class="ep-pulse-pill" onclick={() => choose('percakapan')}>{m.ep_pulse_convo({ count: total })}</button>
              {/if}
            </div>
            {#if items.length}
              <div class="ep-rows">
                {#each items.slice(0, 2) as p (p.id)}
                  <a class="ep-row" href={'/square/' + p.id}>
                    <span class="ep-row-title">{p.content?.title || p.text}</span>
                    <span class="ep-row-meta">{p.author.name} · {relativeDate(p.created)}</span>
                  </a>
                {/each}
              </div>
              <p class="ep-article-foot">
                <button type="button" class="ep-inline" onclick={() => choose('percakapan')}>{m.ep_pulse_see_convo()}</button>
              </p>
            {/if}
          </section>
        {/if}

        {#if entry.kios?.length}<div id={uid + '-kios'} class="ep-section ep-kios"><KiosPlace items={entry.kios} place={entry.title} /></div>{/if}
        {#if entry.events?.length || entry.eventNotes?.length}<div id={uid + '-events'} class="ep-section ep-events"><PlaceEvents events={entry.events ?? []} notes={entry.eventNotes ?? []} place={entry.title} /></div>{/if}

        {#if (basic && basic.count) || kamusBooks.length}<section class="ep-section" aria-labelledby={uid + '-basic'}>
            <div class="ep-section-head"><h2 id={uid + '-basic'}>{m.bi_kamus()}</h2><button type="button" class="ep-more" onclick={() => { choose('kamus'); document.getElementById(uid + '-tab-kamus')?.scrollIntoView({ block: 'nearest' }) }}>{m.ep_open_kamus()}</button></div>
            {#if basic?.words.length}<dl class="ep-words">{#each basic.words as w (w.concept)}<div><dt class:ep-nc={w.nc}>{w.form.replace(/_/g, ' ')}</dt><dd>{w.concept}</dd></div>{/each}</dl>{/if}
            <p class="ep-note">{basic?.count ? m.ep_basic_count({ count: basic.count }) : ''}{kamusBooks.length ? ' ' + m.ep_books({ list: kamusBooks.map((k) => k.title).join(', '), count: kamusBooks.reduce((n, k) => n + k.entries, 0).toLocaleString(intlLocale()) }) : ''} {m.ep_all_words_tab()}</p>
            {#if basic?.words.some((w) => w.nc)}<p class="ep-note"><span class="ep-nc">{m.lk_italic()}</span> {m.lk_from_voices({ licence: NC_LABEL })}</p>{/if}
          </section>{/if}

        {#if group && group.languages.length > 1}<section class="ep-section ep-specimen" aria-labelledby={uid + '-langs'}>
            <h2 id={uid + '-langs'}>{m.ep_other_langs({ title: group.title })}</h2>
            <LanguageSpecimen groups={[group]} total={group.languages.length} current={ctx?.slug} open={group.languages.findIndex((l) => l.slug === ctx?.slug) >= 8} />
          </section>{/if}

        {#if entry.children.length}<section class="ep-section ep-children" aria-labelledby={uid + '-children'}>
            <h2 id={uid + '-children'}>{childHeading} <span class="ep-count">{entry.childCount}</span></h2>
            <div class="ep-chiplist">{#each entry.children as c (c.slug)}<a href={c.href}>{c.title}</a>{/each}</div>
          </section>{/if}


        {#if entry.basis}<section class="ep-basis" aria-labelledby={uid + '-basis'}>
            <h2 id={uid + '-basis'}>{m.ep_basis()}</h2>
            <p>{entry.basis.basis}</p>
            <ul>
              {#each entry.basis.sources as s (s.url)}<li><a href={s.url} target="_blank" rel="noreferrer">{s.title}</a></li>{/each}
              <li><a href="/tentang#about-basis">{m.ep_all_basis()}</a></li>
            </ul>
          </section>{/if}
      {:else if shownTab === 'percakapan'}
        {#if total || insideCount}<div class="ep-convo-bar">
            {#if items.length && auth.actor && onCompose}<button type="button" class="ep-action" onclick={compose}><PenLine size={15} aria-hidden="true" />{m.ep_write_about({ title: entry.title })}</button>
            {:else if items.length && !auth.actor}<a class="ep-action" href="/login"><PenLine size={15} aria-hidden="true" />{m.ep_sign_in_write()}</a>{:else}<span></span>{/if}
            {#if insideCount}<label class="ep-inside"><Switch bind:checked={inside} aria-describedby={uid + '-inside-note'} />{entry.kind === 'topik' ? m.ep_with_branches() : m.ep_with_places()}</label>{/if}
          </div>
          <p class="ep-convo-note" id={uid + '-inside-note'}>{m.ep_convo_note({ count: total.toLocaleString(intlLocale()), title: entry.title, inside: inside ? ' ' + (entry.kind === 'topik' ? m.ep_and_branches({ count: insideCount.toLocaleString(intlLocale()) }) : m.ep_and_places({ count: insideCount.toLocaleString(intlLocale()) })) : '' })}</p>{/if}
        {#each items as post (post.id)}{@const via = viaLine(post)}<div class="ep-post">
            {#if via}<p class="ep-via"><via.icon size={13} aria-hidden="true" />{#if via.href}<a href={via.href}>{via.text}</a>{:else}<span>{via.text}</span>{/if}</p>{/if}
            <PostCard {post} community={communities.find((c) => c.id === post.community_id)} loggedIn={!!auth.actor} canVote={canVote(post.community_id)} {onError} />
          </div>{/each}
        {#if cursor && items.length}<div class="ep-more-row"><button type="button" class="ep-more-button" disabled={more} onclick={loadMore}>{more ? m.common_loading() : m.ep_more_posts()}</button></div>{/if}
        {#if convoPhase === 'loading' && !items.length}<p class="ep-note ep-pad" role="status">{m.ep_convo_loading()}</p>
        {:else if convoPhase === 'failed'}<p class="ep-note ep-pad">{m.ep_convo_failed()} <button type="button" class="ep-inline" onclick={() => convoReload++}>{m.common_retry()}</button></p>
        {:else if !items.length}<div class="ep-empty ep-convo-empty">
            <p class="ep-empty-title">{m.ep_nobody({ title: entry.title, inside: inside ? ' ' + m.ep_or_inside() : '' })}</p>
            <p>{ctx ? m.ep_tagged_or_room({ title: entry.title }) : m.ep_tagged({ title: entry.title })}</p>
            {#if auth.actor && onCompose}<button type="button" class="ep-action" onclick={compose}><PenLine size={15} aria-hidden="true" />{m.ep_write_about({ title: entry.title })}</button>
            {:else if !auth.actor}<a class="ep-action" href="/login"><PenLine size={15} aria-hidden="true" />{m.ep_sign_in_write()}</a>{/if}
          </div>{/if}
      {:else if shownTab === 'riset'}
        {#if entry.research.literature}<Literature slug={entry.research.literature} title={entry.title} />{/if}
        <ThingData slug={ctx?.slug ?? ''} entrySlug={entry.slug} thing={ctx ? '' : (entry.source.things[0] ?? '')} title={entry.title} />
      {:else}
        {#if entry.history}<section class="ep-section" aria-labelledby={uid + '-revs'}>
            <div class="ep-section-head"><h2 id={uid + '-revs'}>{m.ep_revisions()}</h2><a class="ep-more" href={'/wiki/' + entry.history.pageId + '?view=riwayat'}>{m.ep_reviews()}</a></div>
            {#if revisions === null}<p class="ep-note" role="status">{m.ep_history_loading()}</p>
            {:else if revisions.length}<ol class="ep-revs">
                {#each revisions.slice(0, 12) as r (r.id)}<li><strong>{r.perspective}</strong><span>{[relativeDate(r.created), languageName(r.language), (r.author?.name ?? m.ep_contributor()) + (r.author?.kind === 'agent' ? ' (AI)' : ''), r.review === 'unreviewed' ? m.ep_rev_unreviewed() : r.review === 'reverted' ? m.ep_rev_reverted() : r.reviewer ? m.ep_rev_reviewed({ name: r.reviewer.name }) : ''].filter(Boolean).join(' · ')}</span></li>{/each}
              </ol>{:else}<p class="ep-note">{m.ep_history_failed()}</p>{/if}
          </section>{/if}
        {#if ctx}<CoreSample context={{ id: ctx.id, slug: ctx.slug, title: entry.title, pages: [], newsPlaces: entry.newsPlaces }} posts={items} {works} {auth} {onCompose} embedded />
          {#if auth.steward}<EntryStewardTools context={{ id: ctx.id, aliases: ctx.aliases }} title={entry.title} newsPlaces={entry.newsPlaces} {onError} onChanged={() => reload++} />{/if}
        {:else if !entry.history}<p class="ep-note ep-pad">{m.ep_no_history({ title: entry.title })}</p>{/if}
      {/if}
    </div>
  </article>
{/if}

<style>
  .ep { --gutter: 24px; }
  @media (max-width: 767px) { .ep { --gutter: 16px; } }
  .ep-head { display: grid; gap: 6px; padding: 26px var(--gutter) 14px; }
  .ep-title-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .ep-head h1 { margin: 0; font-size: clamp(28px, 5.2vw, 36px); font-weight: 800; line-height: 1.08; letter-spacing: -0.025em; text-wrap: balance; overflow-wrap: anywhere; }
  .ep-follow-btn { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 13px; border: 1px solid var(--surface-hairline, var(--border)); border-radius: var(--r-pill); background: transparent; color: var(--foreground); font-size: 13px; font-weight: 600; white-space: nowrap; cursor: pointer; transition: background-color 140ms ease, border-color 140ms ease; }
  .ep-follow-btn:hover { background: var(--secondary); }
  .ep-follow-btn.following { border-color: var(--brand); background: var(--brand-soft); color: var(--brand); }
  .ep-article-grid { position: relative; }
  .ep-margin-notes { margin-top: 16px; }
  @media (min-width: 1440px) {
    .ep-margin-notes {
      position: relative;
      border-left: 2px solid var(--surface-hairline, var(--border));
      padding-left: 14px;
    }
  }
  .ep-kind { margin: 0; font-size: 14px; color: var(--muted-foreground); }
  .ep-hero { position: relative; display: block; margin: 0 var(--gutter); border-radius: 16px; overflow: hidden; background: var(--secondary); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--foreground) 8%, transparent); }
  .ep-hero img { display: block; width: 100%; height: auto; max-height: 360px; object-fit: cover; }
  .ep-hero-open { position: absolute; right: 12px; bottom: 12px; display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 14px; border-radius: 999px; background: color-mix(in oklab, var(--background) 88%, transparent); backdrop-filter: blur(8px); color: var(--foreground); font-size: 13.5px; font-weight: 600; }
  .ep-hero:hover .ep-hero-open { background: var(--background); }
  .ep-credit { margin: 6px var(--gutter) 0; font-size: 12.5px; color: var(--muted-foreground); }
  .ep-cover { height: 120px; margin: 0 var(--gutter); border-radius: 16px; overflow: hidden; background: #f4f0e5; }
  .ep-cover :global(.landscape-print) { width: 100%; height: 220%; object-fit: cover; object-position: 50% 62%; display: block; }
  .ep-chips { display: flex; gap: 8px; overflow-x: auto; padding: 14px var(--gutter) 2px; scrollbar-width: none; mask-image: linear-gradient(to right, #000 85%, transparent); }
  .ep-chips::-webkit-scrollbar { display: none; }
  .ep-chip-managed { max-width: min(78vw, 360px); }
  .ep-chip-managed span { overflow: hidden; text-overflow: ellipsis; }
  .ep-chip { all: unset; box-sizing: border-box; flex: none; display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 14px; border: 1px solid var(--border); border-radius: 999px; font-size: 14px; color: var(--foreground); white-space: nowrap; cursor: pointer; }
  .ep-chip:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .ep-chip-main { font-weight: 650; }
  .ep-chip-main span { font-weight: 450; color: var(--muted-foreground); }
  .ep-chip-main[aria-expanded='true'] :global(svg:last-child) { transform: rotate(180deg); }
  .ep-inline-rail { margin-top: 10px; border-top: 1px solid var(--border); }
  /* The shell's side rail shows the Letak rail from 1100px up (App.svelte); the chips are for narrower screens. */
  /* The shell hides its rail below 1360px; an entry's Letak rail is the page's navigator, so it stays from 1200px in a
     slightly narrower column (the main column is 640px and the sidebar about 256px). Below that the chips row takes over. */
  /* From 1200px the Letak rail beside the page lists the children too. */
  @media (min-width: 1040px) { .ep-chips, .ep-inline-rail, .ep-children, .ep-kios { display: none; } }
  .ep-tabs { position: sticky; top: var(--sticky-top, 0px); z-index: 3; display: flex; gap: 2px; margin-top: 14px; padding: 0 calc(var(--gutter) - 10px); overflow-x: auto; border-bottom: 1px solid var(--border); background: color-mix(in oklab, var(--background) 92%, transparent); backdrop-filter: blur(10px); scrollbar-width: none; }
  .ep-tabs::-webkit-scrollbar { display: none; }
  .ep-tabs button { all: unset; box-sizing: border-box; position: relative; display: inline-flex; align-items: center; gap: 6px; min-height: 48px; padding: 0 10px; font-size: 14.5px; color: var(--muted-foreground); white-space: nowrap; cursor: pointer; }
  .ep-tabs button:hover { color: var(--foreground); }
  .ep-tabs button[aria-selected='true'] { color: var(--foreground); font-weight: 700; }
  .ep-tabs button[aria-selected='true']::after { content: ''; position: absolute; inset-inline: 10px; bottom: 0; height: 3px; border-radius: 999px; background: var(--brand); }
  .ep-tabs button:focus-visible { outline: 2px solid var(--ring, var(--brand)); outline-offset: -4px; border-radius: 6px; }
  .ep-tabs span { font-size: 12.5px; font-weight: 500; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
  .ep-panel { min-height: 40vh; padding-bottom: 12px; }
  .ep-blurb { margin: 0; padding: 20px var(--gutter) 0; max-width: 68ch; font-size: 16px; line-height: 1.55; }
  .ep-facts { display: grid; margin: 16px var(--gutter) 0; }
  .ep-facts > div { display: grid; gap: 2px; padding: 10px 0; border-top: 1px solid var(--border); }
  .ep-facts > div:last-child { border-bottom: 1px solid var(--border); }
  @media (min-width: 640px) { .ep-facts > div { grid-template-columns: 150px minmax(0, 1fr); gap: 16px; } }
  .ep-facts dt { font-size: 13.5px; color: var(--muted-foreground); }
  .ep-facts dd { margin: 0; font-size: 15px; line-height: 1.5; overflow-wrap: anywhere; }
  .ep-facts a, .ep-basis a { color: inherit; text-decoration: underline; text-underline-offset: 3px; text-decoration-color: color-mix(in oklab, currentColor 35%, transparent); }
  .ep-facts a { display: inline-flex; align-items: center; gap: 3px; }
  .ep-section { display: grid; gap: 10px; padding: 24px var(--gutter) 4px; }
  .ep-section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
  .ep-section h2, .ep-basis h2 { margin: 0; font-size: 18px; font-weight: 750; letter-spacing: -0.012em; }
  .ep-count { margin-left: 4px; font-size: 15px; font-weight: 500; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
  .ep-more { flex: none; display: inline-flex; align-items: center; min-height: 36px; padding: 0 12px; margin-right: -12px; border-radius: 999px; font-size: 14px; font-weight: 600; color: var(--brand, var(--foreground)); text-decoration: none; }
  .ep-more:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .ep-specimen { padding-inline: 0; }
  .ep-specimen h2 { padding-inline: var(--gutter); }
  .ep-media { display: grid; gap: 10px; }
  @media (min-width: 560px) { .ep-media { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .ep-media-card { display: flex; align-items: center; gap: 12px; padding: 10px; border: 1px solid var(--border); border-radius: 16px; color: inherit; text-decoration: none; min-width: 0; }
  .ep-media-card:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .ep-media-card img, .ep-media-icon { flex: none; width: 64px; height: 64px; border-radius: 12px; object-fit: cover; background: var(--secondary); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--foreground) 8%, transparent); }
  .ep-media-icon { display: grid; place-items: center; color: var(--muted-foreground); }
  .ep-media-card > span:last-child { display: grid; gap: 2px; min-width: 0; }
  .ep-media-card strong { font-size: 15px; font-weight: 700; line-height: 1.3; }
  .ep-media-card small { font-size: 13px; color: var(--muted-foreground); }
  .ep-rows { display: grid; }
  .ep-row { display: grid; gap: 3px; margin: 0 calc(var(--gutter) * -1); padding: 12px var(--gutter); border-top: 1px solid var(--border); color: inherit; text-decoration: none; }
  .ep-row:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .ep-row-title { font-size: 15.5px; font-weight: 700; line-height: 1.3; }
  .ep-row-meta { font-size: 13.5px; color: var(--muted-foreground); }
  .ep-pulse-pills { display: flex; flex-wrap: wrap; gap: 8px; }
  .ep-pulse-pill {
    all: unset; box-sizing: border-box; display: inline-flex; align-items: center; min-height: 36px;
    padding: 0 14px; border: 1px solid var(--border); border-radius: var(--r-pill, 999px);
    font-size: 13.5px; font-weight: 600; color: var(--foreground); cursor: pointer;
    font-variant-numeric: tabular-nums;
  }
  .ep-pulse-pill:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .ep-pulse-pill:focus-visible { outline: 2px solid var(--ring, var(--brand)); outline-offset: 2px; }
  .ep-words { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; margin: 0; }
  .ep-words div { padding: 10px 12px; border: 1px solid var(--border); border-radius: 12px; }
  .ep-words dt { font-size: 15px; font-weight: 700; }
  .ep-words dd { margin: 0; font-size: 13.5px; color: var(--muted-foreground); }
  .ep-chiplist { display: flex; flex-wrap: wrap; gap: 8px; }
  .ep-chiplist a { display: inline-flex; align-items: center; min-height: 40px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--border); color: var(--foreground); text-decoration: none; font-size: 14px; }
  .ep-chiplist a:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .ep-article { margin-top: 18px; border-top: 1px solid var(--border); }
  .ep-review-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 14px; margin: 16px var(--gutter) 0; padding: 10px 14px; border-radius: 12px; border: 1px solid var(--border); font-size: 13.5px; line-height: 1.45; }
  .ep-review-bar[data-state='unreviewed'] { background: color-mix(in oklab, var(--brand) 9%, var(--background)); border-color: color-mix(in oklab, var(--brand) 32%, var(--border)); }
  .ep-review-bar[data-state='reviewed'] { background: color-mix(in oklab, var(--foreground) 3%, var(--background)); color: var(--muted-foreground); }
  .ep-review-text { display: inline-flex; align-items: center; gap: 8px; }
  .ep-review-bar[data-state='reviewed'] strong { color: var(--foreground); font-weight: 600; }
  .ep-review-actions { display: flex; flex-wrap: wrap; gap: 6px; }
  .ep-review-ok, .ep-review-undo { display: inline-flex; align-items: center; gap: 5px; min-height: 34px; padding: 0 12px; border-radius: 999px; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
  .ep-review-ok { border: 0; background: var(--foreground); color: var(--background); }
  .ep-review-undo { border: 1px solid var(--border); background: var(--background); color: var(--foreground); }
  .ep-review-ok:disabled, .ep-review-undo:disabled { opacity: 0.55; cursor: default; }
  .ep-byline { margin: 0; padding: 12px var(--gutter) 0; font-size: 13.5px; color: var(--muted-foreground); }
  /* The article reads in Grafit's one family (DESIGN.md, One Family Rule): Geist body at 16px, heavy subheads. */
  .ep-article .wiki-body { max-width: none; margin: 0; padding: 0 var(--gutter); font-family: inherit; font-size: 16px; line-height: 1.65; }
  .ep-article .wiki-body :global(:is(p, li)) { max-width: 68ch; font-family: inherit; font-size: 16px; line-height: 1.65; }
  .ep-article .wiki-body :global(:is(h2, h3, h4)) { max-width: 68ch; margin: 28px 0 8px; padding-top: 0; border-top: 0; font-family: inherit; font-weight: 800; line-height: 1.2; letter-spacing: -0.015em; }
  .ep-article .wiki-body :global(h2) { font-size: 20px; }
  .ep-article .wiki-body :global(:is(h3, h4)) { font-size: 17px; font-weight: 700; }
  .ep-article-foot { margin: 0; padding: 4px var(--gutter) 8px; }
  .ep-inline { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 6px; min-height: 44px; font-size: 14px; color: var(--muted-foreground); cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
  .ep-inline:hover { color: var(--foreground); }
  .ep-empty { display: grid; justify-items: start; gap: 12px; margin-top: 18px; padding: 22px var(--gutter); border-top: 1px solid var(--border); }
  .ep-empty p { margin: 0; font-size: 15px; color: var(--muted-foreground); }
  .ep-action { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 8px; min-height: 42px; padding: 0 20px; border-radius: var(--r-pill); background: var(--foreground); color: var(--background); font-size: 14px; font-weight: 600; cursor: pointer; }
  .ep-basis { display: grid; gap: 6px; margin-top: 20px; padding: 18px var(--gutter) 8px; border-top: 1px solid var(--border); }
  .ep-basis h2 { font-size: 14px; font-weight: 650; color: var(--muted-foreground); }
  .ep-basis p { margin: 0; font-size: 13.5px; line-height: 1.5; color: var(--muted-foreground); max-width: 68ch; }
  .ep-basis ul { margin: 0; padding: 0; list-style: none; display: grid; }
  .ep-basis a { display: inline-flex; align-items: center; min-height: 32px; font-size: 13.5px; color: var(--muted-foreground); }
  .ep-convo-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; padding: 16px var(--gutter) 6px; }
  .ep-inside { display: inline-flex; align-items: center; gap: 10px; min-height: 44px; font-size: 14px; font-weight: 550; cursor: pointer; }
  .ep-convo-note { margin: 0; padding: 0 var(--gutter) 14px; font-size: 13px; line-height: 1.45; color: var(--muted-foreground); border-bottom: 1px solid var(--border); }
  .ep-post { border-bottom: 1px solid var(--border); }
  .ep-post :global(.cx-post) { border-bottom: 0; }
  .ep-via { display: flex; align-items: center; gap: 6px; margin: 0; padding: 12px var(--gutter) 0; font-size: 13px; color: var(--muted-foreground); }
  .ep-via a { color: inherit; text-decoration: underline; text-underline-offset: 3px; text-decoration-color: color-mix(in oklab, currentColor 35%, transparent); }
  .ep-via a:hover { color: var(--foreground); }
  .ep-more-row { padding: 16px var(--gutter); }
  .ep-more-button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; min-height: 40px; padding: 0 16px; border: 1px solid var(--border); border-radius: 999px; font-size: 13.5px; font-weight: 550; cursor: pointer; }
  .ep-more-button:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .ep-convo-empty { margin-top: 0; border-top: 0; padding-top: 28px; }
  .ep-convo-empty p { max-width: 56ch; line-height: 1.5; }
  .ep-convo-empty .ep-empty-title { font-size: 17px; font-weight: 700; color: var(--foreground); letter-spacing: -0.01em; }
  button.ep-more { border: 0; background: transparent; font-family: inherit; cursor: pointer; }
  .ep-more:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .ep-note { margin: 0; font-size: 14.5px; line-height: 1.5; color: var(--muted-foreground); }
  .ep-pad { padding: 28px var(--gutter); }
  .ep-revs { margin: 0; padding: 0; list-style: none; display: grid; }
  .ep-revs li { display: grid; gap: 2px; padding: 10px 0; border-top: 1px solid var(--border); }
  .ep-revs strong { font-size: 15px; font-weight: 650; }
  .ep-revs span { font-size: 13.5px; color: var(--muted-foreground); }
  .ep-hold { display: grid; gap: 14px; padding: 28px 24px; }
  .ep-hold div { height: 22px; border-radius: 8px; background: color-mix(in oklab, var(--foreground) 6%, var(--background)); }
  .ep-hold div:first-child { width: 40%; height: 14px; }
  .ep-hold div:nth-child(2) { width: 70%; height: 34px; }
  .ep-hold div:last-child { height: 200px; border-radius: 16px; }
  .ep-missing { display: grid; gap: 10px; padding: 36px 24px; }
  .ep-missing h1 { margin: 0; font-size: 26px; font-weight: 800; letter-spacing: -0.02em; }
  .ep-missing p { margin: 0; font-size: 15px; color: var(--muted-foreground); }
  .ep-missing a { color: var(--foreground); }
  .ep a:focus-visible, .ep button:focus-visible { outline: 2px solid var(--ring, var(--brand)); outline-offset: 2px; }
  @media (max-width: 767px) {
    .ep-head { padding-top: 18px; }
    .ep-tabs button { flex: 1 0 auto; justify-content: center; padding: 0 6px; font-size: 14px; }
  }
  @media (prefers-reduced-motion: no-preference) { .ep-chip-main :global(svg:last-child) { transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1); } }
  .ep-nc { font-style: italic; }
</style>
