<script lang="ts">
  import '../../styles/screens/community.css'
  import { m } from '../../paraglide/messages.js'
  import RequestsPanel from './RequestsPanel.svelte'
  import LembagaPage, { type LembagaGroup } from './LembagaPage.svelte'
  import {avatarTone} from '../../lib/avatar-tone'
  import { markdown } from '../../lib/markdown'
  import { tabScroll } from '../../lib/tab-scroll'
  import { untrack } from 'svelte'
  import {
    Building2,
    Users,
    LockKeyhole,
    Plus,
    ArrowUpRight,
    MapPin,
    ListTodo,
    Check,
    LoaderCircle,
    Link,
  } from '@lucide/svelte'
  import * as Card from '$lib/components/ui/card/index.js'
  import * as Dialog from '$lib/components/ui/dialog/index.js'
  import * as Tabs from '$lib/components/ui/tabs/index.js'
  import * as Avatar from '$lib/components/ui/avatar/index.js'
  import Choice from '../../components/Choice.svelte'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import { Badge } from '$lib/components/ui/badge/index.js'
  import {
    request,
    initials,
    relativeDate,
    type Auth,
    type Community,
    type Membership,
  } from '../../lib/api'
  type Context = {
    id: string
    slug: string
    title: string
    kind: string
    description: string
  }
  type Group = LembagaGroup
  type Work = {
    id: string
    group_id: string
    community_id: string
    title: string
    description: string
    state: string
    revision: number
    updated: number
    origin_post_id: string | null
    sponsor: { id: string; title: string; sponsorship: string }
    contexts: Context[]
    result: { id: string; text: string; citations: string[] } | null
  }
  type Result = {
    id: string
    digest: string
    text: string
    citations: string[]
    state: string
    author_id: string
  }
  let {
    path,
    auth,
    onError,
    navigate,
  }: {
    path: string
    auth: Auth
    onError: (s: string) => void
    navigate: (s: string) => void
  } = $props()
  let communities = $state<Community[]>([]),
    memberships = $state<Membership[]>([])
  let groups = $state<Group[]>([]),
    contexts = $state<Context[]>([]),
    works = $state<Work[]>([]),
    roles = $state<{ group_id: string; role: string }[]>([])
  let group = $state<Group | null>(null),
    work = $state<Work | null>(null),
    results = $state<Result[]>([])
  let loading = $state(true),
    busy = $state(false),
    error = $state(''),
    modal = $state<
      null | 'group' | 'space' | 'work' | 'context' | 'result' | 'members'
    >(null),
    modalError = $state(''),
    tab = $state('work')
  let title = $state(''),
    description = $state(''),
    kind = $state('institution'),
    visibility = $state('public'),
    communityId = $state(''),
    groupId = $state(''),
    contextId = $state(''),
    slug = $state(''),
    language = $state('id'),
    citations = $state(''),
    memberId = $state(''),
    memberQuery = $state(''),
    memberOptions = $state<{ id: string; name: string; kind: string }[]>([]),
    memberRole = $state('member'),
    bindId = $state(''),
    requestKey = $state('')
  let roster = $state<
    { actor_id: string; name: string; role: string; active: number }[]
  >([])
  let generation = 0
  const segments = $derived(path.split('/').filter(Boolean)),
    canManage = (id: string) =>
      roles.some(
        (r) => r.group_id === id && ['owner', 'steward'].includes(r.role),
      ),
    isMember = (id: string) => memberships.some((r) => r.community_id === id)
  const eligible = $derived(
    groups.filter(
      (g) =>
        canManage(g.id) &&
        g.visibility === 'public' &&
        g.sponsorship === 'enabled',
    ),
  )
  const states: Record<string, string> = {
    proposed: m.fp_proposed(),
    adopted: m.fp_adopted(),
    active: m.fp_active(),
    blocked: m.fp_blocked(),
    completed: m.fp_completed(),
    withdrawn: m.fp_withdrawn(),
  }
  async function load(route = path, actorId = auth.actor?.id) {
    const mine = ++generation
    loading = true
    error = ''
    group = null
    work = null
    results = []
    try {
      const [gs, cs, ws, rs, forums, forumRoles] = await Promise.all([
        request<Group[]>('/v1/groups'),
        request<Context[]>('/v1/contexts'),
        request<Work[]>('/v1/work'),
        actorId
          ? request<typeof roles>('/v1/group-memberships')
          : Promise.resolve([]),
        request<Community[]>('/v1/communities'),
        actorId
          ? request<Membership[]>('/v1/memberships')
          : Promise.resolve([]),
      ])
      if (mine !== generation) return
      communities = forums
      memberships = forumRoles
      groups = gs
      contexts = cs
      works = ws
      roles = rs
      const [page, id] = route.split('/').filter(Boolean)
      if (page === 'groups' && id) {
        const g = await request<Group>('/v1/groups/' + id)
        if (mine !== generation) return
        group = g
      }
      if (page === 'work' && id) {
        const w = await request<Work>('/v1/work/' + id)
        if (mine !== generation) return
        work = w
        if (canManage(w.group_id)) {
          const ps = await request<Result[]>('/v1/work/' + id + '/proposals')
          if (mine === generation) results = ps
        }
      }
      if (
        page === 'groups' &&
        !id &&
        location.search.includes('create=true') &&
        actorId
      )
        open('group')
      if (
        page === 'contexts' &&
        !id &&
        location.search.includes('create=true') &&
        actorId &&
        auth.steward
      ) {
        open('context')
        kind =
          new URLSearchParams(location.search).get('kind') === 'topic'
            ? 'topic'
            : 'region'
        slug = ''
      }
    } catch (e) {
      if (mine === generation)
        error = e instanceof Error ? e.message : m.fp_load_failed()
    } finally {
      if (mine === generation) loading = false
    }
  }
  $effect(() => {
    const route = path,
      actorId = auth.actor?.id
    untrack(() => void load(route, actorId))
    return () => {
      generation++
    }
  })
  function open(value: typeof modal) {
    if (!auth.actor) {
      navigate('/login')
      return
    }
    modal = value
    modalError = ''
    title = ''
    description = ''
    citations = ''
    visibility = 'public'
    kind = 'institution'
    contextId = ''
    bindId = ''
    memberId = ''
    memberQuery = ''
    memberOptions = []
    groupId = group?.id ?? eligible[0]?.id ?? ''
    communityId =
      communities.find((c) => c.visibility === 'public' && isMember(c.id))
        ?.id ?? ''
    requestKey = crypto.randomUUID()
    if (value === 'members' && group)
      void request<typeof roster>('/v1/groups/' + group.id + '/members')
        .then((r) => (roster = r))
        .catch((e) => (modalError = e.message))
  }
  async function action(fn: () => Promise<void>) {
    if (busy) return
    busy = true
    try {
      await fn()
    } catch (e) {
      const msg = e instanceof Error ? e.message : m.fp_failed()
      if (modal) modalError = msg
      else onError(msg)
    } finally {
      busy = false
    }
  }
  async function submit() {
    await action(async () => {
      if (modal === 'group') {
        const g = await request<Group>('/v1/groups', {
          title,
          description,
          kind,
          visibility,
        })
        modal = null
        navigate('/groups/' + g.id)
      } else if (modal === 'space' && group) {
        await request(
          '/v1/groups/' + group.id + '/spaces',
          bindId
            ? { communityId: bindId }
            : { title, description, visibility, automation: false },
        )
        modal = null
        await load()
      } else if (modal === 'context') {
        const c = await request<Context>('/v1/contexts', {
          title,
          description,
          slug:
            slug ||
            title
              .normalize('NFKD')
              .replace(/[\u0300-\u036f]/g, '')
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-|-$/g, '')
              .slice(0, 64) ||
            'konteks-' + crypto.randomUUID().slice(0, 8),
          kind,
          language,
          aliases: [],
        })
        modal = null
        navigate('/wiki/' + c.slug)
      } else if (modal === 'work') {
        const w = await request<Work>('/v1/work', {
          groupId,
          communityId,
          title,
          description,
          requestKey,
          contextIds: contextId ? [contextId] : [],
        })
        modal = null
        navigate('/work/' + w.id)
      } else if (modal === 'result' && work) {
        await request('/v1/work/' + work.id + '/proposals', {
          text: description,
          citations: citations
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
        })
        modal = null
        await load()
      } else if (modal === 'members' && group) {
        await request('/v1/groups/' + group.id + '/members', {
          actorId: memberId,
          role: memberRole,
          active: true,
        })
        roster = await request('/v1/groups/' + group.id + '/members')
        memberId = ''
      }
    })
  }

