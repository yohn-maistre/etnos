<script lang="ts">
  // Reusable Silsilah tab for any suku EntryPage (/wiki/suku-*?tab=silsilah).
  // Matches dynamically against /v1/silsilah via wiki slug (never hardcoding a single tribe).
  import { ArrowUpRight, BookOpen, GitFork, Info, Printer, Search } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { request } from '../../lib/api'
  import { m } from '../../paraglide/messages.js'
  import type { SilsilahIndex, SilsilahPageData } from './silsilah.ts'

  let cachedIndex: SilsilahIndex | null = null
  let indexPromise: Promise<SilsilahIndex> | null = null

  function loadSilsilahIndex(): Promise<SilsilahIndex> {
    if (cachedIndex) return Promise.resolve(cachedIndex)
    indexPromise ??= request<SilsilahIndex>('/v1/silsilah', undefined, undefined, true).then(
      (res) => {
        cachedIndex = res
        return res
      },
      (err) => {
        indexPromise = null
        throw err
      },
    )
    return indexPromise
  }

  let { slug, title }: { slug: string; title: string } = $props()

  let phase = $state<'loading' | 'ready' | 'empty' | 'failed'>('loading')
  let sukuMeta = $state<SilsilahIndex['suku'][number] | null>(null)
  let detail = $state<SilsilahPageData | null>(null)
  let query = $state('')
  let reload = $state(0)

  $effect(() => {
    const targetSlug = slug
    void reload
    let live = true
    phase = 'loading'
    sukuMeta = null
    detail = null
    query = ''
    void loadSilsilahIndex()
      .then(async (idx) => {
        if (!live) return
        const match = idx.suku.find(
          (s) => s.wiki === targetSlug || 'suku-' + s.slug === targetSlug || s.slug === targetSlug,
        )
        if (!match) {
          phase = 'empty'
          return
        }
        sukuMeta = match
        const page = await request<SilsilahPageData>(
          '/v1/silsilah/hal/' + encodeURIComponent(match.slug),
          undefined,
          undefined,
          true,
        )
        if (!live) return
        detail = page
        phase = 'ready'
      })
      .catch(() => {
        if (live) phase = 'failed'
      })
    return () => {
      live = false
    }
  })

  const margaList = $derived.by(() => {
    if (!detail) return []
    const seen = new Map<string, { slug: string; name: string; groups: string[] }>()
    for (const g of detail.groups) {
      for (const item of g.list) {
        const cur = seen.get(item.slug) ?? { slug: item.slug, name: item.name, groups: [] }
        if (!cur.groups.includes(g.name)) cur.groups.push(g.name)
        seen.set(item.slug, cur)
      }
    }
    const q = query.trim().toLowerCase()
    return [...seen.values()]
      .filter((x) => !q || x.name.toLowerCase().includes(q) || x.groups.some((g) => g.toLowerCase().includes(q)))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'))
  })
</script>

