<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  // A kind page of the Ensiklopedia, `/wiki/jenis/<kind>` (the internal note "one-page-system" §3a): the
  // entries of one kind, with circles for the sub-kinds that really exist (burung and kupu-kupu under Makhluk hidup,
  // danau and gunung under Bentang alam, rumpun under Bahasa), and filters for writing status and place. `semua`
  // lists every kind, which is where the front's Lihat semua links land. Filters live in the address (`?sub=`,
  // `?status=belum|ditulis|diperiksa`, `?di=<slug>`), so a filtered list can be shared and Back works.
  // Bahasa has its own map-first index (BahasaIndex.svelte); /wiki/jenis/kamus is that index with the languages
  // that have words, and its address becomes /wiki/jenis/bahasa?ada=kamus (the internal note "bahasa-consolidation").
  import { onMount } from 'svelte'
  import { ArrowUpRight, X } from '@lucide/svelte'
  import { KIND_NAME, inScope, loadIndex, shortCount, type EntryIndex, type IndexEntry } from './entri'
  import { placeScope } from '../maps/place-scope.svelte'
  import { loadViewerObjects, viewerListHref, ENTRY_KIND_RECORDS, viewerList, type ViewerObject } from './viewer/viewer-data.ts'
  import { OBSERVATORY_NAME, VIEWER_NAME } from './observatory-name.ts'
  import BahasaIndex from '../kamus/BahasaIndex.svelte'
  import '../../styles/observatorium.css'
  import JelajahCrumbs from './JelajahCrumbs.svelte'
  import LensHeader from './LensHeader.svelte'

  let { kind, search = '' }: { kind: string; search?: string } = $props()
  let index = $state<EntryIndex | null>(null),
    failed = $state(false),
    objects = $state<ViewerObject[]>([]),
    shown = $state(60)
  onMount(() => {
    loadIndex().then((i) => (index = i)).catch(() => (failed = true))
    void loadViewerObjects().then((o) => (objects = o))
  })

  const q = $derived(new URLSearchParams(search))
  const sub = $derived(q.get('sub') ?? '')
  const status = $derived(q.get('status') ?? '')
  const di = $derived(q.get('di') ?? '')
  $effect(() => { void kind; void search; shown = 60 })
  const name = $derived(KIND_NAME[kind] ?? m.kind_entry())
  $effect(() => { if (kind !== 'bahasa' && kind !== 'kamus') document.title = name + ' · ' + OBSERVATORY_NAME + ' · etnos' })

  const ofKind = $derived((index?.entries ?? []).filter((e) => kind === 'semua' || e.kind === kind))
  const subs = $derived(kind === 'semua' ? [] : (index?.subs[kind] ?? []))
  const where = $derived(di ? index?.entries.find((e) => e.slug === di) ?? null : null)
  const list = $derived.by(() => {
    let rows = ofKind
    if (sub) rows = rows.filter((e) => e.subKey === sub)
    if (di) rows = rows.filter((e) => e.slug !== di && inScope(e, di))
    if (status === 'belum') rows = rows.filter((e) => !e.article)
    if (status === 'ditulis') rows = rows.filter((e) => e.article)
    if (status === 'diperiksa') rows = rows.filter((e) => e.reviewed).sort((a, b) => (b.reviewed?.at ?? 0) - (a.reviewed?.at ?? 0))
    return rows
  })
  const records = $derived(ENTRY_KIND_RECORDS[kind] ? viewerList('jenis-' + kind, objects) : [])
  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams(search)
    for (const [k, v] of Object.entries(patch)) v ? p.set(k, v) : p.delete(k)
    const s = p.toString()
    return '/wiki/jenis/' + kind + (s ? '?' + s : '')
  }
  const STATUS: [string, string][] = [['', m.kamus_filter_all()], ['ditulis', m.bi_written()], ['belum', m.bi_unwritten()], ['diperiksa', m.kamus_state_checked()]]
  // A people's row names the nearest place it is listed under (a regency or a province), as its entry does.
  const titles = $derived(kind === 'suku' ? new Map((index?.entries ?? []).filter((e) => e.kind === 'tempat').map((e) => [e.slug, e.title])) : null)
  const meta = (e: IndexEntry) => [kind === 'semua' ? KIND_NAME[e.kind] : null, e.sub && e.sub !== KIND_NAME[e.kind] ? e.sub : null, titles && e.within[0] ? titles.get(e.within[0]) ?? null : null, e.article ? null : m.bi_no_article()].filter(Boolean).join(' · ')

  const bahasa = $derived(kind === 'bahasa' || kind === 'kamus')
  $effect(() => {
    if (kind !== 'kamus') return
    const p = new URLSearchParams(search)
    p.set('ada', 'kamus')
    history.replaceState(history.state, '', '/wiki/jenis/bahasa?' + p.toString())
  })
</script>

