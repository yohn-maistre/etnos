<script lang="ts">
  import '../../styles/screens/account.css'
  import { m } from '../../paraglide/messages.js'
  import { untrack } from 'svelte'
  import {
    Bell,
    CheckCheck,
    MessageCircle,
    MessageSquare,
    BookOpen,
    Users,
    RefreshCw,
    Check,
    LoaderCircle,
  } from '@lucide/svelte'
  import * as Card from '$lib/components/ui/card/index.js'
  import { Button } from '$lib/components/ui/button/index.js'
  import {
    request,
    relativeDate,
    type Auth,
    type ActivityInbox,
    type ActivityItem,
  } from '../../lib/api'
  let {
    auth,
    navigate,
    onError,
    onUnread,
  }: {
    auth: Auth
    navigate: (s: string) => void
    onError: (s: string) => void
    onUnread: (n: number) => void
  } = $props()
  let inbox = $state<ActivityInbox>({ items: [], unread: 0, window: 100 }),
    loading = $state(true),
    busy = $state(false),
    error = $state(''),
    tab = $state('all')
  const display = $derived(
    tab === 'unread' ? inbox.items.filter((i) => !i.read) : inbox.items,
  )
  let generation = 0
  async function load() {
    const mine = ++generation
    if (!auth.actor) {
      loading = false
      return
    }
    loading = true
    error = ''
    try {
      const data = await request<ActivityInbox>('/v1/notifications')
      if (mine !== generation) return
      inbox = data
      onUnread(data.unread)
    } catch (e) {
      if (mine === generation)
        error = e instanceof Error ? e.message : m.activity_load_failed()
    } finally {
      if (mine === generation) loading = false
    }
  }
  $effect(() => {
    const id = auth.actor?.id
    untrack(() => {
      if (id) void load()
      else loading = false
    })
    return () => {
      generation++
    }
  })
  async function mark(ids: string[]) {
    if (busy) return
    busy = true
    try {
      inbox = await request<ActivityInbox>('/v1/notifications/read', { ids })
      onUnread(inbox.unread)
    } catch (e) {
      onError(e instanceof Error ? e.message : m.activity_not_saved())
      await load()
    } finally {
      busy = false
    }
  }
  async function open(item: ActivityItem) {
    if (!item.read) await mark([item.id])
    navigate(item.href)
  }
</script>

<div class="cx-page-head">
  <h1>{m.activity_title()}</h1>
  <div class="cx-actions">
    <Button
      variant="ghost"
      size="icon"
      aria-label={m.activity_reload()}
      onclick={load}
      disabled={loading}
    >
      <RefreshCw size={17} />
    </Button>{#if inbox.unread}<Button
        variant="ghost"
        size="icon"
        aria-label={m.activity_mark_all()}
        disabled={busy}
        onclick={() =>
          mark(inbox.items.filter((i) => !i.read).map((i) => i.id))}
      >
        <CheckCheck size={19} />
      </Button>{/if}
  </div>
</div>
{#if !auth.actor}<div class="etnos-nodata">
    <Bell size={26} />
    <h2>{m.activity_signed_out_title()}</h2>
    <p>{m.activity_signed_out()}</p>
    <Button href="/login">{m.activity_sign_in()}</Button>
  </div>
{:else}
  <div class="filter-tabs" role="group" aria-label={m.activity_filter()}>
    <Button
      variant="ghost"
      aria-pressed={tab === 'all'}
      onclick={() => (tab = 'all')}
    >
      {m.activity_all()}
    </Button><Button
      variant="ghost"
      aria-pressed={tab === 'unread'}
      onclick={() => (tab = 'unread')}
    >
      {m.activity_unread()}{#if inbox.unread}<span class="activity-count">
          {inbox.unread}
        </span>{/if}
    </Button>
  </div>
  {#if loading}<div class="etnos-card etnos-inline" role="status">
      <LoaderCircle class="animate-spin" size={18} />{m.activity_loading()}
    </div>{:else if error}<div class="etnos-card">
      <p role="alert">{error}</p>
      <Button variant="outline" onclick={load}>{m.activity_retry()}</Button>
    </div>{:else if !display.length}<div class="etnos-nodata">
      <CheckCheck size={26} />
      <h2>
        {tab === 'unread' ? m.activity_all_read() : m.activity_none()}
      </h2>
      <p>{m.activity_empty_hint()}</p>
    </div>{:else}
    {#each display as item}<Card.Root
        class={'activity-row' + (!item.read ? ' unread' : '')}
      >
        <a
          href={item.href}
          class="activity-link"
          onclick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            void open(item)
          }}
        >
          <span class="activity-icon">
            {#if item.kind.startsWith('dm-')}<MessageSquare
                size={20}
              />{:else if item.kind === 'reply'}<MessageCircle
                size={20}
              />{:else if item.kind.startsWith('wiki')}<BookOpen
                size={20}
              />{:else}<Users size={20} />{/if}
          </span>
          <span>
            <strong>{item.detail}</strong>
            <span class="activity-title">{item.title}</span>
            <small>{relativeDate(item.created)}</small>
          </span>
        </a>
        {#if !item.read}<Button
            variant="ghost"
            size="icon"
            aria-label={m.activity_mark_read()}
            disabled={busy}
            onclick={() => mark([item.id])}
          >
            <Check size={17} />
          </Button>{/if}
      </Card.Root>{/each}
    {#if inbox.items.length === inbox.window}<p class="etnos-card cx-hint">
        {m.activity_window({ count: inbox.window })}
      </p>{/if}
  {/if}{/if}
