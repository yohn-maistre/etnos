<script lang="ts">
  // Jelajah, in the register of the Threads and X explore pages, and the one door to the Ensiklopedia (owner,
  // 28 November 2026). The top moves fast: today's news, what people are talking about, communities and
  // organisations. Below them the Ensiklopedia is one section (JelajahEnsiklopedia.svelte): places, languages,
  // the other kinds, topics and the knowledge map, with the full index at /wiki. Each section has its own
  // component inside one rhythm of headings, rows and hover fills, and follows the place chosen in the switcher.
  import { onMount } from 'svelte'
  import { m } from '../../paraglide/messages.js'
  import { tabScroll } from '../../lib/tab-scroll'
  import { intlLocale } from '../../lib/i18n.ts'
  import ExploreTile from './ExploreTile.svelte'
  import ExploreRow from './ExploreRow.svelte'
  import ExploreTalked from './ExploreTalked.svelte'
  import type { Atlas } from '../maps/RegionArt.svelte'
  import JelajahEnsiklopedia from './JelajahEnsiklopedia.svelte'
  import EventList from '../events/EventList.svelte'
  import { initials, request, type Auth, type Community, type EventItem } from '../../lib/api'
  import { beginRequest } from '../../lib/network.svelte'
  import { placeScope } from '../maps/place-scope.svelte'
  import { communityArtwork } from '../../lib/site-branding'
  import { newsFreshness, primaryNewsOutlet, type NewsFeed, type NewsItem } from '../news/news.svelte'
  import NewsOutletTile from '../news/NewsOutletTile.svelte'
  import { buildRegionLayers, consumeExploreBootstrap, loadAtlas, loadAtlasLangs, loadContexts, regionsOf, topicTiles, type AtlasLang, type Ctx } from './explore-data'
  import type { TalkedItem } from './ExploreTalked.svelte'

  let { auth }: { auth: Auth } = $props()
  type GrowingNote = { id: string; title: string; excerpt: string; updated: number; citationCount: number; author?: { name: string } }
  type GapItem = { id: string; slug: string; title: string; kind: string }
  type UncitedItem = { id: string; title: string; community_id: string }
  let contexts = $state<Ctx[]>([]),
    communities = $state<Community[]>([]),
    langs = $state<AtlasLang[]>([]),
    atlas = $state<Atlas | null>(null),
    events = $state<EventItem[]>([]),
    talked = $state<{ days: number; items: TalkedItem[] } | null>(null),
    growing = $state<GrowingNote[]>([]),
    gaps = $state<{ contexts: GapItem[]; uncited: UncitedItem[] }>({ contexts: [], uncited: [] }),
    loaded = $state(false),
    failed = $state(false)

  onMount(() => {
    const abort = new AbortController()
    // The page-level loads count for the app's loading line; the lists they fill are shared and quiet on their own.
    const done = beginRequest()
    const settle = (p: Promise<unknown>) => p.catch(() => {})
    const loadData = async () => {
      try {
        const boot = await consumeExploreBootstrap()
        if (abort.signal.aborted) return
        if (boot) {
          contexts = boot.contexts
          communities = boot.communities.filter((c) => c.visibility === 'public')
          events = boot.events.items
          talked = boot.talked
          loaded = true
          return
        }
      } catch {
        if (abort.signal.aborted) return
      }
      // Fallback for a node without /v1/bootstrap/explore (or a transient bundle failure).
      await Promise.allSettled([
        settle(loadContexts().then((all) => (contexts = all)).catch(() => (failed = true))),
        settle(request<Community[]>('/v1/communities', undefined, abort.signal, true).then((all) => (communities = all.filter((c) => c.visibility === 'public')))),
        settle(request<{ items: EventItem[] }>('/v1/events?public=1&limit=6', undefined, abort.signal, true).then((r) => (events = r.items))),
        settle(
          request<{ days: number; items: TalkedItem[] }>('/v1/contexts/talked?days=7', undefined, abort.signal, true)
            .then(async (r) => (r.items.length >= 3 ? r : await request<{ days: number; items: TalkedItem[] }>('/v1/contexts/talked?days=30', undefined, abort.signal, true)))
            .then((r) => (talked = r))
            .catch(() => (talked = { days: 30, items: [] })),
        ),
      ])
      if (!abort.signal.aborted) loaded = true
    }
    void Promise.allSettled([
      loadData(),
      settle(loadAtlasLangs().then((l) => (langs = l))),
      settle(loadAtlas().then((a) => (atlas = a))),
      settle(request<GrowingNote[]>('/v1/wiki/growing', undefined, abort.signal, true).then((r) => { if (!abort.signal.aborted && Array.isArray(r)) growing = r.slice(0, 6) })),
      settle(request<{ contexts?: GapItem[]; uncited?: UncitedItem[] }>('/v1/wiki/gaps', undefined, abort.signal, true).then((r) => {
        if (!abort.signal.aborted) gaps = { contexts: (r.contexts ?? []).slice(0, 10), uncited: (r.uncited ?? []).slice(0, 5) }
      })),
    ]).then(done)
    return () => {
      abort.abort()
      done()
    }
  })

  // News follows the switcher. The public news port is a separate service; when it is down the section says so.
  let news = $state<NewsItem[] | null>(null),
    newsSource = $state(''),
    newsStaleNote = $state(''),
    newsFailed = $state(false)
  $effect(() => {
    const place = placeScope.slug,
      abort = new AbortController(),
      done = beginRequest()
    news = null
    newsStaleNote = ''
    newsFailed = false
    fetch('/v1/news?limit=8' + (place ? '&place=' + encodeURIComponent(place) : ''), { credentials: 'omit', signal: abort.signal })
      .then((r) => (r.ok ? (r.json() as Promise<NewsFeed>) : Promise.reject(new Error(String(r.status)))))
      .then((d) => {
        news = (d.items ?? []).slice(0, 7)
        newsSource = d.source?.name ?? ''
        newsStaleNote = d.stale && d.fetchedAt ? newsFreshness(d.fetchedAt) : ''
      })
      .catch(() => {
        if (abort.signal.aborted) return
        news = []
        newsFailed = true
      })
      .finally(done)
    return () => abort.abort()
  })
  // News pictures that fail to load fall back to the landscape print instead of a broken-image icon.
  let brokenImages = $state(new Set<string>())
  const imageFailed = (id: string) => { brokenImages = new Set([...brokenImages, id]) }
  const newsDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(intlLocale(), { day: 'numeric', month: 'short' }) : '')
  const newsMeta = (i: NewsItem) => [newsDate(i.publishedAt), i.sourceCount ? m.news_sources({ count: i.sourceCount }) : ''].filter(Boolean).join(' · ')

  const bySlug = $derived(new Map(contexts.map((c) => [c.slug, c])))
  const focus = $derived(placeScope.slug ? (regionsOf(placeScope.slug, contexts, langs)[0] ?? '') : '')
  // The chosen region comes first, as the wide tile.
  const first = <T extends { slug: string }>(list: T[]) => (focus ? [...list.filter((x) => x.slug === focus), ...list.filter((x) => x.slug !== focus)] : list)
  const regionLayers = $derived(first(buildRegionLayers(contexts, langs)))

  const topics = $derived(topicTiles(contexts))

  const ROOMS_SHOWN = 6
  // A community without a picture gets its initials on a tone of its own, stable for its id.
  const TONES = ['#1f4e8c', '#3d6a3f', '#9a6b1f', '#5b4b8a', '#1e6a72', '#b7775c']
  const toneOf = (id: string) => TONES[[...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % TONES.length]
  const admission: Record<string, string> = { open: m.admission_open(), approval: m.admission_approval(), invite: m.community_invite_only() }

  // Everything under the chosen region, so the conversation tiles can follow the switcher too.
  const within = $derived.by(() => {
    if (!focus) return null
    const region = bySlug.get(focus)
    if (!region) return null
    const ids = new Set([region.id])
    for (const c of contexts) if (c.parents?.includes(region.id)) ids.add(c.id)
    for (const l of langs) if (l[3] === focus) { const c = bySlug.get(l[0]); if (c) ids.add(c.id) }
    return ids
  })
  // Arriving with a section in the address (an old /contexts or /topics link, or the menu), scroll there once
  // the places have loaded, since the page grows as its sections fill in.
  let arrived = false
  $effect(() => {
    if (arrived || !regionLayers.length || !location.hash) return
    arrived = true
    requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView())
  })
  const anchors = [
    ['kabar', m.explore_tab_news()],
    ['dibicarakan', m.explore_tab_talked()],
    ['komunitas', m.shell_nav_communities()],
    ['ensiklopedia', 'Ensiklopedia'],
  ]
  // The section bar scrolls inside the page: no navigation, no reload. The address keeps the section in its
  // hash through replaceState, so a shared link still lands in the right place and Back leaves Jelajah in one step.
  let current = $state('')
  function jump(e: MouseEvent, id: string) {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const el = document.getElementById(id)
    if (!el) return
    e.preventDefault()
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
    history.replaceState(history.state, '', location.pathname + location.search + '#' + id)
    current = id
    ;(e.currentTarget as HTMLElement).scrollIntoView({ inline: 'center', block: 'nearest', behavior: calm ? 'auto' : 'smooth' })
  }
  onMount(() => {
    // The last section whose top has passed under the bars is the current one.
    let frame = 0
    const spy = () => {
      frame = 0
      let now = ''
      for (const [id] of anchors) if ((document.getElementById(id)?.getBoundingClientRect().top ?? 1e9) <= 150) now = id
      current = now
    }
    const onScroll = () => { frame ||= requestAnimationFrame(spy) }
    addEventListener('scroll', onScroll, { passive: true })
    spy()
    return () => {
      removeEventListener('scroll', onScroll)
      cancelAnimationFrame(frame)
    }
  })
