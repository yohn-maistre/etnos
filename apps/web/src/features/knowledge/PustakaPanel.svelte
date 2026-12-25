<script lang="ts">
  import { ArrowUpRight, BookOpen, CheckCircle2, Database, FileText, Languages, LockKeyhole, ShieldCheck, Upload } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Badge } from '$lib/components/ui/badge/index.js'
  import * as Dialog from '$lib/components/ui/dialog/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import { Separator } from '$lib/components/ui/separator/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import Choice from '../../components/Choice.svelte'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import { request, type Community } from '../../lib/api'
  import { notify } from '../../lib/notifications.svelte'
  import { m } from '../../paraglide/messages.js'

  type CustodyRing = '1A' | '1B' | '0' | null

  type PustakaWikiItem = {
    id: string
    kind: 'wiki' | 'note'
    communityId: string
    communityTitle: string
    visibility: Community['visibility']
    custodyRing: CustodyRing
    title: string
    excerpt: string
    body: string
    citations: string[]
    language: string
    updated: number
  }

  type PustakaClaimItem = {
    id: string
    communityId: string
    communityTitle: string
    visibility: Community['visibility']
    custodyRing: CustodyRing
    kind: string
    subject: string
    statement: string
    state: string
    citations: string[]
    updated: number
  }

  type PustakaGlossItem = {
    id: string
    communityId: string
    communityTitle: string
    visibility: Community['visibility']
    custodyRing: CustodyRing
    lemma: string
    gloss: string
    pos: string
    source: string
    licence: string
    updated: number
  }

  type PustakaDatasetItem = {
    id: string
    kind: 'dataset' | 'capture'
    communityId: string | null
    title: string
    description: string
    licence: string
    landingPage: string
    updated: number
  }

  type DerivativeReceipt = {
    derivativeId: string
    nsid: string
    rkey: string
    sourceKind: 'wiki' | 'note' | 'claim' | 'kamus'
    sourceId: string
    sourceCommunityId: string
    targetCommunityId: string | null
    targetWikiPageId: string | null
    targetOrigin: string
    title: string
    body: string
    citations: string[]
    strippedCitationsCount: number
    strippedMetadata: string[]
    licence: string
    outboxState: string
    created: number
  }

  type ScopedPustakaView = {
    scope: 'community' | 'group'
    id: string
    title: string
    visibility: string
    custodyRing: CustodyRing
    canPublishDerivative: boolean
    counts: {
      wiki: number
      claims: number
      glosses: number
      datasets: number
      derivatives: number
    }
    wiki: PustakaWikiItem[]
    claims: PustakaClaimItem[]
    glosses: PustakaGlossItem[]
    datasets: PustakaDatasetItem[]
    derivatives: DerivativeReceipt[]
  }

  type GateCandidate = {
    sourceKind: 'wiki' | 'note' | 'claim' | 'kamus'
    sourceId: string
    sourceCommunityId: string
    sourceCommunityTitle: string
    origTitle: string
    origBody: string
    origCitations: string[]
    custodyRing: CustodyRing
  }

  let {
    scope,
    id,
    communities = [],
  }: {
    scope: 'community' | 'group'
    id: string
    communities?: Community[]
  } = $props()

  let data = $state<ScopedPustakaView | null>(null)
  let pending = $state(true)
  let error = $state('')
  let filter = $state<'all' | 'wiki' | 'claims' | 'glosses' | 'datasets' | 'derivatives'>('all')

  // Publish Derivative Gate state
  let gateOpen = $state(false)
  let candidate = $state<GateCandidate | null>(null)
  let draftTitle = $state('')
  let draftBody = $state('')
  let draftCitations = $state('')
  let targetCommunityId = $state('')
  let publishing = $state(false)
  let gateError = $state('')
  let lastReceipt = $state<DerivativeReceipt | null>(null)

  const publicTargets = $derived(communities.filter((c) => c.visibility === 'public'))
  const totalCount = $derived(
    data
      ? data.counts.wiki + data.counts.claims + data.counts.glosses + data.counts.datasets + data.counts.derivatives
      : 0,
  )

  function ringLabel(ring: CustodyRing): string {
    if (ring === '1B') return m.ring_1b_short()
    if (ring === '0') return m.ring_0_short()
    return m.ring_1a_short()
  }

  function ringTitle(ring: CustodyRing): string {
    if (ring === '1B') return m.ring_1b_title()
    if (ring === '0') return m.ring_0_title()
    return m.ring_1a_title()
  }

  async function loadPustaka(signal?: AbortSignal) {
    pending = true
    error = ''
    try {
      const url = scope === 'group' ? `/v1/groups/${encodeURIComponent(id)}/pustaka` : `/v1/communities/${encodeURIComponent(id)}/pustaka`
      const res = await request<ScopedPustakaView>(url, undefined, signal, true)
      if (!signal?.aborted) data = res
    } catch (e) {
      if (!signal?.aborted) error = e instanceof Error ? e.message : m.app_load_failed()
    } finally {
      if (!signal?.aborted) pending = false
    }
  }

  $effect(() => {
    const ctrl = new AbortController()
    void id
    void scope
    void loadPustaka(ctrl.signal)
    return () => ctrl.abort()
  })

  function openGate(item: GateCandidate) {
    candidate = item
    draftTitle = item.origTitle
    draftBody = item.origBody
    draftCitations = item.origCitations.filter((c) => c.startsWith('https://')).join('\n')
    targetCommunityId = publicTargets[0]?.id ?? ''
    gateError = ''
    lastReceipt = null
    gateOpen = true
  }

  async function submitDerivative() {
    if (!candidate || publishing) return
    publishing = true
    gateError = ''
    try {
      const citations = draftCitations
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
      const receipt = await request<DerivativeReceipt>('/v1/federation/publish-derivative', {
        sourceKind: candidate.sourceKind,
        sourceId: candidate.sourceId,
        sourceCommunityId: candidate.sourceCommunityId,
        ...(targetCommunityId ? { targetCommunityId } : {}),
        title: draftTitle.trim(),
        body: draftBody.trim(),
        citations,
      })
      lastReceipt = receipt
      notify(m.pustaka_gate_done())
      await loadPustaka()
    } catch (e) {
      gateError = e instanceof Error ? e.message : m.common_not_saved()
    } finally {
      publishing = false
    }
  }
