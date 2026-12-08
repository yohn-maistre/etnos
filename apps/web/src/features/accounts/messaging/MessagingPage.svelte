<script lang="ts">
  import '../../../styles/screens/messaging.css'
  import { m } from '../../../paraglide/messages.js'
  import {avatarTone} from '../../../lib/avatar-tone'
  import { onMount, onDestroy, untrack, tick } from 'svelte'
  import { SvelteURLSearchParams } from 'svelte/reactivity'
  import {
    MessageSquare,
    Plus,
    LockKeyhole,
    KeyRound,
    ArrowLeft,
    RefreshCw,
    Send,
    ShieldCheck,
    LoaderCircle,
    Ellipsis,
    UserRoundX,
    Check,
    X,
  } from '@lucide/svelte'
  import * as Card from '$lib/components/ui/card/index.js'
  import * as Dialog from '$lib/components/ui/dialog/index.js'
  import * as Dropdown from '$lib/components/ui/dropdown-menu/index.js'
  import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js'
  import * as Avatar from '$lib/components/ui/avatar/index.js'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import { Checkbox } from '$lib/components/ui/checkbox/index.js'
  import { request, initials, relativeDate, type Auth } from '../../../lib/api'
  import * as crypto from './crypto'
  import * as vault from './vault'
  import type { DmThread, DmMessage, DeviceState } from './types'
  let {
    auth,
    path,
    search,
    navigate,
  }: {
    auth: Auth
    path: string
    search: string
    navigate: (s: string) => void
  } = $props()
  let device = $state<DeviceState | null>(null),
    threads = $state<DmThread[]>([]),
    selected = $state<DmThread | null>(null),
    messages = $state<(vault.LocalMessage & { text: string })[]>([]),
    loading = $state(true),
    busy = $state(false),
    unlocked = $state(false),
    localExists = $state(false),
    error = $state(''),
    passphrase = $state(''),
    confirmation = $state(''),
    consent = $state(false),
    draft = $state(''),
    showNew = $state(false),
    showKeys = $state(false),
    safetyCode = $state(''),
    contactQuery = $state(''),
    contacts = $state<{ id: string; name: string; did: string }[]>([]),
    contactSearched = $state(false),
    pending = $state(false),
    closeKind = $state<'close' | 'block' | null>(null)
  let mountedActor: string | undefined
  let generation = 0
  let scroller = $state<HTMLDivElement>(),
    messageLimit = $state(100)
  const id = $derived(path.split('/')[2]),
    recipient = $derived(new SvelteURLSearchParams(search).get('to')),
    peer = $derived(selected?.participants.find((p) => p.id !== auth.actor?.id))
  async function guarded(fn: () => Promise<void>) {
    if (busy) return
    busy = true
    error = ''
    try {
      await fn()
    } catch (e) {
      error = e instanceof Error ? e.message : m.dm_process_failed()
    } finally {
      busy = false
    }
  }
  async function load() {
    if (!auth.actor) {
      loading = false
      return
    }
    const mine = ++generation,
      selectedId = id
    loading = true
    try {
      const [state, list] = await Promise.all([
        request<DeviceState>('/v1/dm/me'),
        request<DmThread[]>('/v1/dm/threads'),
      ])
      if (mine !== generation) return
      device = state
      threads = list
      localExists = await vault.exists(auth.actor.id)
      const chosen = selectedId
        ? await request<DmThread>('/v1/dm/threads/' + selectedId)
        : null
      if (mine !== generation) return
      selected = chosen
      messages = []
      pending = false
      if (unlocked && selected) await sync()
    } catch (e) {
      if (mine === generation)
        error = e instanceof Error ? e.message : m.dm_load_failed()
    } finally {
      if (mine === generation) loading = false
    }
  }
  $effect(() => {
    const route = path,
      account = auth.actor?.id
    untrack(() => {
      if (mountedActor !== account) {
        vault.lock()
        mountedActor = account
      }
      if (route && account) void load()
      else loading = false
    })
    return () => {
      generation++
    }
  })
  function locked() {
    unlocked = false
    messages = []
    draft = ''
    passphrase = ''
    confirmation = ''
    pending = false
  }
  onMount(() => {
    window.addEventListener('etnos-dm-locked', locked)
    return () => window.removeEventListener('etnos-dm-locked', locked)
  })
  onDestroy(() => vault.lock())
  async function setup() {
    await guarded(async () => {
      if (!auth.actor) return
      if (localExists) {
        const v = await vault.unlock(auth.actor.id, passphrase)
        if (device?.device && v.deviceId !== device.device.id) {
          vault.lock()
          throw Error(m.dm_device_key_mismatch())
        }
        unlocked = true
        passphrase = ''
        await registerPending()
        await load()
        return
      }
      if (device?.device)
        throw Error(
          m.dm_key_other_browser(),
        )
      if (!consent || passphrase !== confirmation)
        throw Error(
          m.dm_confirm_first(),
        )
      const pair = await crypto.signingKeys(),
        deviceId = globalThis.crypto.randomUUID(),
        packages: Record<string, crypto.Package> = {}
      for (let i = 0; i < 8; i++) {
        const p = await crypto.keyPackage(auth.actor.id, deviceId, pair)
        packages[p.id] = p
      }
      const registration = Object.values(packages).map((p) => ({
        id: p.id,
        data: p.data,
      }))
      await vault.create(auth.actor.id, passphrase, {
        actorId: auth.actor.id,
        deviceId,
        pair,
        packages,
        threads: {},
        registration,
      })
      unlocked = true
      passphrase = ''
      confirmation = ''
      await registerPending()
      await load()
    })
  }
  async function registerPending() {
    const v = vault.current()
    if (!v.registration) return
    await request('/v1/dm/device', {
      deviceId: v.deviceId,
      signatureKey: v.pair.publicKey,
      packages: v.registration,
    })
    delete v.registration
    await vault.save()
  }
  async function replenish() {
    await guarded(async () => {
      const v = vault.current(),
        fresh = []
      for (let i = 0; i < 8; i++) {
        const p = await crypto.keyPackage(v.actorId, v.deviceId, v.pair)
        v.packages[p.id] = p
        fresh.push({ id: p.id, data: p.data })
      }
      v.registration = fresh
      await vault.save()
      await registerPending()
      await load()
    })
  }
  async function begin(target: string) {
    await guarded(async () => {
      const v = vault.current(),
        prior = threads.find(
          (t) =>
            t.state !== 'closed' && t.participants.some((p) => p.id === target),
        )
      if (prior) {
        showNew = false
        navigate('/messages/' + prior.id)
        return
      }
      const t = await request<DmThread & { keyPackage: string }>(
          '/v1/dm/requests',
          {
            recipientId: target,
            deviceId: v.deviceId,
            requestKey: globalThis.crypto.randomUUID(),
          },
        ),
        own = await crypto.keyPackage(v.actorId, v.deviceId, v.pair),
        session = await crypto.initiate(t.id, own, t.keyPackage, t.participants)
      v.threads[t.id] = {
        state: session.state,
        pins: t.participants,
        seen: 0,
        texts: {},
        welcome: session.welcome,
      }
      await vault.save()
      await request('/v1/dm/threads/' + t.id + '/start', {
        deviceId: v.deviceId,
        welcome: session.welcome,
      })
      showNew = false
      navigate('/messages/' + t.id)
    })
  }
  async function resume() {
    await guarded(async () => {
      if (!selected) return
      const v = vault.current(),
        local = v.threads[selected.id]
      if (!local?.welcome)
        throw Error(
          m.dm_request_device(),
        )
      await request('/v1/dm/threads/' + selected.id + '/start', {
        deviceId: v.deviceId,
        welcome: local.welcome,
      })
      await load()
    })
  }
  async function acceptRequest() {
    await guarded(async () => {
      const t = selected
      if (!t?.welcome) return
      const v = vault.current()
      let local = v.threads[t.id]
      if (!local) {
        const p = v.packages[t.package_id]
        if (!p) throw Error(m.dm_invite_key_missing())
        const state = await crypto.accept(t.id, t.welcome, p, t.participants)
        local = v.threads[t.id] = {
          state,
          pins: t.participants,
          seen: 0,
          texts: {},
        }
        delete v.packages[t.package_id]
        await vault.save()
      }
      await request('/v1/dm/threads/' + t.id + '/decide', {
        deviceId: v.deviceId,
        accept: true,
      })
      await load()
    })
  }
  async function sync(t = selected) {
    if (!t || !auth.actor) return
    const v = vault.current(),
      local = v.threads[t.id]
    if (!local) {
      if (t.state === 'active' || t.state === 'closed')
        throw Error(m.dm_thread_key_missing())
      return
    }
    if (
      JSON.stringify(
        local.pins.map((p) => [p.id, p.deviceId, p.signatureKey]),
      ) !==
      JSON.stringify(
        t.participants.map((p) => [p.id, p.deviceId, p.signatureKey]),
      )
    )
      throw Error(m.dm_peer_key_changed())
    let after = local.seen,
      more = true
    while (more) {
      const page = await request<{ items: DmMessage[]; next: number | null }>(
        '/v1/dm/threads/' + t.id + '/messages?after=' + after,
      )
      for (const envelope of page.items) {
        if (envelope.sender_id === v.actorId) {
          if (!(envelope.client_id in local.texts))
            throw Error(m.dm_history_mismatch())
        } else {
          const decoded = await crypto.decrypt(
            local.state,
            local.pins,
            t.id,
            t.participants.find((p) => p.id !== v.actorId)!.id,
            envelope.ciphertext,
          )
          if (vault.current() !== v) throw Error(m.dm_vault_closed())
          local.state = decoded.state
          local.texts[envelope.client_id] = decoded.text
        }
        local.seen = envelope.version
        ;(local.rows ??= []).push({
          id: envelope.id,
          thread_id: envelope.thread_id,
          sender_id: envelope.sender_id,
          client_id: envelope.client_id,
          version: envelope.version,
          created: envelope.created,
        })
        after = envelope.version
      }
      if (page.items.length) await vault.save()
      more = page.next !== null
    }
    if (vault.current() !== v || selected?.id !== t.id) return
    messages = (local.rows ?? []).map((m) => ({
      ...m,
      text: local.texts[m.client_id] ?? '',
    }))
    pending = !!local.pending
    await request('/v1/dm/threads/' + t.id + '/read', { version: local.seen })
    await tick()
    scroller?.scrollTo({ top: scroller.scrollHeight, behavior: 'instant' })
  }
  async function flush(t = selected) {
    if (!t) return
    const v = vault.current(),
      local = v.threads[t.id]
    if (!local.pending) return
    await request('/v1/dm/threads/' + t.id + '/messages', {
      deviceId: v.deviceId,
      clientId: local.pending.clientId,
      ciphertext: local.pending.ciphertext,
    })
    delete local.pending
    await vault.save()
    await load()
  }
  async function send() {
    await guarded(async () => {
      const t = selected
      if (!t) return
      const v = vault.current(),
        local = v.threads[t.id],
        body = draft
      if (local.pending) {
        await flush(t)
        return
      }
      await sync(t)
      if (selected?.id !== t.id || vault.current() !== v)
        throw Error(m.dm_thread_changed())
      const result = await crypto.encrypt(
          local.state,
          local.pins,
          t.id,
          v.actorId,
          body,
        ),
        clientId = globalThis.crypto.randomUUID()
      if (selected?.id !== t.id || vault.current() !== v)
        throw Error(m.dm_thread_changed())
      local.state = result.state
      local.texts[clientId] = body
      local.pending = { clientId, ciphertext: result.ciphertext, text: body }
      await vault.save()
      pending = true
      draft = ''
      await flush(t)
    })
  }
  async function closeThread() {
    await guarded(async () => {
      if (!selected) return
      await request('/v1/dm/threads/' + selected.id + '/close', {
        block: closeKind === 'block',
      })
      closeKind = null
      await load()
    })
  }
  async function searchContacts() {
    await guarded(async () => {
      contacts = await request(
        '/v1/dm/contacts?q=' + encodeURIComponent(contactQuery),
      )
      contactSearched = true
    })
  }
