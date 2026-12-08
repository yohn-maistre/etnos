<script lang="ts">
  import '../../styles/screens/welcome.css'
  // Adapted from shadcn-svelte login-01 (MIT). Authentication remains AT OAuth.
  import * as Card from '$lib/components/ui/card/index.js'
  import { Button } from '$lib/components/ui/button/index.js'
  import {
    FieldGroup,
    Field,
    FieldLabel,
    FieldDescription,
  } from '$lib/components/ui/field/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Checkbox } from '$lib/components/ui/checkbox/index.js'
  import { ArrowUpRight, LoaderCircle, KeyRound } from '@lucide/svelte'
  import { onMount, untrack } from 'svelte'
  import { request } from '../api'
  import InviteRequestForm from '../../features/accounts/InviteRequestForm.svelte'
  import { m } from '../../paraglide/messages.js'
  let {
    handle = $bindable(''),
    publishing = $bindable(false),
    livePublishing = false,
    busy = false,
    failed = false,
    submitError = '',
    onsubmit,
    initialMode,
    embedded = false,
    onbrowse,
  }: {
    handle?: string
    publishing?: boolean
    livePublishing?: boolean
    busy?: boolean
    failed?: boolean
    submitError?: string
    initialMode?: 'login' | 'signup'
    embedded?: boolean
    onbrowse?: () => void
    onsubmit: (mode: 'login' | 'signup', invitation: string, provider?: 'host' | 'bluesky', ageConfirmed?: boolean) => void
  } = $props()
  let signup = $state(
    untrack(() => initialMode ? initialMode === 'signup' : new URLSearchParams(location.search).get('mode') === 'signup'),
  )
  let invitation = $state(''),
    ageConfirmed = $state(false),
    minimumAge = $state(18)
  // In invite mode a visitor without a code asks for one here instead.
  let requesting = $state(false)
  let enrollment = $state<'open' | 'invite' | 'closed' | null>(null)
  // The node's own account server is the default way to join when it has one; Bluesky stays available.
  let accountHost = $state<string | null>(null)
  let provider = $state<'host' | 'bluesky'>('host')
  const hosted = $derived(!!accountHost && provider === 'host')
  let optionsError = $state(false)
  async function options() {
    optionsError = false
    try {
      const result = await request<{
        enrollment: 'open' | 'invite' | 'closed'
        accountHost?: string | null
        minimumAge?: number
      }>('/auth/options')
      enrollment = result.enrollment
      minimumAge = result.minimumAge ?? 18
      accountHost = result.accountHost ?? null
    } catch {
      optionsError = true
    }
  }
  onMount(() => {
    void options()
  })
</script>

<Card.Root class={'login-card' + (embedded ? ' login-card-embedded' : '')}>
  <Card.Header>
    <KeyRound size={23} class="text-primary mb-3" /><Card.Title class="text-xl">
      {signup ? m.login_title_join() : m.login_title()}
    </Card.Title><Card.Description>
      {signup
        ? hosted
          ? m.login_join_hosted()
          : m.login_join_bluesky()
        : m.login_description()}
    </Card.Description>
  </Card.Header>
  <Card.Content>
    {#if requesting}
      <InviteRequestForm compact />
      <Button type="button" variant="link" class="px-0 mt-2" onclick={() => (requesting = false)}>{m.login_have_code()}</Button>
    {:else}
    <form
      onsubmit={(e) => {
        e.preventDefault()
        if (!signup || enrollment === 'open' || enrollment === 'invite')
          onsubmit(signup ? 'signup' : 'login', invitation.trim(), signup ? (hosted ? 'host' : 'bluesky') : undefined, signup && ageConfirmed)
      }}
    >
      <FieldGroup>
        {#if !signup}<Field>
            <FieldLabel for="at-handle">{m.login_handle()}</FieldLabel><Input
              id="at-handle"
              bind:value={handle}
              placeholder="nama.etnos.space"
              autocomplete="username"
              autocapitalize="none"
              spellcheck={false}
              required
            /><FieldDescription>
              {m.login_password_stays()}{#if accountHost}{' '}{m.login_forgot()} <a class="cx-text-link" href={accountHost + '/akun/pulihkan'}>{m.login_recover()}</a>{/if}
            </FieldDescription>
          </Field>{:else}
          <p class="text-sm text-muted-foreground">
            {hosted
              ? m.login_hosted_note()
              : m.login_bluesky_note()}
          </p>
          {#if enrollment === 'invite'}<Field>
              <FieldLabel for="enrollment-invitation">
                {m.login_invite_code()}
              </FieldLabel>
              <Input
                id="enrollment-invitation"
                bind:value={invitation}
                required
                autocomplete="off"
                autocapitalize="none"
                spellcheck={false}
              />
              <FieldDescription>
                {m.login_no_code()} <button type="button" class="cx-text-link" onclick={() => (requesting = true)}>{m.login_request_invite()}</button>
              </FieldDescription>
            </Field>{:else if enrollment === 'closed'}<p role="status">
              {m.login_closed()}
            </p>
          {:else if optionsError}<p role="alert">
              {m.login_options_failed()}
            </p>
            <Button type="button" variant="outline" onclick={options}>
              {m.common_retry()}
            </Button>{/if}
        {/if}
        {#if signup && (enrollment === 'open' || enrollment === 'invite') && !requesting}<Field orientation="horizontal">
            <Checkbox id="signup-age" bind:checked={ageConfirmed} /><FieldLabel for="signup-age">
              {m.login_age({ age: minimumAge })}
            </FieldLabel>
          </Field>{/if}
        {#if livePublishing && !signup}<Field orientation="horizontal">
            <Checkbox
              id="publishing-consent"
              bind:checked={publishing}
            /><FieldLabel for="publishing-consent">
              {m.login_publishing()}
            </FieldLabel>
          </Field>{/if}
        {#if submitError}<p role="alert" class="cx-form-error">{submitError}</p>{:else if failed}<p role="alert" class="cx-form-error">
            {m.login_failed()}
          </p>{/if}
        <Button
          type="submit"
          disabled={busy ||
            (signup && (!enrollment || enrollment === 'closed' || !ageConfirmed))}
          class="w-full"
        >
          {#if busy}<LoaderCircle class="animate-spin" />{/if}{signup
            ? hosted ? m.login_create_etnos() : m.login_continue_bluesky()
            : m.login_continue()}<ArrowUpRight size={16} />
        </Button>
        {#if signup && accountHost}<Button type="button" variant="outline" class="w-full" disabled={busy} onclick={() => (provider = provider === 'host' ? 'bluesky' : 'host')}>
            {provider === 'host' ? m.login_use_bluesky() : m.login_etnos_only()}
          </Button>{/if}
        {#if signup}<FieldDescription>{m.login_private_note()}</FieldDescription>{/if}
      </FieldGroup>
    </form>
    {/if}
  </Card.Content>
  <Card.Footer class="border-t text-sm text-muted-foreground">
    <a href="/explore" class="cx-text-link" onclick={(event) => { if (onbrowse) { event.preventDefault(); event.stopPropagation(); onbrowse() } }}>{m.login_keep_reading()}</a>
    <Button
      type="button"
      variant="link"
      class="px-0"
      disabled={busy}
      onclick={() => {
        signup = !signup
        invitation = ''
      }}
    >
      {signup ? m.login_switch_to_login() : m.login_switch_to_join()}
    </Button>
  </Card.Footer>
</Card.Root>
