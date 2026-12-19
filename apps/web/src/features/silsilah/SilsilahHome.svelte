<script lang="ts">
  // /silsilah: public clan-history index with recorded peoples, quick path picker, and searchable clan/group directory.
  import { ArrowLeftRight, ArrowUpRight, BookOpen, Download, GitFork, Info, Printer, Search } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { m } from '../../paraglide/messages.js'
  import { request } from '../../lib/api'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import JelajahCrumbs from '../knowledge/JelajahCrumbs.svelte'
  import LensHeader from '../knowledge/LensHeader.svelte'
  import '../../styles/observatorium.css'
  import { kindLabel, type MessageLookup, type SilsilahIndex } from './silsilah.ts'

  let { navigate }: { navigate: (href: string) => void } = $props()

  const msgs = m as unknown as MessageLookup
  let data = $state<SilsilahIndex | null>(null)
  let failed = $state('')
  let query = $state('')
  let filter = $state<'all' | 'marga' | 'kelompok'>('all')
  let sukuFilter = $state<string>('all')
  let fromSlug = $state('nawipa')
  let toSlug = $state('pigai')

  $effect(() => {
    document.title = m.silsilah_title() + ' · etnos'
    data = null
    failed = ''
    request<SilsilahIndex>('/v1/silsilah', undefined, undefined, true)
      .then((res) => {
        data = res
        if (res.marga.length >= 2) {
          if (!res.marga.some((x) => x.slug === fromSlug)) fromSlug = res.marga[0]!.slug
          if (!res.marga.some((x) => x.slug === toSlug)) toSlug = res.marga[1]!.slug
        }
      })
      .catch(() => {
        failed = m.silsilah_failed()
      })
  })

  const sukuNames = $derived(new Map((data?.suku ?? []).map((s) => [s.slug, s.name])))
  const scopedCounts = $derived.by(() => {
    if (!data) return { marga: 0, kelompok: 0 }
    const match = (suku?: string) => sukuFilter === 'all' || suku === sukuFilter
    return {
      marga: data.marga.filter((x) => match(x.suku)).length,
      kelompok: data.kelompok.filter((k) => match(k.suku)).length,
    }
  })

  const directory = $derived.by(() => {
    if (!data) return []
    const items = [
      ...data.kelompok.map((k) => ({
        slug: k.slug,
        name: k.name,
        kind: k.kind,
        suku: k.suku,
        sukuName: k.suku ? (sukuNames.get(k.suku) ?? '') : '',
        claims: 0,
        disputed: false,
      })),
      ...data.marga.map((x) => ({
        slug: x.slug,
        name: x.name,
        kind: x.kind,
        suku: x.suku,
        sukuName: x.suku ? (sukuNames.get(x.suku) ?? '') : '',
        claims: x.claims,
        disputed: x.groups.length > 1,
      })),
    ]
    const q = query.trim().toLowerCase()
    return items
      .filter((item) => (sukuFilter === 'all' ? true : item.suku === sukuFilter))
      .filter((item) => (filter === 'all' ? true : item.kind === filter))
      .filter((item) =>
        !q
          ? true
          : item.name.toLowerCase().includes(q) ||
            item.slug.includes(q) ||
            item.sukuName.toLowerCase().includes(q),
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'id'))
  })

  function swap() {
    const tmp = fromSlug
    fromSlug = toSlug
    toSlug = tmp
  }

  function trace(e: SubmitEvent) {
    e.preventDefault()
    if (!fromSlug || !toSlug || fromSlug === toSlug) return
    const q = new URLSearchParams({ dari: fromSlug, ke: toSlug })
    navigate('/silsilah/jalur?' + q.toString())
  }
</script>

