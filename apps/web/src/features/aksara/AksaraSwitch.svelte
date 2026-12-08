<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  import { intlLocale } from '../../lib/i18n.ts'
  // One switch for Aksara across every public community the operator looks after. On sets Aksara up where it is
  // new (30-day permissions that renew while it stays on, questions through @aksara, the daily schedule) and wakes
  // a paused one; off pauses it everywhere. Each community shows what Aksara did today and anything that stopped it.
  import { onMount } from 'svelte'
  import { Switch } from '$lib/components/ui/switch/index.js'
  import { Eye, EyeOff, ClipboardPaste, ArrowUpRight } from '@lucide/svelte'
  import { request } from '../../lib/api'

  type Room = { id: string; title: string; configured: boolean; enabled: boolean; ready: boolean; reason: string | null; expires: number | null; mine: boolean; jobsToday: number; dailyLimit: number | null; wikiLive?: boolean }
  type Overview = { budget: { modelCalls: number }; provider: string | null; model: { keyless: string | null; keyed: { host: string; fast: string } | null } | null; communities: Room[] }
  let { onChanged }: { onChanged?: () => void } = $props()
  let view = $state<Overview | null>(null),
    busy = $state(false),
    error = $state(''),
    skipped = $state<{ title: string; reason?: string }[]>([])
  const on = $derived(!!view?.communities.some((c) => c.enabled && c.mine))
  const date = (t: number) => new Date(t).toLocaleDateString(intlLocale(), { day: 'numeric', month: 'short' })

  const GOOGLE_BASE = 'https://generativelanguage.googleapis.com/v1beta/openai'
  const OPENROUTER_BASE = 'https://openrouter.ai/api/v1'

  // The model list comes from the provider itself; only the node operator can read or change it.
  type Models = { route: { keyless: string | null; keyed: { host: string; fast: string; synthesis: string } | null }; choice: { fast: string; synthesis?: string } | null; key: { source: 'studio' | 'github'; last4: string | null; added: number | null } | null; available: string[] | null }
  let models = $state<Models | null>(null),
    fast = $state(''),
    synthesis = $state(''),
    savedNote = $state('')
  // The key field: hidden by default, never autofilled or spellchecked, trimmed on paste, checked with the
  // provider before it is kept. The browser never receives the saved key back; only its last four characters.
  let keyInput = $state(''),
    showKey = $state(false),
    providerPreset = $state<'google' | 'openrouter' | 'custom'>('google'),
    baseUrl = $state(''),
    editingKey = $state(false),
    keyNote = $state('')
  const effectiveBase = $derived(providerPreset === 'openrouter' ? OPENROUTER_BASE : providerPreset === 'custom' ? baseUrl.trim() : '')
  const keyShape = $derived.by(() => {
    const k = keyInput.trim()
    if (!k) return ''
    if (providerPreset === 'google' && !/^AIza[\w-]{30,}$/.test(k)) return m.as_google_shape()
    if (providerPreset === 'openrouter' && !/^sk-or-/.test(k)) return m.as_or_shape()
    return ''
  })
  function applyKeyText(raw: string) {
    const k = raw.trim()
    keyInput = k
    if (k.startsWith('sk-or-')) providerPreset = 'openrouter'
    else if (k.startsWith('AIza')) providerPreset = 'google'
  }
  async function pasteKey() {
    try { applyKeyText(await navigator.clipboard.readText()) } catch { keyNote = m.as_paste_blocked() }
  }
  async function saveKey() {
    if (busy || !keyInput.trim()) return
    busy = true
    error = ''
    keyNote = ''
    try {
      const r = await request<{ last4: string; choice: { fast: string } | null; available: number }>('/v1/ops/model-key', { key: keyInput.trim(), ...(effectiveBase ? { baseUrl: effectiveBase } : {}) })
      keyInput = ''
      showKey = false
      editingKey = false
      await load()
      keyNote = r.choice ? m.as_key_ok_first({ n: r.available, model: r.choice.fast }) : m.as_key_ok({ n: r.available })
    } catch (e) { error = e instanceof Error ? e.message : m.sk_not_saved() } finally { busy = false }
  }
  async function removeKey() {
    if (busy || !confirm(m.as_confirm_remove())) return
    busy = true
    try { await request('/v1/ops/model-key', { remove: true }); await load(); keyNote = m.as_key_removed() } catch (e) { error = e instanceof Error ? e.message : m.sk_not_removed() } finally { busy = false }
  }
  async function load() {
    try { view = await request<Overview>('/v1/resident/overview') } catch (e) { error = e instanceof Error ? e.message : m.as_status_failed() }
    try {
      models = await request<Models>('/v1/ops/models', undefined, undefined, true)
      fast = models.route.keyed?.fast ?? ''
      synthesis = models.route.keyed && models.route.keyed.synthesis !== models.route.keyed.fast ? models.route.keyed.synthesis : ''
    } catch { models = null }
  }
  async function saveModel() {
    if (busy || !fast) return
    busy = true
    error = ''
    savedNote = ''
    try {
      await request('/v1/ops/model', { fast, synthesis: synthesis || undefined })
      await load()
      savedNote = m.as_model_saved()
    } catch (e) { error = e instanceof Error ? e.message : m.as_model_not_saved() } finally { busy = false }
  }
  onMount(load)
  async function toggle(next: boolean) {
    if (busy) return
    busy = true
    error = ''
    try {
      const r = await request<{ results: { title: string; state: string; reason?: string }[] }>('/v1/resident/all', { enabled: next, requestKey: crypto.randomUUID() })
      skipped = r.results.filter((x) => x.state === 'dilewati')
      await load()
      onChanged?.()
    } catch (e) { error = e instanceof Error ? e.message : m.as_change_failed() } finally { busy = false }
  }
