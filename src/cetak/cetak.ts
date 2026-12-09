/** Cetak: one print and takeout primitive for ETNOS (the internal Silsilah plan, §8).
 *
 * A book is a list of chapters of typed blocks, built from ETNOS records and never from free text. The web app sets
 * the same book on paper (apps/web/src/features/cetak/) and the takeout writes it as JSON or YAML in the style of
 * etnos.yaml and situs.yaml. Three rules hold for every book:
 * - A public book is built as a visitor would see it, so it holds only public content.
 * - A restricted story never prints. `seal` replaces it with its Local Contexts mark and drops its text.
 * - Every book names its sources and licences, and carries the live address it came from. */
import { Fault } from '../core/core.ts'
import { stringify } from '../core/yaml.ts'
import { forPaidOutput, isNonCommercial } from '../knowledge/licence.ts'

export type BookKind = 'kamus' | 'cerita' | 'marga' | 'suku'
export type Access = 'publik' | 'terbatas'
/** A Local Contexts Label that the keepers attached, or a Notice. Shown in place of what may not print. */
export type Mark = { name: string; url: string; text?: string }
export type Row = { label: string; value: string; cite?: string[] }
export type Version = { text: string; basis: string; holder: string; state: string; cite: string[]; note?: string }

export type Block =
  | { kind: 'paragraph'; text: string }
  | { kind: 'markdown'; text: string }
  | { kind: 'heading'; text: string }
  | { kind: 'entry'; head: string; note?: string; body: string; extra?: string; cite?: string[] }
  | { kind: 'facts'; rows: Row[] }
  | { kind: 'versions'; title: string; rows: Version[] }
  | { kind: 'list'; title?: string; items: string[] }
  | { kind: 'story'; title: string; access: Access; text?: string; mark?: Mark; cite?: string[] }
  | { kind: 'withheld'; title: string; mark: Mark }

export type Chapter = { id: string; title: string; lede?: string; blocks: Block[] }
export type BookSource = { id: string; text: string; url?: string; licence?: string }

export type Book = {
  kind: BookKind
  id: string
  title: string
  subtitle: string
  /** The live page the book was made from; printed in the footer and as a QR code. */
  url: string
  /** The day the book was made, YYYY-MM-DD. */
  printed: string
  chapters: Chapter[]
  sources: BookSource[]
  licences: string[]
  /** True when a source is NonCommercial: the book may not be sold. */
  nonCommercial: boolean
  /** People named as contributors. Only names that are already public on ETNOS. */
  contributors: string[]
  /** Plain sentences for the colophon, such as what the book is not. */
  notes: string[]
  /** How many items were left out because they may not print. */
  withheld: number
}

/** The Notice shown when a restricted item carries no mark of its own. */
export const TK_NOTICE: Mark = { name: 'TK Notice', url: 'https://localcontexts.org/notice/tk-notice/' }

/** The book as it may leave ETNOS: every restricted story replaced by its mark, its text gone. */
export function seal(book: Book): Book {
  let withheld = book.withheld
  const chapters = book.chapters.map((ch) => ({
    ...ch,
    blocks: ch.blocks.map((b): Block => {
      if (b.kind !== 'story' || b.access === 'publik') return b
      withheld++
      return { kind: 'withheld', title: b.title, mark: b.mark ? { name: b.mark.name, url: b.mark.url, ...(b.mark.text ? { text: b.mark.text } : {}) } : TK_NOTICE }
    }),
  }))
  const licences = [...new Set(book.licences.filter(Boolean))]
  return { ...book, chapters, licences, nonCommercial: book.nonCommercial || licences.some(isNonCommercial), withheld }
}

export type TakeoutFormat = 'json' | 'yaml'
export function takeoutFormat(value: string | null): TakeoutFormat | null {
  if (value === null) return null
  if (value === 'json' || value === 'yaml') return value
  throw new Fault(400, 'Choose json or yaml')
}

/** The book as a file to keep. Always sealed again, so a caller cannot hand out an unsealed book by mistake. */
export function takeout(book: Book, format: TakeoutFormat) {
  const sealed = seal({ ...book, withheld: 0 })
  const final = { ...sealed, withheld: Math.max(book.withheld, sealed.withheld) }
  const slug = (final.id || 'buku').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
  const filename = `etnos-${final.kind}-${slug}-${final.printed}.${format}`
  const body = format === 'json'
    ? JSON.stringify({ format: 'etnos-cetak', version: 1, book: final }, null, 2) + '\n'
    : stringify({ format: 'etnos-cetak', version: 1, book: final }, [`${final.title}. Dibuat dari ${final.url} pada ${final.printed}.`, 'Bentuknya: src/cetak/cetak.ts di kode etnos (AGPL-3.0). Isi tetap milik pemiliknya; lihat sumber dan lisensi di bawah.'])
  return { filename, contentType: format === 'json' ? 'application/json; charset=utf-8' : 'application/yaml; charset=utf-8', body }
}

