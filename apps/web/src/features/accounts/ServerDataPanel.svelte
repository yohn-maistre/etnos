<script lang="ts">
  import { ArrowRightLeft, Check, Copy, Download, KeyRound, Plus, Server, Terminal, Trash2 } from '@lucide/svelte'
  import { Badge } from '$lib/components/ui/badge/index.js'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import { Separator } from '$lib/components/ui/separator/index.js'
  import Choice from '../../components/Choice.svelte'
  import { request, type Auth, type Capabilities } from '../../lib/api'
  import { notify } from '../../lib/notifications.svelte'
  import { m } from '../../paraglide/messages.js'

  type PairedNode = {
    id: string
    label: string
    origin: string
    mode: 'home' | 'node'
    nodeDid: string | null
    lastHandoffAt: number | null
    created: number
    hasSharedSecret: boolean
  }

  type NodesResponse = {
    nodes: PairedNode[]
    currentMode: 'home' | 'node'
    currentOrigin: string
  }

  type HandoffResult = {
    token: string
    targetOrigin: string
    label: string
    mode: 'home' | 'node'
    expiresAt: number
    ttlSeconds: number
    handoffUrl: string
  }

  let { auth }: { auth: Auth } = $props()

  let cap = $state<Capabilities | null>(null)
  let nodes = $state<PairedNode[]>([])
  let currentMode = $state<'home' | 'node'>('home')
  let currentOrigin = $state(typeof location === 'undefined' ? 'https://etnos.space' : location.origin)
  let busy = $state(false)
  let error = $state('')

  // Pair form
  let pairLabel = $state('')
  let pairOrigin = $state('')
  let pairMode = $state<'node' | 'home'>('node')
  let pairSecret = $state('')
  let oneTimeSecret = $state('')
  let handoff = $state<HandoffResult | null>(null)
  let oneTimeCliToken = $state('')
  let copiedKey = $state('')

  const cliSnippet = $derived(
    `etnos node init --mode=node --timezone=${cap?.timezone || 'Asia/Jayapura'}\netnos node up --mode=node\netnos node pair ${currentOrigin} --label "etnos"\netnos node export --out arsip.etnos.json`,
  )

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value)
      copiedKey = key
      setTimeout(() => {
        if (copiedKey === key) copiedKey = ''
      }, 2000)
    } catch {
      notify(m.common_not_saved())
    }
  }

  async function loadAll(signal?: AbortSignal) {
    try {
      const c = await request<Capabilities>('/v1/capabilities', undefined, signal, true)
      if (!signal?.aborted) {
        cap = c
        if (c.nodeMode) currentMode = c.nodeMode
      }
      if (auth.actor && auth.actor.kind === 'human') {
        const res = await request<NodesResponse>('/v1/account/nodes', undefined, signal, true)
        if (!signal?.aborted) {
          nodes = res.nodes
          currentMode = res.currentMode
          currentOrigin = res.currentOrigin
        }
      }
    } catch {
      // Quiet fallback when signed out
    }
  }

  $effect(() => {
    const ctrl = new AbortController()
    void auth.actor?.id
    void loadAll(ctrl.signal)
    return () => ctrl.abort()
  })

  async function addNode(e: Event) {
    e.preventDefault()
    if (busy || !pairLabel.trim() || !pairOrigin.trim()) return
    busy = true
    error = ''
    oneTimeSecret = ''
    try {
      const res = await request<PairedNode & { sharedSecret?: string }>('/v1/account/nodes', {
        label: pairLabel.trim(),
        origin: pairOrigin.trim(),
        mode: pairMode,
        ...(pairSecret.trim() ? { sharedSecret: pairSecret.trim() } : {}),
      })
      if (res.sharedSecret) oneTimeSecret = res.sharedSecret
      pairLabel = ''
      pairOrigin = ''
      pairSecret = ''
      await loadAll()
    } catch (err) {
      error = err instanceof Error ? err.message : m.common_not_saved()
    } finally {
      busy = false
    }
  }

  async function removeNode(nodeId: string) {
    if (busy) return
    busy = true
    error = ''
    try {
      const res = await fetch(`/v1/account/nodes/${encodeURIComponent(nodeId)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      })
      if (!res.ok) throw new Error(m.common_not_saved())
      if (handoff?.targetOrigin && nodes.find((n) => n.id === nodeId)?.origin === handoff.targetOrigin) {
        handoff = null
      }
      await loadAll()
    } catch (err) {
      error = err instanceof Error ? err.message : m.common_not_saved()
    } finally {
      busy = false
    }
  }

  async function issueSwitch(nodeId: string) {
    if (busy) return
    busy = true
    error = ''
    handoff = null
    try {
      handoff = await request<HandoffResult>(`/v1/account/nodes/${encodeURIComponent(nodeId)}/handoff`, {})
    } catch (err) {
      error = err instanceof Error ? err.message : m.common_not_saved()
    } finally {
      busy = false
    }
  }

  async function downloadBundle() {
    if (busy) return
    busy = true
    error = ''
    try {
      const bundle = await request<Record<string, unknown>>('/v1/ontology/bundle')
      const blob = new Blob([JSON.stringify(bundle, null, 2) + '\n'], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `etnos-bundle-${new Date().toISOString().slice(0, 10)}.etnos.json`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      error = err instanceof Error ? err.message : m.common_not_saved()
    } finally {
      busy = false
    }
  }

  async function mintCliToken() {
    if (busy) return
    busy = true
    error = ''
    try {
      const res = await request<{ token: string }>('/v1/account/cli-token', {})
      oneTimeCliToken = res.token
    } catch (err) {
      error = err instanceof Error ? err.message : m.common_not_saved()
    } finally {
      busy = false
    }
  }
</script>

<section class="sd-panel" aria-labelledby="sd-heading">
  <div class="sd-head">
    <div class="sd-title-row">
      <Server size={18} aria-hidden="true" />
      <h2 id="sd-heading">{m.server_data_title()}</h2>
      <Badge variant="secondary">{cap?.custodyRing === '1B' ? m.ring_1b_short() : m.ring_1a_short()}</Badge>
    </div>
    <p class="sd-hint">{m.server_data_hint()}</p>
    <div class="sd-status-line">
      <span>{currentMode === 'node' ? m.server_mode_node() : m.server_mode_home()}</span>
      <span>·</span>
      <code>{currentOrigin}</code>
      {#if cap?.timezone}
        <span>·</span>
        <span>{cap.timezone}</span>
      {/if}
    </div>
  </div>

  <Separator />

  {#if auth.actor && auth.actor.kind === 'human'}
    <div class="sd-section">
      <h3><ArrowRightLeft size={15} aria-hidden="true" /><span>{m.server_paired_title()}</span></h3>
      {#if nodes.length === 0}
        <p class="sd-hint">{m.server_paired_empty()}</p>
      {:else}
        <ul class="sd-node-list">
          {#each nodes as node (node.id)}
            <li class="sd-node-row">
              <div class="sd-node-meta">
                <div class="sd-node-top">
                  <strong>{node.label}</strong>
                  <Badge variant="secondary">{node.mode === 'node' ? 'Node Aksara' : 'ETNOS Home'}</Badge>
                </div>
                <code>{node.origin}</code>
              </div>
              <div class="sd-node-actions">
                <Button size="sm" variant="default" disabled={busy} onclick={() => issueSwitch(node.id)}>
                  {m.server_pair_switch()}
                </Button>
                <Button size="icon-sm" variant="ghost" aria-label={m.server_pair_remove()} disabled={busy} onclick={() => removeNode(node.id)}>
                  <Trash2 size={14} aria-hidden="true" />
                </Button>
              </div>
            </li>
          {/each}
        </ul>
      {/if}

      {#if handoff}
        <div class="sd-box" role="status">
          <strong>{handoff.label} ({handoff.targetOrigin})</strong>
          <p class="sd-hint">{m.server_handoff_ready({ seconds: handoff.ttlSeconds })}</p>
          <div class="sd-inline-actions">
            <Button size="sm" variant="outline" onclick={() => copyText('handoff', handoff!.token)}>
              {#if copiedKey === 'handoff'}<Check size={14} aria-hidden="true" />{m.se_copied()}{:else}<Copy size={14} aria-hidden="true" />{m.se_copy()} token{/if}
            </Button>
            <Button size="sm" variant="default" href={handoff.handoffUrl} target="_blank" rel="noreferrer">
              {m.server_pair_switch()}
            </Button>
          </div>
        </div>
      {/if}

      {#if oneTimeSecret}
        <div class="sd-box" role="status">
          <p class="sd-hint">{m.server_pair_secret_once()}</p>
          <div class="sd-code-row">
            <code>{oneTimeSecret}</code>
            <Button size="sm" variant="outline" onclick={() => copyText('secret', oneTimeSecret)}>
              {#if copiedKey === 'secret'}<Check size={14} aria-hidden="true" />{m.se_copied()}{:else}<Copy size={14} aria-hidden="true" />{m.se_copy()}{/if}
            </Button>
          </div>
        </div>
      {/if}

      <form class="sd-form" onsubmit={addNode}>
        <div class="sd-form-grid">
          <div class="sd-field">
            <Label for="sd-label">{m.server_pair_label()}</Label>
            <Input id="sd-label" bind:value={pairLabel} placeholder={m.server_pair_label_ph()} required maxlength={80} />
          </div>
          <div class="sd-field">
            <Label for="sd-origin">{m.server_pair_origin()}</Label>
            <Input id="sd-origin" bind:value={pairOrigin} placeholder={m.server_pair_origin_ph()} required />
          </div>
        </div>
        <div class="sd-form-grid">
          <div class="sd-field">
            <Label for="sd-mode">{m.server_pair_mode()}</Label>
            <Choice
              id="sd-mode"
              value={pairMode}
              onchange={(v) => (pairMode = v === 'home' ? 'home' : 'node')}
              items={[
                { value: 'node', label: `Node Aksara (${m.ring_1b_short()})` },
                { value: 'home', label: `ETNOS Home (${m.ring_1a_short()})` },
              ]}
            />
          </div>
          <div class="sd-field">
            <Label for="sd-secret">{m.server_pair_secret()}</Label>
            <Input id="sd-secret" type="password" bind:value={pairSecret} autocomplete="off" />
          </div>
        </div>
        <div>
          <Button type="submit" size="sm" variant="outline" disabled={busy || !pairLabel.trim() || !pairOrigin.trim()}>
            <Plus size={14} aria-hidden="true" />
            <span>{m.server_pair_add()}</span>
          </Button>
        </div>
      </form>
    </div>

    <Separator />
  {/if}

  <div class="sd-section">
    <h3><Download size={15} aria-hidden="true" /><span>{m.server_bundle_title()}</span></h3>
    <p class="sd-hint">{m.server_bundle_hint()}</p>
    <div>
      <Button type="button" size="sm" variant="outline" disabled={busy} onclick={downloadBundle}>
        <Download size={14} aria-hidden="true" />
        <span>{m.server_bundle_download()}</span>
      </Button>
    </div>
  </div>

  <Separator />

  <div class="sd-section">
    <h3><Terminal size={15} aria-hidden="true" /><span>{m.server_cli_title()}</span></h3>
    <p class="sd-hint">{m.server_cli_hint()}</p>
    <pre class="sd-pre"><code>{cliSnippet}</code></pre>
    <div class="sd-inline-actions">
      <Button type="button" size="sm" variant="outline" onclick={() => copyText('cli', cliSnippet)}>
        {#if copiedKey === 'cli'}<Check size={14} aria-hidden="true" />{m.se_copied()}{:else}<Copy size={14} aria-hidden="true" />{m.se_copy()}{/if}
      </Button>
      {#if auth.actor && auth.actor.kind === 'human'}
        <Button type="button" size="sm" variant="outline" disabled={busy} onclick={mintCliToken}>
          <KeyRound size={14} aria-hidden="true" />
          <span>{m.server_cli_mint()}</span>
        </Button>
      {/if}
    </div>
    {#if oneTimeCliToken}
      <div class="sd-box" role="status">
        <p class="sd-hint">{m.server_cli_token_once()}</p>
        <div class="sd-code-row">
          <code>{oneTimeCliToken}</code>
          <Button size="sm" variant="outline" onclick={() => copyText('clitok', oneTimeCliToken)}>
            {#if copiedKey === 'clitok'}<Check size={14} aria-hidden="true" />{m.se_copied()}{:else}<Copy size={14} aria-hidden="true" />{m.se_copy()}{/if}
          </Button>
          <Button size="sm" variant="ghost" onclick={() => (oneTimeCliToken = '')}>{m.common_close()}</Button>
        </div>
      </div>
    {/if}
  </div>

  {#if error}<p class="sd-error" role="alert">{error}</p>{/if}
</section>

<style>
  .sd-panel { display: grid; gap: 16px; padding: 14px 0; }
  .sd-head { display: grid; gap: 6px; }
  .sd-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .sd-title-row h2 { margin: 0; font-size: 16px; font-weight: 700; }
  .sd-hint { margin: 0; font-size: 13.5px; color: var(--muted-foreground); line-height: 1.45; }
  .sd-status-line { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 13px; color: var(--muted-foreground); }
  .sd-status-line code { font-size: 12.5px; color: var(--foreground); }
  .sd-section { display: grid; gap: 10px; }
  .sd-section h3 { display: flex; align-items: center; gap: 7px; margin: 0; font-size: 14.5px; font-weight: 700; }
  .sd-node-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .sd-node-row {
    display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
    padding: 10px 12px; border-radius: var(--r-field, 12px); border: 1px solid var(--border);
  }
  .sd-node-meta { display: grid; gap: 3px; min-width: 0; }
  .sd-node-meta code { font-size: 12.5px; color: var(--muted-foreground); overflow-wrap: anywhere; }
  .sd-node-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .sd-node-actions { display: flex; align-items: center; gap: 6px; }
  .sd-form { display: grid; gap: 10px; }
  .sd-form-grid { display: grid; gap: 10px; grid-template-columns: 1fr; }
  @media (min-width: 640px) { .sd-form-grid { grid-template-columns: 1fr 1fr; } }
  .sd-field { display: grid; gap: 4px; }
  .sd-box { display: grid; gap: 8px; padding: 12px; border-radius: var(--r-field, 12px); background: var(--secondary); }
  .sd-code-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .sd-code-row code { font-size: 12.5px; overflow-wrap: anywhere; flex: 1; }
  .sd-inline-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .sd-pre {
    margin: 0; padding: 12px; border-radius: var(--r-field, 12px); border: 1px solid var(--border);
    background: var(--secondary); font-size: 12.5px; line-height: 1.5; overflow-x: auto;
  }
  .sd-error { margin: 0; font-size: 13.5px; color: var(--destructive); }
</style>
