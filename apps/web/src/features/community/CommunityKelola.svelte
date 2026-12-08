<script lang="ts">
  import '../../styles/screens/studio.css'
  import { m } from '../../paraglide/messages.js'
  // Kelola: a community's own Dasbor, for its owners and moderators (the internal note "dasbor"). Numbers come
  // from the same service as the node's, in this community's scope only; small numbers arrive as "<5". The operator
  // may see the numbers of any community; members, reports and requests stay with the community's stewards.
  import { Settings2, ArrowUpRight, Flag } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Switch } from '$lib/components/ui/switch/index.js'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import AngkaView from '../ops/AngkaView.svelte'
  import { request, relativeDate, type Community } from '../../lib/api'
  import { notify } from '../../lib/notifications.svelte'
  import type { Numbers } from '../ops/dasbor'

  type Report = { id: string; post_id: string; reason: string; state: string; created: number }
  type JoinRequest = { actor_id: string; message: string; state: string; created: number }
  type Member = { id: string; name: string; kind: 'human' | 'agent'; role: 'owner' | 'moderator' | 'member' }
  type SaluranSettings = { plantId: boolean; kurasiBalik: boolean; updated: number | null }
  let { community, steward, onSettings }: { community: Community; steward: boolean; onSettings: () => void } = $props()
  const uid = $props.id()
  let numbers = $state<Numbers | null>(null),
    reports = $state<Report[]>([]),
    joins = $state<JoinRequest[]>([]),
    members = $state<Member[]>([]),
    saluran = $state<SaluranSettings | null>(null),
    error = $state(''),
    busy = $state(false),
    showAll = $state(false)

  async function load() {
    error = ''
    try {
      const id = encodeURIComponent(community.id)
      const [n, more] = await Promise.all([
        request<Numbers>('/v1/dashboard/communities/' + id),
        steward
          ? Promise.all([
              request<Report[]>('/v1/communities/' + id + '/reports'),
              request<JoinRequest[]>('/v1/communities/' + id + '/requests'),
              request<{ members: Member[] }>('/v1/dashboard/communities/' + id + '/members'),
              request<SaluranSettings>('/v1/communities/' + id + '/saluran'),
            ])
          : Promise.resolve(null),
      ])
      numbers = n
      if (more) {
        reports = more[0]
        joins = more[1]
        members = more[2].members
        saluran = more[3]
      }
    } catch (e) {
      error = e instanceof Error ? e.message : m.ck_load_failed()
    }
  }
  $effect(() => {
    void community.id
    void load()
  })
  async function act(fn: () => Promise<unknown>, done: string) {
    if (busy) return
    busy = true
    try {
      await fn()
      notify(done)
      await load()
    } catch (e) {
      notify(e instanceof Error ? e.message : m.ck_request_failed())
    } finally {
      busy = false
    }
  }
  async function toggleSaluran(patch: { plantId?: boolean; kurasiBalik?: boolean }) {
    if (busy) return
    busy = true
    try {
      saluran = await request<SaluranSettings>('/v1/communities/' + encodeURIComponent(community.id) + '/saluran', patch)
      notify(m.sal_saved())
    } catch (e) {
      notify(e instanceof Error ? e.message : m.ck_request_failed())
    } finally {
      busy = false
    }
  }
  const open = $derived(reports.filter((r) => r.state === 'open'))
  const pending = $derived(joins.filter((r) => r.state === 'pending'))
  const roleLabel = { owner: m.ck_owner(), moderator: m.ck_moderator(), member: m.cs_member() } as const
  const shownMembers = $derived(showAll ? members : members.slice(0, 12))
</script>