</script>

<div class="jelajah">
  <nav class="jelajah-tabs" aria-label={m.explore_tabs()} use:tabScroll>
    {#each anchors as [id, label]}<a href={'#' + id} aria-current={current === id ? 'location' : undefined} onclick={(e) => jump(e, id)}><span>{label}</span></a>{/each}
  </nav>

  {#if failed}<p class="jelajah-note pad" role="alert">{m.explore_failed()}</p>{/if}

  <section id="kabar" class="jelajah-section" aria-labelledby="kabar-title">
    <div class="jelajah-head">
      <h2 id="kabar-title">{placeScope.slug ? m.explore_news_title_in({ place: placeScope.title }) : m.explore_news_title()}</h2>
      <a href="/news">{m.explore_all_news()}</a>
    </div>
    {#if newsStaleNote}<p class="jelajah-foot">{newsStaleNote}</p>{/if}
    {#if news === null}<div class="news-skeleton" aria-hidden="true"><span></span><span></span><span></span></div><p class="sr-only" role="status">{m.explore_loading_news()}</p>
    {:else if news.length}
      {@const [lead, ...rest] = news}
      <div class="news-top" class:solo={rest.length < 2}>
        <ExploreTile tone="news" href={'/news/' + lead.id} title={lead.title} text={lead.summary ?? ''} meta={newsMeta(lead)}>
          {#snippet art()}
            {#if lead.image && !brokenImages.has(lead.id)}<img src={lead.image} alt="" fetchpriority="high" decoding="async" onerror={() => imageFailed(lead.id)} />
            {:else}<NewsOutletTile outlet={primaryNewsOutlet(lead)} />{/if}
          {/snippet}
        </ExploreTile>
        {#if rest.length >= 2}<div class="news-side">
            {#each rest.slice(0, 2) as item (item.id)}<ExploreTile tone="news" href={'/news/' + item.id} title={item.title} meta={newsMeta(item)}>
                {#snippet art()}
                  {#if item.image && !brokenImages.has(item.id)}<img src={item.image} alt="" loading="lazy" decoding="async" onerror={() => imageFailed(item.id)} />
                  {:else}<NewsOutletTile outlet={primaryNewsOutlet(item)} />{/if}
                {/snippet}
              </ExploreTile>{/each}
          </div>{/if}
      </div>
      {#if rest.length > 2}<ul class="open-list">
          {#each rest.slice(2) as item (item.id)}<ExploreRow title={item.title} meta={newsMeta(item)} href={'/news/' + item.id} image={item.image}>
              {#snippet art()}<NewsOutletTile outlet={primaryNewsOutlet(item)} compact />{/snippet}
            </ExploreRow>{/each}
        </ul>{/if}
      {#if newsSource}<p class="jelajah-foot">{m.explore_news_foot()}</p>{/if}
    {:else}<p class="jelajah-note">{newsFailed ? m.explore_news_failed() : m.explore_news_none()} <a href="/news">{m.explore_open_news()}</a></p>{/if}
  </section>

  <section id="dibicarakan" class="jelajah-section" aria-labelledby="dibicarakan-title">
    <div class="jelajah-head"><h2 id="dibicarakan-title">{focus ? m.explore_talked_title_in({ place: placeScope.title }) : m.explore_talked_title()}</h2></div>
    <ExploreTalked recorded={contexts} {within} {communities} initial={talked} loading={!loaded} />
  </section>

  {#if events.length}<section id="acara" class="jelajah-section" aria-labelledby="acara-title">
      <div class="jelajah-head"><h2 id="acara-title">{m.explore_events()}</h2></div>
      <EventList items={events} />
    </section>{/if}

  <section id="komunitas" class="jelajah-section" aria-labelledby="komunitas-title">
    <div class="jelajah-head">
      <h2 id="komunitas-title">{m.explore_communities_title()}</h2>
      <a href="/communities">{m.rail_all_communities()}</a>
    </div>
    {#if communities.length}
      <ul class="people-list">
        {#each communities.slice(0, ROOMS_SHOWN) as c (c.id)}<li>
            <a href={'/communities/' + c.id}>
              <span class="avatar" style={'--tone:' + toneOf(c.id)} aria-hidden="true">{initials(c.title)}</span>
              <span class="who">
                <strong>{c.title}</strong>
                <span class="meta">{m.explore_public_admission({ admission: admission[c.admission] ?? m.admission_open() })}</span>
                {#if c.description}<span class="bio">{c.description}</span>{/if}
              </span>
              <span class="pill small" aria-hidden="true">{m.explore_see()}</span>
            </a>
          </li>{/each}
      </ul>
    {:else if !loaded && !failed}<p class="jelajah-note" role="status">{m.common_loading()}</p>{/if}
    <ul class="pill-set quiet" aria-label={m.explore_more()}>
      <li><a class="pill ghost" href="/groups">{m.page_organisations()}</a></li>
      <li><a class="pill ghost" href="/offers">{m.page_offers()}</a></li>
      <li><a class="pill ghost" href="/work">{m.page_public_work()}</a></li>
    </ul>
  </section>

  {#if growing.length}
    <section id="sedang-tumbuh" class="jelajah-section" aria-labelledby="tumbuh-title">
      <div class="jelajah-head">
        <h2 id="tumbuh-title">{m.explore_growing_title()}</h2>
        <a href="/wiki/notes">{m.eng_see_all()}</a>
      </div>
      <p class="jelajah-lede">{m.explore_growing_note()}</p>
      <ul class="open-list">
        {#each growing as note (note.id)}
          <ExploreRow
            title={note.title}
            text={note.excerpt}
            meta={[note.author?.name, note.citationCount ? m.news_sources({ count: note.citationCount }) : ''].filter(Boolean).join(' · ')}
            href={'/knowledge/' + encodeURIComponent(note.id)}
          />
        {/each}
      </ul>
    </section>
  {/if}

  {#if gaps.contexts.length || gaps.uncited.length}
    <section id="bantu-lengkapi" class="jelajah-section" aria-labelledby="lengkapi-title">
      <div class="jelajah-head">
        <h2 id="lengkapi-title">{m.explore_gaps_title()}</h2>
        <a href="/wiki">{m.eng_see_all()}</a>
      </div>
      <p class="jelajah-lede">{m.explore_gaps_note()}</p>
      {#if gaps.contexts.length}
        <ul class="pill-set" aria-label={m.explore_gaps_title()}>
          {#each gaps.contexts as gap (gap.id)}
            <li><a class="pill ghost" href={'/wiki/' + encodeURIComponent(gap.slug)}>{gap.title}</a></li>
          {/each}
        </ul>
      {/if}
      {#if gaps.uncited.length}
        <ul class="open-list">
          {#each gaps.uncited as page (page.id)}
            <ExploreRow
              title={page.title}
              meta={m.explore_gaps_uncited()}
              href={'/wiki/' + encodeURIComponent(page.id)}
            />
          {/each}
        </ul>
      {/if}
    </section>
  {/if}

  <JelajahEnsiklopedia {regionLayers} {atlas} {topics} {loaded} ready={loaded && news !== null} {failed} />
</div>

<style>
  .jelajah {
    --tone-place: #1f4e8c;
    --tone-news: #1e6a72;
    --gutter: 16px;
    --row-hover: color-mix(in oklab, var(--foreground) 4%, transparent);
    padding-bottom: 8px;
  }
  :global(.dark) .jelajah { --tone-place: color-mix(in oklab, #1f4e8c 52%, white); --tone-news: color-mix(in oklab, #1e6a72 58%, white); }

  /* Tabs, as on the X explore page: equal weight, a bold current label with a short rounded bar under it. */
  .jelajah-tabs { position: sticky; top: 56px; z-index: 5; display: flex; overflow-x: auto; scrollbar-width: none; background: color-mix(in srgb, var(--page-ground, var(--background)) 88%, transparent); backdrop-filter: blur(14px) saturate(1.2); border-bottom: 1px solid var(--border); }
  .jelajah-tabs::-webkit-scrollbar { display: none; }
  .jelajah-tabs a { flex: 1 0 auto; display: flex; justify-content: center; min-height: 52px; padding: 0 14px; color: var(--muted-foreground); font-size: 15px; font-weight: 550; text-decoration: none; transition: background-color 0.2s cubic-bezier(0.16, 1, 0.3, 1), color 0.2s cubic-bezier(0.16, 1, 0.3, 1); }
  .jelajah-tabs a span { position: relative; display: inline-flex; align-items: center; }
  .jelajah-tabs a:hover { background: var(--row-hover); color: var(--foreground); }
  .jelajah-tabs a[aria-current='location'] { color: var(--foreground); font-weight: 700; }
  .jelajah-tabs a[aria-current='location'] span::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 4px; border-radius: 999px; background: var(--brand, var(--foreground)); }
  .jelajah-tabs a:focus-visible { outline: 2px solid var(--ring, var(--foreground)); outline-offset: -2px; }

  /* One rhythm: a hairline between sections, a heavy heading, the section's own component. */
  .jelajah :global(.jelajah-section) { padding: 28px var(--gutter) 24px; border-bottom: 1px solid var(--border); scroll-margin-top: 108px; }
  .jelajah :global(.jelajah-section:last-child) { border-bottom: 0; }
  .jelajah :global(.jelajah-head) { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
  .jelajah :global(.jelajah-head h2) { margin: 0; font-size: 22px; font-weight: 800; line-height: 1.15; letter-spacing: -0.025em; text-wrap: balance; }
  .jelajah :global(.jelajah-head a) { flex: none; display: inline-flex; align-items: center; min-height: 36px; padding: 0 12px; margin-right: -12px; border-radius: 999px; font-size: 14.5px; font-weight: 600; color: var(--brand, var(--foreground)); text-decoration: none; }
  .jelajah :global(.jelajah-head a:hover) { background: var(--row-hover); }
  .jelajah :global(.jelajah-lede) { margin: -6px 0 16px; font-size: 15px; line-height: 1.45; color: var(--muted-foreground); max-width: 60ch; }
  .jelajah :global(.jelajah-note) { margin: 0; font-size: 15px; line-height: 1.5; color: var(--muted-foreground); }
  .jelajah :global(.jelajah-note.pad) { padding: 16px var(--gutter) 0; }
  .jelajah :global(.jelajah-note a), .jelajah :global(.jelajah-foot a) { color: inherit; text-underline-offset: 3px; }
  .jelajah :global(.jelajah-foot) { margin: 16px 0 0; font-size: 13px; line-height: 1.5; color: var(--muted-foreground); max-width: 62ch; }
  :global(.open-list) { list-style: none; margin: 6px 0 0; padding: 0; }

  /* Kabar: a large washed lead, two smaller ones beside it, then rows with thumbnails. */
  .news-top { display: grid; gap: 10px; }
  .news-top > :global(.cover-wash) { --wash-min: 300px; --wash-title-max: 34px; }
  .news-side { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .news-side > :global(.cover-wash) { --wash-min: 190px; --wash-title-max: 17px; }
  .news-side :global(.cover-wash-title) { font-size: 17px !important; -webkit-line-clamp: 3; line-clamp: 3; }
  .news-skeleton { display: grid; gap: 10px; }
  .news-skeleton span { display: block; height: 76px; border-radius: 16px; background: var(--secondary); animation: pulse 1.4s ease-in-out infinite; }
  .news-skeleton span:first-child { height: 300px; }
  @keyframes pulse { 50% { opacity: 0.55; } }

  .jelajah :global(.pill-set) { list-style: none; display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; }
  .jelajah :global(.pill-set.quiet) { margin-top: 16px; }
  .jelajah :global(.pill) { display: inline-flex; align-items: center; min-height: 40px; padding: 0 16px; border: 1px solid transparent; border-radius: 999px; background: var(--secondary); color: var(--foreground); font: inherit; font-size: 15px; font-weight: 600; text-decoration: none; cursor: pointer; transition: background-color 0.2s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.2s cubic-bezier(0.16, 1, 0.3, 1); }
  .jelajah :global(.pill:hover) { background: color-mix(in oklab, var(--foreground) 10%, var(--secondary)); }
  .jelajah :global(.pill.ghost) { background: transparent; border-color: var(--border); }
  .jelajah :global(.pill.ghost:hover) { background: var(--row-hover); border-color: color-mix(in oklab, var(--foreground) 22%, var(--border)); }
  .jelajah :global(.pill.small) { min-height: 34px; padding: 0 16px; font-size: 14px; font-weight: 650; background: transparent; border-color: color-mix(in oklab, var(--foreground) 18%, var(--border)); }
  .jelajah :global(.pill.more) { margin-top: 14px; }

  /* Komunitas dan lembaga: rows like follow suggestions, an avatar, name and a Lihat pill. */
  .people-list { list-style: none; margin: 0; padding: 0; }
  .people-list a { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto; align-items: start; gap: 12px; margin: 0 calc(var(--gutter) * -1); padding: 12px var(--gutter); color: inherit; text-decoration: none; transition: background-color 0.2s cubic-bezier(0.16, 1, 0.3, 1); }
  .people-list a:hover { background: var(--row-hover); }
  .people-list a:hover :global(.pill.small) { background: var(--foreground); color: var(--background); border-color: var(--foreground); }
  .avatar { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; background: color-mix(in oklab, var(--tone) 18%, var(--background)); color: color-mix(in oklab, var(--tone) 80%, var(--foreground)); font-size: 15px; font-weight: 750; letter-spacing: -0.02em; }
  :global(.dark) .avatar { background: color-mix(in oklab, var(--tone) 32%, var(--background)); color: color-mix(in oklab, var(--tone) 30%, white); }
  .who { display: grid; gap: 1px; min-width: 0; }
  .who strong { font-size: 16px; font-weight: 700; line-height: 1.3; letter-spacing: -0.01em; }
  .who .meta { font-size: 14px; color: var(--muted-foreground); }
  .who .bio { margin-top: 4px; font-size: 15px; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .people-list :global(.pill.small) { align-self: center; }



  .jelajah a:focus-visible, .jelajah :global(button:focus-visible) { outline: 2px solid var(--ring, var(--foreground)); outline-offset: 2px; }

  /* On phones the four tabs do not always fit (English labels run longer), so they scroll sideways like the other
     tab rows: tabs keep their own width, the trailing edge fades, and the end padding clears the last tab of the fade
     once scrolled to the end. */
  @media (max-width: 767px) {
    .jelajah-tabs { padding-inline-end: 32px; -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 32px), transparent); mask-image: linear-gradient(to right, #000 calc(100% - 32px), transparent); }
    .jelajah-tabs a { flex: 0 0 auto; padding: 0 12px; }
  }
  @media (max-width: 439px) {
    .jelajah-tabs a { padding: 0 10px; font-size: 14.5px; }
  }
  @media (min-width: 640px) {
    .jelajah { --gutter: 20px; }
    .news-top:not(.solo) { grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr); }
    .news-top > :global(.cover-wash) { --wash-min: 380px; --wash-title-max: 38px; }
    .news-side { grid-template-columns: minmax(0, 1fr); }
  }
  @media (min-width: 768px) {
    .jelajah-tabs { top: 72px; }
    .jelajah :global(.jelajah-section) { scroll-margin-top: 128px; padding-top: 32px; }
    .jelajah :global(.jelajah-head h2) { font-size: 26px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .jelajah-tabs a, .jelajah :global(.pill), .people-list a { transition: none; }
    .news-skeleton span { animation: none; }
  }
</style>
