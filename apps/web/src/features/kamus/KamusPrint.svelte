<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  import { intlLocale } from '../../lib/i18n.ts'
  // Cetak kamus & Lembar Ajar: the community's checked Kamus as a word book or a QR school worksheet, for schools
  // and kampung with poor signal. Both use the shared print primitive (features/cetak/). Every sense keeps its
  // source and licence, and a word marked "Jangan disebarkan" never prints.
  import { onMount } from 'svelte'
  import { QrCode, BookOpen } from '@lucide/svelte'
  import { request } from '../../lib/api'
  import { qrSvg } from '../../lib/qr'
  import CetakShell from '../cetak/CetakShell.svelte'
  import BookView from '../cetak/BookView.svelte'
  import { kamusBook, pageRules, type PageSize } from '../cetak/book.ts'
  type Entry = { id: string; lemma: string; gloss: string; pos: string; context: string; source: string; licence: string; page: number | null; variants: { form: string; dialect: string }[]; dialect: string; examples: { postId: string; text: string }[]; sensitive?: boolean }
  let { communityId, title, onClose }: { communityId: string; title: string; onClose: () => void } = $props()
  let entries = $state<Entry[] | null>(null),
    language = $state(''),
    mode = $state<'daftar' | 'ajar'>('daftar'),
    failed = $state(false),
    size = $state<PageSize>('A4'),
    open = $state(false)
  const origin = typeof location !== 'undefined' ? location.origin : 'https://etnos.space'
  const printed = new Date().toISOString().slice(0, 10)
  const cetakApi = $derived(`/v1/cetak/kamus/${encodeURIComponent(communityId)}`)
  onMount(() => {
    request<{ settings: { languageName: string }; entries: Entry[] }>(`/v1/communities/${encodeURIComponent(communityId)}/kamus?state=checked&limit=400`, undefined, undefined, true)
      .then((r) => { entries = r.entries; language = r.settings.languageName })
      .catch(() => (failed = true))
    // The takeout is offered only where the public book exists, that is in a public community.
    request(cetakApi, undefined, undefined, true).then(() => (open = true)).catch(() => {})
  })
  const sourceName = (key: string) => key.replace('steltenpool1969', 'Steltenpool 1969').replace(/^tng$/, 'TransNewGuinea.org')
  const words = $derived((entries ?? []).filter((e) => !e.sensitive))
  const book = $derived(entries ? kamusBook(entries, { communityId, title, language: language ? m.kamus_title_lang({ language }) : m.kamus_title(), origin, printed, byMembers: m.kp_by_members(), sourceName, notes: [m.kp_list_hint(), m.kp_owned({ title })] }) : null)
  const today = new Date().toLocaleDateString(intlLocale(), { day: 'numeric', month: 'long', year: 'numeric' })
  const sourceOf = (e: Entry) => e.source === 'room' || e.source === 'concept' ? m.kp_by_members() : sourceName(e.source.replace(/^seed:/, '')) + (e.page ? m.kp_page({ page: String(e.page) }) : '')
  const licences = $derived([...new Set(words.map((e) => e.licence).filter(Boolean))])
  const wordUrl = (lemma: string) => `${origin}/communities/${encodeURIComponent(communityId)}?tab=kamus&q=${encodeURIComponent(lemma)}`
  const sheetRules = $derived(pageRules(size, m.cetak_footer({ url: origin.replace(/^https?:\/\//, '') + '/communities/' + communityId, date: today }), m.cetak_page()))
</script>

<svelte:head>{#if mode === 'ajar'}{@html '<style data-cetak>' + sheetRules + '</style>'}{/if}</svelte:head>

<CetakShell label={m.kp_format()} bind:size canPrint={!!words.length} {onClose}
  downloads={open ? [{ href: cetakApi + '?unduh=yaml', label: m.cetak_download_yaml() }, { href: cetakApi + '?unduh=json', label: m.cetak_download_json() }] : []}>
  {#snippet tools()}
    <div class="kp-modes" role="tablist" aria-label={m.kp_format()}>
      <button type="button" role="tab" aria-selected={mode === 'daftar'} class:active={mode === 'daftar'} onclick={() => (mode = 'daftar')}><BookOpen size={16} aria-hidden="true" /><span>{m.kp_list()}</span></button>
      <button type="button" role="tab" aria-selected={mode === 'ajar'} class:active={mode === 'ajar'} onclick={() => (mode = 'ajar')}><QrCode size={16} aria-hidden="true" /><span>{m.kp_sheet()}</span></button>
    </div>
  {/snippet}
  {#if failed}<p class="kp-state">{m.kamus_load_failed()}</p>
  {:else if !entries || !book}<p class="kp-state">{m.common_loading()}</p>
  {:else if mode === 'daftar'}
    {#if !words.length}<p class="kp-state">{m.kp_none()}</p>{:else}<BookView {book} {size} />{/if}
  {:else}
    <article class="kp-page" aria-labelledby="kp-title">
      <header>
        <h1 id="kp-title">{m.kp_sheet_title({ language: language || m.kp_sheet_community() })}</h1>
        <p>{title}. {m.kp_printed({ date: today })} {m.kp_sheet_hint()}</p>
        <div class="kp-student-meta"><span>{m.kp_student()}</span><span>{m.kp_class()}</span></div>
      </header>
      {#if !words.length}<p>{m.kp_none()}</p>
      {:else}
        <div class="kp-ajar-grid">
          {#each words.slice(0, 60) as e (e.id)}
            <section class="kp-ajar-card">
              <div class="kp-ajar-text">
                <div class="kp-ajar-head"><strong>{e.lemma}</strong>{#if e.pos} <i>{e.pos}</i>{/if}</div>
                <p class="kp-ajar-gloss">{e.gloss}</p>
                {#if e.examples[0]}<p class="kp-ex">“{e.examples[0].text}”</p>{/if}
                <div class="kp-write-line" aria-hidden="true"><span>{m.kp_rewrite()}</span></div>
                <small class="kp-src">{sourceOf(e)}</small>
              </div>
              <div class="kp-ajar-qr" title={wordUrl(e.lemma)}>{@html qrSvg(wordUrl(e.lemma), 74)}</div>
            </section>
          {/each}
        </div>
        <footer>
          <p>{m.kp_showing({ shown: Math.min(words.length, 60), total: words.length })} {#if licences.length}{m.kp_licences({ list: licences.join(', ') })}{/if} {m.kp_owned({ title })}</p>
        </footer>
      {/if}
    </article>
  {/if}
</CetakShell>

<style>
  .kp-modes { display: inline-flex; gap: 6px; }
  .kp-modes button { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 14px; border: 1px solid var(--border); border-radius: var(--r-pill); background: var(--background); color: var(--foreground); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
  .kp-modes button.active { background: color-mix(in oklab, var(--brand) 14%, var(--background)); border-color: var(--brand); color: var(--brand); }
  .kp-modes button:focus-visible { outline: 2px solid var(--ring, var(--brand)); outline-offset: 2px; }
  @media (max-width: 560px) { .kp-modes button span { display: none; } .kp-modes button { padding: 0 11px; } }
  .kp-state { max-width: 760px; margin: 24px auto; color: var(--muted-foreground); }
  .kp-page { max-width: 760px; margin: 0 auto; padding: clamp(22px, 6vw, 48px) clamp(18px, 6vw, 48px); background: var(--card, var(--background)); color: var(--foreground); border: 1px solid var(--border); border-radius: var(--r-card); font-size: 13.5px; line-height: 1.45; }
  .kp-page h1 { margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -0.02em; text-wrap: balance; }
  .kp-page header p { margin: 6px 0 14px; color: var(--muted-foreground); }
  .kp-student-meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; margin: 0 0 18px; padding: 10px 12px; border: 1px dashed var(--border); border-radius: var(--r-field); font-size: 12.5px; }
  .kp-ajar-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  @media (max-width: 640px) { .kp-ajar-grid { grid-template-columns: 1fr; } }
  .kp-ajar-card { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 12px; border: 1px solid var(--border); border-radius: var(--r-field); break-inside: avoid; }
  .kp-ajar-text { min-width: 0; flex: 1; }
  .kp-ajar-head strong { font-size: 16px; font-weight: 800; }
  .kp-ajar-gloss { margin: 2px 0 6px; font-size: 13px; }
  .kp-write-line { margin: 8px 0 6px; border-bottom: 1px dotted var(--muted-foreground); padding-bottom: 14px; font-size: 10.5px; color: var(--muted-foreground); }
  .kp-ajar-qr { flex: none; padding: 2px; border-radius: 4px; background: #fff; }
  .kp-src { color: var(--muted-foreground); font-size: 11px; }
  .kp-ex { font-style: italic; margin: 2px 0 4px; }
  .kp-page footer { margin-top: 18px; padding-top: 10px; border-top: 1px solid var(--border); color: var(--muted-foreground); font-size: 11.5px; }
  @media print {
    .kp-page { margin: 0; padding: 0; max-width: none; border: 0; border-radius: 0; background: #fff; color: #111; }
    .kp-page header p, .kp-src, .kp-page footer, .kp-write-line { color: #555; }
    .kp-ajar-card, .kp-student-meta { border-color: #bbb; }
  }
</style>
