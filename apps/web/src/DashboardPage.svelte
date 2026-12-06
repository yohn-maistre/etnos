<script lang="ts">
  // The Dasbor (docs/plan/dasbor-2026-12-06.md): home for anyone who looks after something. The operator sees the
  // whole node in sections; every steward sees one card per community they look after. The server checks access on
  // every request (src/angka.ts); this page only decides what to ask for.
  import { CircleAlert, ChevronRight, LockKeyhole, ArrowUpRight, LayoutDashboard } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import DasborTabs from './DasborTabs.svelte'
  import ContentSkeleton from './ContentSkeleton.svelte'
  import AngkaView from './AngkaView.svelte'
  import { request, relativeDate, type Auth } from './api'
  import { num, percent, range, LIMIT_LABELS, type DasborSection, type NodeNumbers, type StewardCard } from './dasbor'

  let { auth, section = 'ringkasan' }: { auth: Auth; section?: DasborSection } = $props()
  let home = $state<{ operator: boolean; communities: StewardCard[] } | null>(null),
    node = $state<NodeNumbers | null>(null),
    error = $state('')
  const operator = $derived(auth.steward)
  const needsNode = $derived(operator && ['ringkasan', 'angka', 'sistem'].includes(section))

  $effect(() => {
    if (!auth.actor) return
    const controller = new AbortController()
    error = ''
    request<{ operator: boolean; communities: StewardCard[] }>('/v1/dashboard', undefined, controller.signal)
      .then((h) => { home = h })
      .catch((e) => { if (!controller.signal.aborted) error = e instanceof Error ? e.message : 'Dasbor belum dapat dimuat.' })
    return () => controller.abort()
  })
  $effect(() => {
    if (!auth.actor || !needsNode) return
    const controller = new AbortController()
    request<NodeNumbers>('/v1/dashboard/node', undefined, controller.signal)
      .then((n) => { node = n })
      .catch((e) => { if (!controller.signal.aborted) error = e instanceof Error ? e.message : 'Angka node belum dapat dimuat.' })
    return () => controller.abort()
  })

  // The free plan's fullest limit today, for the summary line.
  const fullest = $derived.by(() => {
    const day = node?.cost?.days[0]
    if (!day) return null
    const entries = Object.entries(day.percent) as [keyof typeof LIMIT_LABELS, number][]
    return entries.sort((a, b) => b[1] - a[1])[0]
  })
  const role = (r: StewardCard['role']) => (r === 'owner' ? 'Pemilik' : 'Moderator')
  const when = (t: number) => new Date(t).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const version = (() => {
    const src = [...document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')].map((s) => s.src).find((s) => s.includes('/assets/'))
    return src ? src.split('/').pop()!.replace(/\.js$/, '') : 'pengembangan lokal'
  })()
</script>

{#snippet broken(n: NodeNumbers)}
  {#if n.system?.broken.length}
    <div class="dasbor-broken" role="alert">
      <CircleAlert size={18} />
      <div>
        {#each n.system.broken as b (b.kind)}<p>{b.message}</p>{/each}
        {#if section !== 'sistem'}<a href="/dashboard/sistem">Buka Sistem<ChevronRight size={14} /></a>{/if}
      </div>
    </div>
  {/if}
{/snippet}

{#snippet cards()}
  <section class="dasbor-section" aria-labelledby="dasbor-mine">
    <h2 id="dasbor-mine">Komunitas yang kamu kelola</h2>
    {#if !home}
      <ContentSkeleton />
    {:else if !home.communities.length}
      <p class="dasbor-muted">Kamu belum menjadi pemilik atau moderator komunitas. Komunitas yang kamu kelola akan muncul di sini.</p>
    {:else}
      <ul class="dasbor-cards">
        {#each home.communities as c (c.id)}
          <li>
            <a href={'/communities/' + c.id + '?tab=kelola'}>
              <span class="dasbor-card-head">
                <strong>{c.title}</strong>
                <span class="dasbor-card-meta">{role(c.role)}{#if c.visibility !== 'public'}{' · '}<LockKeyhole size={12} />{' Khusus anggota'}{/if}</span>
              </span>
              <dl>
                <div><dt>Aktif 7 hari</dt><dd>{range(c.activeWeek)}</dd></div>
                <div><dt>Anggota baru</dt><dd>{num(c.newMembersWeek)}</dd></div>
                <div class:waiting={c.waiting.reports > 0}><dt>Laporan</dt><dd>{c.waiting.reports}</dd></div>
                <div class:waiting={(c.waiting.joinRequests ?? 0) > 0}><dt>Ingin bergabung</dt><dd>{c.waiting.joinRequests ?? 0}</dd></div>
              </dl>
              <span class="dasbor-card-go">Kelola<ChevronRight size={15} /></span>
            </a>
          </li>
        {/each}
      </ul>
      <p class="dasbor-muted">Angka 7 hari terakhir. Angka di bawah 5 ditulis &lt;5.</p>
    {/if}
  </section>
{/snippet}

{#snippet status()}
  {#if node?.system}
    {@const sys = node.system}
    <section class="dasbor-section" aria-labelledby="dasbor-health">
      <h2 id="dasbor-health">Keadaan node</h2>
      {@render broken(node)}
      <dl class="dasbor-facts">
        <div><dt>Cadangan harian</dt><dd>{!sys.backups.configured ? 'Penyimpanan cadangan belum dipasang' : sys.backups.error ? 'Terakhir gagal. ' + sys.backups.error : sys.backups.last ? 'Berhasil ' + relativeDate(sys.backups.last.created) : 'Belum ada cadangan'}</dd></div>
        <div><dt>Model</dt><dd>{sys.model.keyFailing ? 'Kunci ditolak penyedia sejak ' + when(sys.model.keyFailing.at) : sys.model.keyed ? 'Memakai kunci penyedia' : 'Memakai Workers AI tanpa kunci'}</dd></div>
        <div><dt>Galat hari ini</dt><dd>{node.cost?.days[0] ? num(node.cost.days[0].errors) + ' permintaan gagal di node' : 'Tidak diukur di sini'}</dd></div>
        <div><dt>Versi aplikasi</dt><dd class="dasbor-code">{version}</dd></div>
      </dl>
      <p class="dasbor-muted">Kunci model dan kunci layanan diatur di <a href="/dashboard/aksara">Aksara</a>. Cadangan ada di bawah.</p>
    </section>
  {:else if node === null}
    <ContentSkeleton />
  {/if}
{/snippet}

<div class="studio-page dasbor">
  {#if !auth.actor}
    <section class="etnos-nodata"><LayoutDashboard size={28} /><h1>Dasbor</h1><p>Masuk untuk melihat komunitas yang kamu kelola.</p><Button href="/login">Masuk</Button></section>
  {:else}
    <DasborTabs current={section} {operator} />
    {#if error}<p class="commons-alert" role="alert">{error}</p>{/if}
    {#if !operator && !['ringkasan', 'konten'].includes(section)}
      <section class="etnos-nodata"><h1>Dasbor</h1><p>Bagian ini hanya untuk pengelola node.</p><Button variant="outline" href="/dashboard">Kembali ke Dasbor</Button></section>
    {:else if section === 'ringkasan'}
      <div class="commons-page-head"><div><h1>Dasbor</h1><p class="cx-hint">{operator ? 'Keadaan seluruh node dan komunitas yang kamu kelola.' : 'Laporan, permintaan bergabung dan angka komunitas yang kamu kelola.'}</p></div></div>
      {#if operator}
        <section class="dasbor-section" aria-labelledby="dasbor-node">
          <h2 id="dasbor-node">Seluruh node</h2>
          {#if !node}
            <ContentSkeleton />
          {:else}
            {@render broken(node)}
            <dl class="dasbor-stats">
              <div><dt>Aktif hari ini</dt><dd>{range(node.active.day)}</dd></div>
              <div><dt>Aktif 7 hari</dt><dd>{range(node.active.week)}</dd></div>
              <div><dt>Aktif 30 hari</dt><dd>{range(node.active.month)}</dd></div>
              <div><dt>Orang baru 7 hari</dt><dd>{num(node.week.people ?? 0)}</dd></div>
            </dl>
            {#if node.active.week.low !== node.active.week.high || node.active.month.low !== node.active.month.high}<p class="dasbor-muted">Di awal bulan angka 7 dan 30 hari berupa rentang, karena orang yang sama tidak dapat dicocokkan antarbulan.</p>{/if}
            <ul class="dasbor-rows">
              <li><a href="/dashboard/undangan"><span>Permintaan undangan menunggu</span><strong class:waiting={(node.waiting.inviteRequests ?? 0) > 0}>{node.waiting.inviteRequests ?? 0}</strong><ChevronRight size={16} /></a></li>
              <li><a href="/dashboard/moderasi"><span>Laporan terbuka</span><strong class:waiting={node.waiting.reports > 0}>{node.waiting.reports}</strong><ChevronRight size={16} /></a></li>
              <li><a href="/dashboard/angka"><span>Paket gratis hari ini{fullest ? ', ' + LIMIT_LABELS[fullest[0]] : ''}</span><strong class:waiting={(fullest?.[1] ?? 0) >= 80}>{fullest ? percent(fullest[1]) : 'tidak diukur'}</strong><ChevronRight size={16} /></a></li>
            </ul>
          {/if}
        </section>
      {/if}
      {@render cards()}
    {:else if section === 'angka'}
      <div class="commons-page-head"><div><h1>Angka</h1><p class="cx-hint">Jumlah saja, tanpa nama dan tanpa isi. Orang aktif dihitung dengan kode acak yang kuncinya berganti tiap bulan dan dihapus setelah 31 hari.</p></div></div>
      {#if node}<AngkaView data={node} node />{:else}<ContentSkeleton />{/if}
    {:else if section === 'undangan'}
      {#await import('./StudioInvites.svelte')}<ContentSkeleton />{:then module}<module.default {auth} />{/await}
    {:else if section === 'moderasi'}
      {#await import('./StudioReports.svelte')}<ContentSkeleton />{:then module}<module.default {auth} />{/await}
    {:else if section === 'aksara'}
      <div class="commons-page-head"><div><h1>Aksara</h1><p class="cx-hint">Aksara di komunitas publik, model yang dipakainya, dan kunci layanan.</p></div><a class="commons-quiet-link" href="/agents">Agen & koneksi<ArrowUpRight size={14} /></a></div>
      <div class="dasbor-aksara">
        {#await import('./AksaraSwitch.svelte') then module}<module.default />{/await}
        {#await import('./ServiceKeys.svelte') then module}<module.default />{/await}
        {#await import('./KnowledgeSeed.svelte') then module}<module.default />{/await}
      </div>
    {:else if section === 'konten'}
      {#await import('./StudioPage.svelte')}<ContentSkeleton />{:then module}<module.default {auth} />{/await}
    {:else if section === 'sistem'}
      {#await import('./DeploymentSettings.svelte')}<ContentSkeleton />{:then module}<module.default {auth} {status} />{/await}
    {/if}
  {/if}
</div>

<style>
  .dasbor { padding-bottom: 48px; }
  .dasbor-section { padding: 24px var(--studio-gutter, 24px) 20px; border-bottom: 1px solid var(--border); display: grid; gap: 14px; }
  .dasbor-section:last-child { border-bottom: 0; }
  .dasbor-section h2 { margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.015em; line-height: 1.15; }
  .dasbor-muted { margin: 0; font-size: 13.5px; color: var(--muted-foreground); line-height: 1.45; max-width: 68ch; }
  .dasbor-muted a { color: var(--foreground); text-underline-offset: 3px; }
  .dasbor-broken { display: flex; gap: 10px; align-items: flex-start; padding: 12px 14px; border-radius: 12px; color: var(--destructive); background: color-mix(in oklab, var(--destructive) 9%, transparent); }
  .dasbor-broken :global(svg) { flex: none; margin-top: 2px; }
  .dasbor-broken div { display: grid; gap: 4px; }
  .dasbor-broken p { margin: 0; font-size: 14.5px; font-weight: 600; line-height: 1.4; }
  .dasbor-broken a { display: inline-flex; align-items: center; gap: 2px; font-size: 13.5px; color: inherit; width: fit-content; text-underline-offset: 3px; }
  .dasbor-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin: 0; border: 1px solid var(--border); border-radius: 16px; overflow: hidden; }
  .dasbor-stats div { padding: 12px 16px 14px; display: grid; gap: 2px; }
  .dasbor-stats div + div { border-left: 1px solid var(--border); }
  .dasbor-stats dt, .dasbor-cards dt { font-size: 13.5px; color: var(--muted-foreground); }
  .dasbor-stats dd { margin: 0; font-size: 26px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.15; font-variant-numeric: tabular-nums; }
  .dasbor-rows { list-style: none; margin: 0 calc(var(--studio-gutter, 24px) * -1); padding: 0; }
  .dasbor-rows a { display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 0 var(--studio-gutter, 24px); color: var(--foreground); text-decoration: none; border-bottom: 1px solid var(--border); font-size: 15px; }
  .dasbor-rows li:first-child a { border-top: 1px solid var(--border); }
  .dasbor-rows li:last-child a { border-bottom: 0; }
  .dasbor-section:has(> .dasbor-rows:last-child) { padding-bottom: 0; }
  .dasbor-rows a:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .dasbor-rows a:focus-visible, .dasbor-cards a:focus-visible { outline: 2px solid var(--brand, var(--foreground)); outline-offset: -2px; }
  .dasbor-rows span { flex: 1; min-width: 0; }
  .dasbor-rows strong { font-size: 16px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .dasbor-rows :global(svg) { color: var(--muted-foreground); flex: none; }
  strong.waiting, .waiting dd { color: var(--brand, var(--foreground)); }
  .dasbor-cards { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
  .dasbor-cards a { display: grid; gap: 14px; padding: 16px; border: 1px solid var(--border); border-radius: 16px; color: var(--foreground); text-decoration: none; height: 100%; }
  .dasbor-cards a:hover { background: color-mix(in oklab, var(--foreground) 4%, transparent); }
  .dasbor-card-head { display: grid; gap: 2px; }
  .dasbor-card-head strong { font-size: 16px; font-weight: 700; letter-spacing: -0.012em; line-height: 1.3; }
  .dasbor-card-meta { font-size: 13.5px; color: var(--muted-foreground); display: inline-flex; align-items: center; gap: 4px; }
  .dasbor-cards dl { margin: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 12px; }
  .dasbor-cards dl div { display: grid; gap: 0; }
  .dasbor-cards dd { margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.015em; font-variant-numeric: tabular-nums; }
  .dasbor-card-go { display: inline-flex; align-items: center; gap: 2px; font-size: 14px; font-weight: 600; color: var(--muted-foreground); }
  .dasbor-facts { margin: 0; display: grid; }
  .dasbor-facts div { display: grid; grid-template-columns: 12em minmax(0, 1fr); gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 14.5px; }
  .dasbor-facts dt { color: var(--muted-foreground); }
  .dasbor-facts dd { margin: 0; overflow-wrap: anywhere; }
  .dasbor-code { font-family: ui-monospace, monospace; font-size: 13px; }
  .dasbor-aksara { display: grid; }
  @media (max-width: 767px) {
    .dasbor-section { padding: 20px 16px 18px; }
    .dasbor-section h2 { font-size: 20px; }
    .dasbor-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .dasbor-stats div:nth-child(3) { border-left: 0; }
    .dasbor-stats div:nth-child(n + 3) { border-top: 1px solid var(--border); }
    .dasbor-stats dd { font-size: 22px; }
    .dasbor-rows { margin-inline: -16px; }
    .dasbor-rows a { padding-inline: 16px; }
    .dasbor-facts div { grid-template-columns: 1fr; gap: 2px; }
  }
</style>