<div class="sl">
  <header class="sl-head">
    <JelajahCrumbs trail={[{ title: m.silsilah_title() }]} />
    <LensHeader active="silsilah" />
    <h1>{m.silsilah_title()}</h1>
    <p class="sl-lede">{m.silsilah_lede()}</p>
    <p class="sl-oap">
      <Info size={16} aria-hidden="true" />
      <span>{m.silsilah_oap_note()}</span>
    </p>
  </header>

  {#if failed}
    <p class="sl-err" role="alert">{failed}</p>
  {:else if !data}
    <ContentSkeleton />
  {:else}
    <section class="sl-sec" aria-labelledby="sl-suku-h">
      <h2 id="sl-suku-h">{m.silsilah_suku_heading()}</h2>
      <div class="sl-suku-grid">
        {#each data.suku as s (s.slug)}
          <article class="sl-suku-card">
            <div class="sl-suku-top">
              <div>
                <h3><a href={'/silsilah/' + encodeURIComponent(s.slug)}>{s.name}</a></h3>
                <div class="sl-stats">
                  <span>{m.silsilah_marga_count({ count: s.marga })}</span>
                  <span>{m.silsilah_source_count({ count: s.sources })}</span>
                  <span>{m.silsilah_claim_count({ count: data.claims })}</span>
                </div>
              </div>
              <Button href={'/silsilah/' + encodeURIComponent(s.slug)} size="sm">
                <BookOpen size={15} aria-hidden="true" />{m.silsilah_open_suku()}
              </Button>
            </div>
            {#if s.about}<p class="sl-about">{s.about}</p>{/if}
            <div class="sl-suku-links">
              <Button variant="outline" size="sm" href={'/cetak/suku/' + encodeURIComponent(s.slug)}>
                <Printer size={14} aria-hidden="true" />{m.silsilah_print_suku()}
              </Button>
              <Button variant="ghost" size="sm" href={'/v1/silsilah/data/' + encodeURIComponent(s.slug) + '?unduh=json'} download>
                <Download size={14} aria-hidden="true" />{m.silsilah_download_json()}
              </Button>
              <Button variant="ghost" size="sm" href={'/v1/silsilah/data/' + encodeURIComponent(s.slug) + '?unduh=csv'} download>
                <Download size={14} aria-hidden="true" />{m.silsilah_download_csv()}
              </Button>
            </div>
          </article>
        {/each}
      </div>
    </section>

    <section class="sl-sec sl-path-box" aria-labelledby="sl-path-h">
      <div class="sl-sec-head">
        <GitFork size={18} aria-hidden="true" />
        <h2 id="sl-path-h">{m.silsilah_path_heading()}</h2>
      </div>
      <p class="sl-hint">{m.silsilah_path_hint()}</p>
      <form class="sl-path-form" onsubmit={trace}>
        <label class="sl-field">
          <span>{m.silsilah_path_from()}</span>
          <select bind:value={fromSlug}>
            {#each data.marga as item (item.slug)}<option value={item.slug}>{item.name}</option>{/each}
            {#each data.kelompok as item (item.slug)}<option value={item.slug}>{item.name} ({kindLabel('kelompok', msgs)})</option>{/each}
          </select>
        </label>
        <Button type="button" variant="outline" size="icon" aria-label={m.silsilah_path_swap()} title={m.silsilah_path_swap()} onclick={swap}>
          <ArrowLeftRight size={16} aria-hidden="true" />
        </Button>
        <label class="sl-field">
          <span>{m.silsilah_path_to()}</span>
          <select bind:value={toSlug}>
            {#each data.marga as item (item.slug)}<option value={item.slug}>{item.name}</option>{/each}
            {#each data.kelompok as item (item.slug)}<option value={item.slug}>{item.name} ({kindLabel('kelompok', msgs)})</option>{/each}
          </select>
        </label>
        <Button type="submit" disabled={!fromSlug || !toSlug || fromSlug === toSlug}>{m.silsilah_path_find()}</Button>
      </form>
    </section>

    <section class="sl-sec" aria-labelledby="sl-idx-h">
      <div class="sl-idx-top">
        <h2 id="sl-idx-h">{m.silsilah_index_heading()}</h2>
        <div class="sl-pills" role="group" aria-label={m.silsilah_index_heading()}>
          <button type="button" class="sl-pill" aria-pressed={filter === 'all'} onclick={() => (filter = 'all')}>{m.silsilah_filter_all()}</button>
          <button type="button" class="sl-pill" aria-pressed={filter === 'marga'} onclick={() => (filter = 'marga')}>{m.silsilah_filter_marga()} ({scopedCounts.marga})</button>
          <button type="button" class="sl-pill" aria-pressed={filter === 'kelompok'} onclick={() => (filter = 'kelompok')}>{m.silsilah_filter_kelompok()} ({scopedCounts.kelompok})</button>
        </div>
      </div>

      {#if data.suku.length > 0}
        <div class="sl-pills sl-suku-pills" role="group" aria-label={m.silsilah_suku_filter()}>
          <button type="button" class="sl-pill" aria-pressed={sukuFilter === 'all'} onclick={() => (sukuFilter = 'all')}>{m.silsilah_filter_all_suku()}</button>
          {#each data.suku as s (s.slug)}
            <button type="button" class="sl-pill" aria-pressed={sukuFilter === s.slug} onclick={() => (sukuFilter = s.slug)}>{s.name}</button>
          {/each}
        </div>
      {/if}

      <label class="sl-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" bind:value={query} placeholder={m.silsilah_search_ph()} aria-label={m.silsilah_search_ph()} autocomplete="off" />
      </label>

      {#if directory.length}
        <ul class="sl-grid">
          {#each directory as item (item.slug)}
            <li>
              <a class="sl-item" href={'/silsilah/' + encodeURIComponent(item.slug)}>
                <span class="sl-item-main">
                  <strong>{item.name}</strong>
                  <small>
                    {#if item.sukuName}{item.sukuName} · {/if}{kindLabel(item.kind, msgs)}{#if item.claims}{' '}· {m.silsilah_claim_count({ count: item.claims })}{/if}{#if item.disputed}{' '}· <span class="sl-disp">{m.silsilah_disputed_badge()}</span>{/if}
                  </small>
                </span>
                <ArrowUpRight size={15} aria-hidden="true" />
              </a>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="sl-hint">{m.silsilah_no_match()}</p>
      {/if}
    </section>
  {/if}
</div>

<style>
  .sl { --gutter: 24px; display: grid; gap: 28px; width: 100%; max-width: 860px; margin: 0 auto; padding: 20px var(--gutter) 36px; }
  @media (max-width: 767px) { .sl { --gutter: 16px; } }
  .sl-head { display: grid; gap: 10px; min-width: 0; }
  h1 { margin: 0; font-size: clamp(28px, 5vw, 36px); font-weight: 800; letter-spacing: -0.025em; line-height: 1.1; }
  h2 { margin: 0; font-size: 19px; font-weight: 750; letter-spacing: -0.015em; }
  h3 { margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.02em; }
  h3 a { color: inherit; text-decoration: none; }
  h3 a:hover { text-decoration: underline; text-underline-offset: 3px; }
  .sl-lede { margin: 0; max-width: 64ch; font-size: 15.5px; line-height: 1.55; color: color-mix(in oklab, var(--foreground) 84%, transparent); }
  .sl-oap { display: flex; align-items: flex-start; gap: 10px; margin: 4px 0 0; padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--r-card); background: color-mix(in oklab, var(--foreground) 2.5%, transparent); font-size: 13.5px; line-height: 1.45; color: var(--muted-foreground); }
  .sl-oap :global(svg) { flex: none; margin-top: 2px; }
  .sl-err { margin: 0; font-size: 14.5px; color: var(--destructive); }
  .sl-sec { display: grid; gap: 12px; }
  .sl-sec-head { display: inline-flex; align-items: center; gap: 8px; }
  .sl-hint { margin: 0; font-size: 14px; line-height: 1.5; color: var(--muted-foreground); max-width: 66ch; }

  .sl-suku-grid { display: grid; gap: 12px; }
  .sl-suku-card { display: grid; gap: 12px; padding: 18px 20px; border: 1px solid var(--border); border-radius: var(--r-card); background: var(--card, var(--background)); }
  .sl-suku-top { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; }
  .sl-stats { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
  .sl-stats span { padding: 3px 10px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--foreground) 6%, transparent); font-size: 12.5px; font-weight: 600; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
  .sl-about { margin: 0; font-size: 14.5px; line-height: 1.55; color: color-mix(in oklab, var(--foreground) 86%, transparent); }
  .sl-suku-links { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 4px; border-top: 1px solid var(--border); }

  .sl-path-box { padding: 18px 20px; border: 1px solid var(--border); border-radius: var(--r-card); background: color-mix(in oklab, var(--foreground) 2%, transparent); }
  .sl-path-form { display: grid; gap: 10px; align-items: end; }
  @media (min-width: 680px) { .sl-path-form { grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) auto; } }
  .sl-field { display: grid; gap: 5px; font-size: 13px; font-weight: 600; color: var(--muted-foreground); }
  .sl-field select { width: 100%; min-height: 40px; padding: 0 12px; border: 1px solid var(--input, var(--border)); border-radius: var(--r-field); background: var(--background); color: var(--foreground); font: inherit; font-size: 14.5px; font-weight: 500; }

  .sl-idx-top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
  .sl-pills { display: flex; flex-wrap: wrap; gap: 6px; }
  .sl-pill { min-height: 36px; padding: 0 14px; border: 1px solid var(--border); border-radius: var(--r-pill); background: var(--background); color: var(--muted-foreground); font: inherit; font-size: 13.5px; font-weight: 600; cursor: pointer; }
  @media (max-width: 767px) { .sl-pill { min-height: 44px; } }
  .sl-pill:hover { color: var(--foreground); border-color: color-mix(in oklab, var(--foreground) 30%, transparent); }
  .sl-pill[aria-pressed='true'] { border-color: var(--foreground); background: var(--foreground); color: var(--background); }

  .sl-search { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0 14px; border: 1px solid var(--input, var(--border)); border-radius: var(--r-field); background: var(--background); color: var(--muted-foreground); }
  .sl-search:focus-within { outline: 2px solid var(--ring, var(--brand)); outline-offset: 1px; }
  .sl-search input { flex: 1; min-width: 0; border: 0; background: transparent; color: var(--foreground); font: inherit; font-size: 15px; outline: none; }

  .sl-grid { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
  @media (min-width: 560px) { .sl-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (min-width: 820px) { .sl-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
  .sl-item { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 58px; padding: 10px 14px; border: 1px solid var(--border); border-radius: var(--r-field); background: var(--background); color: var(--foreground); text-decoration: none; transition: border-color 0.15s, background-color 0.15s; }
  .sl-item:hover { border-color: color-mix(in oklab, var(--foreground) 32%, transparent); background: color-mix(in oklab, var(--foreground) 3%, transparent); }
  .sl-item-main { display: grid; gap: 2px; min-width: 0; }
  .sl-item strong { font-size: 15px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sl-item small { font-size: 12.5px; color: var(--muted-foreground); }
  .sl-disp { color: var(--brand); font-weight: 600; }
  .sl-item :global(svg) { flex: none; color: var(--muted-foreground); }

  @media (max-width: 767px) { .sl { padding: 16px 16px 28px; gap: 22px; } }
</style>
