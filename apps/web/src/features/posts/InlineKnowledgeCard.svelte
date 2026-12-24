<script lang="ts">
  // Capped (max 1 per feed), dismissible 10-second inline Periksa or Kata hari ini card for signed-in members.
  // Zero streak guilt: dismissing hides it for the rest of today. Lazy-loaded only for signed-in readers on /.
  import { onMount } from 'svelte'
  import { BookOpen, Check, ListChecks, Send, X } from '@lucide/svelte'
  import { request, type Community, type Membership } from '../../lib/api'
  import { m } from '../../paraglide/messages.js'

  type ClaimItem = {
    id: string
    communityId: string
    subject: string
    statement: string
  }
  type WordToday = {
    language: string
    concept: { n: number; prompt: string; answers: { claimId: string; form: string; state: string; mine: string | null; proposedByMe: boolean }[] } | null
  }
  type ActiveCard =
    | { kind: 'periksa'; communityId: string; communityTitle: string; claim: ClaimItem }
    | { kind: 'word'; communityId: string; communityTitle: string; language: string; concept: NonNullable<WordToday['concept']> }

  let { communities, memberships }: { communities: Community[]; memberships: Membership[] } = $props()
  const DISMISS_KEY = 'etnos.inline-check.dismissed'
  const todayStamp = () => new Date().toISOString().slice(0, 10)
  function isDismissedToday() {
    try { return localStorage.getItem(DISMISS_KEY) === todayStamp() } catch { return false }
  }
  function dismissToday() {
    dismissed = true
    try { localStorage.setItem(DISMISS_KEY, todayStamp()) } catch { /* Optional storage. */ }
  }

  let dismissed = $state(isDismissedToday())
  let card = $state<ActiveCard | null>(null)
  let wordInput = $state('')
  let busy = $state(false)
  let doneMessage = $state('')

  onMount(() => {
    if (dismissed || !memberships.length) return
    const abort = new AbortController()
    const myRooms = memberships
      .map((row) => communities.find((c) => c.id === row.community_id))
      .filter((c): c is Community => !!c)
      .slice(0, 4)
    void (async () => {
      for (const room of myRooms) {
        if (abort.signal.aborted) return
        try {
          const q = await request<{ claims?: ClaimItem[] }>('/v1/communities/' + encodeURIComponent(room.id) + '/periksa', undefined, abort.signal, true)
          if (q.claims?.length) {
            card = { kind: 'periksa', communityId: room.id, communityTitle: room.title, claim: q.claims[0]! }
            return
          }
        } catch { /* Try next room or Kata hari ini. */ }
      }
      for (const room of myRooms) {
        if (abort.signal.aborted) return
        try {
          const t = await request<WordToday>('/v1/communities/' + encodeURIComponent(room.id) + '/kamus/today', undefined, abort.signal, true)
          if (t.concept) {
            card = { kind: 'word', communityId: room.id, communityTitle: room.title, language: t.language, concept: t.concept }
            return
          }
        } catch { /* Room has no Kamus linked. */ }
      }
    })()
    return () => abort.abort()
  })

  async function answerPeriksa(choice: 'yes' | 'no') {
    if (!card || card.kind !== 'periksa' || busy) return
    busy = true
    try {
      await request('/v1/claims/' + encodeURIComponent(card.claim.id) + '/answer', { answer: choice })
      doneMessage = m.ik_thanks()
    } catch {
      dismissToday()
    } finally {
      busy = false
    }
  }

  async function submitWord(form: string) {
    if (!card || card.kind !== 'word' || busy || !form.trim()) return
    busy = true
    try {
      await request('/v1/communities/' + encodeURIComponent(card.communityId) + '/kamus/today', {
        concept: card.concept.n,
        text: form.trim(),
      })
      wordInput = ''
      doneMessage = m.ik_thanks()
    } catch {
      dismissToday()
    } finally {
      busy = false
    }
  }
</script>