</script>

{#if view}
  <section class="aksara-switch" aria-label="Aksara">
    <div class="as-head">
      <div>
        <h2>Aksara</h2>
        <p>{on ? m.as_on() : m.as_off()}</p>
      </div>
      <Switch checked={on} disabled={busy || !view.communities.length} onCheckedChange={(v) => toggle(v)} aria-label={on ? m.as_pause() : m.as_enable()} />
    </div>
    <dl class="as-facts">
      <div><dt>{m.as_main()}</dt><dd>{models?.route.keyed ? models.route.keyed.fast + ' · ' + models.route.keyed.host : view.model?.keyed ? view.model.keyed.fast + ' · ' + view.model.keyed.host : (view.model?.keyless ?? m.as_no_model()) + ' · ' + m.as_keyless()}</dd></div>
      <div><dt>{m.as_fallback()}</dt><dd>{models?.route.keyless ?? view.model?.keyless ?? 'Workers AI Gemma 4'}</dd></div>
      <div><dt>{m.as_daily()}</dt><dd>{m.as_calls({ n: view.budget.modelCalls })}</dd></div>
    </dl>
    {#if models?.route.keyed && models.available?.length}<form class="as-model" onsubmit={(e) => { e.preventDefault(); void saveModel() }}>
        <label>{m.as_fast()}
          <select bind:value={fast}>{#each models.available as id (id)}<option value={id}>{id}</option>{/each}</select>
        </label>
        <label>{m.as_synthesis()}
          <select bind:value={synthesis}><option value="">{m.as_same()}</option>{#each models.available as id (id)}<option value={id}>{id}</option>{/each}</select>
        </label>
        <button type="submit" class="as-save" disabled={busy || !fast}>{m.as_save_model()}</button>
        <small>{m.as_models_from({ n: models.available.length, host: models.route.keyed.host })}{savedNote ? ' ' + savedNote : ''}</small>
      </form>{:else if models?.route.keyed && !models.available}<p class="as-note">{m.as_list_failed()}</p>{/if}
    {#if models}<div class="as-key">
        {#if models.key && !editingKey}<div class="as-key-row">
            <div><span class="as-key-label">{m.as_key()}</span><span class="as-key-value">{models.key.source === 'studio' ? '••••' + models.key.last4 + (models.key.added ? ' · ' + m.sk_added({ date: date(models.key.added) }) : '') : m.as_from_github()}</span></div>
            <div class="as-key-actions"><button type="button" onclick={() => (editingKey = true)}>{m.sk_replace()}</button>{#if models.key.source === 'studio'}<button type="button" onclick={removeKey} disabled={busy}>{m.sk_remove()}</button>{/if}</div>
          </div>{:else}<form class="as-key-form" autocomplete="off" onsubmit={(e) => { e.preventDefault(); void saveKey() }}>
            <label for="aksara-key">{m.as_key()}</label>
            <div class="as-presets" role="group" aria-label={m.as_pick_provider()}>
              <button type="button" class:active={providerPreset === 'google'} onclick={() => (providerPreset = 'google')}>Google AI Studio</button>
              <button type="button" class:active={providerPreset === 'openrouter'} onclick={() => (providerPreset = 'openrouter')}>OpenRouter</button>
              <button type="button" class:active={providerPreset === 'custom'} onclick={() => (providerPreset = 'custom')}>{m.as_other()}</button>
            </div>
            <p class="as-note">
              {#if providerPreset === 'openrouter'}
                {m.as_or_hint_a()} <code>:free</code> {m.as_or_hint_b()} <a href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer">{m.as_or_make()}<ArrowUpRight size={12} /></a>
              {:else if providerPreset === 'google'}
                {models.key ? m.as_new_key() : m.as_no_key({ model: models.route.keyless ?? 'Workers AI' })} <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">{m.as_google_make()}<ArrowUpRight size={12} /></a>
              {:else}
                {m.as_custom()}
              {/if}
            </p>
            {#if providerPreset === 'custom'}
              <label class="as-custom-url">{m.as_api()}<input type="url" bind:value={baseUrl} placeholder={GOOGLE_BASE} autocomplete="off" spellcheck="false" /></label>
            {/if}
            <div class="as-key-field">
              <input id="aksara-key" type={showKey ? 'text' : 'password'} value={keyInput} oninput={(e) => applyKeyText(e.currentTarget.value)} placeholder={providerPreset === 'openrouter' ? 'sk-or-v1-…' : 'AIza…'} autocomplete="off" autocapitalize="off" spellcheck="false" data-1p-ignore data-lpignore="true" onpaste={(e) => { e.preventDefault(); applyKeyText(e.clipboardData?.getData('text') ?? '') }} aria-describedby="aksara-key-hint" />
              <button type="button" onclick={() => (showKey = !showKey)} aria-label={showKey ? m.sk_hide() : m.sk_show()} aria-pressed={showKey}>{#if showKey}<EyeOff size={16} />{:else}<Eye size={16} />{/if}</button>
              <button type="button" onclick={pasteKey} aria-label={m.as_paste()}><ClipboardPaste size={16} /></button>
            </div>
            <small id="aksara-key-hint">{keyShape || m.as_key_hint()}</small>
            <div class="as-key-actions"><button type="submit" class="as-save" disabled={busy || keyInput.trim().length < 10}>{busy ? m.sk_checking() : m.sk_save()}</button>{#if editingKey}<button type="button" onclick={() => { editingKey = false; keyInput = '' }}>{m.common_cancel()}</button>{/if}</div>
          </form>{/if}
        {#if keyNote}<p class="as-note" role="status">{keyNote}</p>{/if}
      </div>{/if}
    {#if view.communities.length}<ul class="as-rooms">
        {#each view.communities as c (c.id)}<li>
            <span class="as-dot" class:live={c.enabled && c.ready} aria-hidden="true"></span>
            <div>
              <strong>{c.title}</strong>
              <small>{#if !c.configured}{m.as_not_set()}{:else if !c.mine}{m.as_other_op()}{:else if !c.enabled}{m.as_paused()}{:else if !c.ready}{c.reason ?? m.as_cannot()}{:else}{m.as_jobs({ done: c.jobsToday, limit: c.dailyLimit ?? 0 })}{' · ' + (c.wikiLive ? m.as_wiki_live() : m.as_wiki_review())}{#if c.expires}{' · ' + m.as_until({ date: date(c.expires) })}{/if}{/if}</small>
            </div>
          </li>{/each}
      </ul>{:else}<p class="as-note">{m.as_none()}</p>{/if}
    {#if skipped.length}<p class="as-note">{m.as_skipped({ list: skipped.map((s) => s.title + (s.reason ? ' (' + s.reason + ')' : '')).join(', ') })}</p>{/if}
    {#if error}<p class="commons-alert" role="status">{error}</p>{/if}
    <p class="as-note">{m.as_note()}</p>
  </section>
{/if}

<style>
  .aksara-switch { display: grid; gap: 14px; padding: 16px; margin: 0 0 18px; border: 1px solid var(--border); border-radius: 16px; background: var(--card); }
  .as-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
  h2 { margin: 0; font-size: 18px; font-weight: 600; }
  .as-head p { margin: 4px 0 0; font-size: 14px; line-height: 1.5; color: var(--muted-foreground); max-width: 52ch; }
  .as-facts { display: flex; flex-wrap: wrap; gap: 8px 28px; margin: 0; }
  .as-facts div { display: grid; gap: 2px; }
  dt { font-size: 12.5px; color: var(--muted-foreground); }
  dd { margin: 0; font-size: 14px; font-weight: 550; overflow-wrap: anywhere; }
  .as-rooms { margin: 0; padding: 0; list-style: none; display: grid; }
  .as-rooms li { display: flex; align-items: center; gap: 10px; padding: 9px 0; border-top: 1px solid var(--border); }
  .as-rooms div { display: grid; gap: 1px; min-width: 0; }
  strong { font-size: 14.5px; font-weight: 600; }
  small { font-size: 13px; color: var(--muted-foreground); }
  .as-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--border); }
  .as-dot.live { background: var(--brand); }
  .as-model { display: grid; gap: 10px; padding: 14px; border: 1px solid var(--border); border-radius: var(--r-card); }
  .as-model label { display: grid; gap: 4px; font-size: 13px; color: var(--muted-foreground); }
  .as-model select { min-height: 40px; padding: 0 12px; border: 1px solid var(--border); border-radius: var(--r-field); background: var(--background); color: var(--foreground); font: inherit; font-size: 14px; }
  .as-save { justify-self: start; min-height: 40px; padding: 0 18px; border: 0; border-radius: var(--r-pill); background: var(--brand); color: var(--brand-foreground, #fff); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
  .as-save:disabled { opacity: 0.55; cursor: default; }
  .as-key { display: grid; gap: 8px; }
  .as-key-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; border: 1px solid var(--border); border-radius: var(--r-card); }
  .as-key-row > div:first-child { display: grid; gap: 2px; min-width: 0; }
  .as-key-label, .as-key-form > label { font-size: 13px; color: var(--muted-foreground); }
  .as-key-value { font-size: 14px; font-weight: 550; font-variant-numeric: tabular-nums; }
  .as-key-form { display: grid; gap: 8px; padding: 14px; border: 1px solid var(--border); border-radius: var(--r-card); }
  .as-key-field { display: flex; gap: 6px; }
  .as-key-field input { flex: 1; min-width: 0; min-height: 40px; padding: 0 12px; border: 1px solid var(--border); border-radius: var(--r-field); background: var(--background); color: var(--foreground); font: inherit; font-size: 14px; font-family: var(--font-mono, ui-monospace, monospace); }
  .as-key-field button, .as-key-actions button:not(.as-save) { display: inline-grid; place-items: center; min-width: 40px; min-height: 40px; padding: 0 14px; border: 1px solid var(--border); border-radius: var(--r-pill); background: var(--background); color: var(--foreground); font: inherit; font-size: 14px; cursor: pointer; }
  .as-key-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .as-key-form small { font-size: 12.5px; color: var(--muted-foreground); line-height: 1.45; }
  .as-key-form a { display: inline-flex; align-items: center; gap: 2px; color: var(--foreground); text-underline-offset: 3px; }
  .as-presets { display: flex; flex-wrap: wrap; gap: 6px; }
  .as-presets button { min-height: 34px; padding: 0 12px; border: 1px solid var(--border); border-radius: var(--r-pill); background: var(--background); color: var(--foreground); font: inherit; font-size: 13px; cursor: pointer; }
  .as-presets button.active { border-color: var(--foreground); background: var(--foreground); color: var(--background); font-weight: 600; }
  .as-custom-url { display: grid; gap: 4px; font-size: 13px; color: var(--muted-foreground); }
  .as-custom-url input { min-height: 40px; padding: 0 12px; border: 1px solid var(--border); border-radius: var(--r-field); background: var(--background); color: var(--foreground); font: inherit; font-size: 14px; font-family: var(--font-mono, ui-monospace, monospace); }
  .as-note { margin: 0; font-size: 13px; line-height: 1.5; color: var(--muted-foreground); }
</style>
