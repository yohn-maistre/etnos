<script lang="ts">
  import '../../styles/screens/studio.css'
  import { m } from '../../paraglide/messages.js'
  // Dasbor, Sistem: the deployment as etnos.yaml (src/ops/deployment.ts). The operator reads and downloads the
  // current file, pastes or chooses an edited copy, checks it and applies the settings this page can change.
  import { Download, FileUp, Check, CircleAlert, ArrowRight, ChevronRight } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import NodeBackups from './NodeBackups.svelte'
  import LocalContextsSettings from '../knowledge/LocalContextsSettings.svelte'
  import { request, type Auth } from '../../lib/api'
  import { notify } from '../../lib/notifications.svelte'

  type How = 'apply' | 'deploy' | 'model' | 'fixed'
  type Change = { path: string; from: unknown; to: unknown; how: How }
  type Checked = { ok: boolean; errors: { path: string; message: string }[]; secret: string | null; changes: Change[] }

  import type { Snippet } from 'svelte'
  // status: the Dasbor's health block (src/features/ops/DashboardPage.svelte), shown under the heading.
  let { auth, status }: { auth: Auth; status?: Snippet } = $props()
  let current = $state<{ text: string } | null>(null)
  let error = $state('')
  let draft = $state('')
  let checked = $state<Checked | null>(null)
  let busy = $state(false)

  const groups: { how: How; title: string; note: string }[] = [
    { how: 'apply', title: m.dps_apply(), note: m.dps_apply_note() },
    { how: 'deploy', title: m.dps_deploy(), note: m.dps_deploy_note() },
    { how: 'model', title: m.dps_model(), note: m.dps_model_note() },
    { how: 'fixed', title: m.dps_fixed(), note: m.dps_fixed_note() },
  ]
  const labels: Record<string, string> = {
    name: m.dps_name(), description: m.dps_description(), origin: m.dps_origin(), rootPlace: m.dps_root(), uiLanguage: m.dps_ui_language(),
    regionLanguages: m.dps_region_languages(), catalogue: m.dps_catalogue(), enrollment: m.dps_enrollment(), 'news.sources': m.dps_news(),
    'model.provider': m.dps_provider(), 'model.fast': m.dps_fast(), 'model.synthesis': m.dps_synthesis(),
    'operator.name': m.dps_op_name(), 'operator.email': m.dps_op_email(), 'operator.url': m.dps_op_url(),
    'operator.did': m.dps_op_did(), 'kios.rules': m.dps_kios(), version: m.dps_version(),
  }
  const show = (v: unknown) =>
    v === null || v === '' ? m.dps_empty()
    : Array.isArray(v) ? (v.length ? (typeof v[0] === 'object' ? m.dps_rules({ n: v.length }) : v.join(', ')) : m.dps_empty())
    : String(v)

  async function load() {
    error = ''
    try {
      current = await request<{ text: string }>('/v1/deployment/etnos-yaml')
    } catch (e) {
      error = e instanceof Error ? e.message : m.dps_load_failed()
    }
  }
  $effect(() => {
    if (auth.steward) load()
  })

  function download() {
    if (!current) return
    const url = URL.createObjectURL(new Blob([current.text], { type: 'application/yaml' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'etnos.yaml'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  async function choose(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0]
    if (!file) return
    if (file.size > 200_000) return notify(m.dps_too_big())
    draft = await file.text()
    checked = null
    await runCheck()
  }
  async function runCheck() {
    if (busy || !draft.trim()) return
    busy = true
    try {
      checked = await request<Checked>('/v1/deployment/etnos-yaml/check', { text: draft })
    } catch (e) {
      notify(e instanceof Error ? e.message : m.dps_check_failed())
    } finally {
      busy = false
    }
  }
  async function apply() {
    if (busy) return
    busy = true
    try {
      const r = await request<{ applied: Change[] }>('/v1/deployment/etnos-yaml/apply', { text: draft })
      notify(m.dps_applied({ count: r.applied.length }))
      await load()
      checked = await request<Checked>('/v1/deployment/etnos-yaml/check', { text: draft })
    } catch (e) {
      notify(e instanceof Error ? e.message : m.dps_apply_failed())
    } finally {
      busy = false
    }
  }
  const applicable = $derived(checked?.changes.filter((c) => c.how === 'apply').length ?? 0)
</script>

<div class="studio-page deployment-settings">
  {#if !auth.steward}
    <section class="etnos-nodata"><h1>{m.db_tab_system()}</h1><p>{m.sr_operator_only()}</p></section>
  {:else if error}
    <section class="etnos-nodata"><h1>{m.db_tab_system()}</h1><p>{error}</p><Button variant="outline" onclick={load}>{m.common_retry()}</Button></section>
  {:else if !current}
    <ContentSkeleton />
  {:else}
    <div class="commons-page-head">
      <div>
        <h1>{m.db_tab_system()}</h1>
        <p class="cx-hint">{m.dps_lede()}</p>
      </div>
      <Button variant="outline" onclick={download}><Download size={16} />{m.dps_download()}</Button>
    </div>

    {@render status?.()}
    <section class="ds-section" aria-labelledby="ds-current">
      <h2 id="ds-current">{m.dps_current()}</h2>
      <details class="ds-show">
        <summary><ChevronRight size={15} aria-hidden="true" />{m.dps_show({ n: current.text.split('\n').length })}</summary>
        <pre class="ds-file" aria-label={m.dps_current_label()}>{current.text}</pre>
      </details>
    </section>

    <section class="ds-section" aria-labelledby="ds-edit">
      <h2 id="ds-edit">{m.dps_edit()}</h2>
      <p class="cx-hint">{m.dps_edit_hint()}</p>
      <Textarea class="ds-input" rows={10} spellcheck={false} bind:value={draft} oninput={() => (checked = null)} placeholder="version: 1" aria-label={m.dps_edit_label()} />
      <div class="ds-actions">
        <Button onclick={runCheck} disabled={busy || !draft.trim()}><Check size={16} />{m.dps_check()}</Button>
        <label class="ds-file-pick"><FileUp size={16} />{m.dps_pick()}<input type="file" accept=".yaml,.yml,text/yaml,application/yaml" onchange={choose} /></label>
        <button type="button" class="ds-link" onclick={() => { draft = current?.text ?? ''; checked = null }}>{m.dps_start()}</button>
      </div>

      {#if checked}
        <div class="ds-result" role="status">
          {#if !checked.ok}
            <div class="ds-errors">
              <p class="ds-errors-head"><CircleAlert size={18} />{checked.secret ? m.dps_secret() : m.dps_invalid()}</p>
              <ul>
                {#each checked.errors as e}<li>{#if e.path && !checked.secret}<code>{e.path}</code> {/if}{e.message}</li>{/each}
              </ul>
            </div>
          {:else if !checked.changes.length}
            <p class="ds-same">{m.dps_same()}</p>
          {:else}
            {#each groups as g}
              {@const list = checked.changes.filter((c) => c.how === g.how)}
              {#if list.length}
                <div class="ds-group">
                  <h3>{g.title}</h3>
                  <p class="cx-hint">{g.note}</p>
                  <ul>
                    {#each list as c}
                      <li>
                        <span class="ds-label">{labels[c.path] ?? c.path}</span>
                        <span class="ds-diff"><span class="ds-from">{show(c.from)}</span><ArrowRight size={14} aria-label={m.dps_becomes()} /><span class="ds-to">{show(c.to)}</span></span>
                      </li>
                    {/each}
                  </ul>
                </div>
              {/if}
            {/each}
            <div class="ds-actions">
              <Button onclick={apply} disabled={busy || !applicable}>{applicable ? m.dps_apply_n({ n: applicable }) : m.dps_nothing()}</Button>
            </div>
          {/if}
        </div>
      {/if}
    </section>
    <NodeBackups />
    <LocalContextsSettings />
  {/if}
</div>

<style>
  .deployment-settings { padding-bottom: 48px; }
  .ds-section { padding: 20px var(--studio-gutter, 24px) 8px; display: grid; gap: 12px; max-width: 880px; }
  .ds-section h2 { font-size: 1.05rem; font-weight: 650; margin: 0; }
  .ds-show summary { cursor: pointer; width: fit-content; min-height: 32px; display: flex; align-items: center; gap: 4px; list-style: none; font-size: 14px; color: var(--muted-foreground); }
  .ds-show summary::-webkit-details-marker { display: none; }
  .ds-show summary:hover { color: var(--foreground); }
  .ds-show summary :global(svg) { transition: transform 120ms ease-out; }
  .ds-show[open] summary :global(svg) { transform: rotate(90deg); }
  .ds-show[open] summary { margin-bottom: 8px; }
  .ds-file {
    margin: 0; padding: 16px; border-radius: var(--r-card);
    background: var(--muted); border: 1px solid var(--border);
    font: 13px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 2;
  }
  :global(.ds-input) { font: 13px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace; min-height: 200px; max-height: 360px; overflow: auto; field-sizing: fixed; }
  .ds-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; }
  .ds-file-pick {
    position: relative; display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 16px;
    border: 1px solid var(--border); border-radius: var(--r-pill); font-size: 14px; font-weight: 500; cursor: pointer;
  }
  .ds-file-pick:focus-within { outline: 2px solid var(--foreground); outline-offset: 2px; }
  .ds-file-pick input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  .ds-link { background: none; border: 0; padding: 8px 0; font: inherit; font-size: 14px; color: var(--muted-foreground); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
  .ds-link:hover { color: var(--foreground); }
  .ds-result { display: grid; gap: 20px; margin-top: 8px; }
  .ds-errors { border: 1px solid color-mix(in oklab, var(--destructive) 45%, var(--border)); background: color-mix(in oklab, var(--destructive) 7%, var(--background)); border-radius: var(--r-card); padding: 14px 16px; }
  .ds-errors-head { display: flex; align-items: center; gap: 8px; font-weight: 650; margin: 0 0 8px; }
  .ds-errors ul { margin: 0; padding-left: 20px; display: grid; gap: 6px; font-size: 14.5px; }
  .ds-errors code { font-size: 13px; }
  .ds-same { margin: 0; }
  .ds-group h3 { font-size: 15px; font-weight: 650; margin: 0 0 2px; }
  .ds-group ul { list-style: none; margin: 10px 0 0; padding: 0; border-top: 1px solid var(--border); }
  .ds-group li { display: grid; gap: 4px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 14.5px; }
  .ds-label { font-weight: 600; }
  .ds-diff { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; color: var(--muted-foreground); overflow-wrap: anywhere; }
  .ds-to { color: var(--foreground); }
  @media (min-width: 640px) { .ds-group li { grid-template-columns: 180px minmax(0, 1fr); gap: 16px; } }
  @media (max-width: 767px) { .ds-section { padding-inline: 16px; } }
</style>
