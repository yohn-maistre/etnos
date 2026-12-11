<script lang="ts">
  // Controls what Beranda and place-scoped views show: feed options (Terbaru, Komunitasku, Mengikuti) and place scope.
  // Regions come first on a compact landscape map and in a clean list; any regency, city or kampung by search.
  import { ChevronDown, Check, MapPin, Search } from '@lucide/svelte'
  import * as Dialog from '$lib/components/ui/dialog/index.js'
  import { request } from '../../lib/api'
  import { loadContexts } from '../explore/explore-data'
  import { m } from '../../paraglide/messages.js'
  import { placeScope, setPlaceScope } from './place-scope.svelte'
  import { scopeRegions } from './scope-region.svelte'
  import { homeFilter, setHomeFilter, type HomeKind, type HomeSort } from '../posts/home-filter.svelte'
  type Feed = 'new' | 'mine' | 'following'
  type Mode = 'feed' | 'place' | 'both'
  let {
    mode = 'both',
    onChange,
    feed,
    onFeedChange,
  }: { mode?: Mode; onChange?: () => void; feed?: Feed; onFeedChange?: (mode: Feed) => void } = $props()
  const scoped = scopeRegions()
  const showFeed = $derived(mode !== 'place' && !!feed)
  const showPlace = $derived(mode !== 'feed')
  const hasSubRegion = $derived(!!placeScope.slug)
  type Ctx = { id: string; slug: string; title: string; kind: string; facet?: string; parents?: string[]; active?: number }
  const feeds: [Feed, string][] = [
    ['new', m.scope_feed_new()],
    ['mine', m.scope_feed_mine()],
    ['following', m.scope_feed_following()],
  ]
  const kinds: [HomeKind, string][] = [
    ['all', m.scope_kind_all()],
    ['aksara', 'Aksara'],
    ['kerja', m.scope_kind_work()],
  ]
  const sorts: [HomeSort, string][] = [
    ['new', m.scope_feed_new()],
    ['discussed', m.scope_sort_discussed()],
  ]
  let programs = $state<{ id: string; label: string }[]>([])
  $effect(() => {
    if (!open || !showFeed || programs.length) return
    request<{ programs?: { id: string; label: string }[] }>('/v1/aksara/jadwal')
      .then((r) => (programs = r.programs ?? []))
      .catch(() => {})
  })
  function pick(patch: Parameters<typeof setHomeFilter>[0]) {
    setHomeFilter(patch)
    onChange?.()
  }
  const filterLabel = $derived(
    homeFilter.kind === 'aksara'
      ? (programs.find((p) => p.id === homeFilter.program)?.label ?? 'Aksara')
      : homeFilter.kind === 'kerja'
        ? m.scope_kind_work()
        : '',
  )
  let open = $state(false),
    query = $state(''),
    all = $state<Ctx[]>([]),
    loaded = $state(false)
  $effect(() => {
    if (!open || !showPlace || loaded) return
    loadContexts()
      .then((rows) => {
        all = rows
        loaded = true
      })
      .catch(() => {
        loaded = true
      })
  })
  const name = (title: string) => title.replace(/^Meepago$/, 'Mee Pago')
  const regions = $derived(
    all
      .filter((c) => c.kind === 'region' && c.facet !== 'province' && !c.parents?.length)
      .map((c) => ({ ...c, title: name(c.title) })),
  )
  const matches = $derived.by(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return all.filter((c) => (c.kind === 'place' || c.kind === 'region') && c.title.toLowerCase().includes(q)).slice(0, 30)
  })
  const feedLabel = $derived((feeds.find(([item]) => item === feed)?.[1] ?? m.scope_feed_new()) + (filterLabel ? ' · ' + filterLabel : ''))
  const placeAria = $derived(m.scope_place_aria({ place: name(placeScope.title) }))
  function choose(c: { slug: string; title: string }) {
    setPlaceScope({ slug: c.slug, title: name(c.title) })
    open = false
    query = ''
    onChange?.()
  }
  function pickFeed(next: Feed) {
    if (next !== feed) onFeedChange?.(next)
  }
</script>

