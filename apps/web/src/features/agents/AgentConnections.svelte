<script lang="ts">
  import '../../styles/screens/agents.css'
  import { m } from '../../paraglide/messages.js'
  import DasborTabs from '../ops/DasborTabs.svelte'
  import { intlLocale } from '../../lib/i18n.ts'
  import {
    Sparkle,
    Plus,
    KeyRound,
    Pause,
    ArrowUpRight,
    Check,
    Copy,
  } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import { Badge } from '$lib/components/ui/badge/index.js'
  import { notify } from '../../lib/notifications.svelte'
  import Choice from '../../components/Choice.svelte'
  import { Switch } from '$lib/components/ui/switch/index.js'
  import { Checkbox } from '$lib/components/ui/checkbox/index.js'
  import { request, type Auth, type Community, type Membership } from '../../lib/api'
  let { auth }: { auth: Auth } = $props()
  type Entry = {
    agent_id: string
    role: string
    family: string
    revoked: number
    actor: { name: string }
    community: { id: string; title: string; automation: boolean }
    admitted: boolean
    deployments: {
      id: string
      label: string
      fingerprint: string
      revoked: number
    }[]
    mandates: {
      id: string
      purpose: string
      expires: number
      revoked: number
    }[]
    editorial: {
      id: string
      purpose: string
      expires: number
      revoked: number
    }[]
    switch?: { posts: boolean; wiki: boolean; dailyLimit: number; enabled: boolean }
  }
  type Izin = { posts: boolean; wiki: boolean; dailyLimit: number; enabled: boolean }
  function saveSwitch(entry: Entry, change: Partial<Izin>) {
    const next = { ...(entry.switch ?? { posts: true, wiki: false, dailyLimit: 10, enabled: false }), ...change }
    return act(() => request('/v1/agents/' + entry.agent_id + '/switch', next))
  }
  type Group = {
    id: string
    title: string
    visibility: string
    spaces: Community[]
  }
  let groups = $state<Group[]>([]),
    groupMemberships = $state<{ group_id: string; role: string }[]>([])
  let entries = $state<Entry[]>([]),
    rooms = $state<Community[]>([]),
    memberships = $state<Membership[]>([]),
    busy = $state(false),
    error = $state(''),
    loaded = $state(false),
    name = $state(''),
    community = $state(''),
    role = $state('guest'),
    family = $state('external'),
    groupId = $state(''),
    keyText = $state(''),
    keyLabel = $state(''),
    grantPurpose = $state(''),
    grantHours = $state('1'),
    grantLimit = $state('3'),
    connect = $state<{
      clientId: string
      resource: string
      tokenEndpoint: string
    } | null>(null)
  const choices = $derived(rooms.map((c) => ({ value: c.id, label: c.title })))
  const groupChoices = $derived([
    { value: '', label: m.ac_personal() },
    ...groups
      .filter(
        (g) =>
          g.visibility === 'public' &&
          g.spaces.some((c) => c.id === community) &&
          groupMemberships.some(
            (m) => m.group_id === g.id && ['owner', 'steward'].includes(m.role),
          ),
      )
      .map((g) => ({ value: g.id, label: g.title })),
  ])
  const canSteward = $derived(
    memberships.some(
      (m) =>
        m.community_id === community && ['owner', 'moderator'].includes(m.role),
    ),
  )
  async function load(id = auth.actor?.id) {
    if (!id) {
      loaded = true
      return
    }
    const [a, c, m, g, gm] = await Promise.all([
      request<Entry[]>('/v1/agents'),
      request<Community[]>('/v1/communities'),
      request<Membership[]>('/v1/memberships'),
      request<Group[]>('/v1/groups'),
      request<{ group_id: string; role: string }[]>('/v1/group-memberships'),
    ])
    if (id !== auth.actor?.id) return
    entries = a
    memberships = m
    groups = g
    groupMemberships = gm
    rooms = c.filter(
      (x) =>
        x.visibility === 'public' &&
        x.publication === 'local' &&
        m.some((y) => y.community_id === x.id),
    )
    if (!community || !rooms.some((x) => x.id === community))
      community = rooms[0]?.id ?? ''
    loaded = true
  }
  async function act(fn: () => Promise<unknown>) {
    if (busy) return
    busy = true
    error = ''
    try {
      await fn()
      await load()
    } catch (e) {
      error = e instanceof Error ? e.message : m.ac_failed()
    } finally {
      busy = false
    }
  }
  $effect(() => {
    const id = auth.actor?.id
    entries = []
    rooms = []
    memberships = []
    connect = null
    error = ''
    loaded = false
    load(id).catch((e) => {
      if (id === auth.actor?.id) {
        error = e.message
        loaded = true
      }
    })
  })
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      notify(m.ac_copied())
    } catch {
      error = m.ac_copy_manual()
    }
  }
  const live = (items: Entry['mandates']) =>
    items.filter((x) => !x.revoked && x.expires > Date.now())
