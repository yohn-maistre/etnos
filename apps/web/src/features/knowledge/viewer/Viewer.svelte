<script lang="ts">
  import { m } from '../../../paraglide/messages.js'
  import { intlLocale } from '../../../lib/i18n.ts'
  // The full-screen viewer (Penampil) at `/wiki/lihat/:id`. One shell for every record: the body in the middle is
  // chosen by the kind of media and loaded only when it is opened (3D object, species, landform, images, sound,
  // dataset), and the panel beside it holds what the record is, its facts, and every source with its licence.
  // At the bottom a strip holds the list the reader came from (`?daftar=`): one line of thumbnails with a counter,
  // arrow keys or a swipe to step, and a grid with filters when the strip is pulled up. Stepping keeps the shell and
  // swaps only the body, and the address follows, so Back and sharing still work. Esc or the back button closes it.
  import { onMount, tick, untrack } from 'svelte'
  import { ArrowUpRight, AudioLines, Box, ChevronLeft, ChevronRight, Database, Image, LayoutGrid, Mountain, PawPrint, Trash2, X } from '@lucide/svelte'
  import { readDataset } from '../datasets.ts'
  import { KIND_LABEL, loadViewerObjects, viewerHref, viewerList, viewerListHref, type Kind, type ViewerObject } from './viewer-data.ts'
  import { loadEntry } from '../entri'
  import { OBSERVATORY_NAME, VIEWER_NAME } from '../observatory-name.ts'
  import { request } from '../../../lib/api'
  import { notify } from '../../../lib/notifications.svelte'
  import '../../../styles/viewer.css'

  let { id, list = '', grid = false }: { id: string; list?: string; grid?: boolean } = $props()
  let current = $state(untrack(() => id)),
    object = $state<ViewerObject | null>(null),
    all = $state<ViewerObject[]>([]),
    entryIds = $state<string[]>([]),
    phase = $state<'loading' | 'ready' | 'missing'>('loading'),
    titles = $state<Map<string, string>>(new Map()),
    open = $state(untrack(() => grid)),
    filter = $state<Kind | ''>(''),
    home = $state<HTMLAnchorElement>(),
    thumbs = $state<HTMLDivElement>(),
    capCanManage = $state(false),
    confirmWithdraw = $state(false),
    withdrawBusy = $state(false),
    withdrawError = $state('')
  // A link inside the viewer to another record changes the route; follow it without leaving the shell.
  $effect(() => { const next = id; untrack(() => { if (next !== current) current = next }) })

  const ICON = { model: Box, species: PawPrint, landform: Mountain, images: Image, audio: AudioLines, dataset: Database }
  const BODY = {
    model: () => import('./ModelBody.svelte'),
    species: () => import('./SpeciesBody.svelte'),
    landform: () => import('./LandformBody.svelte'),
    images: () => import('./ImagesBody.svelte'),
    audio: () => import('./AudioBody.svelte'),
    dataset: () => import('./DatasetBody.svelte'),
  }
  const related = $derived(object ? (object.related ?? []).map((r) => all.find((o) => o.id === r)).filter((o): o is ViewerObject => !!o) : [])
  const items = $derived(viewerList(list, all, entryIds))
  const at = $derived(items.findIndex((o) => o.id === current))
  const kinds = $derived([...new Set(items.map((o) => o.kind))])
  const gridItems = $derived(filter ? items.filter((o) => o.kind === filter) : items)
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

  onMount(() => {
    void loadViewerObjects().then((o) => (all = o))
    const root = document.documentElement, before = root.style.overflow
    root.style.overflow = 'hidden'
    return () => { root.style.overflow = before }
  })
  // An entry's own list is the entry's media, which the entry API knows.
  $effect(() => {
    const slug = list.startsWith('entri-') ? list.slice(6) : '', abort = new AbortController()
    entryIds = []
    if (slug) loadEntry(slug, abort.signal).then((e) => { if (!abort.signal.aborted) entryIds = e.media.map((m) => m.id) }).catch(() => {})
    return () => abort.abort()
  })
  $effect(() => {
    const want = current, abort = new AbortController()
    if (!all.length) return
    capCanManage = false
    confirmWithdraw = false
    withdrawError = ''
    void (async () => {
      let found = current ? (all.find((o) => o.id === want) ?? null) : (all[0] ?? null)
      if (!current && found) current = found.id
      if (!found && want.startsWith('cap-')) {
        const cap = await fetch('/v1/captures/' + encodeURIComponent(want.slice(4)), { signal: abort.signal, credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as { id: string; title: string; summary: string; format: string; size: number; fileUrl: string | null; entrySlug: string | null; created: number; canManage?: boolean } | null
        if (cap && cap.fileUrl) {
          capCanManage = !!cap.canManage
          found = {
            id: want,
            kind: 'model',
            title: cap.title,
            subtitle: cap.format === 'spz' || cap.format === 'rad' || cap.format === 'ply' ? m.vw_splat() : m.vw_model(),
            summary: cap.summary || m.vw_scan_summary(),
            about: cap.entrySlug ? [cap.entrySlug] : [],
            checked: new Date(cap.created).toISOString().slice(0, 10),
            model: { src: cap.fileUrl, bytes: cap.size, format: cap.format },
            sources: [{ title: cap.title, url: location.origin + '/wiki/lihat/' + want, publisher: m.vw_publisher() }],
          }
        }
      }
      if (!found && want.startsWith('data-')) {
        // Any dataset of the catalogue opens here too, with its record as the panel and no table preview.
        const d = await readDataset(want.slice(5), abort.signal).catch(() => null)
        if (d) found = { id: want, kind: 'dataset', title: d.title, subtitle: d.publisher, summary: d.description, checked: d.checked ?? '', dataset: { id: d.id }, datasets: [d.id], sources: [{ title: d.title, url: d.landingPage, publisher: d.publisher, licence: { name: d.licence, url: d.licenceUrl ?? undefined } }] }
      }
      if (abort.signal.aborted) return
      object = found
      phase = found ? 'ready' : 'missing'
      if (found?.about?.length && !titles.size) {
        const g = await fetch('/observatory/knowledge/graph.json', { signal: abort.signal }).then((r) => r.json()).catch(() => null)
        if (g) titles = new Map((g.nodes as { id: string; title: string }[]).map((n) => [n.id, n.title]))
      }
    })()
    return () => abort.abort()
  })
  async function withdrawCapture() {
    if (!current.startsWith('cap-') || withdrawBusy) return
    withdrawBusy = true
    withdrawError = ''
    try {
      await request('/v1/captures/' + encodeURIComponent(current.slice(4)) + '/withdraw', {})
      notify(m.vw_capture_withdrawn())
      close()
    } catch (e) {
      withdrawError = e instanceof Error ? e.message : m.vw_capture_withdraw_failed()
    } finally {
      withdrawBusy = false
    }
  }
  $effect(() => { if (object) document.title = object.title + ' · ' + VIEWER_NAME + ' · etnos' })
  // Keep the current thumbnail in view as the reader steps.
  $effect(() => {
    void at
    void tick().then(() => thumbs?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: reduce ? 'auto' : 'smooth' }))
  })

  function show(next: string) {
    if (next === current) return
    current = next
    // Stepping replaces the address rather than adding to it, so Back still closes the viewer in one step.
    history.replaceState(history.state, '', viewerListHref(next, list))
  }
  function step(by: number) {
    if (items.length < 2) return
    const i = at < 0 ? 0 : (at + by + items.length) % items.length
    show(items[i].id)
  }
  function close() {
    if (open) { open = false; return }
    if (history.state?.etnosDepth > 0) history.back()
    else home?.click()
  }
  function keydown(e: KeyboardEvent) {
    if (e.defaultPrevented) return
    const target = e.target instanceof Element ? e.target : null
    if (target?.closest('input,textarea,select')) return
    if (e.key === 'Escape') { e.preventDefault(); close(); return }
    // Arrow keys belong to a body that has focus (turning a model, paging photos); elsewhere they step the list.
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !target?.closest('.vw-stage, [role="slider"]')) {
      e.preventDefault()
      step(e.key === 'ArrowRight' ? 1 : -1)
    }
  }
  // Pull the strip up to open the grid and down to close it; a short horizontal swipe on the bar steps the list.
  let drag: { x: number; y: number; id: number } | null = null
  function down(e: PointerEvent) {
    if ((e.target as Element).closest('button,a')) return
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId }
  }
  function up(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y
    drag = null
    if (Math.abs(dy) > 36 && Math.abs(dy) > Math.abs(dx)) open = dy < 0
    else if (Math.abs(dx) > 48) step(dx < 0 ? 1 : -1)
  }
  const date = (iso: string) => { try { return new Date(iso + 'T00:00:00').toLocaleDateString(intlLocale(), { day: 'numeric', month: 'long', year: 'numeric' }) } catch { return iso } }
  // Full screen sits on the body, above the app shell, as the wiki map did before (KnowledgeMap.svelte).
  function portal(node: HTMLElement) { document.body.appendChild(node); return { destroy() { node.remove() } } }
