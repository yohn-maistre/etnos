<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  // Periksa: a strip at the top of a community page that opens a deck of claims to check. On phones the deck
  // fills the screen; on wider screens it is a dialog over a blurred page. Every swipe has a button and a key.
  import { onMount, tick } from 'svelte'
  import { Dialog } from 'bits-ui'
  import { Check, X, ChevronDown, PencilLine, ListChecks } from '@lucide/svelte'
  import { request } from '../../lib/api'

  type ClaimReasonSummary = { authorityDid: string | null; reasonCode: string; count: number; precedentUris?: string[] }
  type Claim = { id: string; kind: string; subject: string; statement: string; evidence: { text: string; source?: string }[]; proposer: { name: string; kind: string }; state: string; origin?: string; reasons?: ClaimReasonSummary[]; ask?: Ask }
  type Queue = { quorum: number; waiting: number; claims: Claim[] }
  // With source "kamus" the deck shows the Kamus questions of a community (src/kamus/kamus-ask.ts): seed meanings, forms,
  // meanings from translations, frequent new words and others' answers. Each card also takes a word class and a
  // written correction, and answers go to the Kamus, which keeps them in Periksa claims.
  type Ask = { key: string; kind: string; form: string; text: string; gloss: string; wordClass: string; source: string; licence: string; examples: { postId: string; text: string }[] }
  // `then` offers a next deck on the finished screen, so one notice can lead through both queues (KamusTop).
  // `onQueue` reports how many cards wait after each load.
  let { communityId, onChanged, source = 'periksa', strip = true, then = null, onQueue }: { communityId: string; onChanged?: () => void; source?: 'periksa' | 'kamus'; strip?: boolean; then?: { label: string; run: () => void } | null; onQueue?: (waiting: number) => void } = $props()
  const KAMUS_CLASSES: [string, string][] = [['benda', m.kt_noun()], ['kerja', m.kt_verb()], ['sifat', m.kt_adjective()], ['lainnya', m.kt_other()]]
  const PERIKSA_REASONS: [string, () => string][] = [
    ['source-verified', () => m.pk_reason_source_verified()],
    ['firsthand-witness', () => m.pk_reason_firsthand_witness()],
    ['oral-tradition', () => m.pk_reason_oral_tradition()],
    ['needs-local-elder', () => m.pk_reason_needs_local_elder()],
    ['contradicts-source', () => m.pk_reason_contradicts_source()],
    ['missing-evidence', () => m.pk_reason_missing_evidence()],
    ['out-of-scope', () => m.pk_reason_out_of_scope()],
  ]
  const reasonLabel = (code: string) => PERIKSA_REASONS.find(([k]) => k === code)?.[1]() ?? code
  let chosenClass = $state('')
  let selectedReason = $state('')

  const KIND: Record<string, string> = { word: m.pk_kind_word(), sense: m.pk_kind_sense(), grammar: m.pk_kind_grammar(), name: m.pk_kind_name(), place: m.pk_kind_place(), date: m.pk_kind_date(), wiki: m.pk_kind_wiki(), other: m.kt_other() }
  const MEANING: Record<string, string> = {
    word: m.pk_help_word(),
    sense: m.pk_help_sense(),
    grammar: m.pk_help_grammar(),
    name: m.pk_help_name(),
    place: m.pk_help_place(),
    date: m.pk_help_date(),
    wiki: m.pk_help_wiki(),
    other: m.pk_help_other(),
  }

  let queue = $state<Queue | null>(null),
    open = $state(false),
    index = $state(0),
    answered = $state(0),
    busy = $state(false),
    error = $state(''),
    writing = $state(false),
    own = $state(''),
    dx = $state(0),
    dy = $state(0),
    leaving = $state<'' | 'right' | 'left' | 'up' | 'down'>(''),
    dragging = false,
    start = { x: 0, y: 0 },
    ownField = $state<HTMLTextAreaElement | null>(null)
  const current = $derived(queue?.claims[index] ?? null)
  const total = $derived((queue?.waiting ?? 0))
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

  async function load() {
    try {
      if (source === 'kamus') {
        const r = await request<{ quorum: number; open: number; cards: Ask[] }>('/v1/communities/' + encodeURIComponent(communityId) + '/kamus/questions', undefined, undefined, true)
        queue = { quorum: r.quorum, waiting: r.cards.length, claims: r.cards.map((a) => ({ id: a.key, kind: 'word', subject: a.form, statement: a.kind === 'frequent' ? m.pk_frequent() : a.text, evidence: a.examples.map((e) => ({ text: e.text })), proposer: { name: a.source, kind: 'source' }, state: 'open', ask: a })) }
      } else queue = await request<Queue>('/v1/communities/' + encodeURIComponent(communityId) + '/periksa', undefined, undefined, true)
      onQueue?.(queue?.waiting ?? 0)
    } catch { queue = null; onQueue?.(0) }
  }
  export async function begin() { if (source === 'kamus') await load(); index = 0; answered = 0; error = ''; writing = false; own = ''; chosenClass = ''; selectedReason = ''; open = true }
  async function post(claim: Claim, answer: 'yes' | 'no' | 'other' | 'skip', text?: string) {
    if (claim.ask) return request('/v1/communities/' + encodeURIComponent(communityId) + '/kamus/answer', { key: claim.ask.key, form: claim.ask.form, answer, ...(text ? { text } : {}), ...(chosenClass ? { wordClass: chosenClass } : {}) })
    if (answer === 'skip') return
    return request('/v1/claims/' + claim.id + '/answer', { answer, ...(text ? { text } : {}), ...(selectedReason ? { reasonCode: selectedReason } : {}) })
  }
  async function finish() { open = false; await load(); if (answered) onChanged?.() }

  async function send(answer: 'yes' | 'no' | 'other' | 'skip') {
    if (!current || busy) return
    if (current.ask?.kind === 'frequent' && (answer === 'yes' || answer === 'no')) return
    if (answer === 'other') { writing = true; await tick(); ownField?.focus(); return }
    busy = true; error = ''
    leaving = answer === 'yes' ? 'right' : answer === 'no' ? 'left' : 'down'
    try {
      await post(current, answer); if (answer !== 'skip') answered++
      await new Promise((r) => setTimeout(r, reduce ? 0 : 180))
      next()
    } catch (e) { error = e instanceof Error ? e.message : m.kt_answer_failed(); leaving = '' } finally { busy = false }
  }
  async function sendOwn() {
    if (!current || busy || !own.trim()) return
    busy = true; error = ''; leaving = 'up'
    try {
      await post(current, 'other', own.trim())
      answered++
      await new Promise((r) => setTimeout(r, reduce ? 0 : 180))
      next()
    } catch (e) { error = e instanceof Error ? e.message : m.kt_answer_failed(); leaving = '' } finally { busy = false }
  }
  function next() { index++; dx = 0; dy = 0; leaving = ''; writing = false; own = ''; chosenClass = ''; selectedReason = '' }

  function down(e: PointerEvent) {
    if (busy || writing || (e.target as HTMLElement).closest('button,textarea,a')) return
    dragging = true; start = { x: e.clientX, y: e.clientY }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent) { if (dragging) { dx = e.clientX - start.x; dy = Math.min(0, e.clientY - start.y) } }
  function up() {
    if (!dragging) return
    dragging = false
    if (dx > 96) void send('yes')
    else if (dx < -96) void send('no')
    else { dx = 0; dy = 0 }
  }
  function keys(e: KeyboardEvent) {
    if (!current || (e.target as HTMLElement).closest('textarea')) return
    const map: Record<string, 'yes' | 'no' | 'other' | 'skip'> = { ArrowRight: 'yes', ArrowLeft: 'no', ArrowUp: 'other', ArrowDown: 'skip' }
    const a = map[e.key]
    if (a) { e.preventDefault(); void send(a) }
  }
  const lean = $derived(dx > 40 ? 'yes' : dx < -40 ? 'no' : '')
  const kamusCard = $derived(!!current?.ask)
  const writeOnly = $derived(current?.ask?.kind === 'frequent')
  onMount(() => { if (source === 'periksa') void load() })
  export const reload = load