{#if bahasa}
  <BahasaIndex {index} {failed} {search} kamusFirst={kind === 'kamus'} />
{:else}
<div class="obs kp">
  <header class="obs-section obs-top kp-top">
    <JelajahCrumbs />
    <LensHeader active="ensiklopedia" />
    <h1>{name}</h1>
    {#if index}<p class="obs-lede">{kind === 'lembaga' ? m.kind_orgs_count({ count: shortCount(index.lembaga.length) }) : m.kind_entries_count({ count: shortCount(ofKind.length) })}</p>{/if}
  </header>

  {#if failed}<p class="obs-note kp-pad">{m.bi_failed()}</p>
  {:else if !index}<div class="obs-skeleton kp-pad" aria-hidden="true"></div>
  {:else if kind === 'lembaga'}
    <section class="obs-section"><ul class="obs-rows">
        {#each index.lembaga as g (g.id)}<li><a class="obs-row" href={g.href}><span class="obs-row-main"><span class="obs-row-title">{g.title}</span><span class="obs-row-meta">{m.dir_org_fallback()}</span></span><ArrowUpRight size={16} aria-hidden="true" /></a></li>
        {:else}<li><p class="obs-note">{m.kind_no_orgs()}</p></li>{/each}
      </ul></section>
  {:else}
    {#if subs.length > 1}<nav class="kp-subs" aria-label={m.kind_subs({ name: name.toLowerCase() })}>
        <ul>
          <li><a href={href({ sub: '' })} aria-current={!sub ? 'page' : undefined}><span class="kp-circle">{shortCount(ofKind.length)}</span><span>{m.kamus_filter_all()}</span></a></li>
          {#each subs as s (s.key)}<li><a href={href({ sub: s.key })} aria-current={sub === s.key ? 'page' : undefined}><span class="kp-circle">{shortCount(s.count)}</span><span>{s.label}</span></a></li>{/each}
        </ul>
      </nav>{/if}


    {#if records.length}<section class="obs-section kp-records" aria-labelledby="kp-rec-title">
        <div class="obs-head"><h2 id="kp-rec-title">{m.ef_near({ place: VIEWER_NAME })}</h2><a class="obs-more" href={viewerListHref(records[0].id, 'jenis-' + kind) + '&semua=1'}>{m.kind_see_all()}</a></div>
        <ul class="kp-thumbs">{#each records as o (o.id)}<li><a href={viewerListHref(o.id, 'jenis-' + kind)} title={o.title}>{#if o.thumb}<img src={o.thumb} alt="" loading="lazy" width="72" height="72" />{/if}<span>{o.title}</span></a></li>{/each}</ul>
      </section>{/if}

    <section class="obs-section kp-list" aria-labelledby="kp-list-title">
      <h2 id="kp-list-title" class="sr-only">{m.kind_list({ name: name.toLowerCase() })}</h2>
      <div class="kp-filters">
        <div class="obs-chips" role="group" aria-label={m.bi_filter_article()}>
          {#each STATUS as [key, label] (key)}<a href={href({ status: key })} aria-current={status === key ? 'true' : undefined}>{label}</a>{/each}
        </div>
        {#if di}<a class="kp-place" href={href({ di: '' })} aria-label={m.bi_clear_place({ place: where?.title ?? di })}>{m.bi_in({ place: where?.title ?? di })}<X size={14} aria-hidden="true" /></a>
        {:else if placeScope.slug}<a class="kp-place off" href={href({ di: placeScope.slug })}>{m.bi_only_in({ place: placeScope.title })}</a>{/if}
      </div>
      {#if list.length}<ul class="obs-rows">
          {#each list.slice(0, shown) as e (e.slug)}<li><a class="obs-row" href={e.href}>{#if e.thumb}<img class="kp-thumb" src={e.thumb} alt="" loading="lazy" width="44" height="44" />{/if}<span class="obs-row-main"><span class="obs-row-title">{e.title}</span>{#if meta(e)}<span class="obs-row-meta">{meta(e)}</span>{/if}</span><ArrowUpRight size={16} aria-hidden="true" /></a></li>{/each}
        </ul>
        {#if list.length > shown}<button type="button" class="kp-more" onclick={() => (shown += 120)}>{m.bi_more({ count: Math.min(120, list.length - shown), total: shortCount(list.length - shown) })}</button>{/if}
      {:else}<p class="obs-note">{m.kind_no_match()}</p>{/if}
    </section>
  {/if}
</div>
{/if}

<style>
  .kp-top { gap: 6px; padding-bottom: 14px; }
  .kp-top h1 { margin: 0; font-size: 30px; font-weight: 800; line-height: 1.08; letter-spacing: -0.025em; }
  .kp-pad { margin: 0 var(--gutter); }


  .kp-thumb { flex: none; width: 44px; height: 44px; border-radius: 10px; object-fit: cover; background: var(--secondary); }
  .kp-thumbs { display: flex; gap: 10px; margin: 0 calc(var(--gutter) * -1); padding: 2px var(--gutter); overflow-x: auto; scrollbar-width: none; list-style: none; }
  .kp-thumbs a { display: grid; gap: 6px; width: 104px; color: inherit; text-decoration: none; font-size: 13.5px; font-weight: 600; line-height: 1.25; }
  .kp-thumbs img { width: 104px; height: 104px; border-radius: 14px; object-fit: cover; background: var(--secondary); }
  .kp-thumbs a:hover span { text-decoration: underline; text-underline-offset: 3px; }
</style>