{#if mode === 'place'}
  <button
    type="button"
    class="place-pin-trigger"
    class:scoped={hasSubRegion}
    onclick={() => (open = true)}
    title={placeAria}
    aria-label={placeAria}
    aria-haspopup="dialog"
    aria-expanded={open}
  >
    <MapPin size={18} strokeWidth={1.85} aria-hidden="true" />
    {#if hasSubRegion}<span class="place-pin-dot" aria-hidden="true"></span>{/if}
  </button>
{:else if mode === 'feed'}
  <button
    type="button"
    class="surface-switch view-switch feed-only"
    onclick={() => (open = true)}
    aria-label={m.scope_change_view({ label: feedLabel })}
    aria-haspopup="dialog"
    aria-expanded={open}
  >
    <span class="vs-text"><strong>{feedLabel}</strong></span><ChevronDown size={14} aria-hidden="true" />
  </button>
{:else}
  <button
    type="button"
    class="surface-switch view-switch"
    onclick={() => (open = true)}
    aria-label={m.scope_change_view({ label: (feed ? feedLabel + ', ' : '') + name(placeScope.title) })}
    aria-haspopup="dialog"
    aria-expanded={open}
  >
    <span class="vs-text">{#if feed}<small>{feedLabel}<span aria-hidden="true"> · </span></small>{/if}<strong>{name(placeScope.title)}</strong></span><ChevronDown size={14} aria-hidden="true" />
  </button>
{/if}

<Dialog.Root bind:open>
  <Dialog.Content class="place-scope-dialog">
    <Dialog.Header>
      <Dialog.Title>{showFeed ? m.scope_title_home() : m.scope_title_place()}</Dialog.Title>
    </Dialog.Header>
    {#if showFeed}<div class="view-options" class:solo={!showPlace}>
        <div class="view-feed" role="radiogroup" aria-labelledby="view-feed-label">
          <span id="view-feed-label" class="view-label">{m.scope_feed_label()}</span>
          <div class="view-choices">
            {#each feeds as [item, label] (item)}<button type="button" role="radio" aria-checked={feed === item} onclick={() => pickFeed(item)}>{label}</button>{/each}
          </div>
        </div>
      <div class="view-filter">
        <div role="radiogroup" aria-labelledby="view-kind-label">
          <span id="view-kind-label" class="view-label">{m.scope_kind_label()}</span>
          <div class="view-choices">
            {#each kinds as [kind, label] (kind)}<button type="button" role="radio" aria-checked={homeFilter.kind === kind} onclick={() => pick({ kind })}>{label}</button>{/each}
          </div>
        </div>
        {#if homeFilter.kind === 'aksara' && programs.length}<div role="radiogroup" aria-labelledby="view-program-label">
            <span id="view-program-label" class="view-label">{m.scope_program_label()}</span>
            <div class="view-choices">
              <button type="button" role="radio" aria-checked={!homeFilter.program} onclick={() => pick({ program: '' })}>{m.scope_kind_all()}</button>
              {#each programs as p (p.id)}<button type="button" role="radio" aria-checked={homeFilter.program === p.id} onclick={() => pick({ program: p.id })}>{p.label}</button>{/each}
            </div>
          </div>{/if}
        <div role="radiogroup" aria-labelledby="view-sort-label">
          <span id="view-sort-label" class="view-label">{m.scope_sort_label()}</span>
          <div class="view-choices">
            {#each sorts as [sort, label] (sort)}<button type="button" role="radio" aria-checked={homeFilter.sort === sort} onclick={() => pick({ sort })}>{label}</button>{/each}
          </div>
        </div>
      </div>
    </div>{/if}
    {#if showPlace}<div class="place-pick">
      {#if showFeed}<span class="view-label">{m.scope_place_label()}</span>{/if}
      <label class="place-scope-search"><Search size={16} aria-hidden="true" /><input bind:value={query} placeholder={m.scope_search_placeholder()} aria-label={m.scope_search_label()} /></label>
      <div class="place-body">
        {#if !query.trim() && regions.length}<div class="place-map">{#await import('./AtlasMap.svelte') then atlas}<atlas.default {regions} selected={placeScope.slug} within={scoped.list} labels={false} onpick={choose} />{/await}</div>{/if}
        <ul class="place-scope-list" class:region-grid={!query.trim()}>
          {#if !query.trim()}
            <li><button type="button" onclick={() => choose({ slug: '', title: 'Tanah Papua' })} aria-pressed={!placeScope.slug}><span>Tanah Papua</span>{#if !placeScope.slug}<Check size={15} />{/if}</button></li>
            {#each regions as r (r.id)}<li><button type="button" onclick={() => choose(r)} aria-pressed={placeScope.slug === r.slug}><span>{r.title}</span>{#if placeScope.slug === r.slug}<Check size={15} />{/if}</button></li>{/each}
            {#if !loaded}<li class="place-scope-note">{m.scope_loading()}</li>{/if}
          {:else}
            {#each matches as c (c.id)}<li><button type="button" onclick={() => choose(c)} aria-pressed={placeScope.slug === c.slug}><span>{c.title}</span>{#if placeScope.slug === c.slug}<Check size={15} />{/if}</button></li>{/each}
            {#if loaded && !matches.length}<li class="place-scope-note">{m.scope_not_found()}</li>{/if}
          {/if}
        </ul>
      </div>
    </div>{/if}
  </Dialog.Content>
</Dialog.Root>

<style>
  .place-pin-trigger {
    all: unset;
    box-sizing: border-box;
    position: relative;
    display: inline-grid;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: var(--r-pill);
    color: var(--muted-foreground);
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }
  .place-pin-trigger.scoped {
    color: var(--foreground);
  }
  .place-pin-trigger:hover,
  .place-pin-trigger[aria-expanded='true'] {
    background: color-mix(in oklab, var(--foreground) 6%, transparent);
    color: var(--foreground);
  }
  .place-pin-trigger:focus-visible {
    outline: 2px solid var(--ring, var(--brand));
    outline-offset: 2px;
  }
  .place-pin-dot {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 7px;
    height: 7px;
    border-radius: var(--r-pill);
    background: var(--brand);
    box-shadow: 0 0 0 2px var(--sidebar, var(--page-ground));
  }
  .view-switch { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 6px; min-height: 44px; max-width: 100%; font-weight: 600; cursor: pointer; }
  .vs-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .vs-text small { font: inherit; }
  .vs-text small span { margin-inline: 0.35em; color: var(--muted-foreground); }
  .vs-text strong { font-weight: inherit; }
  @media (max-width: 767px) {
    .place-pin-trigger {
      width: 40px;
      height: 40px;
    }
    .place-pin-dot {
      top: 8px;
      right: 8px;
      box-shadow: 0 0 0 2px var(--reading-surface, var(--background));
    }
    .vs-text { display: grid; line-height: 1.15; text-align: left; }
    .vs-text small { font-size: 12px; font-weight: 500; color: var(--muted-foreground); }
    .vs-text small span { display: none; }
    .vs-text strong { font-size: 15px; overflow: hidden; text-overflow: ellipsis; }
    .feed-only .vs-text { display: block; line-height: 1.2; }
  }
  .view-switch :global(svg) { flex: none; color: var(--muted-foreground); }
  /* The home feed picker reads as a control, not a heading: a quiet pill with room around it (owner, 11 December). */
  .view-switch.feed-only { min-height: 36px; padding: 0 12px 0 14px; border: 1px solid var(--border); border-radius: 999px; background: var(--card); font-size: 14px; font-weight: 600; box-shadow: 0 1px 0 rgb(0 0 0 / 0.03); }
  .view-switch.feed-only:hover { background: var(--muted); }
  .view-switch.feed-only:focus-visible { border-radius: 999px; }
  @media (max-width: 767px) { .view-switch.feed-only { margin-left: 10px; min-height: 34px; } .feed-only .vs-text strong { font-size: 14px; } }
  .view-switch:focus-visible { outline: 2px solid var(--foreground); outline-offset: 2px; border-radius: 6px; }
  :global(.place-scope-dialog) { max-width: 460px; max-height: 92dvh; overflow: auto; gap: 14px; }
  .view-label { display: block; margin-bottom: 7px; font-size: 12px; font-weight: 600; color: var(--muted-foreground); }
  .view-options { display: grid; gap: 14px; padding-bottom: 14px; border-bottom: 1px solid var(--commons-hairline, var(--border)); }
  .view-options.solo { padding-bottom: 0; border-bottom: 0; }
  .view-feed { min-width: 0; }
  .view-filter { display: grid; gap: 12px; }
  .view-choices { display: flex; flex-wrap: wrap; gap: 6px; }
  .view-choices button {
    all: unset;
    box-sizing: border-box;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 36px;
    padding: 0 14px;
    border: 1px solid var(--border);
    border-radius: var(--r-pill);
    background: transparent;
    font-size: 13.5px;
    font-weight: 550;
    color: var(--foreground);
    cursor: pointer;
    transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
  }
  .view-choices button[aria-checked='true'] {
    border-color: var(--foreground);
    background: var(--foreground);
    color: var(--background);
    font-weight: 650;
  }
  .view-choices button:not([aria-checked='true']):hover {
    background: color-mix(in oklab, var(--foreground) 4%, transparent);
  }
  .view-choices button:focus-visible { outline: 2px solid var(--ring, var(--foreground)); outline-offset: 2px; }
  .place-pick { display: grid; gap: 0; min-height: 0; }
  .place-scope-search { display: flex; align-items: center; gap: 8px; border: 1px solid var(--border); border-radius: var(--r-field); padding: 0 12px; min-height: 40px; color: var(--muted-foreground); }
  .place-scope-search input { flex: 1; min-width: 0; border: 0; outline: none; background: transparent; color: var(--foreground); font: inherit; font-size: 14px; }
  .place-body { display: grid; gap: 10px; margin-top: 10px; }
  .place-map {
    width: 100%;
    max-height: 156px;
    padding: 8px 12px;
    border: 1px solid var(--commons-hairline, var(--border));
    border-radius: var(--r-card);
    background: color-mix(in oklab, var(--foreground) 3%, transparent);
    overflow: hidden;
    display: grid;
    place-items: center;
  }
  .place-map :global(svg) { width: 100%; max-height: 138px; }
  .place-scope-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; max-height: 220px; overflow-y: auto; }
  @media (min-width: 440px) {
    .place-scope-list.region-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; }
  }
  .place-scope-list button { all: unset; box-sizing: border-box; width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 8px; min-height: 38px; padding: 0 10px; border-radius: var(--r-field); font-size: 14px; cursor: pointer; }
  .place-scope-list button span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .place-scope-list button:hover, .place-scope-list button[aria-pressed='true'] { background: var(--muted); }
  .place-scope-list button[aria-pressed='true'] { font-weight: 600; }
  .place-scope-list button:focus-visible { outline: 2px solid var(--ring, var(--foreground)); outline-offset: -2px; }
  .place-scope-note { padding: 10px 8px; font-size: 14px; color: var(--muted-foreground); }
  @media (prefers-reduced-motion: reduce) {
    .place-pin-trigger,
    .view-choices button { transition: none; }
  }
</style>