<div class="kelola studio-page">
  <header class="kelola-head">
    <div>
      <h2>{m.modal_manage()}</h2>
      <p>{steward ? m.ck_intro() : m.ck_operator()}</p>
    </div>
    {#if steward}
      <div class="kelola-actions">
        <Button variant="outline" onclick={onSettings}><Settings2 size={15} />{m.ck_settings()}</Button>
        {#if community.visibility === 'public'}<Button variant="ghost" href={'/dashboard/konten?komunitas=' + encodeURIComponent(community.id)}>{m.ck_sources()}<ArrowUpRight size={14} /></Button>{/if}
      </div>
    {/if}
  </header>
  {#if error}<p class="commons-alert" role="alert">{error}</p>{/if}

  {#if steward && numbers}
    <section class="kelola-block" aria-labelledby="kelola-reports">
      <h3 id="kelola-reports">{m.ck_reports()}{open.length ? ' (' + open.length + ')' : ''}</h3>
      {#if !open.length}<p class="kelola-empty">{m.ck_no_reports()}</p>{/if}
      {#each open as r (r.id)}
        <article class="kelola-row">
          <div>
            <a href={'/square/' + r.post_id}><Flag size={14} />{m.ck_reported_post()}</a>
            <p>{r.reason}</p>
            <small>{relativeDate(r.created)}</small>
          </div>
          <div class="kelola-row-actions">
            <Button size="sm" variant="outline" disabled={busy} onclick={() => act(() => request('/v1/reports/' + r.id + '/decide', { state: 'resolved', decision: '' }), m.ck_resolved_toast())}>{m.ck_resolve()}</Button>
            <Button size="sm" variant="ghost" disabled={busy} onclick={() => act(() => request('/v1/reports/' + r.id + '/decide', { state: 'dismissed', decision: '' }), m.ck_dismissed())}>{m.ck_dismiss()}</Button>
          </div>
        </article>
      {/each}
    </section>

    <section class="kelola-block" aria-labelledby="kelola-joins">
      <h3 id="kelola-joins">{m.ck_joins()}{pending.length ? ' (' + pending.length + ')' : ''}</h3>
      {#if !pending.length}<p class="kelola-empty">{community.admission === 'approval' ? m.ck_no_joins() : community.admission === 'open' ? m.ck_open_room() : m.ck_invite_room()}</p>{/if}
      {#each pending as r (r.actor_id)}
        <article class="kelola-row">
          <div><p>{r.message}</p><small>{relativeDate(r.created)}</small></div>
          <div class="kelola-row-actions">
            <Button size="sm" variant="outline" disabled={busy} onclick={() => act(() => request('/v1/communities/' + community.id + '/decide', { actorId: r.actor_id, approve: true }), m.ck_accepted())}>{m.dm_accept()}</Button>
            <Button size="sm" variant="ghost" disabled={busy} onclick={() => act(() => request('/v1/communities/' + community.id + '/decide', { actorId: r.actor_id, approve: false }), m.ck_declined())}>{m.dm_decline()}</Button>
          </div>
        </article>
      {/each}
    </section>

    {#if saluran}
      <section class="kelola-block" aria-labelledby={uid + '-sal'}>
        <h3 id={uid + '-sal'}>{m.sal_title()}</h3>
        <p class="kelola-empty">{m.sal_intro()}</p>
        <div class="kelola-toggles">
          <label class="kelola-toggle">
            <Switch
              checked={community.visibility === 'public' && saluran.plantId}
              disabled={busy || community.visibility !== 'public'}
              onCheckedChange={(v) => void toggleSaluran({ plantId: v })}
              aria-labelledby={uid + '-sal-plant'}
            />
            <span>
              <strong id={uid + '-sal-plant'}>{m.sal_plant_title()}</strong>
              <small>{community.visibility === 'public' ? m.sal_plant_desc() : m.sal_plant_private()}</small>
            </span>
          </label>
          <label class="kelola-toggle">
            <Switch
              checked={saluran.kurasiBalik}
              disabled={busy}
              onCheckedChange={(v) => void toggleSaluran({ kurasiBalik: v })}
              aria-labelledby={uid + '-sal-kurasi'}
            />
            <span>
              <strong id={uid + '-sal-kurasi'}>{m.sal_kurasi_title()}</strong>
              <small>{m.sal_kurasi_desc()}</small>
            </span>
          </label>
        </div>
      </section>
    {/if}
  {/if}

  {#if numbers}
    <AngkaView data={numbers} />
  {:else if !error}
    <ContentSkeleton />
  {/if}

  {#if steward && members.length}
    <section class="kelola-block" aria-labelledby="kelola-members">
      <h3 id="kelola-members">{m.ck_members({ count: members.length })}</h3>
      <ul class="kelola-members">
        {#each shownMembers as mem (mem.id)}<li><a href={'/people/' + mem.id}>{mem.name}</a><span>{mem.kind === 'agent' ? m.ck_agent() : roleLabel[mem.role]}</span></li>{/each}
      </ul>
      {#if members.length > 12 && !showAll}<Button variant="ghost" size="sm" onclick={() => (showAll = true)}>{m.ck_show_all({ count: members.length })}</Button>{/if}
    </section>
  {/if}
</div>

<style>
  .kelola { --studio-gutter: 0px; display: grid; padding: 8px 24px 16px; }
  @media (max-width: 767px) { .kelola { padding-inline: 16px; } }
  .kelola-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px 20px; padding: 12px 0 18px; border-bottom: 1px solid var(--border); }
  .kelola-head h2 { margin: 0 0 4px; font-size: 22px; font-weight: 800; letter-spacing: -0.015em; }
  .kelola-head p { margin: 0; font-size: 14.5px; color: var(--muted-foreground); max-width: 60ch; line-height: 1.45; }
  .kelola-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-start; }
  .kelola-block { padding: 20px 0 16px; border-bottom: 1px solid var(--border); display: grid; gap: 8px; }
  .kelola-block h3 { margin: 0; font-size: 18px; font-weight: 800; letter-spacing: -0.012em; }
  .kelola-empty { margin: 0; font-size: 14.5px; color: var(--muted-foreground); }
  .kelola-toggles { display: grid; gap: 12px; padding-top: 6px; }
  .kelola-toggle { display: flex; align-items: flex-start; gap: 12px; cursor: pointer; max-width: 64ch; }
  .kelola-toggle span { display: grid; gap: 2px; }
  .kelola-toggle strong { font-size: 15px; font-weight: 650; }
  .kelola-toggle small { font-size: 13.5px; line-height: 1.45; color: var(--muted-foreground); }
  .kelola-row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px 16px; padding: 12px 0; border-bottom: 1px solid var(--border); }
  .kelola-row:last-child { border-bottom: 0; }
  .kelola-row > div:first-child { display: grid; gap: 4px; min-width: 0; flex: 1 1 260px; }
  .kelola-row a { display: inline-flex; align-items: center; gap: 6px; font-weight: 650; font-size: 15px; color: var(--foreground); width: fit-content; }
  .kelola-row p { margin: 0; font-size: 14.5px; line-height: 1.5; overflow-wrap: anywhere; }
  .kelola-row small { color: var(--muted-foreground); font-size: 13px; }
  .kelola-row-actions { display: flex; gap: 8px; align-items: flex-start; }
  .kelola-members { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 0 20px; }
  .kelola-members li { display: flex; justify-content: space-between; gap: 10px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 14.5px; }
  .kelola-members a { color: var(--foreground); font-weight: 600; text-decoration: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .kelola-members a:hover { text-decoration: underline; text-underline-offset: 3px; }
  .kelola-members span { color: var(--muted-foreground); font-size: 13.5px; flex: none; }
  .kelola :global(.angka-block) { padding-inline: 0; }
</style>
