<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  // Report a profile or a community to the node operator (src/community/reports.ts). Posts use the dialog in PostCard.
  import { LoaderCircle } from '@lucide/svelte'
  import * as Dialog from '$lib/components/ui/dialog/index.js'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import { request } from '../../lib/api'
  import { notify } from '../../lib/notifications.svelte'

  let { open = $bindable(false), kind, target }: { open?: boolean; kind: 'profile' | 'community'; target: string } = $props()
  let reason = $state(''),
    busy = $state(false)
  async function send(e: SubmitEvent) {
    e.preventDefault()
    if (busy || !reason.trim()) return
    busy = true
    try {
      await request('/v1/reports', { kind, target, reason: reason.trim() })
      open = false
      reason = ''
      notify(m.report_sent_operators())
    } catch (err) {
      notify(err instanceof Error ? err.message : m.post_report_failed())
    } finally {
      busy = false
    }
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Content class="platform-dialog">
    <Dialog.Header>
      <Dialog.Title>{kind === 'profile' ? m.profile_report() : m.community_report()}</Dialog.Title>
      <Dialog.Description>{m.report_hint()}</Dialog.Description>
    </Dialog.Header>
    <form class="cx-form" onsubmit={send}>
      <Label for={'report-' + target}>{m.post_report_reason()}</Label>
      <Textarea id={'report-' + target} bind:value={reason} maxlength={2000} required placeholder={m.post_report_placeholder()} />
      <Button type="submit" disabled={busy || !reason.trim()}>{#if busy}<LoaderCircle size={15} class="animate-spin" />{/if}{m.post_report_send()}</Button>
    </form>
  </Dialog.Content>
</Dialog.Root>
