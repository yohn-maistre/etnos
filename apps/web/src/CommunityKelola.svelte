<script lang="ts">
  // Kelola: a community's own Dasbor, for its owners and moderators (docs/plan/dasbor-2026-12-06.md). Numbers come
  // from the same service as the node's, in this community's scope only; small numbers arrive as "<5". The operator
  // may see the numbers of any community; members, reports and requests stay with the community's stewards.
  import { Settings2, ArrowUpRight, Flag } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import ContentSkeleton from './ContentSkeleton.svelte'
  import AngkaView from './AngkaView.svelte'
  import { request, relativeDate, type Community } from './api'
  import { notify } from './notifications.svelte'
  import type { Numbers } from './dasbor'

  type Report = { id: string; post_id: string; reason: string; state: string; created: number }
  type JoinRequest = { actor_id: string; message: string; state: string; created: number }
  type Member = { id: string; name: string; kind: 'human' | 'agent'; role: 'owner' | 'moderator' | 'member' }
  let { community, steward, onSettings }: { community: Community; steward: boolean; onSettings: () => void } = $props()
  let numbers = $state<Numbers | null>(null),
    reports = $state<Report[]>([]),
    joins = $state<JoinRequest[]>([]),
    members = $state<Member[]>([]),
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
            ])
          : Promise.resolve(null),
      ])
      numbers = n
      if (more) {
        reports = more[0]
        joins = more[1]
        members = more[2].members
      }
    } catch (e) {
      error = e instanceof Error ? e.message : 'Data komunitas belum dapat dimuat.'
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
      notify(e instanceof Error ? e.message : 'Permintaan belum berhasil.')
    } finally {
      busy = false
    }
  }
  const open = $derived(reports.filter((r) => r.state === 'open'))
  const pending = $derived(joins.filter((r) => r.state === 'pending'))
  const roleLabel = { owner: 'Pemilik', moderator: 'Moderator', member: 'Anggota' } as const
  const shownMembers = $derived(showAll ? members : members.slice(0, 12))
</script>

<div class="kelola studio-page">
  <header class="kelola-head">
    <div>
      <h2>Kelola komunitas</h2>
      <p>{steward ? 'Angka, laporan, permintaan bergabung dan anggota komunitas ini. Hanya pemilik dan moderator yang melihat halaman ini.' : 'Kamu melihat angka komunitas ini sebagai pengelola node.'}</p>
    </div>
    {#if steward}
      <div class="kelola-actions">
        <Button variant="outline" onclick={onSettings}><Settings2 size={15} />Pengaturan komunitas</Button>
        {#if community.visibility === 'public'}<Button variant="ghost" href={'/dashboard/konten?komunitas=' + encodeURIComponent(community.id)}>Sumber dan Aksara<ArrowUpRight size={14} /></Button>{/if}
      </div>
    {/if}
  </header>
  {#if error}<p class="commons-alert" role="alert">{error}</p>{/if}

  {#if steward && numbers}
    <section class="kelola-block" aria-labelledby="kelola-reports">
      <h3 id="kelola-reports">Laporan{open.length ? ' (' + open.length + ')' : ''}</h3>
      {#if !open.length}<p class="kelola-empty">Tidak ada laporan yang terbuka.</p>{/if}
      {#each open as r (r.id)}
        <article class="kelola-row">
          <div>
            <a href={'/square/' + r.post_id}><Flag size={14} />Posting yang dilaporkan</a>
            <p>{r.reason}</p>
            <small>{relativeDate(r.created)}</small>
          </div>
          <div class="kelola-row-actions">
            <Button size="sm" variant="outline" disabled={busy} onclick={() => act(() => request('/v1/reports/' + r.id + '/decide', { state: 'resolved', decision: '' }), 'Laporan ditandai sudah ditangani.')}>Sudah ditangani</Button>
            <Button size="sm" variant="ghost" disabled={busy} onclick={() => act(() => request('/v1/reports/' + r.id + '/decide', { state: 'dismissed', decision: '' }), 'Laporan diabaikan.')}>Abaikan</Button>
          </div>
        </article>
      {/each}
    </section>

    <section class="kelola-block" aria-labelledby="kelola-joins">
      <h3 id="kelola-joins">Permintaan bergabung{pending.length ? ' (' + pending.length + ')' : ''}</h3>
      {#if !pending.length}<p class="kelola-empty">{community.admission === 'approval' ? 'Tidak ada permintaan yang menunggu.' : community.admission === 'open' ? 'Komunitas ini terbuka. Orang bisa langsung bergabung.' : 'Komunitas ini dengan undangan. Undang orang lewat Pengaturan komunitas.'}</p>{/if}
      {#each pending as r (r.actor_id)}
        <article class="kelola-row">
          <div><p>{r.message}</p><small>{relativeDate(r.created)}</small></div>
          <div class="kelola-row-actions">
            <Button size="sm" variant="outline" disabled={busy} onclick={() => act(() => request('/v1/communities/' + community.id + '/decide', { actorId: r.actor_id, approve: true }), 'Permintaan diterima.')}>Terima</Button>
            <Button size="sm" variant="ghost" disabled={busy} onclick={() => act(() => request('/v1/communities/' + community.id + '/decide', { actorId: r.actor_id, approve: false }), 'Permintaan ditolak.')}>Tolak</Button>
          </div>
        </article>
      {/each}
    </section>
  {/if}

  {#if numbers}
    <AngkaView data={numbers} />
  {:else if !error}
    <ContentSkeleton />
  {/if}

  {#if steward && members.length}
    <section class="kelola-block" aria-labelledby="kelola-members">
      <h3 id="kelola-members">Anggota ({members.length})</h3>
      <ul class="kelola-members">
        {#each shownMembers as m (m.id)}<li><a href={'/people/' + m.id}>{m.name}</a><span>{m.kind === 'agent' ? 'Agen' : roleLabel[m.role]}</span></li>{/each}
      </ul>
      {#if members.length > 12 && !showAll}<Button variant="ghost" size="sm" onclick={() => (showAll = true)}>Tampilkan semua {members.length} anggota</Button>{/if}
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
