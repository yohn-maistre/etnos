<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  // Pengaturan: push notifications on this device (src/features/accounts/push.ts). Off until the person turns them on.
  import { Bell, BellOff } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import { disablePush, enablePush, pushState, type PushState } from './push'
  import { notify } from '../../lib/notifications.svelte'

  let status = $state<PushState | null>(null),
    busy = $state(false)
  $effect(() => {
    void pushState().then((s) => (status = s)).catch(() => (status = 'unsupported'))
  })
  async function toggle() {
    if (busy || !status) return
    busy = true
    try {
      if (status === 'on') {
        await disablePush()
        status = 'off'
      } else {
        status = await enablePush()
        if (status === 'on') notify(m.push_turned_on())
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : m.push_failed())
    } finally {
      busy = false
    }
  }
  const hint = $derived(
    status === 'unsupported'
      ? m.push_unsupported()
      : status === 'unavailable'
        ? m.push_unavailable()
        : status === 'denied'
          ? m.push_denied()
          : m.push_hint(),
  )
</script>

<section class="push-preference" aria-label={m.push_title()}>
  <div class="cx-between">
    <Label>{m.push_title()}</Label>
    {#if status === 'on' || status === 'off'}
      <Button variant="outline" aria-pressed={status === 'on'} disabled={busy} onclick={toggle}>
        {#if status === 'on'}<Bell size={16} />{m.push_on()}{:else}<BellOff size={16} />{m.push_off()}{/if}
      </Button>
    {/if}
  </div>
  {#if status}<p class="cx-hint">{hint}</p>{/if}
</section>

<style>
  .push-preference { display: grid; gap: 6px; padding: 12px 16px 4px; }
</style>
