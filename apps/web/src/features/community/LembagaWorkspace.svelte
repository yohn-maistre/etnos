<script lang="ts">
  import { ArrowLeft, BookOpen, Columns2, Globe, LockKeyhole, MessageSquareText, Square, ArrowUpRight } from '@lucide/svelte'
  import { Badge } from '$lib/components/ui/badge/index.js'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Separator } from '$lib/components/ui/separator/index.js'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import { request, type Auth, type Community } from '../../lib/api'
  import { screens } from '../../lib/lazy-screens'
  import { m } from '../../paraglide/messages.js'

  type GroupAuthority = {
    slug: string
    handle: string
    authorityDid: string
    custodyRing: '1A' | '1B' | '0'
    provisioned: boolean
  }

  type WorkspaceGroup = {
    id: string
    title: string
    description: string
    visibility: 'public' | 'hidden-private'
    spaces: Community[]
    authority?: GroupAuthority
    canManage?: boolean
  }

  type RoomPost = {
    id: string
    text: string
    created: number
    author?: { name?: string }
  }

  let {
    groupId = '',
    auth,
    communities = [],
    nodeMode = false,
    onSwitchToFeed,
  }: {
    groupId?: string
    auth: Auth
    communities?: Community[]
    nodeMode?: boolean
    onSwitchToFeed?: () => void
  } = $props()

  let group = $state<WorkspaceGroup | null>(null)
  let groupsList = $state<Array<{ id: string; title: string; visibility: string }>>([])
  let activeGroupId = $state('')
  let splitPane = $state(true)
  let rightTab = $state<'channel' | 'pustaka'>('channel')
  let activeSpaceId = $state('')
  let roomPosts = $state<RoomPost[]>([])
  let loading = $state(true)
  let roomLoading = $state(false)
  let error = $state('')

  const activeSpace = $derived(group?.spaces.find((s) => s.id === activeSpaceId) ?? group?.spaces[0] ?? null)

  function ringLabel(ring?: '1A' | '1B' | '0' | null): string {
    if (ring === '1B') return m.ring_1b_short()
    if (ring === '0') return m.ring_0_short()
    return m.ring_1a_short()
  }

  function ringTitle(ring?: '1A' | '1B' | '0' | null): string {
    if (ring === '1B') return m.ring_1b_title()
    if (ring === '0') return m.ring_0_title()
    return m.ring_1a_title()
  }

  $effect(() => {
    const ctrl = new AbortController()
    void auth.actor?.id
    loading = true
    error = ''
    const init = async () => {
      try {
        let targetId = groupId || activeGroupId
        if (!targetId) {
          const list = await request<Array<{ id: string; title: string; visibility: string }>>('/v1/groups', undefined, ctrl.signal, true)
          if (ctrl.signal.aborted) return
          groupsList = list
          targetId = list[0]?.id ?? ''
          activeGroupId = targetId
        }
        if (!targetId) {
          group = null
          return
        }
        const g = await request<WorkspaceGroup>(`/v1/groups/${encodeURIComponent(targetId)}`, undefined, ctrl.signal, true)
        if (ctrl.signal.aborted) return
        group = g
        if (g.spaces.length && !g.spaces.some((s) => s.id === activeSpaceId)) {
          activeSpaceId = g.spaces[0].id
        }
      } catch (e) {
        if (!ctrl.signal.aborted) error = e instanceof Error ? e.message : m.app_load_failed()
      } finally {
        if (!ctrl.signal.aborted) loading = false
      }
    }
    void init()
    return () => ctrl.abort()
  })

  $effect(() => {
    const spaceId = activeSpace?.id
    if (!spaceId || rightTab !== 'channel') {
      roomPosts = []
      return
    }
    const ctrl = new AbortController()
    roomLoading = true
    request<{ items?: RoomPost[] }>(`/v1/feed/page?community=${encodeURIComponent(spaceId)}&limit=12`, undefined, ctrl.signal, true)
      .then((res) => {
        if (!ctrl.signal.aborted) roomPosts = res.items ?? []
      })
      .catch(() => {
        if (!ctrl.signal.aborted) roomPosts = []
      })
      .finally(() => {
        if (!ctrl.signal.aborted) roomLoading = false
      })
    return () => ctrl.abort()
  })
</script>

