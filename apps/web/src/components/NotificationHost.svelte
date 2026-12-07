<script lang="ts">
  import { m } from '../paraglide/messages.js'
  import { appearance } from '../lib/appearance.svelte'
  import { configureNotifications, toastHost, toastViewportReady } from '../lib/notifications.svelte'

  // Top-center on phones (clear of the thumb dock), bottom-center on wider screens.
  let compact = $state(
    typeof matchMedia === 'function' && matchMedia('(max-width: 767px)').matches,
  )
  $effect(() => {
    const query = matchMedia('(max-width: 767px)')
    const update = () => (compact = query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  })
  $effect(() => configureNotifications())
  // The viewport and its live regions are in the page before the first notice is shown.
  $effect(() => {
    if (toastHost.module) requestAnimationFrame(() => toastViewportReady())
  })
</script>

<div class="etnos-feedback">
  {#if toastHost.module}{@const Toaster = toastHost.module.Toaster}<Toaster
      position={compact ? 'top-center' : 'bottom-center'}
      theme={appearance.theme}
      labels={{ region: m.notify_region(), dismiss: m.notify_dismiss() }}
    />{/if}
</div>
