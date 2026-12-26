<script lang="ts">
  import {
    ArrowUpRight,
    BookOpen,
    CheckCircle2,
    ChevronDown,
    Database,
    FileText,
    Languages,
    LockKeyhole,
    Search,
    ShieldCheck,
    Upload,
  } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Badge } from '$lib/components/ui/badge/index.js'
  import * as Dialog from '$lib/components/ui/dialog/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import { Separator } from '$lib/components/ui/separator/index.js'
  import { Skeleton } from '$lib/components/ui/skeleton/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import Choice from '../../components/Choice.svelte'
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
  let query = $state('')
  let expandedKey = $state('')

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
  const q = $derived(query.trim().toLowerCase())
  const filteredWiki = $derived(
    (data?.wiki ?? []).filter(
      (i) => !q || i.title.toLowerCase().includes(q) || i.excerpt.toLowerCase().includes(q) || i.communityTitle.toLowerCase().includes(q),
    ),
  )
  const filteredClaims = $derived(
    (data?.claims ?? []).filter(
      (i) => !q || i.subject.toLowerCase().includes(q) || i.statement.toLowerCase().includes(q) || i.communityTitle.toLowerCase().includes(q),
    ),
  )
  const filteredGlosses = $derived(
    (data?.glosses ?? []).filter(
      (i) => !q || i.lemma.toLowerCase().includes(q) || i.gloss.toLowerCase().includes(q) || i.communityTitle.toLowerCase().includes(q),
    ),
  )
  const filteredDatasets = $derived(
    (data?.datasets ?? []).filter(
      (i) => !q || i.title.toLowerCase().includes(q) || i.description.toLowerCase().includes(q),
    ),
  )
  const filteredDerivatives = $derived(
    (data?.derivatives ?? []).filter(
      (i) => !q || i.title.toLowerCase().includes(q) || i.body.toLowerCase().includes(q),
    ),
  )
  const visibleMatches = $derived(
    (filter === 'all' || filter === 'wiki' ? filteredWiki.length : 0) +
      (filter === 'all' || filter === 'claims' ? filteredClaims.length : 0) +
      (filter === 'all' || filter === 'glosses' ? filteredGlosses.length : 0) +
      (filter === 'all' || filter === 'datasets' ? filteredDatasets.length : 0) +
      (filter === 'all' || filter === 'derivatives' ? filteredDerivatives.length : 0),
  )

  function storageLabel(ring: CustodyRing): string {
    if (ring === '1B') return m.ring_1b_short()
    if (ring === '0') return m.ring_0_short()
    return m.ring_1a_short()
  }

  function storageTitle(ring: CustodyRing): string {
    if (ring === '1B') return m.ring_1b_title()
    if (ring === '0') return m.ring_0_title()
    return m.ring_1a_title()
  }

  function toggleExpand(key: string) {
    expandedKey = expandedKey === key ? '' : key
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
  {#if data && totalCount > 0}
    <div class="pk-controls">
      <div class="pk-search-wrap">
        <Search size={15} class="pk-search-icon" aria-hidden="true" />
        <Input
          type="search"
          bind:value={query}
          placeholder={m.pustaka_search_placeholder()}
          aria-label={m.pustaka_search_placeholder()}
          class="pk-search-input"
        />
      </div>
      <div class="pk-pills" role="tablist" aria-label={m.pustaka_title()}>
        <button type="button" role="tab" aria-selected={filter === 'all'} class="pk-pill" class:active={filter === 'all'} onclick={() => (filter = 'all')}>
          {m.pustaka_filter_all()} <span class="tabular-nums">{totalCount}</span>
        </button>
        {#if data.counts.wiki > 0}
          <button type="button" role="tab" aria-selected={filter === 'wiki'} class="pk-pill" class:active={filter === 'wiki'} onclick={() => (filter = 'wiki')}>
            {m.pustaka_filter_wiki()} <span class="tabular-nums">{data.counts.wiki}</span>
          </button>
        {/if}
        {#if data.counts.claims > 0}
          <button type="button" role="tab" aria-selected={filter === 'claims'} class="pk-pill" class:active={filter === 'claims'} onclick={() => (filter = 'claims')}>
            {m.pustaka_filter_claims()} <span class="tabular-nums">{data.counts.claims}</span>
          </button>
        {/if}
        {#if data.counts.glosses > 0}
          <button type="button" role="tab" aria-selected={filter === 'glosses'} class="pk-pill" class:active={filter === 'glosses'} onclick={() => (filter = 'glosses')}>
            {m.pustaka_filter_glosses()} <span class="tabular-nums">{data.counts.glosses}</span>
          </button>
        {/if}
        {#if data.counts.datasets > 0}
          <button type="button" role="tab" aria-selected={filter === 'datasets'} class="pk-pill" class:active={filter === 'datasets'} onclick={() => (filter = 'datasets')}>
            {m.pustaka_filter_datasets()} <span class="tabular-nums">{data.counts.datasets}</span>
          </button>
        {/if}
        {#if data.counts.derivatives > 0}
          <button type="button" role="tab" aria-selected={filter === 'derivatives'} class="pk-pill" class:active={filter === 'derivatives'} onclick={() => (filter = 'derivatives')}>
            {m.pustaka_filter_derivatives()} <span class="tabular-nums">{data.counts.derivatives}</span>
          </button>
        {/if}
      </div>
    </div>
  {/if}

  {#if pending}
    <div class="pk-skeleton" role="status" aria-label={m.loading_content()}>
      {#each [0, 1, 2] as idx (idx)}
        <div class="pk-skeleton-row">
          <Skeleton class="h-4 w-2/3 rounded-sm" />
          <Skeleton class="h-3.5 w-full rounded-sm" />
          <Skeleton class="h-3 w-1/3 rounded-sm" />
        </div>
      {/each}
    </div>
  {:else if error}
    <p class="pk-empty" role="alert">{error}</p>
  {:else if !data || totalCount === 0}
    <p class="pk-empty">{m.pustaka_empty()}</p>
  {:else if visibleMatches === 0}
    <p class="pk-empty">{m.pustaka_no_matches()}</p>
  {:else}
    {#if (filter === 'all' || filter === 'wiki') && filteredWiki.length}
      <div class="pk-group">
        <div class="pk-group-head">
          <BookOpen size={14} aria-hidden="true" />
          <h3>{m.pustaka_filter_wiki()}</h3>
          <span class="tabular-nums">{filteredWiki.length}</span>
        </div>
        <ul class="pk-list">
          {#each filteredWiki as item (item.kind + ':' + item.id)}
            {@const rowKey = 'w:' + item.kind + ':' + item.id}
            {@const isOpen = expandedKey === rowKey}
            <li class="pk-row">
              <div class="pk-row-main">
                {#if item.kind === 'wiki'}
                  <a class="pk-row-title" href={'/wiki/' + item.id}>
                    <span>{item.title}</span>
                    <ArrowUpRight size={14} class="pk-row-arrow" aria-hidden="true" />
                  </a>
                {:else}
                  <button type="button" class="pk-row-toggle" aria-expanded={isOpen} onclick={() => toggleExpand(rowKey)}>
                    <span class="pk-row-title">{item.title}</span>
                    <ChevronDown size={15} class={'pk-chevron' + (isOpen ? ' open' : '')} aria-hidden="true" />
                  </button>
                {/if}
                {#if isOpen && item.body}
                  <p class="pk-row-body">{item.body}</p>
                {:else if item.excerpt}
                  <p class="pk-row-excerpt">{item.excerpt}</p>
                {/if}
                <div class="pk-row-meta">
                  {#if item.custodyRing}
                    <span class="pk-meta-private" title={storageTitle(item.custodyRing)}>
                      <LockKeyhole size={11} aria-hidden="true" />
                      {item.communityTitle} · {storageLabel(item.custodyRing)}
                    </span>
                  {:else}
                    <span>{item.communityTitle}</span>
                  {/if}
                </div>
              </div>
              {#if data.canPublishDerivative && item.visibility !== 'public'}
                <Button
                  size="sm"
                  variant="ghost"
                  class="pk-pub-btn"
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

    {#if (filter === 'all' || filter === 'claims') && filteredClaims.length}
      <div class="pk-group">
        <div class="pk-group-head">
          <CheckCircle2 size={14} aria-hidden="true" />
          <h3>{m.pustaka_filter_claims()}</h3>
          <span class="tabular-nums">{filteredClaims.length}</span>
        </div>
        <ul class="pk-list">
          {#each filteredClaims as cl (cl.id)}
            {@const rowKey = 'c:' + cl.id}
            {@const isOpen = expandedKey === rowKey}
            <li class="pk-row">
              <div class="pk-row-main">
                <button type="button" class="pk-row-toggle" aria-expanded={isOpen} onclick={() => toggleExpand(rowKey)}>
                  <span class="pk-row-title">{cl.subject}</span>
                  <ChevronDown size={15} class={'pk-chevron' + (isOpen ? ' open' : '')} aria-hidden="true" />
                </button>
                <p class={isOpen ? 'pk-row-body' : 'pk-row-excerpt'}>{cl.statement}</p>
                <div class="pk-row-meta">
                  {#if cl.custodyRing}
                    <span class="pk-meta-private" title={storageTitle(cl.custodyRing)}>
                      <LockKeyhole size={11} aria-hidden="true" />
                      {cl.communityTitle} · {storageLabel(cl.custodyRing)}
                    </span>
                  {:else}
                    <span>{cl.communityTitle}</span>
                  {/if}
                </div>
              </div>
              {#if data.canPublishDerivative && cl.visibility !== 'public'}
                <Button
                  size="sm"
                  variant="ghost"
                  class="pk-pub-btn"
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

    {#if (filter === 'all' || filter === 'glosses') && filteredGlosses.length}
      <div class="pk-group">
        <div class="pk-group-head">
          <Languages size={14} aria-hidden="true" />
          <h3>{m.pustaka_filter_glosses()}</h3>
          <span class="tabular-nums">{filteredGlosses.length}</span>
        </div>
        <ul class="pk-list">
          {#each filteredGlosses as gl (gl.id)}
            <li class="pk-row">
              <div class="pk-row-main">
                <div class="pk-gloss-line">
                  <strong class="pk-row-title">{gl.lemma}</strong>
                  {#if gl.pos}<span class="pk-gloss-pos">{gl.pos}</span>{/if}
                </div>
                <p class="pk-row-excerpt">{gl.gloss}</p>
                <div class="pk-row-meta">
                  {#if gl.custodyRing}
                    <span class="pk-meta-private" title={storageTitle(gl.custodyRing)}>
                      <LockKeyhole size={11} aria-hidden="true" />
                      {gl.communityTitle} · {storageLabel(gl.custodyRing)}
                    </span>
                  {:else}
                    <span>{gl.communityTitle} · {gl.licence}</span>
                  {/if}
                </div>
              </div>
              {#if data.canPublishDerivative && gl.visibility !== 'public'}
                <Button
                  size="sm"
                  variant="ghost"
                  class="pk-pub-btn"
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

    {#if (filter === 'all' || filter === 'datasets') && filteredDatasets.length}
      <div class="pk-group">
        <div class="pk-group-head">
          <Database size={14} aria-hidden="true" />
          <h3>{m.pustaka_filter_datasets()}</h3>
          <span class="tabular-nums">{filteredDatasets.length}</span>
        </div>
        <ul class="pk-list">
          {#each filteredDatasets as ds (ds.kind + ':' + ds.id)}
            <li class="pk-row">
              <div class="pk-row-main">
                <a class="pk-row-title" href={ds.landingPage}>
                  <span>{ds.title}</span>
                  <ArrowUpRight size={14} class="pk-row-arrow" aria-hidden="true" />
                </a>
                {#if ds.description}<p class="pk-row-excerpt">{ds.description}</p>{/if}
                <div class="pk-row-meta"><span>{ds.licence}</span></div>
              </div>
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    {#if (filter === 'all' || filter === 'derivatives') && filteredDerivatives.length}
      <div class="pk-group">
        <div class="pk-group-head">
          <FileText size={14} aria-hidden="true" />
          <h3>{m.pustaka_filter_derivatives()}</h3>
          <span class="tabular-nums">{filteredDerivatives.length}</span>
        </div>
        <ul class="pk-list">
          {#each filteredDerivatives as dv (dv.derivativeId)}
            <li class="pk-row">
              <div class="pk-row-main">
                {#if dv.targetWikiPageId}
                  <a class="pk-row-title" href={'/wiki/' + dv.targetWikiPageId}>
                    <span>{dv.title}</span>
                    <ArrowUpRight size={14} class="pk-row-arrow" aria-hidden="true" />
                  </a>
                {:else}
                  <strong class="pk-row-title">{dv.title}</strong>
                {/if}
                <p class="pk-row-excerpt">{dv.body.slice(0, 180)}</p>
                <div class="pk-row-meta tabular-nums">
                  <span>{dv.nsid} · {dv.derivativeId.slice(0, 8)} · {dv.outboxState}</span>
                </div>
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
              <Badge variant="secondary">{storageLabel(candidate.custodyRing)}</Badge>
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
  .pk-panel { display: grid; gap: 20px; padding: 16px 20px 28px; }
  @media (max-width: 640px) { .pk-panel { padding: 14px 16px 28px; } }
  .pk-controls { display: grid; gap: 10px; }
  .pk-search-wrap { position: relative; display: flex; align-items: center; }
  :global(.pk-search-icon) { position: absolute; left: 12px; color: var(--muted-foreground); pointer-events: none; }
  :global(.pk-search-input) { padding-left: 34px !important; border-radius: var(--r-pill, 999px) !important; height: 38px !important; }
  .pk-pills {
    display: flex; flex-wrap: nowrap; gap: 6px; overflow-x: auto; scrollbar-width: none;
    padding-bottom: 2px;
    -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 20px), transparent);
    mask-image: linear-gradient(to right, #000 calc(100% - 20px), transparent);
  }
  .pk-pills::-webkit-scrollbar { display: none; }
  .pk-pill {
    flex: 0 0 auto; display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 12px;
    border-radius: var(--r-pill, 999px); border: 1px solid var(--border); background: transparent;
    color: var(--foreground); font-size: 13px; font-weight: 550; cursor: pointer; white-space: nowrap;
  }
  .pk-pill:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .pk-pill.active { background: var(--foreground); color: var(--background); border-color: transparent; }
  .pk-skeleton { display: grid; gap: 16px; padding: 8px 0; }
  .pk-skeleton-row { display: grid; gap: 7px; padding-top: 12px; border-top: 1px solid var(--border); }
  .pk-empty { margin: 0; padding: 20px 0; color: var(--muted-foreground); font-size: 14.5px; }
  .pk-group { display: grid; gap: 4px; }
  .pk-group-head {
    display: flex; align-items: center; gap: 7px; padding: 4px 0 6px;
    color: var(--muted-foreground); font-size: 12.5px; font-weight: 600;
  }
  .pk-group-head h3 { margin: 0; font-size: 12.5px; font-weight: 650; color: var(--muted-foreground); }
  .pk-group-head span { margin-left: auto; font-size: 12px; }
  .pk-list { list-style: none; margin: 0; padding: 0; display: grid; }
  .pk-row {
    display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
    margin-inline: -10px; padding: 13px 10px; border-top: 1px solid var(--surface-hairline, var(--border));
    border-radius: var(--r-field, 12px); transition: background-color 140ms ease;
  }
  .pk-row:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .pk-row-main { display: grid; gap: 4px; flex: 1; min-width: 0; }
  .pk-row-toggle {
    display: flex; align-items: center; gap: 6px; padding: 0; border: 0; background: transparent;
    text-align: left; cursor: pointer; color: inherit; width: 100%;
  }
  .pk-row-title {
    font-size: 15px; font-weight: 700; color: var(--foreground); text-decoration: none;
    display: inline-flex; align-items: center; gap: 5px; line-height: 1.35;
  }
  a.pk-row-title:hover span { text-decoration: underline; text-underline-offset: 2px; }
  :global(.pk-row-arrow) { color: var(--muted-foreground); flex-shrink: 0; }
  :global(.pk-chevron) { color: var(--muted-foreground); flex-shrink: 0; transition: transform 160ms ease; }
  :global(.pk-chevron.open) { transform: rotate(180deg); }
  .pk-gloss-line { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
  .pk-gloss-pos { font-size: 12px; font-style: italic; color: var(--muted-foreground); }
  .pk-row-excerpt {
    margin: 0; font-size: 14px; color: color-mix(in oklab, var(--foreground) 78%, transparent); line-height: 1.45;
    display: -webkit-box; line-clamp: 2; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  }
  .pk-row-body { margin: 2px 0 0; font-size: 14px; color: var(--foreground); line-height: 1.55; white-space: pre-wrap; }
  .pk-row-meta { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted-foreground); padding-top: 2px; }
  .pk-meta-private { display: inline-flex; align-items: center; gap: 4px; }
  :global(.pk-pub-btn) { flex-shrink: 0; color: var(--muted-foreground) !important; }
  :global(.pk-pub-btn:hover) { color: var(--foreground) !important; }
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