</script>

<svelte:window onkeydown={keydown} />

<div class="vw" use:portal role="dialog" aria-modal="true" aria-labelledby="vw-title">
  <header class="vw-bar">
    <button type="button" class="vw-close" onclick={close} aria-label={m.vw_close()}><X size={18} aria-hidden="true" /><span>{m.common_close()}</span></button>
    <p class="vw-crumb"><a href="/wiki" bind:this={home}>{OBSERVATORY_NAME}</a><span class="vw-sep" aria-hidden="true">›</span><span>{VIEWER_NAME}</span></p>
  </header>
  {#if phase === 'loading'}<div class="vw-empty" role="status">{m.vw_loading()}</div>
  {:else if phase === 'missing' || !object}<div class="vw-empty">
      <h1 id="vw-title">{m.vw_missing()}</h1>
      <p>{m.vw_missing_hint()} <a href="/wiki">{m.ep_back_to({ name: OBSERVATORY_NAME })}</a></p>
    </div>
  {:else}
    <div class="vw-main">
      <div class="vw-stage">
        {#key object.id}
          {#await BODY[object.kind]()}<div class="vw-hold" role="status">{m.vw_loading_view()}</div>
          {:then mod}<mod.default {object} />
          {:catch}<div class="vw-hold">{m.vw_view_failed()}</div>{/await}
        {/key}
      </div>
      <aside class="vw-info" aria-label={m.vw_info()}>
        <p class="vw-kind">{KIND_LABEL[object.kind]}{object.subtitle ? ' · ' + object.subtitle : ''}</p>
        <h1 id="vw-title">{object.title}</h1>
        {#if object.species}<p class="vw-sci"><i>{object.species.scientificName}</i>{object.species.authorship ? ' ' + object.species.authorship : ''}</p>{/if}
        <p class="vw-summary">{object.summary}</p>

        {#if object.species}<section>
            <h2>{m.vw_taxonomy()}</h2>
            <p class="vw-tax">{object.species.taxonomy.map((t) => t.name).join(' › ')}</p>
            <p class="vw-small">{m.vw_gbif()} <a href={'https://www.gbif.org/species/' + object.species.gbif} target="_blank" rel="noopener noreferrer">{object.species.gbif}</a>.</p>
            {#each object.species.names as n (n.value)}<p class="vw-small">{m.vw_id_name({ name: n.value, source: n.source })}</p>{/each}
            <p class="vw-small">{object.species.localNames}</p>
          </section>{/if}

        {#if object.facts?.length}<section>
            <h2>{m.dsp_facts()}</h2>
            <dl class="vw-facts">
              {#each object.facts as f (f.label)}<div><dt>{f.label}</dt><dd>{f.value}{#if f.source}{' '}<a class="vw-src" href={f.source.url} target="_blank" rel="noopener noreferrer">{f.source.title}</a>{/if}</dd></div>{/each}
            </dl>
          </section>{/if}

        {#if object.kind !== 'dataset' || object.about?.length || related.length || object.datasets?.length}<section>
            <h2>{m.er_related()}</h2>
            <div class="vw-links">
              {#if object.kind !== 'dataset'}<a href={'/wiki/' + encodeURIComponent(object.about?.[0] ?? object.id)}>{m.vw_page_in({ name: OBSERVATORY_NAME })}</a>{/if}
              {#each object.about ?? [] as a (a)}<a href={'/wiki/peta?lens=peta&focus=' + encodeURIComponent(a)}>{m.vw_on_map({ title: titles.get(a) ?? m.vw_related_thing() })}</a>{/each}
              {#each related as r (r.id)}<a href={viewerHref(r.id)}>{KIND_LABEL[r.kind]}: {r.title}</a>{/each}
              {#each object.datasets ?? [] as d (d)}<a href={'/wiki/data/' + encodeURIComponent(d)}>{m.vw_dataset_record()}</a>{/each}
            </div>
          </section>{/if}

        <section>
          <h2>{m.vw_sources()}</h2>
          <ul class="vw-sources">
            {#each object.sources as s (s.url + s.title)}<li>
                <a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}<ArrowUpRight size={13} aria-hidden="true" /></a>
                <span>{[s.publisher, s.attribution].filter(Boolean).join(' · ')}</span>
                {#if s.licence}<span>{m.vw_licence()} {#if s.licence.url}<a href={s.licence.url} target="_blank" rel="noopener noreferrer">{s.licence.name}</a>{:else}{s.licence.name}{/if}</span>{/if}
                {#if s.note}<span>{s.note}</span>{/if}
              </li>{/each}
          </ul>
          {#if object.checked}<p class="vw-small">{m.vw_checked({ date: date(object.checked) })}</p>{/if}
        </section>

        {#if capCanManage && current.startsWith('cap-')}
          <section class="vw-manage">
            {#if withdrawError}<p class="vw-small" role="alert">{withdrawError}</p>{/if}
            {#if !confirmWithdraw}
              <button type="button" class="vw-danger" onclick={() => (confirmWithdraw = true)}>
                <Trash2 size={14} aria-hidden="true" />{m.vw_capture_withdraw()}
              </button>
            {:else}
              <p class="vw-small">{m.vw_capture_withdraw_confirm()}</p>
              <div class="vw-manage-row">
                <button type="button" class="vw-danger" disabled={withdrawBusy} onclick={() => void withdrawCapture()}>{m.vw_capture_withdraw()}</button>
                <button type="button" class="vw-ghost" disabled={withdrawBusy} onclick={() => (confirmWithdraw = false)}>{m.common_cancel()}</button>
              </div>
            {/if}
          </section>
        {/if}
      </aside>
    </div>
  {/if}

  {#if items.length > 1}
    <section class="vw-strip" class:open aria-label={m.vw_list()}>
      {#if open}<div class="vw-grid" id="vw-grid">
          {#if kinds.length > 1}<div class="vw-floating vw-filter" role="radiogroup" aria-label={m.vw_filter()}>
              <button type="button" role="radio" aria-checked={filter === ''} onclick={() => (filter = '')}>{m.kamus_filter_all()}</button>
              {#each kinds as k (k)}<button type="button" role="radio" aria-checked={filter === k} onclick={() => (filter = k)}>{KIND_LABEL[k]}</button>{/each}
            </div>{/if}
          <ul class="vw-cards">
            {#each gridItems as o (o.id)}<li><button type="button" class="vw-card" aria-current={o.id === current} onclick={() => { show(o.id); open = false }}>
                  {#if o.thumb}<img src={o.thumb} alt="" loading="lazy" width="96" height="96" />{:else}{@const Icon = ICON[o.kind]}<span class="vw-card-blank" aria-hidden="true"><Icon size={22} /></span>{/if}
                  <span><strong>{o.title}</strong><small>{KIND_LABEL[o.kind]}</small></span>
                </button></li>{/each}
          </ul>
        </div>{/if}
      <div class="vw-strip-bar" onpointerdown={down} onpointerup={up} onpointercancel={() => (drag = null)} role="group" aria-label={m.vw_steps()}>
        <span class="vw-grab" aria-hidden="true"></span>
        <button type="button" class="vw-step" onclick={() => step(-1)} aria-label={m.vw_prev()}><ChevronLeft size={18} aria-hidden="true" /></button>
        <span class="vw-count" aria-live="polite">{at >= 0 ? at + 1 + ' / ' + items.length : m.vw_count({ count: items.length })}</span>
        <button type="button" class="vw-step" onclick={() => step(1)} aria-label={m.vw_next()}><ChevronRight size={18} aria-hidden="true" /></button>
        <div class="vw-thumbs" bind:this={thumbs}>
          {#each items as o (o.id)}<button type="button" class="vw-thumb" aria-current={o.id === current} aria-label={o.title} title={o.title} onclick={() => show(o.id)}>
              {#if o.thumb}<img src={o.thumb} alt="" loading="lazy" width="44" height="44" />{:else}{@const Icon = ICON[o.kind]}<Icon size={18} aria-hidden="true" />{/if}
            </button>{/each}
        </div>
        <button type="button" class="vw-expand" aria-expanded={open} aria-controls="vw-grid" aria-label={open ? m.vw_close_list() : m.vw_all()} onclick={() => (open = !open)}><LayoutGrid size={16} aria-hidden="true" /><span>{open ? m.vw_close_list() : m.kamus_filter_all()}</span></button>
      </div>
    </section>
  {/if}
</div>
