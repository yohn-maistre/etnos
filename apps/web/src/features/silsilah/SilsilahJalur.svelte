<script lang="ts">
  // /silsilah/jalur?dari=&ke=&dasar=: step-by-step attributed connections over typed claims. Never computes or shows
  // a closeness score, percentage, or ranking.
  import { ArrowLeft, ArrowLeftRight, ArrowRight, Info } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { m } from '../../paraglide/messages.js'
  import { ApiError, request } from '../../lib/api'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import SourceChips from './SourceChips.svelte'
  import {
    BASES,
    basisLabel,
    kindLabel,
    relationLabel,
    type Basis,
    type MessageLookup,
    type PathResponse,
    type SilsilahIndex,
  } from './silsilah.ts'

  let { search, navigate }: { search: string; navigate: (href: string) => void } = $props()

  const msgs = m as unknown as MessageLookup
  let index = $state<SilsilahIndex | null>(null)
  let fromSlug = $state('')
  let toSlug = $state('')
  let basis = $state<Basis | ''>('')
  let result = $state<PathResponse | null>(null)
  let loading = $state(false)
  let failed = $state('')

  const params = $derived(new URLSearchParams(search))
  const qFrom = $derived(params.get('dari') ?? '')
  const qTo = $derived(params.get('ke') ?? '')
  const qBasis = $derived((params.get('dasar') ?? '') as Basis | '')

  $effect(() => {
    document.title = m.silsilah_path_heading() + ' · ' + m.silsilah_title() + ' · ETNOS'
    request<SilsilahIndex>('/v1/silsilah', undefined, undefined, true)
      .then((res) => {
        index = res
        if (!qFrom && !fromSlug && res.marga[0]) fromSlug = res.marga[0].slug
        if (!qTo && !toSlug && res.marga[1]) toSlug = res.marga[1].slug
      })
      .catch(() => {})
  })

  $effect(() => {
    fromSlug = qFrom || fromSlug
    toSlug = qTo || toSlug
    basis = BASES.includes(qBasis as Basis) ? (qBasis as Basis) : ''
  })

  $effect(() => {
    const a = qFrom
    const b = qTo
    const d = BASES.includes(qBasis as Basis) ? qBasis : ''
    if (!a || !b || a === b) {
      result = null
      failed = ''
      loading = false
      return
    }
    loading = true
    failed = ''
    const q = new URLSearchParams({ dari: a, ke: b })
    if (d) q.set('dasar', d)
    const url = '/v1/silsilah/jalur?' + q.toString()
    request<PathResponse>(url, undefined, undefined, true)
      .then((res) => {
        if (a !== qFrom || b !== qTo) return
        result = res
      })
      .catch((err) => {
        if (a !== qFrom || b !== qTo) return
        result = null
        failed = err instanceof ApiError && err.status === 404 ? m.silsilah_missing() : m.silsilah_failed()
      })
      .finally(() => {
        if (a === qFrom && b === qTo) loading = false
      })
  })

  const choices = $derived.by(() => {
    if (!index) return []
    return [
      ...index.marga.map((x) => ({ slug: x.slug, label: x.name })),
      ...index.kelompok.map((x) => ({ slug: x.slug, label: `${x.name} (${kindLabel('kelompok', msgs)})` })),
    ]
  })

  function go(nextFrom: string, nextTo: string, nextBasis: Basis | '') {
    if (!nextFrom || !nextTo) return
    const p = new URLSearchParams({ dari: nextFrom, ke: nextTo })
    if (nextBasis) p.set('dasar', nextBasis)
    navigate('/silsilah/jalur?' + p.toString())
  }

  function submit(e: SubmitEvent) {
    e.preventDefault()
    if (!fromSlug || !toSlug || fromSlug === toSlug) return
    go(fromSlug, toSlug, basis)
  }

  function swap() {
    const a = toSlug
    const b = fromSlug
    fromSlug = a
    toSlug = b
    if (a && b && a !== b) go(a, b, basis)
  }

  function pickBasis(next: Basis | '') {
    basis = next
    if (fromSlug && toSlug && fromSlug !== toSlug) go(fromSlug, toSlug, next)
  }
