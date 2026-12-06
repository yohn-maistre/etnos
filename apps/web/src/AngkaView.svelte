<script lang="ts">
  // Angka for one scope: the whole node (operator) or one community (its stewards). Counts only. A community's small
  // numbers arrive from the server as "<5" and are shown that way.
  import { LockKeyhole, ChevronRight } from '@lucide/svelte'
  import { bytes, num, pair, percent, range, LIMIT_LABELS, METRIC_LABELS, type Count, type NodeNumbers, type Numbers } from './dasbor'

  let { data, node = false }: { data: Numbers | NodeNumbers; node?: boolean } = $props()
  const full = $derived(node ? (data as NodeNumbers) : null)

  // The 30-day bars. A masked day ("<5") shows as a low stub, so the chart never implies a number it does not have.
  const H = 112
  const peak = $derived(Math.max(5, ...data.series.map((d) => (d.people === '<5' ? 0 : d.people))))
  const height = (n: Count) => (n === '<5' ? 6 : n === 0 ? 0 : Math.max(4, Math.round((n / peak) * H)))
  let hover = $state<number | null>(null)
  const dayLabel = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  const shown = $derived(hover === null ? data.series.length - 1 : hover)

  const rows = $derived(METRIC_LABELS.filter((m) => (node ? true : !m.node) && m.key in data.week))
  const value = (key: string, n: Count | undefined) => (n === undefined ? '0' : key === 'upload_bytes' ? bytes(n) : num(n))
  const today = $derived(full?.cost?.days[0] ?? null)
  const limits = $derived(full?.cost?.limits ?? null)
  const date = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })
  const usd = new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const dollars = (r: [number, number]) => (r[0] === r[1] ? 'US$' + usd.format(r[0]) : 'US$' + usd.format(r[0]) + '–' + usd.format(r[1]))
</script>