</script>

{#if strip && queue && queue.waiting > 0}<div class="periksa-strip">
    <ListChecks size={18} aria-hidden="true" />
    <p><strong>{m.kt_items({ count: queue.waiting })}</strong> {m.kt_awaiting_members()}</p>
    <button type="button" onclick={begin}>{m.kt_check()}</button>
  </div>{/if}

<Dialog.Root bind:open onOpenChange={(v) => { if (!v) void finish() }}>
  <Dialog.Portal>
    <Dialog.Overlay class="periksa-overlay" />
    <Dialog.Content class="periksa-deck" onkeydown={keys} aria-describedby="periksa-help">
      <header class="pk-head">
        <Dialog.Title class="pk-title">{m.kt_check()}</Dialog.Title>
        {#if current}<span class="pk-count" aria-live="polite">{m.pk_count({ n: index + 1, total: Math.min(total, queue?.claims.length ?? 0) })}</span>{/if}
        <Dialog.Close class="pk-close" aria-label={m.common_close()}><X size={18} /></Dialog.Close>
      </header>

      {#if current}
        <article
          class="pk-card"
          class:lean-yes={lean === 'yes'}
          class:lean-no={lean === 'no'}
          class:leaving
          data-leaving={leaving}
          style:--dx={dx + 'px'}
          style:--dy={dy + 'px'}
          style:--rot={dx / 28 + 'deg'}
          onpointerdown={down}
          onpointermove={move}
          onpointerup={up}
          onpointercancel={up}
        >
          <span class="pk-kind">{kamusCard ? m.bi_kamus() : KIND[current.kind] ?? m.kt_other()}</span>
          <h3 class="pk-subject">{current.subject}</h3>
          <p class="pk-statement">{current.statement}</p>
          {#if current.evidence.length}<ul class="pk-evidence">
              {#each current.evidence as e}<li><span>{e.text}</span>{#if e.source}<small>{e.source}</small>{/if}</li>{/each}
            </ul>{/if}
          {#if kamusCard}{#if current.proposer.name}<p class="pk-by">{current.proposer.name}{current.ask?.licence ? ', ' + current.ask.licence : ''}</p>{/if}
            <div class="pk-classes" role="group" aria-label={m.pk_word_class()}>
              {#each KAMUS_CLASSES as [v, label] (v)}<button type="button" aria-pressed={chosenClass === v} onclick={() => (chosenClass = chosenClass === v ? '' : v)}>{label}</button>{/each}
            </div>
          {:else}<p class="pk-by">{m.pk_proposed_by({ name: current.proposer.name, ai: current.proposer.kind === 'agent' ? ' (AI)' : '' })}</p>
            {#if current.reasons?.length}
              <div class="pk-reason-summary">
                {#each current.reasons as item ((item.authorityDid ?? '') + ':' + item.reasonCode)}
                  <span class="pk-reason-badge">
                    {reasonLabel(item.reasonCode)} <strong class="tabular-nums">{item.count}</strong>{#if item.authorityDid} <small>{item.authorityDid.replace(/^did:[^:]+:/, '').slice(0, 12)}</small>{/if}
                  </span>
                {/each}
              </div>
            {/if}
            <div class="pk-reasons" role="group" aria-label={m.pk_reason_label()}>
              <span class="pk-reasons-label">{m.pk_reason_label()}</span>
              <div class="pk-reason-chips">
                {#each PERIKSA_REASONS as [code, getLabel] (code)}
                  <button
                    type="button"
                    class="pk-reason-chip"
                    aria-pressed={selectedReason === code}
                    onclick={() => (selectedReason = selectedReason === code ? '' : code)}
                  >
                    {getLabel()}
                  </button>
                {/each}
              </div>
            </div>
          {/if}
          {#if writing}<form class="pk-own" onsubmit={(e) => { e.preventDefault(); void sendOwn() }}>
              <label for="pk-own">{kamusCard ? m.pk_write_meaning_label() : m.pk_write_own()}</label>
              <textarea id="pk-own" bind:this={ownField} bind:value={own} rows="3" maxlength="500"></textarea>
              <div class="pk-own-actions"><button type="button" onclick={() => { writing = false; own = '' }}>{m.common_cancel()}</button><button type="submit" class="pk-primary" disabled={busy || !own.trim()}>{m.common_send()}</button></div>
            </form>{/if}
        </article>
        <p id="periksa-help" class="pk-help">{kamusCard ? (writeOnly ? m.pk_help_frequent() : m.pk_help_kamus()) : MEANING[current.kind] ?? MEANING.other}{writeOnly ? '' : ' ' + m.pk_swipe({ yes: kamusCard ? m.pk_yes() : m.pk_true(), no: kamusCard ? m.pk_no() : m.pk_false() })}</p>
        {#if error}<p class="pk-error" role="alert">{error}</p>{/if}
        {#if !writing}<div class="pk-actions">
            <button type="button" class="pk-no" onclick={() => send('no')} disabled={busy || writeOnly} aria-keyshortcuts="ArrowLeft"><X size={20} /><span>{kamusCard ? m.pk_no() : m.pk_false()}</span></button>
            <button type="button" onclick={() => send('skip')} disabled={busy} aria-keyshortcuts="ArrowDown"><ChevronDown size={20} /><span>{kamusCard ? m.pk_dont_know() : m.pk_skip()}</span></button>
            <button type="button" onclick={() => send('other')} disabled={busy} aria-keyshortcuts="ArrowUp"><PencilLine size={20} /><span>{kamusCard ? m.kamus_write_meaning() : m.pk_other_answer()}</span></button>
            <button type="button" class="pk-yes" onclick={() => send('yes')} disabled={busy || writeOnly} aria-keyshortcuts="ArrowRight"><Check size={20} /><span>{kamusCard ? m.pk_yes() : m.pk_true()}</span></button>
          </div>{/if}
      {:else}
        <div class="pk-done">
          <h3>{answered ? m.pk_thanks() : m.pk_no_cards()}</h3>
          <p id="periksa-help">{m.pk_quorum({ count: queue?.quorum ?? 2 })}</p>
          {#if then}<button type="button" class="pk-primary" onclick={async () => { open = false; await finish(); then?.run() }}>{then.label}</button>{:else}<Dialog.Close class="pk-primary">{m.pk_done()}</Dialog.Close>{/if}
        </div>
      {/if}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<style>
  .periksa-strip { display: flex; align-items: center; gap: 10px; margin: 0 0 12px; padding: 10px 12px 10px 14px; border: 1px solid var(--border); border-radius: var(--r-card); background: color-mix(in oklab, var(--brand) 7%, var(--background)); color: var(--foreground); }
  .periksa-strip p { flex: 1; margin: 0; font-size: 14px; line-height: 1.4; }
  .periksa-strip button, :global(.pk-primary) { min-height: 40px; padding: 0 18px; border: 0; border-radius: var(--r-pill); background: var(--brand); color: var(--brand-foreground, #fff); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
  :global(.pk-primary:disabled) { opacity: 0.55; cursor: default; }
  .periksa-strip button:focus-visible, :global(.pk-primary:focus-visible) { outline: 2px solid var(--ring, var(--brand)); outline-offset: 2px; }
  :global(.periksa-overlay) { position: fixed; inset: 0; z-index: 50; background: color-mix(in oklab, var(--background) 45%, transparent); backdrop-filter: blur(10px) saturate(0.9); -webkit-backdrop-filter: blur(10px) saturate(0.9); }
  :global(.periksa-deck) { position: fixed; inset: 0; z-index: 51; display: flex; flex-direction: column; gap: 14px; padding: max(14px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom)); background: var(--background); color: var(--foreground); outline: none; overflow-y: auto; }
  @media (min-width: 640px) {
    :global(.periksa-deck) { inset: auto; top: 50%; left: 50%; width: min(480px, calc(100vw - 32px)); max-height: calc(100dvh - 48px); transform: translate(-50%, -50%); padding: 18px; border: 1px solid var(--border); border-radius: var(--r-sheet); box-shadow: 0 24px 60px -20px rgb(0 0 0 / 0.35); }
  }
  .pk-head { display: flex; align-items: center; gap: 10px; }
  :global(.pk-title) { margin: 0; font-size: 17px; font-weight: 650; }
  .pk-count { margin-left: auto; font-size: 13px; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
  :global(.pk-close) { display: inline-grid; place-items: center; width: 40px; height: 40px; border: 0; border-radius: var(--r-pill); background: transparent; color: var(--foreground); cursor: pointer; }
  .pk-card { position: relative; display: grid; gap: 10px; padding: 20px 18px; border: 1px solid var(--border); border-radius: var(--r-card); background: var(--card, var(--background)); box-shadow: 0 10px 30px -18px rgb(0 0 0 / 0.3); touch-action: pan-y; user-select: none; transform: translate(var(--dx), var(--dy)) rotate(var(--rot)); transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.2s, border-color 0.2s; cursor: grab; }
  .pk-card:active { cursor: grabbing; transition: none; }
  .pk-card.lean-yes { border-color: color-mix(in oklab, var(--success, #2f7d4f) 60%, var(--border)); }
  .pk-card.lean-no { border-color: color-mix(in oklab, var(--destructive, #b3261e) 60%, var(--border)); }
  .pk-card[data-leaving='right'] { transform: translate(120%, 0) rotate(8deg); opacity: 0; }
  .pk-card[data-leaving='left'] { transform: translate(-120%, 0) rotate(-8deg); opacity: 0; }
  .pk-card[data-leaving='up'] { transform: translate(0, -40%); opacity: 0; }
  .pk-card[data-leaving='down'] { transform: translate(0, 30%); opacity: 0; }
  .pk-kind { justify-self: start; padding: 2px 8px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--brand) 12%, transparent); font-size: 12.5px; font-weight: 600; }
  .pk-subject { margin: 0; font-size: clamp(26px, 7vw, 34px); font-weight: 700; line-height: 1.1; letter-spacing: -0.01em; overflow-wrap: anywhere; }
  .pk-statement { margin: 0; font-size: 17px; line-height: 1.5; }
  .pk-evidence { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
  .pk-evidence li { display: grid; gap: 2px; padding: 8px 10px; border-radius: var(--r-field); background: color-mix(in oklab, var(--foreground) 5%, transparent); font-size: 15px; line-height: 1.45; }
  .pk-evidence small, .pk-by, .pk-help, .pk-count { color: var(--muted-foreground); }
  .pk-evidence small { font-size: 12.5px; }
  .pk-by { margin: 0; font-size: 13px; }
  .pk-reason-summary { display: flex; flex-wrap: wrap; gap: 6px; }
  .pk-reason-badge { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: var(--r-pill); border: 1px solid var(--border); background: var(--muted); font-size: 12px; color: var(--foreground); }
  .pk-reason-badge small { color: var(--muted-foreground); font-size: 12px; }
  .pk-reasons { display: grid; gap: 6px; padding-top: 4px; }
  .pk-reasons-label { font-size: 12px; color: var(--muted-foreground); }
  .pk-reason-chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .pk-reason-chip { min-height: 32px; padding: 0 11px; border: 1px solid var(--border); border-radius: var(--r-pill); background: transparent; color: var(--foreground); font-size: 12px; font-weight: 550; cursor: pointer; }
  .pk-reason-chip[aria-pressed='true'] { border-color: var(--foreground); background: var(--foreground); color: var(--background); }
  .pk-help { margin: 0; font-size: 13.5px; line-height: 1.45; }
  .pk-error { margin: 0; font-size: 14px; color: var(--destructive, #b3261e); }
  .pk-actions { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: auto; }
  .pk-actions button { display: grid; justify-items: center; gap: 4px; min-height: 64px; padding: 8px 4px; border: 1px solid var(--border); border-radius: var(--r-card); background: var(--background); color: var(--foreground); font: inherit; font-size: 13px; font-weight: 550; cursor: pointer; }
  .pk-actions button:hover:not(:disabled) { background: color-mix(in oklab, var(--foreground) 5%, var(--background)); }
  .pk-actions button:focus-visible, .pk-own button:focus-visible, :global(.pk-close:focus-visible) { outline: 2px solid var(--ring, var(--brand)); outline-offset: 2px; }
  .pk-actions button:disabled { opacity: 0.55; cursor: default; }
  .pk-actions .pk-yes { border-color: color-mix(in oklab, var(--success, #2f7d4f) 55%, var(--border)); color: var(--success, #2f7d4f); }
  .pk-actions .pk-no { border-color: color-mix(in oklab, var(--destructive, #b3261e) 55%, var(--border)); color: var(--destructive, #b3261e); }
  .pk-classes { display: flex; flex-wrap: wrap; gap: 6px; }
  .pk-classes button { min-height: 40px; padding: 0 14px; border: 1px solid var(--border); border-radius: var(--r-pill); background: var(--background); color: var(--foreground); font: inherit; font-size: 13.5px; font-weight: 550; cursor: pointer; }
  .pk-classes button[aria-pressed='true'] { border-color: transparent; background: var(--foreground); color: var(--background); }
  .pk-classes button:focus-visible { outline: 2px solid var(--ring, var(--brand)); outline-offset: 2px; }
  @media (pointer: coarse) { .pk-classes button { min-height: 44px; } }
  .pk-own { display: grid; gap: 8px; }
  .pk-own label { font-size: 14px; font-weight: 600; }
  .pk-own textarea { width: 100%; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--r-field); background: var(--background); color: var(--foreground); font: inherit; font-size: 16px; resize: vertical; }
  .pk-own-actions { display: flex; justify-content: flex-end; gap: 8px; }
  .pk-own-actions button:not(.pk-primary) { min-height: 40px; padding: 0 16px; border: 1px solid var(--border); border-radius: var(--r-pill); background: var(--background); color: var(--foreground); font: inherit; font-size: 14px; cursor: pointer; }
  .pk-done { display: grid; gap: 10px; justify-items: start; margin: auto 0; }
  .pk-done h3 { margin: 0; font-size: 20px; line-height: 1.3; }
  .pk-done p { margin: 0; font-size: 15px; line-height: 1.5; color: var(--muted-foreground); }
  @media (prefers-reduced-motion: reduce) { .pk-card { transition: none; transform: none; } }
</style>