</script>

<svelte:document
  onvisibilitychange={() => {
    if (document.visibilityState === 'hidden') vault.lock()
  }}
/>
<div class="cx-page-head">
  <h1>{m.dm_title()}</h1>
  <div class="cx-actions">
    {#if unlocked}<Button
        variant="ghost"
        size="icon"
        aria-label={m.dm_lock()}
        onclick={() => vault.lock()}
      >
        <LockKeyhole size={18} />
      </Button><Button
        variant="ghost"
        size="icon"
        aria-label={m.dm_new()}
        onclick={() => {
          showNew = true
          contacts = []
          contactSearched = false
        }}
      >
        <Plus size={19} />
      </Button>{/if}<Button
      variant="ghost"
      size="icon"
      aria-label={m.dm_refresh()}
      disabled={busy || loading}
      onclick={() => guarded(load)}
    >
      <RefreshCw size={17} />
    </Button>
  </div>
</div>
{#if !auth.actor}<div class="etnos-nodata">
    <MessageSquare size={26} />
    <h2>{m.dm_signed_out_title()}</h2>
    <p>{m.dm_signed_out()}</p>
    <Button href="/login">{m.dm_sign_in()}</Button>
  </div>
{:else if loading && !device}<div
    class="etnos-card etnos-inline"
    role="status"
  >
    <LoaderCircle size={18} class="animate-spin" />{m.dm_loading()}
  </div>
{:else if !unlocked}
  <div class="etnos-narrow">
    <Card.Root>
      <Card.Header>
        <KeyRound size={24} class="text-primary mb-2" /><Card.Title>
          {localExists ? m.dm_unlock_title() : m.dm_setup_title()}
        </Card.Title><Card.Description>
          {m.dm_experimental()}
        </Card.Description>
      </Card.Header><Card.Content>
        {#if device?.device && !localExists}<p class="cx-hint">
            {m.dm_key_elsewhere()}
          </p>
          <Button href="/preferences" variant="outline">
            {m.dm_restore_key()}
          </Button>{:else}<form
            class="cx-form"
            onsubmit={(e) => {
              e.preventDefault()
              setup()
            }}
          >
            <Label for="dm-passphrase">{m.dm_passphrase()}</Label><Input
              id="dm-passphrase"
              type="password"
              bind:value={passphrase}
              minlength={16}
              autocomplete={localExists ? 'current-password' : 'new-password'}
              required
            />{#if !localExists}<Label for="dm-passphrase-confirm">
                {m.dm_passphrase_repeat()}
              </Label><Input
                id="dm-passphrase-confirm"
                type="password"
                bind:value={confirmation}
                minlength={16}
                autocomplete="new-password"
                required
              />
              <p class="cx-hint">
                {m.dm_passphrase_hint()}
              </p>
              <div class="etnos-inline items-start">
                <Checkbox id="dm-consent" bind:checked={consent} /><Label
                  for="dm-consent"
                  class="flex-1 text-sm leading-relaxed"
                >
                  {m.dm_risk_consent()}
                </Label>
              </div>{/if}<Button
              type="submit"
              disabled={busy || (!localExists && !consent)}
            >
              {#if busy}<LoaderCircle
                  size={16}
                  class="animate-spin"
                />{/if}{localExists ? m.dm_open() : m.dm_activate()}
            </Button>
          </form>{/if}
      </Card.Content>
    </Card.Root>
  </div>
{:else if selected}
  <div class="dm-thread-head">
    <Button
      href="/messages"
      variant="ghost"
      size="icon"
      aria-label={m.dm_back()}
    >
      <ArrowLeft size={18} />
    </Button><Avatar.Root>
      <Avatar.Fallback class="avatar-tinted" style={avatarTone(peer?.id??'unknown')}>{initials(peer?.name ?? '?')}</Avatar.Fallback>
    </Avatar.Root>
    <div class="dm-peer">
      <h2>{peer?.name}</h2>
      <small>{m.dm_experimental_lower()}</small>
    </div>
    <Dropdown.Root>
      <Dropdown.Trigger class="dm-more" aria-label={m.dm_thread_options()}>
        <Ellipsis size={18} />
      </Dropdown.Trigger><Dropdown.Content align="end">
        <Dropdown.Item
          onSelect={() =>
            guarded(async () => {
              safetyCode = await crypto.fingerprint(selected!.participants)
              showKeys = true
            })}
        >
          <ShieldCheck size={16} />{m.dm_safety_code()}
        </Dropdown.Item><Dropdown.Separator /><Dropdown.Item
          onSelect={() => (closeKind = 'close')}
        >
          {m.dm_close_thread()}
        </Dropdown.Item><Dropdown.Item onSelect={() => (closeKind = 'block')}>
          <UserRoundX size={16} />{m.dm_block_user()}
        </Dropdown.Item>
      </Dropdown.Content>
    </Dropdown.Root>
  </div>
  {#if selected.state === 'preparing'}<div class="etnos-card">
      <p>{m.dm_request_unfinished()}</p>
      {#if !selected.incoming}<Button disabled={busy} onclick={resume}>
          {m.dm_request_continue()}
        </Button>{/if}
    </div>
  {:else if selected.state === 'pending'}<div class="etnos-card">
      {#if selected.incoming}<h2>{m.dm_request_title()}</h2>
        <p class="cx-hint">
          {m.dm_accept_hint({ name: peer?.name ?? '' })}
        </p>
        <div class="cx-actions">
          <Button disabled={busy} onclick={acceptRequest}>
            <Check size={16} />{m.dm_accept()}
          </Button><Button
            variant="outline"
            onclick={() => (closeKind = 'close')}
          >
            <X size={16} />{m.dm_decline()}
          </Button>
        </div>{:else}<p class="cx-hint">
          {m.dm_waiting_for({ name: peer?.name ?? '' })}
        </p>{/if}
    </div>
  {:else}
    {#if selected.state === 'closed'}<p class="dm-closed">
        {m.dm_closed_notice()}
      </p>{/if}
    <div bind:this={scroller} class="dm-messages" aria-label={m.dm_conversation()}>
      {#if messages.length > messageLimit}<Button
          variant="ghost"
          onclick={() => (messageLimit += 100)}
        >
          {m.dm_earlier()}
        </Button>{/if}{#each messages.slice(-messageLimit) as message}<article
          class:own={message.sender_id === auth.actor.id}
          class="dm-bubble"
        >
          <p>{message.text}</p>
          <small>{relativeDate(message.created)}</small>
        </article>{/each}{#if !messages.length}<div class="etnos-nodata">
          <MessageSquare size={24} />
          <h2>{m.dm_start()}</h2>
        </div>{/if}
    </div>
    {#if selected.state === 'active'}<form
        class="dm-composer"
        onsubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <Label for="dm-draft" class="sr-only">{m.dm_write()}</Label><Textarea
          id="dm-draft"
          bind:value={draft}
          placeholder={m.dm_write_placeholder()}
          rows={3}
          maxlength={6000}
          disabled={pending}
          required={!pending}
        />
        <div class="cx-between">
          <span class="cx-hint">
            {pending
              ? m.dm_unconfirmed()
              : m.dm_only_participants()}
          </span>
          <Button type="submit" disabled={busy || (!pending && !draft.trim())}>
            {#if busy}<LoaderCircle
                size={16}
                class="animate-spin"
              />{:else}<Send size={16} />{/if}{pending
              ? m.dm_resend()
              : m.dm_send()}
          </Button>
        </div>
      </form>{/if}
  {/if}
{:else}
  {#if recipient}<div class="etnos-card">
      <p>{m.dm_start_ask()}</p>
      <Button disabled={busy} onclick={() => begin(recipient)}>
        {m.dm_send_request()}
      </Button>
    </div>{/if}
  {#if device && device.availablePackages < 4}<div class="dm-refill">
      <p class="cx-hint">
        {m.dm_refill_hint()}
      </p>
      <Button variant="outline" disabled={busy} onclick={replenish}>
        {m.dm_refill()}
      </Button>
    </div>{/if}
  {#each threads as thread}{@const other = thread.participants.find(
      (p) => p.id !== auth.actor?.id,
    )}<Card.Root class="dm-inbox-row">
      <a href={'/messages/' + thread.id}>
        <Avatar.Root>
          <Avatar.Fallback class="avatar-tinted" style={avatarTone(other?.id??'unknown')}>{initials(other?.name ?? '?')}</Avatar.Fallback>
        </Avatar.Root>
        <span>
          <strong>{other?.name}</strong>
          <small>
            {thread.state === 'pending'
              ? thread.incoming
                ? m.dm_request_title()
                : m.dm_state_waiting()
              : thread.state === 'preparing'
                ? m.dm_state_unfinished()
                : thread.state === 'closed'
                  ? m.dm_state_closed()
                  : m.dm_state_encrypted()}
          </small>
        </span>
        {#if thread.version > thread.readVersion}<span
            class="unread-dot"
            aria-label={m.dm_unread()}
          ></span>{/if}
        <small>{relativeDate(thread.updated)}</small>
      </a>
    </Card.Root>{/each}
  {#if !threads.length && !loading}<div class="etnos-nodata">
      <MessageSquare size={26} />
      <h2>{m.dm_empty_title()}</h2>
      <p>
        {m.dm_empty()}
      </p>
      <Button onclick={() => (showNew = true)}>
        <Plus size={16} />{m.dm_new()}
      </Button>
    </div>{/if}
{/if}
{#if error && !showNew}<div class="etnos-card">
    <p role="alert" class="cx-form-error">{error}</p>
  </div>{/if}
<Dialog.Root bind:open={showNew}>
  <Dialog.Content class="platform-dialog">
    <Dialog.Header>
      <Dialog.Title>{m.dm_new()}</Dialog.Title><Dialog.Description>
        {m.dm_new_hint()}
      </Dialog.Description>
    </Dialog.Header>
    <form
      class="cx-form"
      onsubmit={(e) => {
        e.preventDefault()
        searchContacts()
      }}
    >
      <Label for="dm-contact">{m.dm_username()}</Label><Input
        id="dm-contact"
        bind:value={contactQuery}
        minlength={2}
        maxlength={100}
        required
      /><Button type="submit" variant="outline" disabled={busy}>{m.dm_search()}</Button>
    </form>
    {#each contacts as contact}<Button
        variant="ghost"
        class="dm-contact"
        aria-label={m.dm_send_to({ name: contact.name })}
        disabled={busy}
        onclick={() => begin(contact.id)}
      >
        <Avatar.Root>
          <Avatar.Fallback class="avatar-tinted" style={avatarTone(contact.id)}>{initials(contact.name)}</Avatar.Fallback>
        </Avatar.Root>
        <span>{contact.name}</span>
      </Button>{/each}{#if contactSearched && !contacts.length}<p
        class="cx-hint"
      >
        {m.dm_no_match()}
      </p>{/if}{#if error}<p role="alert" class="cx-form-error">{error}</p>{/if}
  </Dialog.Content>
</Dialog.Root>
<Dialog.Root bind:open={showKeys}>
  <Dialog.Content class="platform-dialog">
    <Dialog.Header>
      <Dialog.Title>{m.dm_safety_code()}</Dialog.Title><Dialog.Description>
        {m.dm_compare_code({ name: peer?.name ?? '' })}
      </Dialog.Description>
    </Dialog.Header>
    <code class="dm-safety-code">{safetyCode}</code>
    <p class="cx-hint">
      {m.dm_code_hint()}
    </p>
  </Dialog.Content>
</Dialog.Root>
<AlertDialog.Root
  open={closeKind !== null}
  onOpenChange={(v) => {
    if (!v) closeKind = null
  }}
>
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>
        {closeKind === 'block' ? m.dm_block_ask() : m.dm_close_ask()}
      </AlertDialog.Title><AlertDialog.Description>
        {m.dm_old_readable()} {closeKind === 'block'
          ? m.dm_block_effect()
          : m.dm_close_effect()}
      </AlertDialog.Description>
    </AlertDialog.Header><AlertDialog.Footer>
      <AlertDialog.Cancel>{m.dm_cancel()}</AlertDialog.Cancel><Button
        disabled={busy}
        onclick={closeThread}
      >
        {closeKind === 'block' ? m.dm_block() : m.dm_close_thread()}
      </Button>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