<section class="angka-block" aria-labelledby="angka-active">
  <h2 id="angka-active">Orang aktif</h2>
  <dl class="angka-stats">
    <div><dt>Hari ini</dt><dd>{range(data.active.day)}</dd></div>
    <div><dt>7 hari</dt><dd>{range(data.active.week)}</dd></div>
    <div><dt>30 hari</dt><dd>{range(data.active.month)}</dd></div>
  </dl>
  <figure class="angka-chart">
    <figcaption><strong>{dayLabel(data.series[shown].day)}</strong> · {num(data.series[shown].people)} orang aktif</figcaption>
    <div class="angka-bars" role="img" aria-label="Orang aktif per hari selama 30 hari terakhir" onpointerleave={() => (hover = null)}>
      {#each data.series as d, i (d.day)}
        <span class="angka-col" role="presentation" onpointerenter={() => (hover = i)}>
          <span class="angka-bar" class:masked={d.people === '<5'} class:active={i === shown} style:height="{height(d.people)}px"></span>
        </span>
      {/each}
    </div>
    <div class="angka-axis" aria-hidden="true"><span>{dayLabel(data.series[0].day)}</span><span>Hari ini</span></div>
  </figure>
  <details class="angka-more">
    <summary><ChevronRight size={15} aria-hidden="true" />Lihat angka per hari</summary>
    <table>
      <thead><tr><th scope="col">Hari</th><th scope="col">Orang aktif</th></tr></thead>
      <tbody>{#each [...data.series].reverse() as d (d.day)}<tr><td>{dayLabel(d.day)}</td><td>{num(d.people)}</td></tr>{/each}</tbody>
    </table>
  </details>
  <p class="angka-note">
    {node ? 'Orang yang masuk dan membuka ETNOS pada hari itu.' : 'Orang yang masuk dan membuka komunitas ini atau postingannya pada hari itu.'}
    Hari dihitung dalam UTC. Di awal bulan angka 7 dan 30 hari bisa berupa rentang, karena orang yang sama tidak dapat dicocokkan antarbulan.
  </p>
</section>

<section class="angka-block" aria-labelledby="angka-counts">
  <h2 id="angka-counts">Kegiatan</h2>
  <table class="angka-table">
    <thead><tr><th scope="col"><span class="sr-only">Jenis</span></th><th scope="col">7 hari</th><th scope="col">30 hari</th></tr></thead>
    <tbody>
      {#each rows as m (m.key)}<tr><th scope="row">{m.label}</th><td>{value(m.key, data.week[m.key])}</td><td>{value(m.key, data.month[m.key])}</td></tr>{/each}
    </tbody>
  </table>
  <p class="angka-note">
    Anggota sekarang {num(data.totals.members)}. Yang menerima notifikasi {num(data.totals.pushSubscribers)}.
    {#if !node}Angka di bawah 5 ditulis &lt;5 supaya tidak ada orang yang bisa dikenali dari angkanya.{/if}
    Reaksi dan anggota baru dihitung sejak Dasbor dipasang.
  </p>
</section>

{#if full}
  <section class="angka-block" aria-labelledby="angka-cost">
    <h2 id="angka-cost">Paket gratis hari ini</h2>
    {#if today && limits}
      <ul class="angka-meters">
        {#each [['requests', today.requests + today.alarms, limits.requests, today.percent.requests], ['rowsRead', today.rowsRead, limits.rowsRead, today.percent.rowsRead], ['rowsWritten', today.rowsWritten, limits.rowsWritten, today.percent.rowsWritten]] as const as [key, used, limit, share] (key)}
          <li class:over={share >= 80}>
            <div class="angka-meter-line"><span>{LIMIT_LABELS[key][0].toUpperCase() + LIMIT_LABELS[key].slice(1)}</span><span class="tnum">{num(used)} dari {num(limit)} · {percent(share)}</span></div>
            <div class="angka-meter" role="meter" aria-label={LIMIT_LABELS[key]} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.min(100, share)}><span style:width="{Math.min(100, share)}%"></span></div>
          </li>
        {/each}
      </ul>
      <p class="angka-note">Hanya permintaan ke Durable Object dan baris SQL. Waktu CPU Worker dan berkas statis tidak dihitung di sini. Batas harian dimulai lagi pukul 00.00 UTC.</p>
      <details class="angka-more">
        <summary><ChevronRight size={15} aria-hidden="true" />14 hari terakhir</summary>
        <table>
          <thead><tr><th scope="col">Hari</th><th scope="col">Permintaan</th><th scope="col">Dibaca</th><th scope="col">Ditulis</th><th scope="col">Galat</th></tr></thead>
          <tbody>{#each full.cost!.days as d (d.day)}<tr><td>{date(d.day)}</td><td>{num(d.requests + d.alarms)}</td><td>{num(d.rowsRead)}</td><td>{num(d.rowsWritten)}</td><td>{num(d.errors)}</td></tr>{/each}</tbody>
        </table>
      </details>
      {#if today.heaviest?.length}
        <details class="angka-more">
          <summary><ChevronRight size={15} aria-hidden="true" />Rute yang paling banyak membaca hari ini</summary>
          <table>
            <thead><tr><th scope="col">Rute</th><th scope="col">Kali</th><th scope="col">Dibaca</th><th scope="col">Ditulis</th></tr></thead>
            <tbody>{#each today.heaviest as r (r.route)}<tr><td class="angka-route">{r.route}</td><td>{num(r.n)}</td><td>{num(r.read)}</td><td>{num(r.written)}</td></tr>{/each}</tbody>
          </table>
        </details>
      {/if}
    {:else}
      <p class="angka-empty">Pengukur pemakaian hanya berjalan di Cloudflare.</p>
    {/if}
  </section>

  <section class="angka-block" aria-labelledby="angka-capacity">
    <h2 id="angka-capacity">Perkiraan kapasitas</h2>
    {#if !full.capacity.ready}
      <p class="angka-empty"><strong>Belum cukup data.</strong> Perkiraan muncul setelah 7 hari penuh dengan orang aktif. Sekarang ada {full.capacity.days} hari.</p>
    {:else}
      {@const c = full.capacity}
      <div class="angka-plans">
        <div>
          <h3>Paket gratis</h3>
          <p class="angka-big">{pair(c.free.visitors)}</p>
          <p>orang aktif per hari, atau sekitar {pair(c.free.members)} anggota. Batas yang paling dulu tercapai adalah {LIMIT_LABELS[c.free.limitedBy]}.</p>
        </div>
        <div>
          <h3>Workers Paid, US${c.paid.monthly} per bulan</h3>
          <p class="angka-big">{pair(c.paid.visitors)}</p>
          <p>orang aktif per hari tanpa biaya tambahan, atau sekitar {pair(c.paid.members)} anggota. Setiap 1.000 orang aktif per hari di atas itu menambah sekitar {dollars(c.paid.extraPer1000)} per bulan.</p>
        </div>
      </div>
      <ul class="angka-assumptions">
        <li>Dihitung dari permintaan dan baris database per orang aktif pada 7 hari penuh terakhir. Rentangnya dari hari paling berat sampai hari paling ringan.</li>
        <li>Per orang aktif sehari ada {pair([Math.round(c.perPerson.requests[0]), Math.round(c.perPerson.requests[1])])} permintaan, {pair([Math.round(c.perPerson.rowsRead[0]), Math.round(c.perPerson.rowsRead[1])])} baris dibaca dan {pair([Math.round(c.perPerson.rowsWritten[0]), Math.round(c.perPerson.rowsWritten[1])])} baris ditulis.</li>
        <li>Orang aktif adalah orang yang masuk. Pengunjung tanpa akun ikut menambah permintaan, jadi perkiraan ini cenderung rendah.</li>
        <li>Anggota diperkirakan dari {new Intl.NumberFormat('id-ID').format(c.membersPerActive)} anggota untuk tiap orang aktif per hari.</li>
        <li>Belum termasuk waktu CPU Worker, berkas statis, penyimpanan R2 dan durasi Durable Object. Harga Workers Paid sesuai halaman harga Cloudflare per 6 Desember 2026.</li>
      </ul>
    {/if}
  </section>

  {#if full.communities.length}
    <section class="angka-block" aria-labelledby="angka-communities">
      <h2 id="angka-communities">Komunitas</h2>
      <table class="angka-table">
        <thead><tr><th scope="col">Komunitas</th><th scope="col">Aktif 7 hari</th><th scope="col">Tulisan 7 hari</th></tr></thead>
        <tbody>
          {#each full.communities as c (c.id)}<tr><th scope="row"><a href={'/communities/' + c.id + '?tab=kelola'}>{c.title}</a>{#if c.visibility !== 'public'}<LockKeyhole size={13} aria-label="Khusus anggota" />{/if}</th><td>{range(c.activeWeek)}</td><td>{num(c.postsWeek)}</td></tr>{/each}
        </tbody>
      </table>
      <p class="angka-note">Angka tiap komunitas mengikuti aturan yang sama dengan halaman Kelola. Angka di bawah 5 ditulis &lt;5.</p>
    </section>
  {/if}
{/if}

<style>
  .angka-block { padding: 24px var(--studio-gutter, 24px) 20px; border-bottom: 1px solid var(--border); display: grid; gap: 14px; }
  .angka-block:last-child { border-bottom: 0; }
  .angka-block h2 { margin: 0; font-size: 20px; font-weight: 800; letter-spacing: -0.015em; line-height: 1.2; }
  .angka-block h3 { margin: 0; font-size: 15px; font-weight: 700; }
  .angka-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 0; border: 1px solid var(--border); border-radius: 16px; overflow: hidden; }
  .angka-stats div { padding: 12px 16px 14px; display: grid; gap: 2px; }
  .angka-stats div + div { border-left: 1px solid var(--border); }
  .angka-stats dt { font-size: 13.5px; color: var(--muted-foreground); }
  .angka-stats dd { margin: 0; font-size: 26px; font-weight: 800; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; line-height: 1.15; }
  .angka-chart { margin: 0; display: grid; gap: 8px; }
  .angka-chart figcaption { font-size: 13.5px; color: var(--muted-foreground); font-variant-numeric: tabular-nums; min-height: 18px; }
  .angka-chart figcaption strong { color: var(--foreground); font-weight: 650; }
  .angka-bars { display: flex; align-items: flex-end; gap: 2px; height: 112px; border-bottom: 1px solid var(--border); }
  .angka-col { flex: 1 1 0; min-width: 0; height: 100%; display: flex; align-items: flex-end; }
  .angka-bar { display: block; width: 100%; border-radius: 4px 4px 0 0; background: color-mix(in oklab, var(--brand, #1f4e8c) 45%, var(--background)); transition: background-color 120ms ease-out; }
  .angka-bar.active { background: var(--brand, #1f4e8c); }
  .angka-bar.masked { background: color-mix(in oklab, var(--foreground) 16%, transparent); }
  .angka-axis { display: flex; justify-content: space-between; font-size: 12.5px; color: var(--muted-foreground); }
  .angka-note, .angka-empty { margin: 0; font-size: 13.5px; line-height: 1.45; color: var(--muted-foreground); max-width: 68ch; }
  .angka-empty strong { color: var(--foreground); font-weight: 650; }
  .angka-table, .angka-more table { width: 100%; border-collapse: collapse; font-size: 14.5px; font-variant-numeric: tabular-nums; }
  .angka-table th, .angka-table td, .angka-more th, .angka-more td { padding: 9px 0; border-bottom: 1px solid var(--border); text-align: right; }
  .angka-table th[scope='row'], .angka-table thead th:first-child, .angka-more td:first-child, .angka-more th:first-child { text-align: left; font-weight: 500; }
  .angka-table thead th, .angka-more thead th { font-size: 13px; font-weight: 500; color: var(--muted-foreground); }
  .angka-table td, .angka-more td { padding-left: 12px; width: 6.5em; }
  .angka-more td:first-child { width: auto; padding-left: 0; }
  .angka-table th[scope='row'] a { color: var(--foreground); font-weight: 600; text-decoration: none; }
  .angka-table th[scope='row'] a:hover { text-decoration: underline; text-underline-offset: 3px; }
  .angka-table th[scope='row'] :global(svg) { display: inline-block; margin-left: 6px; vertical-align: -1px; color: var(--muted-foreground); }
  .angka-more { font-size: 14px; }
  .angka-more summary { cursor: pointer; color: var(--muted-foreground); width: fit-content; min-height: 32px; display: flex; align-items: center; gap: 4px; list-style: none; }
  .angka-more summary::-webkit-details-marker { display: none; }
  .angka-more summary :global(svg) { transition: transform 120ms ease-out; }
  .angka-more[open] summary :global(svg) { transform: rotate(90deg); }
  .angka-more summary:hover { color: var(--foreground); }
  .angka-more table { margin-top: 4px; font-size: 13.5px; }
  .angka-route { font-family: ui-monospace, monospace; font-size: 12.5px; overflow-wrap: anywhere; }
  .angka-meters { list-style: none; margin: 0; padding: 0; display: grid; gap: 14px; }
  .angka-meter-line { display: flex; justify-content: space-between; gap: 12px; font-size: 14.5px; margin-bottom: 6px; }
  .angka-meter-line .tnum { font-variant-numeric: tabular-nums; color: var(--muted-foreground); font-size: 13.5px; text-align: right; }
  .angka-meter { height: 8px; border-radius: 999px; background: color-mix(in oklab, var(--foreground) 8%, transparent); overflow: hidden; }
  .angka-meter span { display: block; height: 100%; border-radius: 999px; background: var(--foreground); min-width: 2px; }
  .over .angka-meter span { background: var(--destructive); }
  .over .angka-meter-line .tnum { color: var(--destructive); font-weight: 600; }
  .angka-plans { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0; border: 1px solid var(--border); border-radius: 16px; }
  .angka-plans > div { padding: 14px 16px 16px; display: grid; gap: 4px; align-content: start; }
  .angka-plans > div + div { border-left: 1px solid var(--border); }
  .angka-plans p { margin: 0; font-size: 14.5px; line-height: 1.45; }
  .angka-plans .angka-big { font-size: 26px; font-weight: 800; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; margin-top: 4px; }
  .angka-assumptions { margin: 0; padding-left: 18px; display: grid; gap: 6px; font-size: 13.5px; color: var(--muted-foreground); line-height: 1.45; max-width: 72ch; }
  @media (max-width: 767px) {
    .angka-block { padding: 20px 16px 18px; }
    .angka-stats dd { font-size: 22px; }
    .angka-stats div { padding: 10px 12px 12px; }
    .angka-plans { grid-template-columns: 1fr; }
    .angka-plans > div + div { border-left: 0; border-top: 1px solid var(--border); }
  }
</style>