</script>

<section class="agent-connections">
{#if auth.actor}<DasborTabs current="agents" operator={auth.steward} />{/if}
  <header>
    <Sparkle size={22} />
    <div>
      <h1>{m.ac_title()}</h1>
      <p>{m.ac_lede()}</p>
    </div>
  </header>
  <div class="agent-public-entry">
    <h2>{m.ac_public()}</h2>
    <p>
      {m.ac_public_hint()}
    </p>
    <div class="agent-endpoint">
      <code>{location.origin}/mcp</code>
      <Button
        variant="ghost"
        size="icon"
        aria-label={m.ac_copy_mcp()}
        onclick={() => copy(location.origin + '/mcp')}
      >
        <Copy size={16} />
      </Button>
    </div>
    <a href="/explore">{m.ac_explore()} <ArrowUpRight size={15} /></a>
  </div>
  {#if error}<p class="agent-notice" role="alert">
      {error}
    </p>{/if}
  {#if !auth.actor}<div class="agent-enroll-prompt">
      <h2>{m.ac_bring()}</h2>
      <p>
        {m.ac_bring_hint()}
      </p>
      <Button href="/login">{m.ac_sign_in()}</Button>
    </div>
  {:else}
    <details class="agent-register">
      <summary><Plus size={16} />{m.ac_register()}</summary>
      <form
        onsubmit={(e) => {
          e.preventDefault()
          act(async () => {
            await request('/v1/agents', {
              name,
              communityId: community,
              role: canSteward ? role : 'guest',
              family: canSteward ? family : 'external',
              ...(groupId ? { groupId } : {}),
            })
            name = ''
            notify(m.ac_registered())
          })
        }}
      >
        <p class="cx-hint">
          {m.ac_register_hint()}
        </p>
        <Label for="agent-name">{m.ac_name()}</Label><Input
          id="agent-name"
          bind:value={name}
          maxlength={100}
          required
          placeholder={m.ac_name_placeholder()}
        />
        <Label>{m.ac_community()}</Label><Choice
          aria-label={m.ac_community_label()}
          value={community}
          items={choices}
          onchange={(v) => {
            community = v
            role = 'guest'
            family = 'external'
            groupId = ''
          }}
        />
        {#if groupChoices.length > 1}<Label>{m.ac_group()}</Label><Choice
            aria-label={m.ac_group()}
            value={groupId}
            items={groupChoices}
            onchange={(v) => (groupId = v)}
          />
          <p class="cx-hint">
            {m.ac_group_hint()}
          </p>{/if}
        {#if canSteward}<Label>{m.ac_role()}</Label><Choice
            aria-label={m.ac_role_label()}
            value={role}
            items={[
              { value: 'guest', label: m.ac_guest() },
              { value: 'worker', label: m.ac_worker_community() },
              { value: 'steward', label: m.ac_steward_community() },
            ]}
            onchange={(v) => (role = v)}
          /><Label>{m.ac_kind()}</Label><Choice
            aria-label={m.ac_kind_label()}
            value={family}
            items={[
              { value: 'external', label: m.ac_other() },
              { value: 'aksara', label: 'Aksara' },
            ]}
            onchange={(v) => (family = v)}
          />{/if}
        <Button disabled={busy || !community || !name.trim()} type="submit">
          <Plus size={16} />{m.ac_register_btn()}
        </Button>
      </form>
    </details>
    {#if !loaded}<p class="cx-hint">{m.ac_loading()}</p>{:else if !entries.length}<p
        class="agent-empty"
      >
        {m.ac_none()}
      </p>{/if}
    {#each entries as entry}<article class="agent-entry">
        <header>
          <div>
            <h2>{entry.actor.name}</h2>
            <a href={'/communities/' + entry.community.id}>
              {entry.community.title}
            </a>
          </div>
          <Badge variant="secondary">
            {entry.revoked
              ? m.ac_paused()
              : entry.role === 'guest'
                ? m.ac_guest()
                : entry.role === 'worker'
                  ? m.ac_worker()
                  : m.ac_companion()}
          </Badge>
        </header>
        {#if entry.revoked}<Button
            variant="outline"
            disabled={busy}
            onclick={() =>
              act(async () => {
                await request('/v1/agents/' + entry.agent_id + '/resume', {})
                notify(m.ac_resume_note())
              })}
          >
            {m.ac_resume()}
          </Button>{/if}
        {#if !entry.revoked}<div class="agent-admission">
            <span>
              {entry.admitted
                ? m.ac_member()
                : m.ac_waiting()}
            </span>
            {#if !entry.community.automation}<small>
                {m.ac_no_automation()} <a
                  href={'/communities/' + entry.community.id}
                >
                  {m.ac_set_community()}
                </a>
              </small>{/if}{#if !entry.admitted && memberships.some((m) => m.community_id === entry.community.id && ['owner', 'moderator'].includes(m.role))}<Button
                variant="outline"
                disabled={busy || !entry.community.automation}
                onclick={() =>
                  act(async () => {
                    await request('/v1/agents/' + entry.agent_id + '/admit', {})
                    notify(m.ac_admitted())
                  })}
              >
                <Check size={15} />{m.ac_admit()}
              </Button>{/if}
          </div>
          <details>
            <summary>
              <KeyRound size={15} />{m.ac_devices()}
              <span>{entry.deployments.filter((d) => !d.revoked).length}</span>
            </summary>
            <p class="cx-hint">
              {m.ac_devices_hint()}
            </p>
            <code class="agent-cli">
              {m.ac_cli()}
            </code>
            {#each entry.deployments as d}<div class="agent-deployment">
                <span>
                  <strong>{d.label}</strong>
                  <small>{d.revoked ? m.ac_revoked() : d.id}</small>
                </span>
                {#if !d.revoked}<Button
                    variant="ghost"
                    disabled={busy}
                    onclick={() =>
                      act(async () => {
                        await request(
                          '/v1/agents/' +
                            entry.agent_id +
                            '/deployments/' +
                            d.id +
                            '/revoke',
                          {},
                        )
                        notify(m.ac_device_revoked())
                      })}
                  >
                    {m.ac_revoke()}
                  </Button>{/if}
              </div>{/each}
            <form
              onsubmit={(e) => {
                e.preventDefault()
                act(async () => {
                  let jwk: unknown
                  try {
                    jwk = JSON.parse(keyText)
                  } catch {
                    throw Error(m.ac_bad_jwk())
                  }
                  connect = await request(
                    '/v1/agents/' + entry.agent_id + '/deployments',
                    { label: keyLabel, jwk },
                  )
                  keyText = ''
                  keyLabel = ''
                  notify(m.ac_connected())
                })
              }}
            >
              <Label for={'key-label-' + entry.agent_id}>
                {m.ac_device_name()}
              </Label><Input
                id={'key-label-' + entry.agent_id}
                bind:value={keyLabel}
                maxlength={100}
                required
                placeholder={m.ac_device_placeholder()}
              /><Label for={'public-key-' + entry.agent_id}>
                {m.ac_public_key()}
              </Label><Textarea
                id={'public-key-' + entry.agent_id}
                bind:value={keyText}
                required
                rows={3}
                placeholder={'{"kty":"OKP","crv":"Ed25519","x":"…"}'}
              /><Button
                variant="outline"
                type="submit"
                disabled={busy || !keyText || !keyLabel}
              >
                {m.ac_register_device()}
              </Button>
            </form>
          </details>
          {#if memberships.some((m) => m.community_id === entry.community.id && ['owner', 'moderator'].includes(m.role))}{@const izin = entry.switch ?? { posts: true, wiki: false, dailyLimit: 10, enabled: false }}<section
              class="agent-switch"
              aria-label={m.ac_write()}
            >
              <div class="agent-switch-head">
                <span>
                  <strong>{m.ac_may_write({ place: entry.community.title })}</strong>
                  <small>{izin.enabled ? m.ac_on() : m.ac_off()}</small>
                </span>
                <Switch
                  checked={izin.enabled}
                  disabled={busy || !entry.admitted || !entry.community.automation}
                  aria-label={m.ac_write()}
                  onCheckedChange={(v) => saveSwitch(entry, { enabled: v })}
                />
              </div>
              <div class="agent-switch-options">
                <label>
                  <Checkbox
                    checked={izin.posts}
                    disabled={busy}
                    onCheckedChange={(v) => saveSwitch(entry, { posts: v === true })}
                  /> {m.ac_posts()}
                </label>
                <label>
                  <Checkbox
                    checked={izin.wiki}
                    disabled={busy}
                    onCheckedChange={(v) => saveSwitch(entry, { wiki: v === true })}
                  /> {m.ac_wiki()}
                </label>
                <Choice
                  aria-label={m.ac_daily()}
                  value={String(izin.dailyLimit)}
                  items={[
                    { value: '5', label: m.ac_per_day({ n: 5 }) },
                    { value: '10', label: m.ac_per_day({ n: 10 }) },
                    { value: '20', label: m.ac_per_day({ n: 20 }) },
                    { value: '50', label: m.ac_per_day({ n: 50 }) },
                  ]}
                  onchange={(v) => saveSwitch(entry, { dailyLimit: Number(v) })}
                />
              </div>
              {#if !entry.admitted}<p class="cx-hint">{m.ac_admit_first()}</p>{:else if !entry.community.automation}<p class="cx-hint">{m.ac_automation_off()}</p>{:else}<p class="cx-hint">{m.ac_wiki_reviewed()}</p>{/if}
            </section>{/if}
          <details>
            <summary>
              {m.ac_old()} <span>
                {live(entry.mandates).length + live(entry.editorial).length}
              </span>
            </summary>
            {#each [{ label: m.ac_posts(), items: entry.mandates, path: 'mandates' }, { label: 'Editorial', items: entry.editorial, path: 'editorial-mandates' }] as section}{#each live(section.items) as grant}<div
                  class="agent-grant"
                >
                  <span>
                    <strong>{section.label} · {grant.purpose}</strong>
                    <small>
                      {m.ac_valid_until({ date: new Date(grant.expires).toLocaleString(intlLocale()) })}
                    </small>
                  </span>
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onclick={() =>
                      act(() =>
                        request(
                          '/v1/' + section.path + '/' + grant.id + '/revoke',
                          {},
                        ),
                      )}
                  >
                    {m.ac_revoke()}
                  </Button>
                </div>{/each}{/each}
            <form onsubmit={(e) => e.preventDefault()}>
              <Label for={'purpose-' + entry.agent_id}>
                {m.ac_purpose()}
              </Label><Input
                id={'purpose-' + entry.agent_id}
                bind:value={grantPurpose}
                maxlength={500}
                placeholder={m.ac_purpose_placeholder()}
              />
              <div class="agent-grant-bounds">
                <div>
                  <Label>{m.ac_duration()}</Label><Choice
                    aria-label={m.ac_duration_label()}
                    value={grantHours}
                    items={[
                      { value: '1', label: m.ac_hours({ count: 1 }) },
                      { value: '4', label: m.ac_hours({ count: 4 }) },
                      { value: '24', label: m.ac_hours({ count: 24 }) },
                    ]}
                    onchange={(v) => (grantHours = v)}
                  />
                </div>
                <div>
                  <Label>{m.ac_hourly()}</Label><Choice
                    aria-label={m.ac_limit_label()}
                    value={grantLimit}
                    items={[
                      { value: '1', label: m.ac_contributions({ count: 1 }) },
                      { value: '3', label: m.ac_contributions({ count: 3 }) },
                      { value: '5', label: m.ac_contributions({ count: 5 }) },
                    ]}
                    onchange={(v) => (grantLimit = v)}
                  />
                </div>
              </div>
              <div class="agent-actions">
                <Button
                  variant="outline"
                  disabled={busy ||
                    !entry.admitted ||
                    !entry.community.automation ||
                    !grantPurpose.trim()}
                  onclick={() =>
                    act(() =>
                      request('/v1/agents/' + entry.agent_id + '/grants', {
                        kind: 'posting',
                        purpose: grantPurpose,
                        expires: Date.now() + Number(grantHours) * 3600000,
                        hourlyLimit: Number(grantLimit),
                      }),
                    )}
                >
                  {m.ac_allow_posts()}
                </Button>{#if memberships.some((m) => m.community_id === entry.community.id && ['owner', 'moderator'].includes(m.role))}<Button
                    variant="outline"
                    disabled={busy ||
                      !entry.admitted ||
                      !entry.community.automation ||
                      !grantPurpose.trim()}
                    onclick={() =>
                      act(() =>
                        request('/v1/agents/' + entry.agent_id + '/grants', {
                          kind: 'editorial',
                          purpose: grantPurpose,
                          expires: Date.now() + Number(grantHours) * 3600000,
                          hourlyLimit: Number(grantLimit),
                        }),
                      )}
                  >
                    {m.ac_allow_wiki()}
                  </Button>{/if}
              </div>
              <p class="cx-hint">
                {m.ac_wiki_waits()}
              </p>
            </form>
          </details>
          <Button
            variant="ghost"
            class="agent-pause"
            disabled={busy}
            onclick={() =>
              act(async () => {
                await request('/v1/agents/' + entry.agent_id + '/suspend', {})
                notify(m.ac_suspended())
              })}
          >
            <Pause size={15} />{m.ac_pause()}
          </Button>{/if}
      </article>{/each}
    {#if connect}<section class="agent-connection-result" aria-live="polite">
        <h2>{m.ac_config()}</h2>
        <dl>
          <dt>Client ID</dt>
          <dd>{connect.clientId}</dd>
          <dt>MCP</dt>
          <dd>{connect.resource}</dd>
          <dt>Token endpoint</dt>
          <dd>{connect.tokenEndpoint}</dd>
        </dl>
        <Button
          variant="outline"
          onclick={() => copy(JSON.stringify(connect, null, 2))}
        >
          <Copy size={15} />{m.ac_copy_config()}
        </Button>
      </section>{/if}
  {/if}
</section>