</script>

{#snippet workList(items: Work[])}
  <div class="work-list">
    {#each items as w}<Card.Root class="object-card">
        <Card.Content>
          <div class="cx-between">
            <Badge variant="secondary">{states[w.state] ?? w.state}</Badge>
            <span class="cx-hint">{relativeDate(w.updated)}</span>
          </div>
          <a class="object-title" href={'/work/' + w.id}>{w.title}</a>
          <p class="line-clamp-2 cx-hint">{w.description}</p>
          <a class="object-sponsor" href={'/groups/' + w.sponsor.id}>
            <Building2 size={14} />{w.sponsor.title}
          </a>
        </Card.Content>
      </Card.Root>{/each}
  </div>
{/snippet}
{#if loading}<ContentSkeleton />
{:else if error}<div class="etnos-card">
    <h1>{m.fp_unavailable()}</h1>
    <p role="alert" class="cx-hint">{error}</p>
    <Button variant="outline" onclick={() => load()}>{m.common_retry()}</Button>
  </div>
{:else if segments[0] === 'groups' && group}
  {#snippet groupActions()}
  {#if group}
    {#if canManage(group.id)}
        <Button variant="outline" onclick={() => open('space')}>
          <Plus size={16} />{m.fp_add_community()}
        </Button><Button variant="outline" onclick={() => open('members')}>
          {m.fp_manage_members()}
        </Button>{#if group.sponsorship === 'enabled'}<Button
            onclick={() => open('work')}
          >
            <Plus size={16} />{m.fp_public_work()}
          </Button>{:else if group.visibility === 'public'}<Button
            variant="outline"
            disabled={busy || group.sponsorship === 'pending'}
            onclick={() =>
              action(async () => {
                await request(
                  '/v1/groups/' + group!.id + '/request-sponsorship',
                  {},
                )
                await load()
              })}
          >
            {group.sponsorship === 'pending'
              ? m.fp_sponsor_pending()
              : m.fp_sponsor_request()}
          </Button>{/if}
      {/if}
    {#if auth.steward && group.sponsorship === 'pending'}<div
        class="review-banner"
      >
        <p>{m.fp_sponsor_review()}</p>
        <Button
          disabled={busy}
          onclick={() =>
            action(async () => {
              await request('/v1/groups/' + group!.id + '/sponsorship', {
                enabled: true,
              })
              await load()
            })}
        >
          <Check size={15} />{m.fp_sponsor_approve()}
        </Button>
      </div>{/if}
    {#if auth.steward && group.sponsorship === 'enabled'}<Button
        variant="ghost"
        disabled={busy}
        onclick={() =>
          action(async () => {
            await request('/v1/groups/' + group!.id + '/sponsorship', {
              enabled: false,
            })
            await load()
          })}
      >
        {m.fp_sponsor_suspend()}
      </Button>{/if}
  {/if}
  {/snippet}
  <LembagaPage {group} {auth} onChanged={() => load()} actions={groupActions} />
  <Tabs.Root bind:value={tab}>
    <div class="section-tab-scroll" use:tabScroll>
      <Tabs.List variant="line" class="page-tabs" aria-label={m.fp_activity()}>
        <Tabs.Trigger value="work">{m.fp_public_work()}</Tabs.Trigger>{#if canManage(group.id)}<Tabs.Trigger value="requests">{m.fp_requests()}</Tabs.Trigger>{/if}
      </Tabs.List>
    </div>
    <Tabs.Content value="work">
      {@render workList(
        works.filter((w) => w.group_id === group!.id),
      )}{#if !works.some((w) => w.group_id === group!.id)}<div
          class="etnos-nodata"
        >
          <ListTodo size={26} />
          <h2>{m.fp_no_work()}</h2>
        </div>{/if}
    </Tabs.Content>
    {#if canManage(group.id)}<Tabs.Content value="requests"><RequestsPanel groupId={group.id} onError={onError} /></Tabs.Content>{/if}
  </Tabs.Root>
{:else if segments[0] === 'work' && work}
  <div class="cx-detail-head">
    <div class="cx-between">
      <Badge variant="secondary">{states[work.state]}</Badge>
      <span class="cx-hint">{m.fp_revision({ n: work.revision })}</span>
    </div>
    <h1>{work.title}</h1>
    <a class="object-sponsor" href={'/groups/' + work.sponsor.id}>
      <Building2 size={16} />{work.sponsor.title}
    </a>
    <p class="etnos-body">{work.description}</p>
    <div class="context-links">
      {#each work.contexts as c}<Badge
          href={'/wiki/' + c.slug}
          variant="secondary"
        >
          {c.title}
        </Badge>{/each}
    </div>
    {#if work.origin_post_id}<Button
        href={'/square/' + work.origin_post_id}
        variant="outline"
      >
        <Link size={15} />{m.fp_origin()}
      </Button>{/if}
    {#if canManage(work.group_id) && work.sponsor.sponsorship === 'enabled' && isMember(work.community_id) && !['completed', 'withdrawn'].includes(work.state)}<div
        class="cx-actions"
      >
        <Button onclick={() => open('result')}>{m.fp_propose()}</Button><Button
          variant="outline"
          disabled={busy}
          onclick={() =>
            action(async () => {
              await request('/v1/work/' + work!.id + '/state', {
                revision: work!.revision,
                state: work!.state === 'active' ? 'blocked' : 'active',
              })
              await load()
            })}
        >
          {work.state === 'active' ? m.fp_mark_blocked() : m.fp_start()}
        </Button><Button
          variant="ghost"
          disabled={busy}
          onclick={() =>
            action(async () => {
              await request('/v1/work/' + work!.id + '/state', {
                revision: work!.revision,
                state: 'withdrawn',
              })
              await load()
            })}
        >
          {m.fp_withdraw()}
        </Button>
      </div>{/if}
  </div>
  {#if work.result}<Card.Root class="etnos-card">
      <h2 class="etnos-inline"><Check size={18} />{m.fp_accepted_result()}</h2>
      <p class="etnos-body">{work.result.text}</p>
      {#each work.result.citations as url}<a
          href={url}
          class="etnos-source"
          target="_blank"
          rel="noreferrer"
        >
          {url}<ArrowUpRight size={13} />
        </a>{/each}
    </Card.Root>{/if}
  {#if results.length}<Card.Root class="etnos-card">
      <h2>{m.fp_review()}</h2>
      <p class="cx-hint">{m.fp_review_hint()}</p>
      {#each results as result}<article class="etnos-review">
          <Badge variant="secondary">
            {result.state === 'pending'
              ? m.fp_pending()
              : result.state === 'accepted'
                ? m.fp_accepted()
                : m.fp_rejected()}
          </Badge>
          <div class="etnos-body post-markdown">
            {@html markdown(result.text)}
          </div>
          {#each result.citations as url}<a
              href={url}
              class="etnos-source"
              target="_blank"
              rel="noreferrer"
            >
              {url}
            </a>{/each}{#if result.state === 'pending' && !['completed', 'withdrawn'].includes(work.state)}<Button
              disabled={busy}
              onclick={() =>
                action(async () => {
                  await request('/v1/work-results/' + result.id + '/accept', {
                    digest: result.digest,
                    revision: work!.revision,
                  })
                  await load()
                })}
            >
              {m.fp_accept()}
            </Button><Button
              variant="outline"
              disabled={busy}
              onclick={() =>
                action(async () => {
                  await request('/v1/work-results/' + result.id + '/reject', {
                    digest: result.digest,
                  })
                  await load()
                })}
            >
              {m.fp_reject()}
            </Button>{/if}
        </article>{/each}
    </Card.Root>{/if}
{:else if segments[0] === 'groups'}
  <div class="cx-page-head">
    <h1>{m.fp_orgs()}</h1>
    {#if auth.actor}<Button variant="outline" onclick={() => open('group')}>
        <Plus size={15} />{m.fp_create()}
      </Button>{/if}
  </div>
  <div class="object-grid">
    {#each groups as g}<Card.Root class="object-card">
        <Card.Content>
          <div class="cx-between">
            <Avatar.Root>
              <Avatar.Fallback class="avatar-tinted" style={avatarTone(g.id)}>{initials(g.title)}</Avatar.Fallback>
            </Avatar.Root>{#if g.visibility !== 'public'}<LockKeyhole
                size={15}
              />{:else}<ArrowUpRight size={16} />{/if}
          </div>
          <a href={'/groups/' + g.id} class="object-title">{g.title}</a>
          <p class="cx-hint line-clamp-2">{g.description}</p>
          <Badge variant="outline">
            {g.kind === 'institution' ? m.fp_org() : m.fp_group()}
          </Badge>
        </Card.Content>
      </Card.Root>{/each}
  </div>
  {#if !groups.length}<div class="etnos-nodata">
      <Building2 size={26} />
      <h2>{m.fp_empty()}</h2>
      <p>{m.fp_empty_hint()}</p>
      <Button onclick={() => open('group')}>{m.fp_create_org()}</Button>
    </div>{/if}
{:else}
  <div class="cx-page-head">
    <h1>{m.fp_places_title()}</h1>
    {#if auth.steward}<Button
        variant="outline"
        onclick={() => {
          open('context')
          kind = 'region'
          slug = ''
        }}
      >
        <Plus size={15} />{m.fp_context()}
      </Button>{/if}
  </div>
  <div class="explore-links">
    <Button href="/communities" variant="outline">
      <Users size={17} />{m.fp_communities()}
    </Button><Button href="/groups" variant="outline">
      <Building2 size={17} />{m.fp_orgs()}
    </Button><Button href="/work" variant="outline">
      <ListTodo size={17} />{m.fp_public_work()}
    </Button>
  </div>
  {#if contexts.length}<div class="context-directory">
      {#each [['region', m.fp_regions()], ['place', m.fp_places()], ['language', m.fp_languages()], ['topic', m.fp_topics()]] as [value, label]}
        {@const rows = contexts.filter((c) => c.kind === value)}
        {#if rows.length}<section class="context-directory-section">
            <h2>{label}</h2>
            {#each rows as c}<a href={'/wiki/' + c.slug}>
                <span>
                  <strong>{c.title}</strong>
                  {#if c.description}<small>{c.description}</small>{/if}
                </span>
                <ArrowUpRight size={17} />
              </a>{/each}
          </section>{/if}
      {/each}
    </div>{:else}<div class="etnos-nodata">
      <MapPin size={26} />
      <h2>{m.fp_directory_empty()}</h2>
      <Button href="/communities" variant="outline">{m.fp_explore()}</Button>
    </div>{/if}
{/if}
<Dialog.Root
  open={modal !== null}
  onOpenChange={(v) => {
    if (!v) {
      modal = null
      if (!segments[1] && location.search.includes('create=true'))
        navigate(
          new URLSearchParams(location.search).get('kind') === 'topic'
            ? '/topics'
            : '/' + segments[0],
        )
    }
  }}
>
  <Dialog.Content class="platform-dialog">
    <Dialog.Header>
      <Dialog.Title>
        {modal === 'group'
          ? m.fp_new_org()
          : modal === 'space'
            ? m.fp_org_community()
            : modal === 'context'
              ? kind === 'topic'
                ? m.fp_public_topic()
                : m.fp_public_place()
              : modal === 'work'
                ? m.fp_new_work()
                : modal === 'members'
                  ? m.fp_manage_members()
                  : m.fp_propose()}
      </Dialog.Title><Dialog.Description class="sr-only">
        {m.fp_dialog_hint()}
      </Dialog.Description>
    </Dialog.Header>
    <form
      class="cx-form creation-form"
      onsubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {#if modal === 'group'}<Label for="group-kind">{m.fp_form()}</Label><Choice
          id="group-kind"
          bind:value={kind}
          items={[
            { value: 'institution', label: m.fp_org() },
            { value: 'collective', label: m.fp_collective() },
          ]}
        />{/if}
      {#if modal === 'space'}<Label for="existing-space">
          {m.fp_owned()}
        </Label><Choice
          id="existing-space"
          bind:value={bindId}
          items={[
            { value: '', label: m.fp_new_community() },
            ...communities
              .filter((c) =>
                memberships.some(
                  (m) => m.community_id === c.id && m.role === 'owner',
                ),
              )
              .map((c) => ({ value: c.id, label: c.title })),
          ]}
        />{/if}
      {#if modal === 'work'}<Label for="work-sponsor">{m.fp_sponsor()}</Label><Choice
          id="work-sponsor"
          bind:value={groupId}
          required
          items={eligible.map((g) => ({ value: g.id, label: g.title }))}
        /><Label for="work-forum">{m.fp_forum()}</Label><Choice
          id="work-forum"
          bind:value={communityId}
          required
          items={communities
            .filter((c) => c.visibility === 'public' && isMember(c.id))
            .map((c) => ({ value: c.id, label: c.title }))}
        />{/if}
      {#if modal === 'members'}
        <p class="cx-hint">
          {m.fp_roster_hint()}
        </p>
        {#each roster as member}<div class="cx-list-row">
            <span>
              <strong>{member.name}</strong>
              <small>{member.role}{!member.active ? ' · ' + m.fp_revoked() : ''}</small>
            </span>
            {#if member.role !== 'owner' && member.active}<Button
                variant="ghost"
                disabled={busy}
                onclick={() =>
                  action(async () => {
                    await request('/v1/groups/' + group!.id + '/members', {
                      actorId: member.actor_id,
                      active: false,
                      role: member.role,
                    })
                    roster = await request(
                      '/v1/groups/' + group!.id + '/members',
                    )
                  })}
              >
                {m.fp_revoke()}
              </Button>{/if}
          </div>{/each}
        <Label for="new-member">{m.fp_find()}</Label><Input
          id="new-member"
          bind:value={memberQuery}
          placeholder={m.fp_username()}
          minlength={2}
          maxlength={100}
        />
        <Button
          variant="outline"
          disabled={busy || memberQuery.trim().length < 2}
          onclick={() =>
            action(async () => {
              memberOptions = await request(
                '/v1/people?q=' + encodeURIComponent(memberQuery),
              )
              memberId = ''
              if (!memberOptions.length)
                modalError = m.fp_no_users()
            })}
        >
          {m.fp_find()}
        </Button>
        {#each memberOptions as person}<Button
            variant="ghost"
            class="justify-start"
            aria-pressed={memberId === person.id}
            aria-label={m.fp_pick({ name: person.name })}
            onclick={() => (memberId = person.id)}
          >
            <Avatar.Root>
              <Avatar.Fallback class="avatar-tinted" style={avatarTone(person.id)}>{initials(person.name)}</Avatar.Fallback>
            </Avatar.Root>{person.name}{#if person.kind === 'agent'}<Badge
                variant="secondary"
              >
                AI
              </Badge>{/if}{#if memberId === person.id}<Check size={15} />{/if}
          </Button>{/each}
        <Label for="member-role">{m.fp_role()}</Label><Choice
          id="member-role"
          bind:value={memberRole}
          items={[
            { value: 'member', label: m.fp_member() },
            ...(roles.some(
              (r) => r.group_id === group?.id && r.role === 'owner',
            )
              ? [{ value: 'steward', label: m.fp_steward() }]
              : []),
          ]}
        />
      {:else}
        {#if modal !== 'result' && !bindId}<Label for="object-title">
            {m.fp_name()}
          </Label><Input
            id="object-title"
            bind:value={title}
            maxlength={modal === 'group' ? 100 : 160}
            required
          />{/if}
        {#if !bindId}<Label for="object-description">
            {modal === 'result' ? m.fp_result_text() : m.fp_description()}
          </Label><Textarea
            id="object-description"
            bind:value={description}
            rows={modal === 'result' ? 8 : 3}
            maxlength={modal === 'result'
              ? 50000
              : modal === 'work'
                ? 6000
                : 2000}
            required
          />{/if}
        {#if modal === 'group' || (modal === 'space' && !bindId)}<Label
            for="object-visibility"
          >
            {m.fp_who()}
          </Label><Choice
            id="object-visibility"
            bind:value={visibility}
            items={[
              { value: 'public', label: m.fp_public() },
              ...(modal === 'space'
                ? [
                    {
                      value: 'listed-private',
                      label: m.fp_listed(),
                    },
                  ]
                : []),
              { value: 'hidden-private', label: m.fp_hidden() },
            ]}
          />{/if}
        {#if modal === 'context'}{#if new URLSearchParams(location.search).get('kind') !== 'topic'}<Label
              for="context-kind"
            >
              {m.fp_kind()}
            </Label><Choice
              id="context-kind"
              bind:value={kind}
              items={[
                { value: 'region', label: m.fp_region() },
                { value: 'place', label: m.fp_place() },
                { value: 'language', label: m.fp_language() },
              ]}
            />{/if}
          <details class="form-details">
            <summary>{m.fp_address_lang()}</summary>
            <Label for="context-slug">{m.fp_slug()}</Label><Input
              id="context-slug"
              bind:value={slug}
              pattern={'[a-z0-9][a-z0-9-]{1,63}'}
              placeholder={m.fp_slug_placeholder()}
            /><Label for="context-language">{m.fp_language()}</Label><Input
              id="context-language"
              bind:value={language}
              maxlength={40}
            />
          </details>{/if}
        {#if modal === 'work' && contexts.length}<Label for="work-context">
            {m.fp_context_optional()}
          </Label><Choice
            id="work-context"
            bind:value={contextId}
            items={[
              { value: '', label: m.fp_no_context() },
              ...contexts.map((c) => ({ value: c.id, label: c.title })),
            ]}
          />{/if}
        {#if modal === 'result'}<Label for="result-citations">
            {m.fp_sources()}
          </Label><Textarea
            id="result-citations"
            bind:value={citations}
            placeholder={m.fp_sources_placeholder()}
          />
          <p class="cx-hint">
            {m.fp_draft_hint()}
          </p>{/if}
      {/if}
      {#if modalError}<p role="alert" class="cx-form-error">
          {modalError}
        </p>{/if}
      <Button
        type="submit"
        disabled={busy || (modal === 'members' && !memberId)}
      >
        {#if busy}<LoaderCircle size={16} class="animate-spin" />{/if}{modal ===
        'members'
          ? m.fp_add_member()
          : modal === 'result'
            ? m.fp_submit_review()
            : bindId
              ? m.fp_link_space()
              : m.fp_create()}
      </Button>
    </form>
  </Dialog.Content>
</Dialog.Root>

