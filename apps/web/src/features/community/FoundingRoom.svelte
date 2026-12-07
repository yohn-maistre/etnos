<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  import { intlLocale } from '../../lib/i18n.ts'
  // The founder's waiting room: the community opens when one more person accepts the link, and lapses after
  // 14 days. Until then only the founder sees it, whatever it was set to become.
  import { Copy, Check, MessageCircle, RefreshCw } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js'
  import { request, type Community } from '../../lib/api'
  import { knownLink, rememberLink, forgetLink, linkFor } from './founding-links'

  let { community, onChanged }: { community: Community; onChanged: () => void | Promise<void> } = $props()
  let token = $state<string | null>(null),
    copied = $state(false),
    busy = $state(false),
    confirmWithdraw = $state(false),
    error = $state('')
  $effect(() => {
    token = knownLink(community.id)
  })
  const lapsed = $derived((community.forming_until ?? 0) <= Date.now())
  const until = $derived(new Date(community.forming_until ?? 0).toLocaleDateString(intlLocale(), { day: 'numeric', month: 'long', year: 'numeric' }))
  const becomes = $derived(community.founding_visibility === 'public' ? m.fr_public() : m.fr_members_only())
  const url = $derived(token ? linkFor(token) : '')
  const message = $derived(m.fr_share({ title: community.title, url }))

  async function renew() {
    if (busy) return
    busy = true
    error = ''
    try {
      const r = await request<{ token: string }>(`/v1/communities/${community.id}/founding-link`, {})
      rememberLink(community.id, r.token)
      token = r.token
      copied = false
    } catch (e) {
      error = e instanceof Error ? e.message : m.fr_link_failed()
    } finally {
      busy = false
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      copied = true
      setTimeout(() => (copied = false), 2400)
    } catch {
      error = m.fr_copy_manual()
    }
  }
  async function withdraw() {
    busy = true
    error = ''
    try {
      await request(`/v1/communities/${community.id}/founding-withdraw`, {})
      forgetLink(community.id)
      confirmWithdraw = false
      await onChanged()
    } catch (e) {
      error = e instanceof Error ? e.message : m.fr_cancel_failed()
    } finally {
      busy = false
    }
  }
</script>

<section class="founding-room" aria-labelledby="founding-title">
  {#if lapsed}
    <h2 id="founding-title">{m.fr_lapsed_title()}</h2>
    <p>{m.fr_lapsed()}</p>
  {:else}
    <h2 id="founding-title">{m.fr_waiting_title()}</h2>
    <p>{m.fr_waiting({ becomes, until })}</p>
    {#if token}
      <label class="founding-link">
        <span class="sr-only">{m.fr_link()}</span>
        <input readonly value={url} onfocus={(e) => e.currentTarget.select()} />
      </label>
      <div class="founding-actions">
        <Button class="cx-button primary small" href={'https://wa.me/?text=' + encodeURIComponent(message)} target="_blank" rel="noopener">
          <MessageCircle size={15} />{m.fr_whatsapp()}
        </Button>
        <Button class="cx-button small" variant="outline" onclick={copy}>
          {#if copied}<Check size={15} />{m.dsp_copied()}{:else}<Copy size={15} />{m.pkp_copy()}{/if}
        </Button>
      </div>
      <p class="founding-note">{m.fr_reuse()}
        <button class="founding-inline" disabled={busy} onclick={renew}><RefreshCw size={13} />{m.fr_new_link()}</button></p>
    {:else}
      <div class="founding-actions">
        <Button class="cx-button primary small" disabled={busy} onclick={renew}>{m.fr_make_link()}</Button>
      </div>
      <p class="founding-note">{m.fr_old_link()}</p>
    {/if}
    <button class="founding-inline muted" disabled={busy} onclick={() => (confirmWithdraw = true)}>{m.fr_cancel()}</button>
  {/if}
  {#if error}<p class="founding-error" role="alert">{error}</p>{/if}
</section>

<AlertDialog.Root bind:open={confirmWithdraw}>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>{m.fr_cancel_ask()}</AlertDialog.Title>
      <AlertDialog.Description>{m.fr_cancel_effect()}</AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Cancel>{m.shell_back()}</AlertDialog.Cancel>
      <AlertDialog.Action disabled={busy} onclick={withdraw}>{m.fr_cancel_confirm()}</AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>

<style>
  .founding-room {
    display: grid;
    gap: 10px;
    margin: 16px 0 4px;
    padding: 16px 18px 18px;
    border: 1px solid color-mix(in oklab, var(--brand) 35%, var(--border));
    border-radius: 16px;
    background: color-mix(in oklab, var(--brand) 6%, var(--background));
  }
  h2 { margin: 0; font-size: 17px; font-weight: 600; }
  p { margin: 0; font-size: 14px; line-height: 1.55; max-width: 62ch; }
  .founding-link input {
    width: 100%;
    box-sizing: border-box;
    min-height: 40px;
    padding: 0 12px;
    border: 1px solid var(--border);
    border-radius: 9px;
    background: var(--background);
    color: var(--foreground);
    font: 13px/1.2 var(--font-mono, ui-monospace, monospace);
    text-overflow: ellipsis;
  }
  .founding-link input:focus-visible { outline: 2px solid var(--foreground); outline-offset: 1px; }
  .founding-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .founding-note { font-size: 13px; color: var(--muted-foreground); }
  .founding-inline {
    all: unset;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-left: 4px;
    color: var(--foreground);
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
    min-height: 40px;
  }
  .founding-inline.muted { justify-self: start; margin: 2px 0 0; font-size: 13px; color: var(--muted-foreground); }
  .founding-inline:focus-visible { outline: 2px solid var(--foreground); outline-offset: 2px; border-radius: 4px; }
  .founding-inline:disabled { opacity: 0.5; cursor: default; }
  .founding-error { color: var(--destructive); font-size: 13px; }
</style>