</script>

<div class="sj">
  <a class="sj-back" href="/silsilah"><ArrowLeft size={15} aria-hidden="true" />{m.silsilah_back()}</a>

  <header class="sj-head">
    <h1>{m.silsilah_path_heading()}</h1>
    <p class="sj-lede">{m.silsilah_path_hint()}</p>
  </header>

  <form class="sj-controls" onsubmit={submit}>
    <div class="sj-row">
      <label class="sj-field">
        <span>{m.silsilah_path_from()}</span>
        <select bind:value={fromSlug}>
          {#if fromSlug && !choices.some((c) => c.slug === fromSlug)}
            <option value={fromSlug}>{result?.from.name ?? fromSlug}</option>
          {/if}
          {#each choices as c (c.slug)}<option value={c.slug}>{c.label}</option>{/each}
        </select>
      </label>

      <Button type="button" variant="outline" size="icon" aria-label={m.silsilah_path_swap()} title={m.silsilah_path_swap()} onclick={swap}>
        <ArrowLeftRight size={16} aria-hidden="true" />
      </Button>

      <label class="sj-field">
        <span>{m.silsilah_path_to()}</span>
        <select bind:value={toSlug}>
          {#if toSlug && !choices.some((c) => c.slug === toSlug)}
            <option value={toSlug}>{result?.to.name ?? toSlug}</option>
          {/if}
          {#each choices as c (c.slug)}<option value={c.slug}>{c.label}</option>{/each}
        </select>
      </label>

      <Button type="submit" disabled={!fromSlug || !toSlug || fromSlug === toSlug}>{m.silsilah_path_find()}</Button>
    </div>

    <div class="sj-basis" role="group" aria-label={m.silsilah_form_basis()}>
      <button type="button" class="sj-pill" aria-pressed={basis === ''} onclick={() => pickBasis('')}>{m.silsilah_path_basis_all()}</button>
      {#each BASES as b (b)}
        <button type="button" class="sj-pill" aria-pressed={basis === b} onclick={() => pickBasis(b)}>{basisLabel(b, msgs)}</button>
      {/each}
    </div>
  </form>

  {#if failed}
    <p class="sj-err" role="alert">{failed}</p>
  {:else if loading}
    <ContentSkeleton />
  {:else if !qFrom || !qTo || qFrom === qTo}
    <p class="sj-empty">{m.silsilah_path_pick_two()}</p>
  {:else if result}
    {#if result.routes.length === 0}
      <p class="sj-empty">{m.silsilah_path_empty()}</p>
    {:else}
      <div class="sj-routes">
        {#each result.routes as route, idx (idx)}
          <section class="sj-route" aria-label={m.silsilah_path_route({ n: idx + 1 })}>
            <div class="sj-route-head">
              <h2>{m.silsilah_path_route({ n: idx + 1 })}</h2>
              <span class="sj-step-count">{m.silsilah_path_steps({ count: route.steps.length })}</span>
            </div>
            <ol class="sj-steps">
              {#each route.steps as step, sIdx (sIdx)}
                <li class="sj-step">
                  <div class="sj-nodes">
                    <a class="sj-node" href={'/silsilah/' + encodeURIComponent(step.from.slug)}>{step.from.name}</a>
                    <span class="sj-rel">
                      <ArrowRight size={13} aria-hidden="true" />
                      <span>{relationLabel(step.relation, step.direction, msgs)}</span>
                    </span>
                    <a class="sj-node" href={'/silsilah/' + encodeURIComponent(step.to.slug)}>{step.to.name}</a>
                  </div>
                  {#if step.qualifier}<p class="sj-qual">{step.qualifier}</p>{/if}
                  <SourceChips sources={step.sources} bases={step.bases} />
                </li>
              {/each}
            </ol>
          </section>
        {/each}
      </div>
    {/if}
  {/if}

  <p class="sj-oap">
    <Info size={16} aria-hidden="true" />
    <span>{m.silsilah_oap_note()}</span>
  </p>
</div>

<style>
  .sj { display: grid; gap: 22px; max-width: 800px; margin: 0 auto; padding: 20px 24px 64px; }
  .sj-back { display: inline-flex; align-items: center; gap: 6px; width: fit-content; min-height: 36px; font-size: 14px; color: var(--muted-foreground); text-decoration: none; }
  .sj-back:hover { color: var(--foreground); }
  .sj-head { display: grid; gap: 8px; }
  h1 { margin: 0; font-size: clamp(26px, 5vw, 34px); font-weight: 800; letter-spacing: -0.025em; line-height: 1.12; }
  h2 { margin: 0; font-size: 16.5px; font-weight: 750; letter-spacing: -0.01em; }
  .sj-lede { margin: 0; max-width: 64ch; font-size: 15px; line-height: 1.55; color: var(--muted-foreground); }

  .sj-controls { display: grid; gap: 14px; padding: 16px 18px; border: 1px solid var(--border); border-radius: var(--r-card); background: color-mix(in oklab, var(--foreground) 2.5%, transparent); }
  .sj-row { display: grid; gap: 10px; align-items: end; }
  @media (min-width: 680px) { .sj-row { grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) auto; } }
  .sj-field { display: grid; gap: 5px; font-size: 13px; font-weight: 600; color: var(--muted-foreground); }
  .sj-field select { width: 100%; min-height: 40px; padding: 0 12px; border: 1px solid var(--input, var(--border)); border-radius: var(--r-field); background: var(--background); color: var(--foreground); font: inherit; font-size: 14.5px; font-weight: 500; }

  .sj-basis { display: flex; flex-wrap: wrap; gap: 6px; padding-top: 4px; border-top: 1px solid var(--border); }
  .sj-pill { min-height: 36px; padding: 0 14px; border: 1px solid var(--border); border-radius: var(--r-pill); background: var(--background); color: var(--muted-foreground); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
  .sj-pill:hover { color: var(--foreground); }
  .sj-pill[aria-pressed='true'] { border-color: var(--foreground); background: var(--foreground); color: var(--background); }

  .sj-err { margin: 0; font-size: 14.5px; color: var(--destructive); }
  .sj-empty { margin: 0; padding: 18px 20px; border: 1px dashed var(--border); border-radius: var(--r-card); font-size: 14.5px; color: var(--muted-foreground); }

  .sj-routes { display: grid; gap: 16px; }
  .sj-route { display: grid; gap: 12px; padding: 16px 18px; border: 1px solid var(--border); border-radius: var(--r-card); background: var(--card, var(--background)); }
  .sj-route-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .sj-step-count { padding: 3px 10px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--foreground) 6%, transparent); font-size: 12.5px; font-weight: 600; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
  .sj-steps { display: grid; gap: 10px; margin: 0; padding: 0; list-style: none; }
  .sj-step { display: grid; gap: 4px; padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--r-field); background: color-mix(in oklab, var(--foreground) 2%, transparent); }
  .sj-nodes { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
  .sj-node { font-size: 15.5px; font-weight: 750; color: var(--foreground); text-decoration: none; }
  .sj-node:hover { text-decoration: underline; text-underline-offset: 3px; }
  .sj-rel { display: inline-flex; align-items: center; gap: 5px; padding: 3px 10px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--brand) 12%, transparent); font-size: 13px; font-weight: 600; color: var(--foreground); }
  .sj-qual { margin: 2px 0 0; font-size: 13.5px; color: var(--muted-foreground); }

  .sj-oap { display: flex; align-items: flex-start; gap: 10px; margin: 4px 0 0; padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--r-card); background: color-mix(in oklab, var(--foreground) 2.5%, transparent); font-size: 13.5px; line-height: 1.45; color: var(--muted-foreground); }
  .sj-oap :global(svg) { flex: none; margin-top: 2px; }
  @media (max-width: 767px) { .sj { padding: 14px 16px 112px; } }
</style>
