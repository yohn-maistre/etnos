<script lang="ts">
  // /antrean/<claim>: the browser that asked for an invitation sees whether it was approved, and then its link.
  // The claim is a capability; it is never sent to anyone but this node (src/accounts/oauth.ts).
  import { Button } from '$lib/components/ui/button/index.js'
  import { LoaderCircle } from '@lucide/svelte'
  import { request } from '../../lib/api'
  import { m } from '../../paraglide/messages.js'
  let { claim }: { claim: string } = $props()
  let answer = $state<{ state: 'pending' | 'approved' | 'used' | 'unknown'; url?: string } | null>(null),
    busy = $state(false)
  async function check() {
    busy = true
    try {
      answer = await request('/auth/invite-requests/claim', { claim })
    } catch {
      answer = { state: 'unknown' }
    } finally {
      busy = false
    }
  }
  $effect(() => {
    void claim
    void check()
  })
</script>

<section class="invite-claim">
  <h1>{m.ic_title()}</h1>
  {#if !answer}<LoaderCircle class="animate-spin" size={20} />
  {:else if answer.state === 'approved' && answer.url}<p>{m.ic_approved()}</p>
    <Button href={answer.url}>{m.ic_join()}</Button>
  {:else if answer.state === 'pending'}<p>{m.ic_pending()}</p>
    <Button variant="outline" onclick={check} disabled={busy}>{m.ic_check()}</Button>
  {:else if answer.state === 'used'}<p>{m.ic_used()}</p>
  {:else}<p>{m.ic_unknown()}</p>{/if}
</section>

<style>
  .invite-claim { display: grid; gap: 14px; max-width: 520px; margin: 32px auto; padding: 0 16px; }
  .invite-claim h1 { margin: 0; font-size: 26px; font-weight: 780; letter-spacing: -0.02em; }
  .invite-claim p { margin: 0; font-size: 16px; line-height: 1.55; color: var(--muted-foreground); }
  .invite-claim :global(a), .invite-claim :global(button) { justify-self: start; }
</style>