</script>

<section class="pk-panel" aria-busy={pending}>
  <div class="pk-head">
    <div class="pk-title-row">
      <h2>{m.pustaka_title()}</h2>
      {#if data?.custodyRing}
        <Badge variant="secondary" title={ringTitle(data.custodyRing)}>
          <LockKeyhole size={12} aria-hidden="true" />
          <span>{ringLabel(data.custodyRing)}</span>
        </Badge>
      {/if}
    </div>
    {#if data}
      <div class="pk-pills" role="tablist" aria-label={m.pustaka_title()}>
        <button type="button" role="tab" aria-selected={filter === 'all'} class="pk-pill" class:active={filter === 'all'} onclick={() => (filter = 'all')}>
          {m.pustaka_filter_all()} <span class="tabular-nums">{totalCount}</span>
        </button>
        <button type="button" role="tab" aria-selected={filter === 'wiki'} class="pk-pill" class:active={filter === 'wiki'} onclick={() => (filter = 'wiki')}>
          {m.pustaka_filter_wiki()} <span class="tabular-nums">{data.counts.wiki}</span>
        </button>
        <button type="button" role="tab" aria-selected={filter === 'claims'} class="pk-pill" class:active={filter === 'claims'} onclick={() => (filter = 'claims')}>
          {m.pustaka_filter_claims()} <span class="tabular-nums">{data.counts.claims}</span>
        </button>
        <button type="button" role="tab" aria-selected={filter === 'glosses'} class="pk-pill" class:active={filter === 'glosses'} onclick={() => (filter = 'glosses')}>
          {m.pustaka_filter_glosses()} <span class="tabular-nums">{data.counts.glosses}</span>
        </button>
        <button type="button" role="tab" aria-selected={filter === 'datasets'} class="pk-pill" class:active={filter === 'datasets'} onclick={() => (filter = 'datasets')}>
          {m.pustaka_filter_datasets()} <span class="tabular-nums">{data.counts.datasets}</span>
        </button>
        <button type="button" role="tab" aria-selected={filter === 'derivatives'} class="pk-pill" class:active={filter === 'derivatives'} onclick={() => (filter = 'derivatives')}>
          {m.pustaka_filter_derivatives()} <span class="tabular-nums">{data.counts.derivatives}</span>
        </button>
      </div>
    {/if}
  </div>

  {#if pending}
    <ContentSkeleton rows={3} />
  {:else if error}
    <p class="pk-empty" role="alert">{error}</p>
  {:else if !data || totalCount === 0}
    <p class="pk-empty">{m.pustaka_empty()}</p>
  {:else}
    {#if (filter === 'all' || filter === 'wiki') && data.wiki.length}
      <div class="pk-group">
        <h3><BookOpen size={15} aria-hidden="true" /><span>{m.pustaka_filter_wiki()}</span></h3>
        <ul class="pk-list">
          {#each data.wiki as item (item.kind + ':' + item.id)}
            <li class="pk-row">
              <div class="pk-row-main">
                <div class="pk-row-top">
                  {#if item.kind === 'wiki'}
                    <a class="pk-row-title" href={'/wiki/' + item.id}>{item.title}</a>
                  {:else}
                    <strong class="pk-row-title">{item.title}</strong>
                  {/if}
                  {#if item.custodyRing}
                    <Badge variant="secondary" title={ringTitle(item.custodyRing)}>{ringLabel(item.custodyRing)}</Badge>
                  {/if}
                </div>
                {#if item.excerpt}<p class="pk-row-excerpt">{item.excerpt}</p>{/if}
                <span class="pk-row-meta">{item.communityTitle}</span>
              </div>
              {#if data.canPublishDerivative}
                <Button
                  size="sm"
                  variant="outline"
                  onclick={() =>
                    openGate({
                      sourceKind: item.kind,
                      sourceId: item.id,
                      sourceCommunityId: item.communityId,
                      sourceCommunityTitle: item.communityTitle,
                      origTitle: item.title,
                      origBody: item.body || item.excerpt,
                      origCitations: item.citations,
                      custodyRing: item.custodyRing,
                    })}
                >
                  <Upload size={14} aria-hidden="true" />
                  <span>{m.pustaka_publish_btn()}</span>
                </Button>
              {/if}
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    {#if (filter === 'all' || filter === 'claims') && data.claims.length}
      <div class="pk-group">
        <h3><CheckCircle2 size={15} aria-hidden="true" /><span>{m.pustaka_filter_claims()}</span></h3>
        <ul class="pk-list">
          {#each data.claims as cl (cl.id)}
            <li class="pk-row">
              <div class="pk-row-main">
                <div class="pk-row-top">
                  <strong class="pk-row-title">{cl.subject}</strong>
                  {#if cl.custodyRing}
                    <Badge variant="secondary" title={ringTitle(cl.custodyRing)}>{ringLabel(cl.custodyRing)}</Badge>
                  {/if}
                </div>
                <p class="pk-row-excerpt">{cl.statement}</p>
                <span class="pk-row-meta">{cl.communityTitle}</span>
              </div>
              {#if data.canPublishDerivative}
                <Button
                  size="sm"
                  variant="outline"
                  onclick={() =>
                    openGate({
                      sourceKind: 'claim',
                      sourceId: cl.id,
                      sourceCommunityId: cl.communityId,
                      sourceCommunityTitle: cl.communityTitle,
                      origTitle: cl.subject,
                      origBody: cl.statement,
                      origCitations: cl.citations,
                      custodyRing: cl.custodyRing,
                    })}
                >
                  <Upload size={14} aria-hidden="true" />
                  <span>{m.pustaka_publish_btn()}</span>
                </Button>
              {/if}
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    {#if (filter === 'all' || filter === 'glosses') && data.glosses.length}
      <div class="pk-group">
        <h3><Languages size={15} aria-hidden="true" /><span>{m.pustaka_filter_glosses()}</span></h3>
        <ul class="pk-list">
          {#each data.glosses as gl (gl.id)}
            <li class="pk-row">
              <div class="pk-row-main">
                <div class="pk-row-top">
                  <strong class="pk-row-title">{gl.lemma}</strong>
                  {#if gl.custodyRing}
                    <Badge variant="secondary" title={ringTitle(gl.custodyRing)}>{ringLabel(gl.custodyRing)}</Badge>
                  {/if}
                </div>
                <p class="pk-row-excerpt">{gl.gloss}</p>
                <span class="pk-row-meta">{gl.communityTitle} · {gl.licence}</span>
              </div>
              {#if data.canPublishDerivative}
                <Button
                  size="sm"
                  variant="outline"
                  onclick={() =>
                    openGate({
                      sourceKind: 'kamus',
                      sourceId: gl.id,
                      sourceCommunityId: gl.communityId,
                      sourceCommunityTitle: gl.communityTitle,
                      origTitle: gl.lemma,
                      origBody: `${gl.lemma}: ${gl.gloss}`,
                      origCitations: gl.source.startsWith('https://') ? [gl.source] : [],
                      custodyRing: gl.custodyRing,
                    })}
                >
                  <Upload size={14} aria-hidden="true" />
                  <span>{m.pustaka_publish_btn()}</span>
                </Button>
              {/if}
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    {#if (filter === 'all' || filter === 'datasets') && data.datasets.length}
      <div class="pk-group">
        <h3><Database size={15} aria-hidden="true" /><span>{m.pustaka_filter_datasets()}</span></h3>
        <ul class="pk-list">
          {#each data.datasets as ds (ds.kind + ':' + ds.id)}
            <li class="pk-row">
              <div class="pk-row-main">
                <a class="pk-row-title" href={ds.landingPage}>{ds.title} <ArrowUpRight size={13} aria-hidden="true" /></a>
                {#if ds.description}<p class="pk-row-excerpt">{ds.description}</p>{/if}
                <span class="pk-row-meta">{ds.licence}</span>
              </div>
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    {#if (filter === 'all' || filter === 'derivatives') && data.derivatives.length}
      <div class="pk-group">
        <h3><FileText size={15} aria-hidden="true" /><span>{m.pustaka_filter_derivatives()}</span></h3>
        <ul class="pk-list">
          {#each data.derivatives as dv (dv.derivativeId)}
            <li class="pk-row">
              <div class="pk-row-main">
                <div class="pk-row-top">
                  {#if dv.targetWikiPageId}
                    <a class="pk-row-title" href={'/wiki/' + dv.targetWikiPageId}>{dv.title}</a>
                  {:else}
                    <strong class="pk-row-title">{dv.title}</strong>
                  {/if}
                  <Badge variant="secondary">{dv.nsid}</Badge>
                </div>
                <p class="pk-row-excerpt">{dv.body.slice(0, 180)}</p>
                <span class="pk-row-meta tabular-nums">ID: {dv.derivativeId.slice(0, 8)} · {dv.outboxState}</span>
              </div>
            </li>
          {/each}
        </ul>
      </div>
    {/if}
  {/if}
</section>

<Dialog.Root bind:open={gateOpen}>
  <Dialog.Content class="pk-gate-dialog">
    <Dialog.Header>
      <Dialog.Title>{m.pustaka_gate_title()}</Dialog.Title>
      <Dialog.Description>{m.pustaka_gate_desc()}</Dialog.Description>
    </Dialog.Header>
    {#if candidate}
      <div class="pk-gate-grid">
        <div class="pk-gate-col">
          <div class="pk-gate-col-head">
            <strong>{m.pustaka_gate_original()}</strong>
            {#if candidate.custodyRing}
              <Badge variant="secondary">{ringLabel(candidate.custodyRing)}</Badge>
            {/if}
          </div>
          <p class="pk-gate-meta">{candidate.sourceCommunityTitle}</p>
          <Separator />
          <div class="pk-gate-source-box">
            <p class="pk-gate-source-title">{candidate.origTitle}</p>
            <p class="pk-gate-source-body">{candidate.origBody}</p>
            {#if candidate.origCitations.length}
              <ul class="pk-gate-cit-list">
                {#each candidate.origCitations as c, idx (idx)}
                  <li>{c}</li>
                {/each}
              </ul>
            {/if}
          </div>
        </div>

        <div class="pk-gate-col">
          <div class="pk-gate-col-head">
            <strong>{m.pustaka_gate_derivative()}</strong>
            <Badge variant="secondary">{m.pustaka_gate_new_id()}</Badge>
          </div>
          <p class="pk-gate-meta">{m.pustaka_gate_strip_note()}</p>
          <Separator />
          <div class="pk-gate-form">
            {#if publicTargets.length > 0}
              <div class="pk-field">
                <Label for="pk-target">{m.pustaka_gate_target()}</Label>
                <Choice
                  id="pk-target"
                  value={targetCommunityId}
                  onchange={(v) => (targetCommunityId = v)}
                  items={publicTargets.map((c) => ({ value: c.id, label: c.title }))}
                />
              </div>
            {/if}
            <div class="pk-field">
              <Label for="pk-title">{m.pustaka_gate_title_label()}</Label>
              <Input id="pk-title" bind:value={draftTitle} maxlength={160} />
            </div>
            <div class="pk-field">
              <Label for="pk-body">{m.pustaka_gate_body_label()}</Label>
              <Textarea id="pk-body" bind:value={draftBody} rows={5} />
            </div>
            <div class="pk-field">
              <Label for="pk-cits">{m.pustaka_gate_citations_label()}</Label>
              <Textarea id="pk-cits" bind:value={draftCitations} rows={2} placeholder="https://..." />
            </div>
          </div>
        </div>
      </div>

      {#if gateError}
        <p class="pk-gate-error" role="alert">{gateError}</p>
      {/if}
      {#if lastReceipt}
        <div class="pk-gate-ok" role="status">
          <ShieldCheck size={16} aria-hidden="true" />
          <div>
            <strong>{m.pustaka_gate_done()}</strong>
            <p class="pk-gate-meta tabular-nums">
              {lastReceipt.derivativeId.slice(0, 12)} · {lastReceipt.nsid}
              {#if lastReceipt.targetWikiPageId}
                · <a href={'/wiki/' + lastReceipt.targetWikiPageId}>{m.pustaka_gate_open_public()}</a>
              {/if}
            </p>
          </div>
        </div>
      {/if}

      <Dialog.Footer>
        <Button variant="outline" type="button" onclick={() => (gateOpen = false)}>{m.common_close()}</Button>
        <Button type="button" disabled={publishing || !draftTitle.trim() || !draftBody.trim()} onclick={submitDerivative}>
          <Upload size={14} aria-hidden="true" />
          <span>{m.pustaka_gate_submit()}</span>
        </Button>
      </Dialog.Footer>
    {/if}
  </Dialog.Content>
</Dialog.Root>

<style>
  .pk-panel { display: grid; gap: 18px; padding: 16px 0 24px; }
  .pk-head { display: grid; gap: 12px; }
  .pk-title-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .pk-title-row h2 { margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.015em; }
  .pk-pills { display: flex; flex-wrap: wrap; gap: 6px; }
  .pk-pill {
    display: inline-flex; align-items: center; gap: 6px; min-height: 34px; padding: 0 13px;
    border-radius: var(--r-pill, 999px); border: 1px solid var(--border); background: transparent;
    color: var(--foreground); font-size: 13.5px; font-weight: 550; cursor: pointer;
  }
  .pk-pill:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .pk-pill.active { background: var(--foreground); color: var(--background); border-color: transparent; }
  .pk-empty { margin: 0; color: var(--muted-foreground); font-size: 14.5px; }
  .pk-group { display: grid; gap: 8px; }
  .pk-group h3 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 15px; font-weight: 700; color: var(--foreground); }
  .pk-list { list-style: none; margin: 0; padding: 0; display: grid; }
  .pk-row {
    display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap;
    padding: 12px 0; border-top: 1px solid var(--border);
  }
  .pk-row-main { display: grid; gap: 4px; flex: 1; min-width: 200px; }
  .pk-row-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .pk-row-title { font-size: 15.5px; font-weight: 700; color: var(--foreground); text-decoration: none; display: inline-flex; align-items: center; gap: 4px; }
  a.pk-row-title:hover { text-decoration: underline; }
  .pk-row-excerpt { margin: 0; font-size: 14px; color: color-mix(in oklab, var(--foreground) 78%, transparent); line-height: 1.45; }
  .pk-row-meta { font-size: 12.5px; color: var(--muted-foreground); }
  .pk-gate-grid { display: grid; gap: 16px; grid-template-columns: 1fr; }
  @media (min-width: 720px) { .pk-gate-grid { grid-template-columns: 1fr 1fr; } }
  .pk-gate-col { display: grid; gap: 10px; align-content: start; padding: 14px; border-radius: var(--r-card, 16px); border: 1px solid var(--border); }
  .pk-gate-col-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .pk-gate-meta { margin: 0; font-size: 13px; color: var(--muted-foreground); }
  .pk-gate-source-box { display: grid; gap: 8px; }
  .pk-gate-source-title { margin: 0; font-weight: 700; font-size: 15px; }
  .pk-gate-source-body { margin: 0; font-size: 14px; line-height: 1.5; white-space: pre-wrap; max-height: 220px; overflow: auto; }
  .pk-gate-cit-list { margin: 0; padding-left: 16px; font-size: 12.5px; color: var(--muted-foreground); overflow-wrap: anywhere; }
  .pk-gate-form { display: grid; gap: 10px; }
  .pk-field { display: grid; gap: 5px; }
  .pk-gate-error { margin: 0; font-size: 13.5px; color: var(--destructive); }
  .pk-gate-ok { display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px; border-radius: var(--r-field, 12px); background: var(--secondary); font-size: 13.5px; }
  :global(.pk-gate-dialog) {
    width: min(760px, calc(100vw - 24px));
    max-width: min(760px, calc(100vw - 24px));
    max-height: 90dvh;
    overflow-y: auto;
  }
</style>
