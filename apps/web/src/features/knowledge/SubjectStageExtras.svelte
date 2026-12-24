<script lang="ts">
  import { onMount } from 'svelte'
  import { ArrowUpRight, Box, GitBranch, Languages, Pause, Scale } from '@lucide/svelte'
  import { viewerHref, type ViewerObject } from './viewer/viewer-data.ts'
  import { m } from '../../paraglide/messages.js'

  type OntologyMetric = {
    name?: string
    label?: string
    value: string | number
    unit?: string
    period?: string
    source?: string
  }
  type ResolvedSubject = {
    metrics?: OntologyMetric[]
    voices?: Record<string, number>
    assertions?: Array<{ status?: string; review?: string }>
    witnesses?: unknown[]
    relations?: unknown[]
  }

  let {
    slug,
    kind,
    reviewedArticle = false,
    datasetCount = 0,
    viewerObjects = [],
    existingFacts = [],
  }: {
    slug: string
    kind: string
    reviewedArticle?: boolean
    datasetCount?: number
    viewerObjects?: ViewerObject[]
    existingFacts?: Array<{ label: string; value: string }>
  } = $props()

  let resolved = $state<ResolvedSubject | null>(null)
  let stageEl = $state<HTMLElement | null>(null)
  let stageVisible = $state(false)

  const featured3d = $derived(
    viewerObjects.find((o) => o.kind === 'model' || o.kind === 'landform') ??
      viewerObjects[0] ??
      null,
  )

  const voiceCounts = $derived.by(() => {
    const v = resolved?.voices ?? {}
    const verified =
      (v.community ?? 0) +
      (v.verified ?? 0) +
      (v.oral ?? 0) +
      (v.local ?? 0) +
      (reviewedArticle ? 1 : 0)
    const institutional =
      (v.institutional ?? 0) +
      (v.published ?? 0) +
      (v.archival ?? 0) +
      datasetCount +
      viewerObjects.length
    const open =
      (v.open ?? 0) +
      (v.contested ?? 0) +
      (v.provisional ?? 0) +
      (resolved?.assertions ?? []).filter((a) => a.status === 'open' || a.review === 'provisional').length
    const total = verified + institutional + open
    return { verified, institutional, open, total }
  })

  const showScoreboard = $derived(voiceCounts.total > 0)

  function metricDuplicatesFact(metric: OntologyMetric): boolean {
    const valStr = String(metric.value ?? '').trim().toLowerCase()
    const labelTokens = `${metric.label ?? metric.name ?? ''} ${metric.unit ?? ''}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 4)
    return existingFacts.some((fact) => {
      const fVal = String(fact.value ?? '').trim().toLowerCase()
      if (!valStr || (fVal !== valStr && !fVal.startsWith(valStr + ' '))) return false
      const fLabel = fact.label.toLowerCase()
      return labelTokens.some((tok) => fLabel.includes(tok))
    })
  }

  const uniqueMetrics = $derived(
    (resolved?.metrics ?? []).filter((metric) => !metricDuplicatesFact(metric)).slice(0, 6),
  )

  $effect(() => {
    const ctrl = new AbortController()
    resolved = null
    fetch('/v1/ontology/subject/' + encodeURIComponent(slug), {
      credentials: 'same-origin',
      signal: ctrl.signal,
    })
      .then((r) => (r.ok ? (r.json() as Promise<ResolvedSubject>) : null))
      .then((data) => {
        if (!ctrl.signal.aborted && data) resolved = data
      })
      .catch(() => {})
    return () => ctrl.abort()
  })

  onMount(() => {
    if (typeof IntersectionObserver === 'undefined') {
      stageVisible = true
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        stageVisible = entries.some((e) => e.isIntersecting)
      },
      { threshold: 0.05 },
    )
    if (stageEl) io.observe(stageEl)
    return () => io.disconnect()
  })
</script>

{#if showScoreboard}
  <section class="ep-scoreboard" aria-label={m.ep_voice_bar_title()}>
    <div class="ep-score-head">
      <Scale size={13} strokeWidth={2.1} aria-hidden="true" />
      <span>{m.ep_voice_bar_title()}</span>
    </div>
    <div class="ep-score-grid">
      <div class="ep-score-cell">
        <strong class="tabular-nums">{voiceCounts.verified}</strong>
        <span>{m.ep_voice_verified()}</span>
      </div>
      <div class="ep-score-cell">
        <strong class="tabular-nums">{voiceCounts.institutional}</strong>
        <span>{m.ep_voice_institutional()}</span>
      </div>
      <div class="ep-score-cell">
        <strong class="tabular-nums">{voiceCounts.open}</strong>
        <span>{m.ep_voice_open()}</span>
      </div>
    </div>
    <div class="ep-score-bar" aria-hidden="true">
      {#if voiceCounts.verified > 0}
        <span class="seg-verified" style:flex={voiceCounts.verified}></span>
      {/if}
      {#if voiceCounts.institutional > 0}
        <span class="seg-institutional" style:flex={voiceCounts.institutional}></span>
      {/if}
      {#if voiceCounts.open > 0}
        <span class="seg-open" style:flex={voiceCounts.open}></span>
      {/if}
    </div>
  </section>
{/if}

{#if featured3d}
  <section class="ep-stage-box" bind:this={stageEl} aria-label={m.ep_stage_media_3d()}>
    <div class="ep-stage-head">
      <strong>
        <Box size={15} strokeWidth={2.1} aria-hidden="true" />
        <span>{featured3d.title}</span>
      </strong>
      <a href={viewerHref(featured3d.id)} class="ep-stage-link">
        <span>{m.ep_stage_open_viewer()}</span>
        <ArrowUpRight size={14} aria-hidden="true" />
      </a>
    </div>
    {#if stageVisible}
      <a href={viewerHref(featured3d.id)} class="ep-stage-frame">
        {#if featured3d.thumb}
          <img src={featured3d.thumb} alt={featured3d.title} loading="lazy" decoding="async" />
        {:else}
          <div class="ep-stage-placeholder">
            <Box size={28} aria-hidden="true" />
            <span>{m.ep_stage_open_viewer()}</span>
          </div>
        {/if}
      </a>
    {:else}
      <div class="ep-stage-paused">
        <Pause size={14} aria-hidden="true" />
        <span>{m.ep_stage_paused()}</span>
      </div>
    {/if}
  </section>
{/if}

{#if uniqueMetrics.length}
  <section class="ep-metrics-stage" aria-label={m.ep_stage_metrics()}>
    <h3>{m.ep_stage_metrics()}</h3>
    <dl class="ep-metrics-ledger">
      {#each uniqueMetrics as metric, idx (idx)}
        <div class="ep-metric-row">
          <dt>{metric.label || metric.name || ''}</dt>
          <dd>
            <strong class="tabular-nums">
              {metric.value}{#if metric.unit}{' '}<span class="ep-metric-unit">{metric.unit}</span>{/if}
            </strong>
            {#if metric.period || metric.source}
              <small class="ep-metric-meta">{[metric.period, metric.source].filter(Boolean).join(' · ')}</small>
            {/if}
          </dd>
        </div>
      {/each}
    </dl>
  </section>
{/if}

{#if kind === 'suku' || kind === 'people'}
  <section class="ep-stage-shortcut">
    <div class="ep-shortcut-copy">
      <GitBranch size={16} strokeWidth={2.1} aria-hidden="true" />
      <span>{m.ep_stage_lineage()}</span>
    </div>
    <a href="/silsilah" class="ep-stage-link">
      <span>{m.ep_stage_open_silsilah()}</span>
      <ArrowUpRight size={14} aria-hidden="true" />
    </a>
  </section>
{:else if kind === 'bahasa' || kind === 'language'}
  <section class="ep-stage-shortcut">
    <div class="ep-shortcut-copy">
      <Languages size={16} strokeWidth={2.1} aria-hidden="true" />
      <span>{m.page_word_map()}</span>
    </div>
    <a href="/peta-kata" class="ep-stage-link">
      <span>{m.ep_stage_word_map()}</span>
      <ArrowUpRight size={14} aria-hidden="true" />
    </a>
  </section>
{/if}

<style>
  .ep-scoreboard {
    margin: 16px var(--gutter, 24px) 0;
    padding: 12px 0 10px;
    border-block: 1px solid var(--surface-hairline, var(--border));
    background: transparent;
    display: grid;
    gap: 10px;
  }
  .ep-score-head {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 600;
    color: var(--muted-foreground);
  }
  .ep-score-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .ep-score-cell {
    display: grid;
    gap: 2px;
    padding: 2px 14px 2px 0;
  }
  .ep-score-cell + .ep-score-cell {
    padding-left: 14px;
    border-left: 1px solid var(--surface-hairline, var(--border));
  }
  .ep-score-cell strong {
    font-size: 20px;
    font-weight: 650;
    line-height: 1.15;
    letter-spacing: -0.02em;
  }
  .ep-score-cell span {
    font-size: 12px;
    color: var(--muted-foreground);
  }
  .ep-score-bar {
    display: flex;
    gap: 2px;
    height: 2px;
    overflow: hidden;
    border-radius: 999px;
  }
  .ep-score-bar .seg-verified {
    background: var(--brand);
  }
  .ep-score-bar .seg-institutional {
    background: color-mix(in oklch, var(--foreground) 34%, transparent);
  }
  .ep-score-bar .seg-open {
    background: color-mix(in oklch, var(--foreground) 14%, transparent);
  }
  .ep-stage-box {
    margin: 16px var(--gutter, 24px) 0;
    padding: 12px 0;
    border-block: 1px solid var(--surface-hairline, var(--border));
    display: grid;
    gap: 10px;
  }
  .ep-stage-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }
  .ep-stage-head strong {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 14px;
    font-weight: 650;
  }
  .ep-stage-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 13px;
    font-weight: 600;
    color: var(--brand);
  }
  .ep-stage-link:hover {
    text-decoration: underline;
    text-underline-offset: 2px;
  }
  .ep-stage-frame {
    display: block;
    border-radius: var(--r-field);
    overflow: hidden;
    background: var(--secondary);
  }
  .ep-stage-frame img {
    display: block;
    width: 100%;
    max-height: 240px;
    object-fit: cover;
  }
  .ep-stage-placeholder,
  .ep-stage-paused {
    min-height: 84px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-size: 13px;
    color: var(--muted-foreground);
    background: var(--muted);
    border-radius: var(--r-field);
  }
  .ep-metrics-stage {
    margin: 16px var(--gutter, 24px) 0;
    display: grid;
    gap: 6px;
  }
  .ep-metrics-stage h3 {
    margin: 0;
    font-size: 13px;
    font-weight: 650;
    color: var(--muted-foreground);
  }
  .ep-metrics-ledger {
    display: grid;
    margin: 0;
  }
  .ep-metric-row {
    display: grid;
    gap: 2px;
    padding: 9px 0;
    border-top: 1px solid var(--surface-hairline, var(--border));
  }
  .ep-metric-row:last-child {
    border-bottom: 1px solid var(--surface-hairline, var(--border));
  }
  @media (min-width: 640px) {
    .ep-metric-row {
      grid-template-columns: 150px minmax(0, 1fr);
      gap: 16px;
      align-items: baseline;
    }
  }
  .ep-metric-row dt {
    font-size: 13.5px;
    color: var(--muted-foreground);
  }
  .ep-metric-row dd {
    margin: 0;
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 4px 10px;
    font-size: 15px;
    line-height: 1.45;
  }
  .ep-metric-row dd strong {
    font-weight: 650;
  }
  .ep-metric-unit {
    font-weight: 500;
    color: var(--foreground);
  }
  .ep-metric-meta {
    font-size: 12px;
    color: var(--muted-foreground);
  }
  .ep-stage-shortcut {
    margin: 14px var(--gutter, 24px) 0;
    padding: 10px 0;
    border-block: 1px solid var(--surface-hairline, var(--border));
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }
  .ep-shortcut-copy {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13.5px;
    font-weight: 600;
  }
  @media (max-width: 520px) {
    .ep-score-grid {
      grid-template-columns: 1fr;
      gap: 8px;
    }
    .ep-score-cell + .ep-score-cell {
      padding-left: 0;
      padding-top: 8px;
      border-left: 0;
      border-top: 1px solid var(--surface-hairline, var(--border));
    }
  }
</style>