export function takeoutResponse(book: Book, format: TakeoutFormat) {
  const file = takeout(book, format)
  return new Response(file.body, { status: 200, headers: { 'content-type': file.contentType, 'content-disposition': `attachment; filename="${file.filename}"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' } })
}

// --- Kamus word book ----------------------------------------------------------------------------------------------

type KamusEntry = { id: string; lemma: string; gloss: string; pos: string; source: string; licence: string; page: number | null; variants: { form: string }[]; examples: { text: string }[]; state: string }
type KamusList = { settings: { languageName?: string }; languages: { id: string; name: string; sources: Record<string, { citation: string; licence?: string; url: string | null }> }[]; entries: KamusEntry[] }

const sourceKey = (e: KamusEntry) => (e.source === 'room' || e.source === 'concept' ? 'anggota' : e.source.replace(/^seed:/, ''))

/** The community's checked Kamus as a word book: one chapter per first letter, each word with its source. */
export function kamusBook(list: KamusList, community: { id: string; title: string }, base: string, printed: string, opts: { bebasNc?: boolean } = {}): Book {
  const checked = list.entries.filter((e) => e.state === 'checked')
  const entries = (opts.bebasNc
    ? forPaidOutput(checked.map((e) => ({ entry: e, licence: e.licence || (e.source.startsWith('seed:') ? '' : 'Komunitas') }))).map((x) => x.entry)
    : checked
  ).sort((a, b) => a.lemma.localeCompare(b.lemma, 'id'))
  const letters = new Map<string, KamusEntry[]>()
  for (const e of entries) { const k = e.lemma.slice(0, 1).toUpperCase(); letters.set(k, [...(letters.get(k) ?? []), e]) }
  const cited = new Map<string, BookSource>()
  const citations = new Map(list.languages.flatMap((l) => Object.entries(l.sources).map(([k, v]) => [k, v] as const)))
  for (const e of entries) {
    const key = sourceKey(e)
    if (cited.has(key)) continue
    const known = citations.get(key)
    cited.set(key, key === 'anggota' ? { id: key, text: 'Ditulis dan diperiksa anggota ' + community.title } : { id: key, text: known?.citation ?? key, ...(known?.url ? { url: known.url } : {}), ...(e.licence ? { licence: e.licence } : {}) })
  }
  const language = list.settings.languageName ?? ''
  return seal({
    kind: 'kamus', id: community.id, title: language ? 'Kamus Bahasa ' + language : 'Kamus ' + community.title, subtitle: community.title,
    url: base + '/communities/' + encodeURIComponent(community.id) + '?tab=kamus', printed,
    chapters: [...letters].map(([letter, words]) => ({
      id: 'huruf-' + letter.toLowerCase(), title: letter,
      blocks: words.map((e): Block => ({
        kind: 'entry', head: e.lemma,
        ...(e.variants.length ? { note: e.variants.map((v) => v.form).join(', ') } : {}),
        body: (e.pos ? e.pos + '. ' : '') + e.gloss,
        ...(e.examples[0] ? { extra: e.examples[0].text } : {}),
        cite: [sourceKey(e) + (e.page ? '@' + e.page : '')],
      })),
    })),
    sources: [...cited.values()], licences: entries.map((e) => e.licence).filter(Boolean), nonCommercial: false, contributors: [],
    notes: [
      'Kamus ini memuat kata yang sudah diperiksa anggota komunitas.',
      ...(opts.bebasNc ? ['Edisi tanpa sumber non-komersial. Hanya memuat kata berlisensi terbuka dan kata yang ditulis anggota komunitas.'] : []),
      'Kata yang ditulis anggota adalah milik komunitas ' + community.title + '.',
    ],
    withheld: 0,
  })
}

// --- Story collection -------------------------------------------------------------------------------------------

export type StoryPage = { id: string; title: string; text: string; citations: string[]; author: string | null }

/** A community's reviewed public Ensiklopedia pages as one booklet. */
export function storiesBook(pages: StoryPage[], community: { id: string; title: string }, base: string, printed: string): Book {
  const urls = [...new Set(pages.flatMap((p) => p.citations))]
  const sources: BookSource[] = urls.map((u, i) => ({ id: 's' + (i + 1), text: u.replace(/^https?:\/\//, '').replace(/\/$/, ''), url: u }))
  const byUrl = new Map(urls.map((u, i) => [u, i + 1]))
  return seal({
    kind: 'cerita', id: community.id, title: 'Cerita dan catatan ' + community.title, subtitle: community.title,
    url: base + '/communities/' + encodeURIComponent(community.id) + '?tab=wiki', printed,
    chapters: pages.map((p) => ({ id: 'hal-' + p.id.slice(0, 8), title: p.title, blocks: [{ kind: 'markdown', text: p.text }, ...(p.citations.length ? [{ kind: 'list', title: 'Sumber', items: p.citations.map((u) => '[' + byUrl.get(u) + '] ' + u.replace(/^https?:\/\//, '')) } as Block] : [])] })),
    sources, licences: [], nonCommercial: false, contributors: [...new Set(pages.map((p) => p.author).filter((a): a is string => !!a))],
    notes: ['Buku ini memuat halaman yang sudah terbit di komunitas ' + community.title + '. Halaman yang belum terbit tidak ikut.'], withheld: 0,
  })
}
