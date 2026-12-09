<script lang="ts">
  import { LoaderCircle } from '@lucide/svelte'
  import * as Dialog from '$lib/components/ui/dialog/index.js'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import { request, type Auth } from '../lib/api'
  import { notify, notifyError } from '../lib/notifications.svelte'
  import { m } from '../paraglide/messages.js'

  let {
    open = $bindable(false),
    path,
    auth,
  }: {
    open: boolean
    path: string
    auth: Auth
  } = $props()

  const uid = $props.id()
  let reason = $state('')
  let busy = $state(false)

  async function submit(e: SubmitEvent) {
    e.preventDefault()
    if (!reason.trim() || busy) return
    busy = true
    try {
      await request('/v1/reports', {
        kind: 'problem',
        target: path || '/',
        reason: reason.trim(),
      })
      reason = ''
      open = false
      notify(m.shell_report_problem_sent())
    } catch (err) {
      notifyError(err instanceof Error ? err.message : m.shell_report_problem_failed())
    } finally {
      busy = false
    }
  }
</script>

<Dialog.Root bind:open>
  <Dialog.Content class="platform-dialog problem-report-dialog">
    <Dialog.Header>
      <Dialog.Title>{m.shell_report_problem()}</Dialog.Title>
    </Dialog.Header>
    {#if auth.actor}
      <form class="cx-form" onsubmit={submit}>
        <Label class="sr-only" for={uid + '-problem'}>{m.shell_report_problem()}</Label>
        <Textarea
          id={uid + '-problem'}
          bind:value={reason}
          maxlength={2000}
          rows={4}
          required
          disabled={busy}
          placeholder={m.shell_report_problem_placeholder()}
        />
        <div class="problem-report-foot">
          <small class="problem-report-path">{path || '/'}</small>
          <Button type="submit" disabled={busy || !reason.trim()}>
            {#if busy}<LoaderCircle size={15} class="animate-spin" />{/if}{m.shell_report_problem_send()}
          </Button>
        </div>
      </form>
    {:else}
      <div class="problem-report-guest">
        <p>{m.shell_report_problem_signin()}</p>
        <Button
          href={'/login?returnTo=' + encodeURIComponent(path || '/')}
          onclick={() => (open = false)}
        >
          {m.shell_login()}
        </Button>
      </div>
    {/if}
  </Dialog.Content>
</Dialog.Root>

<style>
  .problem-report-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .problem-report-path {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12.5px;
    color: var(--muted-foreground);
  }
  .problem-report-guest {
    display: grid;
    justify-items: start;
    gap: 12px;
  }
  .problem-report-guest p {
    margin: 0;
    font-size: 14.5px;
    line-height: 1.5;
    color: var(--muted-foreground);
  }
</style>