<section class="ws-shell" aria-busy={loading}>
  {#if nodeMode}
    <div class="ws-node-bar">
      <div class="ws-node-info">
        <Badge variant="secondary">{m.ring_1b_short()}</Badge>
        <span>{m.workspace_node_banner()}</span>
      </div>
      {#if onSwitchToFeed}
        <Button variant="outline" size="sm" onclick={onSwitchToFeed}>{m.workspace_switch_square()}</Button>
      {/if}
    </div>
  {/if}

  <header class="ws-head">
    <div class="ws-head-left">
      {#if group && !nodeMode}
        <a class="ws-back" href={'/groups/' + group.id}>
          <ArrowLeft size={15} aria-hidden="true" />
          <span>{group.title}</span>
        </a>
      {/if}
      <h1>{group ? `${m.workspace_title()} · ${group.title}` : m.workspace_title()}</h1>
      {#if group?.authority}
        <p class="ws-auth-line">
          <span>{m.workspace_authority()}:</span>
          <code>{group.authority.handle}</code>
          <Badge variant="secondary" title={ringTitle(group.authority.custodyRing)}>{ringLabel(group.authority.custodyRing)}</Badge>
        </p>
      {/if}
    </div>
    <div class="ws-controls">
      <div class="ws-seg" role="radiogroup" aria-label={m.workspace_title()}>
        <button type="button" role="radio" aria-checked={!splitPane} class:active={!splitPane} onclick={() => (splitPane = false)}>
          <Square size={14} aria-hidden="true" />
          <span>{m.workspace_single_pane()}</span>
        </button>
        <button type="button" role="radio" aria-checked={splitPane} class:active={splitPane} onclick={() => (splitPane = true)}>
          <Columns2 size={14} aria-hidden="true" />
          <span>{m.workspace_split_pane()}</span>
        </button>
      </div>
      {#if group?.canManage}
        <Button variant="outline" size="sm" href={'/groups/' + group.id + '/situs'}>
          <Globe size={14} aria-hidden="true" />
          <span>{m.workspace_open_situs()}</span>
        </Button>
      {/if}
    </div>
  </header>

  {#if !groupId && groupsList.length > 1}
    <div class="ws-group-bar">
      {#each groupsList as g (g.id)}
        <button type="button" class="ws-pill" class:active={activeGroupId === g.id} onclick={() => (activeGroupId = g.id)}>
          {g.title}
        </button>
      {/each}
    </div>
  {/if}

  {#if loading}
    <ContentSkeleton rows={4} />
  {:else if error}
    <p class="ws-empty" role="alert">{error}</p>
  {:else if !group}
    <p class="ws-empty">{m.workspace_select_channel()}</p>
  {:else}
    <div class="ws-grid" class:split={splitPane}>
      <aside class="ws-left" aria-label={m.workspace_channels()}>
        <div class="ws-section-head">
          <h2>{m.workspace_channels()}</h2>
          <span class="ws-count tabular-nums">{group.spaces.length}</span>
        </div>
        <ul class="ws-channels">
          {#each group.spaces as sp (sp.id)}
            <li>
              <button
                type="button"
                class="ws-channel-row"
                class:active={activeSpace?.id === sp.id && rightTab === 'channel'}
                onclick={() => {
                  activeSpaceId = sp.id
                  rightTab = 'channel'
                }}
              >
                <span class="ws-ch-title">
                  {#if sp.visibility === 'public'}
                    <Globe size={14} aria-hidden="true" />
                  {:else}
                    <LockKeyhole size={14} aria-hidden="true" />
                  {/if}
                  <strong>{sp.title}</strong>
                </span>
                {#if sp.visibility !== 'public'}
                  <Badge variant="secondary" title={ringTitle(sp.custodyRing)}>{ringLabel(sp.custodyRing)}</Badge>
                {/if}
              </button>
            </li>
          {/each}
        </ul>
        <Separator />
        <button
          type="button"
          class="ws-channel-row"
          class:active={rightTab === 'pustaka'}
          onclick={() => (rightTab = 'pustaka')}
        >
          <span class="ws-ch-title">
            <BookOpen size={14} aria-hidden="true" />
            <strong>{m.pustaka_title()}</strong>
          </span>
        </button>
      </aside>

      <div class="ws-right">
        {#if rightTab === 'pustaka'}
          {#await screens.pustaka()}<ContentSkeleton rows={3} />{:then panel}
            <panel.default scope="group" id={group.id} communities={communities.length ? communities : group.spaces} />
          {/await}
        {:else if activeSpace}
          <div class="ws-room-head">
            <div>
              <div class="ws-room-title-row">
                <h2>{activeSpace.title}</h2>
                {#if activeSpace.visibility !== 'public'}
                  <Badge variant="secondary" title={ringTitle(activeSpace.custodyRing)}>{ringLabel(activeSpace.custodyRing)}</Badge>
                {/if}
              </div>
              {#if activeSpace.description}<p class="ws-room-desc">{activeSpace.description}</p>{/if}
            </div>
            <Button variant="outline" size="sm" href={'/communities/' + activeSpace.id}>
              <span>{m.workspace_open_room()}</span>
              <ArrowUpRight size={14} aria-hidden="true" />
            </Button>
          </div>
          <Separator />
          {#if roomLoading}
            <ContentSkeleton rows={3} />
          {:else if roomPosts.length === 0}
            <p class="ws-empty">{m.pustaka_empty()}</p>
          {:else}
            <ul class="ws-posts">
              {#each roomPosts as p (p.id)}
                <li>
                  <a class="ws-post-row" href={'/square/' + p.id}>
                    <MessageSquareText size={15} aria-hidden="true" />
                    <div>
                      <strong>{p.author?.name ?? m.workspace_member_fallback()}</strong>
                      <p>{p.text.slice(0, 220)}</p>
                    </div>
                  </a>
                </li>
              {/each}
            </ul>
          {/if}
        {:else}
          <p class="ws-empty">{m.workspace_select_channel()}</p>
        {/if}
      </div>
    </div>
  {/if}
</section>

<style>
  .ws-shell { display: grid; gap: 18px; padding: 20px 24px 36px; }
  @media (max-width: 640px) { .ws-shell { padding: 16px 16px 32px; } }
  .ws-node-bar {
    display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
    padding: 12px 14px; border-radius: var(--r-card, 16px); background: var(--secondary);
  }
  .ws-node-info { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 14px; }
  .ws-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; flex-wrap: wrap; }
  .ws-head-left { display: grid; gap: 6px; }
  .ws-head h1 { margin: 0; font-size: 24px; font-weight: 800; letter-spacing: -0.02em; }
  .ws-back { display: inline-flex; align-items: center; gap: 6px; font-size: 13.5px; color: var(--muted-foreground); text-decoration: none; }
  .ws-back:hover { color: var(--foreground); }
  .ws-auth-line { margin: 0; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 13.5px; color: var(--muted-foreground); }
  .ws-auth-line code { font-size: 13px; color: var(--foreground); }
  .ws-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .ws-seg {
    display: inline-flex; padding: 3px; border-radius: var(--r-pill, 999px); border: 1px solid var(--border);
  }
  .ws-seg button {
    display: inline-flex; align-items: center; gap: 6px; min-height: 30px; padding: 0 12px;
    border-radius: var(--r-pill, 999px); border: 0; background: transparent; color: var(--foreground);
    font-size: 13px; font-weight: 600; cursor: pointer;
  }
  .ws-seg button.active { background: var(--foreground); color: var(--background); }
  .ws-group-bar { display: flex; flex-wrap: wrap; gap: 6px; }
  .ws-pill {
    min-height: 34px; padding: 0 13px; border-radius: var(--r-pill, 999px); border: 1px solid var(--border);
    background: transparent; color: var(--foreground); font-size: 13.5px; font-weight: 550; cursor: pointer;
  }
  .ws-pill.active { background: var(--foreground); color: var(--background); border-color: transparent; }
  .ws-grid { display: grid; gap: 16px; grid-template-columns: minmax(0, 1fr); }
  @media (min-width: 820px) { .ws-grid.split { grid-template-columns: minmax(0, 240px) minmax(0, 1fr); align-items: start; } }
  .ws-left { display: grid; gap: 10px; padding: 14px; border-radius: var(--r-card, 16px); border: 1px solid var(--border); min-width: 0; overflow: hidden; }
  .ws-section-head { display: flex; align-items: center; justify-content: space-between; min-width: 0; }
  .ws-section-head h2 { margin: 0; font-size: 15px; font-weight: 700; }
  .ws-count { font-size: 13px; color: var(--muted-foreground); }
  .ws-channels { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; min-width: 0; }
  .ws-channels li { min-width: 0; }
  .ws-channel-row {
    width: 100%; min-width: 0; display: flex; align-items: center; justify-content: space-between; gap: 6px;
    padding: 9px 10px; border-radius: var(--r-field, 12px); border: 0; background: transparent;
    color: var(--foreground); text-align: left; cursor: pointer; font-size: 14px; overflow: hidden;
  }
  .ws-channel-row:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .ws-channel-row.active { background: var(--secondary); }
  .ws-ch-title { display: inline-flex; align-items: center; gap: 7px; flex: 1; min-width: 0; overflow: hidden; }
  .ws-ch-title :global(svg) { flex-shrink: 0; }
  .ws-ch-title strong { font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ws-right { display: grid; gap: 14px; padding: 16px; border-radius: var(--r-card, 16px); border: 1px solid var(--border); min-width: 0; overflow: hidden; }
  .ws-room-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .ws-room-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .ws-room-head h2 { margin: 0; font-size: 18px; font-weight: 700; }
  .ws-room-desc { margin: 4px 0 0; font-size: 14px; color: var(--muted-foreground); }
  .ws-posts { list-style: none; margin: 0; padding: 0; display: grid; }
  .ws-post-row {
    display: flex; align-items: flex-start; gap: 10px; padding: 12px 0; border-bottom: 1px solid var(--border);
    text-decoration: none; color: var(--foreground);
  }
  .ws-post-row:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .ws-post-row strong { display: block; font-size: 14px; font-weight: 700; }
  .ws-post-row p { margin: 3px 0 0; font-size: 14px; color: color-mix(in oklab, var(--foreground) 78%, transparent); line-height: 1.45; }
  .ws-empty { margin: 0; font-size: 14.5px; color: var(--muted-foreground); }
</style>