{#if !dismissed && card}
  <aside class="inline-check-band" aria-label={card.kind === 'periksa' ? m.ik_periksa_title() : m.ik_word_title()}>
    <div class="ik-gutter" aria-hidden="true">
      <span class="ik-badge">
        {#if card.kind === 'periksa'}
          <ListChecks size={17} aria-hidden="true" />
        {:else}
          <BookOpen size={17} aria-hidden="true" />
        {/if}
      </span>
    </div>
    <div class="ik-body">
      <div class="ik-head">
        <span class="ik-meta">
          <span class="ik-kind-tag">{card.kind === 'periksa' ? m.ik_mystery_tag() : m.ik_plural_tag()}</span>
          {#if card.kind === 'periksa'}
            <strong>{m.kt_check()}</strong>
            <span class="ik-dot" aria-hidden="true">·</span>
            <span>{card.communityTitle}</span>
          {:else}
            <strong>{m.ik_word_title()}</strong>
            <span class="ik-dot" aria-hidden="true">·</span>
            <span>{card.language || card.communityTitle}</span>
          {/if}
        </span>
        <button type="button" class="ik-close" aria-label={m.ik_dismiss()} onclick={dismissToday}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {#if doneMessage}
        <p class="ik-done"><Check size={15} aria-hidden="true" />{doneMessage}</p>
      {:else if card.kind === 'periksa'}
        <p class="ik-subject">{card.claim.subject}</p>
        <p class="ik-statement">{card.claim.statement}</p>
        <div class="ik-actions">
          <button type="button" class="ik-btn primary" disabled={busy} onclick={() => answerPeriksa('yes')}>{m.ik_yes()}</button>
          <button type="button" class="ik-btn" disabled={busy} onclick={() => answerPeriksa('no')}>{m.ik_no()}</button>
          <a class="ik-link" href={'/communities/' + encodeURIComponent(card.communityId) + '?tab=periksa'}>{m.ik_open_room({ room: card.communityTitle })}</a>
        </div>
      {:else}
        <p class="ik-statement">{m.kt_ask_word({ language: card.language || m.kt_local() })} <strong>{card.concept.prompt}</strong>?</p>
        <form class="ik-word-form" onsubmit={(e) => { e.preventDefault(); void submitWord(wordInput) }}>
          <input
            type="text"
            maxlength="40"
            autocomplete="off"
            bind:value={wordInput}
            placeholder={m.kt_write_word()}
            aria-label={m.kt_word_label({ language: card.language, prompt: card.concept.prompt })}
          />
          <button type="submit" class="ik-btn primary" disabled={busy || !wordInput.trim()} aria-label={m.common_send()}>
            <Send size={15} aria-hidden="true" />
          </button>
        </form>
        <a class="ik-link" href={'/communities/' + encodeURIComponent(card.communityId)}>{m.ik_open_room({ room: card.communityTitle })}</a>
      {/if}
    </div>
  </aside>
{/if}

<style>
  .inline-check-band {
    display: grid;
    grid-template-columns: 40px minmax(0, 1fr);
    gap: 12px;
    padding: 18px 20px;
    border-bottom: 1px solid var(--surface-hairline, var(--border));
    background: var(--surface-tint, color-mix(in oklab, var(--foreground) 3%, transparent));
    animation: vibe-enter 260ms var(--ease-swing, ease) both;
  }
  .ik-kind-tag {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: var(--r-pill);
    border: 1px solid color-mix(in oklch, var(--brand) 28%, transparent);
    background: var(--background);
    color: var(--brand);
    font-size: 12px;
    font-weight: 650;
  }
  @media (max-width: 767px) {
    .inline-check-band {
      grid-template-columns: 36px minmax(0, 1fr);
      gap: 12px;
      padding: 16px;
    }
  }
  .ik-gutter {
    display: flex;
    justify-content: center;
    padding-top: 2px;
  }
  .ik-badge {
    width: 40px;
    height: 40px;
    border-radius: 50%;
    border: 1px solid var(--border);
    background: var(--background);
    color: var(--muted-foreground);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }
  @media (max-width: 767px) {
    .ik-badge {
      width: 36px;
      height: 36px;
    }
  }
  .ik-body { display: grid; gap: 8px; min-width: 0; }
  .ik-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 24px; }
  .ik-meta {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    font-size: 13.5px;
    color: var(--muted-foreground);
  }
  .ik-meta strong { font-weight: 650; color: var(--foreground); white-space: nowrap; }
  .ik-meta span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ik-dot { flex: none; opacity: 0.7; }
  .ik-close {
    display: inline-grid; place-items: center; width: 32px; height: 32px; margin: -4px -6px -4px 0;
    border: 0; border-radius: var(--r-pill, 999px); background: transparent;
    color: var(--muted-foreground); cursor: pointer; flex: none;
  }
  .ik-close:hover { background: color-mix(in oklab, var(--foreground) 5%, transparent); color: var(--foreground); }
  .ik-subject { margin: 0; font-size: 15px; font-weight: 700; color: var(--foreground); }
  .ik-statement { margin: 0; font-size: 15px; line-height: 1.5; color: var(--foreground); }
  .ik-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 2px; }
  .ik-btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    min-height: 36px; padding: 0 16px; border-radius: var(--r-pill, 999px);
    border: 1px solid var(--border); background: var(--background); color: var(--foreground);
    font: inherit; font-size: 14px; font-weight: 600; cursor: pointer;
  }
  .ik-btn.primary { background: var(--foreground); color: var(--background); border-color: var(--foreground); }
  .ik-btn:hover:not(:disabled) { opacity: 0.9; }
  .ik-btn:disabled { opacity: 0.45; cursor: default; }
  .ik-word-form { display: flex; gap: 8px; padding-top: 2px; }
  .ik-word-form input {
    flex: 1; min-width: 0; min-height: 40px; padding: 0 12px;
    border: 1px solid var(--border); border-radius: var(--r-field, 12px);
    background: var(--background); color: var(--foreground); font: inherit; font-size: 15px;
  }
  .ik-link { font-size: 13px; color: var(--muted-foreground); text-decoration: underline; text-underline-offset: 3px; }
  .ik-link:hover { color: var(--foreground); }
  .ik-done { display: inline-flex; align-items: center; gap: 6px; margin: 0; font-size: 14px; font-weight: 600; color: var(--brand, var(--foreground)); }
</style>
