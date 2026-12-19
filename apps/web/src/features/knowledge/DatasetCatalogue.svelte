<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  // The data catalogue (Katalog data, the internal note "data-observatory" §11): every public dataset
  // record, filtered by kind and by a search over title, publisher and keywords. Records hold metadata and links;
  // the files stay with their publishers.
  import { onMount } from 'svelte'
  import { Search } from '@lucide/svelte'
  import DatasetRow from './DatasetRow.svelte'
  import JelajahCrumbs from './JelajahCrumbs.svelte'
  import LensHeader from './LensHeader.svelte'
  import { KIND, listDatasets, type Dataset } from './datasets.ts'
  import '../../styles/observatorium.css'

  let all = $state<Dataset[] | null>(null),
    failed = $state(false),
    query = $state(''),
    kind = $state('')
  const kinds = $derived([...new Set((all ?? []).map((d) => d.kind))].sort((a, b) => (KIND[a] ?? a).localeCompare(KIND[b] ?? b, 'id')))
  const shown = $derived.by(() => {
    const q = query.trim().toLocaleLowerCase('id')
    return (all ?? []).filter((d) => (!kind || d.kind === kind) && (!q || [d.title, d.publisher, d.description, ...d.keywords, ...d.about.map((t) => t.title)].join(' ').toLocaleLowerCase('id').includes(q)))
  })
  const unchecked = $derived((all ?? []).filter((d) => !d.checkedBySteward).length)

  async function load() {
    failed = false
    try { all = await listDatasets() } catch { failed = true }
  }
  onMount(() => { void load() })
</script>

<div class="obs">
  <header class="obs-section obs-top">
    <JelajahCrumbs />
    <LensHeader active="data" />
    <h1>{m.page_data_catalogue()}</h1>
    <p class="obs-lede">{m.dsc_lede()}</p>
    <label class="obs-search"><Search size={18} aria-hidden="true" /><input bind:value={query} type="search" aria-label={m.dsc_search()} placeholder={m.dsc_search_placeholder()} /></label>
    {#if kinds.length > 1}<div class="obs-chips" role="group" aria-label={m.dsc_kind()}>
        <button type="button" aria-pressed={!kind} onclick={() => (kind = '')}>{m.kamus_filter_all()}</button>
        {#each kinds as k (k)}<button type="button" aria-pressed={kind === k} onclick={() => (kind = kind === k ? '' : k)}>{KIND[k] ?? k}<small>{(all ?? []).filter((d) => d.kind === k).length}</small></button>{/each}
      </div>{/if}
  </header>
  <section class="obs-section" aria-label={m.dsc_list()}>
    {#if all === null && !failed}<div class="obs-skeleton" aria-hidden="true"></div><p class="sr-only" role="status">{m.dsc_loading()}</p>
    {:else if failed}<p class="obs-note">{m.dsc_failed()} <button type="button" class="obs-inline" onclick={load}>{m.common_retry()}</button></p>
    {:else if shown.length}
      <p class="obs-row-meta" role="status">{shown.length === all?.length ? shown.length + ' dataset' : shown.length + ' dari ' + all?.length + ' dataset'}</p>
      <div class="obs-rows">{#each shown as d (d.id)}<DatasetRow dataset={d} kind={!kind} />{/each}</div>
    {:else if all?.length}<p class="obs-note">{m.dsc_no_match()}</p>
    {:else}<p class="obs-note">{m.dsc_empty()}</p>{/if}
    {#if unchecked}<p class="obs-foot">{unchecked === all?.length ? m.dsc_all_unchecked() : m.dsc_some_unchecked({ count: unchecked })}</p>{/if}
  </section>
</div>