<div class="ss">
  {#if phase === 'loading'}
    <p class="ss-note" role="status">{m.common_loading()}</p>
  {:else if phase === 'failed'}
    <p class="ss-note">
      {m.silsilah_failed()}
      <button type="button" class="ss-inline" onclick={() => reload++}>{m.common_retry()}</button>
    </p>
  {:else if phase === 'empty' || !detail || !sukuMeta}
    <div class="ss-empty">
      <h2>{m.silsilah_suku_empty_title({ title })}</h2>
      <p>{m.silsilah_suku_empty_body()}</p>
      <div class="ss-actions">
        <Button variant="outline" size="sm" href="/silsilah">
          <BookOpen size={14} aria-hidden="true" />{m.silsilah_suku_see_ref()}
        </Button>
      </div>
    </div>
  {:else}
    <div class="ss-head">
      <div class="ss-stats">
        <span>{m.silsilah_marga_count({ count: sukuMeta.marga })}</span>
        <span>{m.silsilah_source_count({ count: sukuMeta.sources })}</span>
      </div>
      {#if sukuMeta.about}<p class="ss-about">{sukuMeta.about}</p>{/if}
      <div class="ss-actions">
        <Button size="sm" href={'/silsilah/' + encodeURIComponent(sukuMeta.slug)}>
          <BookOpen size={14} aria-hidden="true" />{m.silsilah_suku_tab_open()}
        </Button>
        <Button variant="outline" size="sm" href="/silsilah/jalur">
          <GitFork size={14} aria-hidden="true" />{m.silsilah_path_heading()}
        </Button>
        <Button variant="outline" size="sm" href={'/cetak/suku/' + encodeURIComponent(sukuMeta.slug)}>
          <Printer size={14} aria-hidden="true" />{m.silsilah_print_suku()}
        </Button>
      </div>
    </div>

    {#if detail.groups.length}
      <section class="ss-sec">
        <h3>{m.silsilah_groups_heading()}</h3>
        <ul class="ss-groups">
          {#each detail.groups as g (g.slug)}
            <li>
              <a href={'/silsilah/' + encodeURIComponent(g.slug)}>
                <strong>{g.name}</strong>
                <span>{m.silsilah_marga_count({ count: g.members })}</span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    <section class="ss-sec">
      <h3>{m.silsilah_index_heading()}</h3>
      <label class="ss-search">
        <Search size={15} aria-hidden="true" />
        <input
          type="search"
          bind:value={query}
          placeholder={m.silsilah_search_ph()}
          aria-label={m.silsilah_search_ph()}
          autocomplete="off"
        />
      </label>
      {#if margaList.length}
        <ul class="ss-marga-grid">
          {#each margaList as item (item.slug)}
            <li>
              <a href={'/silsilah/' + encodeURIComponent(item.slug)}>
                <span>
                  <strong>{item.name}</strong>
                  {#if item.groups.length}<small>{item.groups.join(' · ')}</small>{/if}
                </span>
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="ss-note">{m.silsilah_no_match()}</p>
      {/if}
    </section>

    <p class="ss-oap">
      <Info size={15} aria-hidden="true" />
      <span>{m.silsilah_oap_note()}</span>
    </p>
  {/if}
</div>

<style>
  .ss { display: grid; gap: 20px; padding: 20px var(--gutter, 24px) 16px; }
  .ss-head { display: grid; gap: 10px; }
  .ss-stats { display: flex; flex-wrap: wrap; gap: 6px; }
  .ss-stats span { padding: 3px 10px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--foreground) 6%, transparent); font-size: 12.5px; font-weight: 600; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
  .ss-about { margin: 0; font-size: 14.5px; line-height: 1.55; color: color-mix(in oklab, var(--foreground) 85%, transparent); max-width: 66ch; }
  .ss-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .ss-sec { display: grid; gap: 10px; padding-top: 16px; border-top: 1px solid var(--border); }
  .ss-sec h3 { margin: 0; font-size: 16.5px; font-weight: 750; letter-spacing: -0.012em; }
  .ss-groups { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; list-style: none; }
  .ss-groups a { display: inline-flex; align-items: center; gap: 7px; min-height: 36px; padding: 0 13px; border: 1px solid var(--border); border-radius: var(--r-pill); color: var(--foreground); font-size: 13.5px; text-decoration: none; }
  .ss-groups a:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .ss-groups span { font-size: 12.5px; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
  .ss-search { display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 12px; border: 1px solid var(--border); border-radius: var(--r-field); background: var(--background); color: var(--muted-foreground); }
  .ss-search:focus-within { outline: 2px solid var(--ring, var(--brand)); outline-offset: 1px; }
  .ss-search input { flex: 1; min-width: 0; border: 0; background: transparent; color: var(--foreground); font: inherit; font-size: 14.5px; outline: none; }
  .ss-marga-grid { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
  @media (min-width: 560px) { .ss-marga-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .ss-marga-grid a { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 52px; padding: 8px 12px; border: 1px solid var(--border); border-radius: var(--r-field); color: var(--foreground); text-decoration: none; }
  .ss-marga-grid a:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .ss-marga-grid a > span { display: grid; gap: 1px; min-width: 0; }
  .ss-marga-grid strong { font-size: 14.5px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ss-marga-grid small { font-size: 12px; color: var(--muted-foreground); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ss-empty { display: grid; justify-items: start; gap: 10px; padding: 8px 0; }
  .ss-empty h2 { margin: 0; font-size: 18px; font-weight: 750; letter-spacing: -0.012em; }
  .ss-empty p { margin: 0; max-width: 60ch; font-size: 14.5px; line-height: 1.55; color: var(--muted-foreground); }
  .ss-note { margin: 0; font-size: 14.5px; color: var(--muted-foreground); }
  .ss-inline { all: unset; margin-left: 6px; color: var(--foreground); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
  .ss-oap { display: flex; align-items: flex-start; gap: 8px; margin: 0; padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--r-card); background: color-mix(in oklab, var(--foreground) 2.5%, transparent); font-size: 13px; line-height: 1.45; color: var(--muted-foreground); }
  .ss-oap :global(svg) { flex: none; margin-top: 2px; }
</style>
