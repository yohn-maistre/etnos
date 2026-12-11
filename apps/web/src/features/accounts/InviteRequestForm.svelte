<script lang="ts">
  // The plain "Minta undangan" form for the private alpha. Only the operator reads what is sent (src/accounts/oauth.ts,
  // invite_requests); no email is sent, and nothing here appears on any public page.
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import { Field, FieldGroup, FieldLabel, FieldDescription } from '$lib/components/ui/field/index.js'
  import { LoaderCircle, Send } from '@lucide/svelte'
  import { Checkbox } from '$lib/components/ui/checkbox/index.js'
  import { ApiError, request } from '../../lib/api'
  import { browserSubscription, pushSupported } from './push'
  import { m } from '../../paraglide/messages.js'

  let { compact = false }: { compact?: boolean } = $props()
  let name = $state(''),
    contact = $state(''),
    reason = $state(''),
    busy = $state(false),
    sent = $state(false),
    claimUrl = $state(''),
    copied = $state(false),
    error = $state(''),
    canNotify = $state(false),
    wantNotify = $state(false),
    notifying = $state(false)

  // Offered only where the browser and the node both support push.
  $effect(() => {
    if (!pushSupported()) return
    void request<{ enabled: boolean }>('/v1/push/key', undefined, undefined, true).then((k) => (canNotify = k.enabled)).catch(() => {})
  })

  async function send(event: SubmitEvent) {
    event.preventDefault()
    if (busy) return
    busy = true
    error = ''
    try {
      // The browser asks for permission here, after the person ticked the box.
      const sub = canNotify && wantNotify ? await browserSubscription(true).catch(() => null) : null
      const answer = await request<{ notify?: boolean; claim?: string }>('/auth/invite-requests', { name: name.trim(), contact: contact.trim(), reason: reason.trim(), ...(sub ? { push: sub.toJSON() } : {}) })
      notifying = !!answer.notify
      if (answer.claim) {
        claimUrl = location.origin + '/antrean/' + answer.claim
        try {
          localStorage.setItem('etnos.invite.claim', answer.claim)
        } catch {
          /* The link on screen is enough. */
        }
      }
      sent = true
    } catch (e) {
      error =
        e instanceof ApiError && e.status === 429
          ? m.invite_error_rate()
          : e instanceof ApiError && e.status === 409
            ? m.invite_error_open()
            : m.invite_error_failed()
    } finally {
      busy = false
    }
  }
</script>

<section class="invite-request" class:compact aria-labelledby="invite-request-title">
  {#if sent}
    <h2 id="invite-request-title">{m.invite_sent_title()}</h2>
    <p>{m.invite_sent_text()}</p>
    {#if notifying}<p>{m.invite_sent_notify()}</p>{/if}
    {#if claimUrl}<p>{m.invite_claim_text()}</p>
      <div class="invite-claim-link">
        <input readonly value={claimUrl} aria-label={m.invite_claim_label()} onfocus={(e) => e.currentTarget.select()} />
        <Button variant="outline" size="sm" onclick={async () => { try { await navigator.clipboard.writeText(claimUrl); copied = true } catch {} }}>{copied ? m.mi_copied() : m.mi_copy()}</Button>
      </div>{/if}
  {:else}
    <h2 id="invite-request-title">{m.invite_title()}</h2>
    <p>{m.invite_intro()}</p>
    <form onsubmit={send}>
      <FieldGroup>
        <Field>
          <FieldLabel for="invite-request-name">{m.invite_name()}</FieldLabel>
          <Input id="invite-request-name" bind:value={name} maxlength={80} autocomplete="name" required />
        </Field>
        <Field>
          <FieldLabel for="invite-request-contact">{m.invite_contact()}</FieldLabel>
          <Input id="invite-request-contact" bind:value={contact} maxlength={160} required />
          <FieldDescription>{m.invite_contact_hint()}</FieldDescription>
        </Field>
        <Field>
          <FieldLabel for="invite-request-reason">{m.invite_reason()}</FieldLabel>
          <Textarea id="invite-request-reason" bind:value={reason} maxlength={600} rows={3} />
          <FieldDescription>{m.invite_reason_hint()}</FieldDescription>
        </Field>
        {#if canNotify}
          <label class="invite-request-notify">
            <Checkbox checked={wantNotify} onCheckedChange={(v) => (wantNotify = v === true)} />
            <span>{m.invite_notify()}</span>
          </label>
        {/if}
        {#if error}<p role="alert" class="cx-form-error">{error}</p>{/if}
        <Button type="submit" disabled={busy || !name.trim() || !contact.trim()} class="w-full">
          {#if busy}<LoaderCircle class="animate-spin" />{:else}<Send size={16} />{/if}{m.invite_send()}
        </Button>
        <FieldDescription>{m.invite_private_note()}</FieldDescription>
      </FieldGroup>
    </form>
  {/if}
</section>

<style>
  .invite-request { display: grid; gap: 12px; }
  .invite-request h2 { margin: 0; font-size: 20px; font-weight: 700; line-height: 1.25; }
  .invite-request.compact h2 { font-size: 17px; }
  .invite-request-notify { display: flex; align-items: flex-start; gap: 10px; font-size: 14.5px; line-height: 1.45; }
  .invite-request-notify :global(button) { margin-top: 2px; flex: none; }
  .invite-claim-link { display: flex; gap: 8px; align-items: center; }
  .invite-claim-link input { flex: 1; min-width: 0; min-height: 36px; padding: 0 10px; border: 1px solid var(--border); border-radius: 10px; background: var(--muted); color: var(--foreground); font: inherit; font-size: 14px; }
  .invite-request > p { margin: 0; font-size: 15px; line-height: 1.55; color: var(--muted-foreground); }
</style>
