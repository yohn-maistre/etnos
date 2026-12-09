// The book that Cetak sets on paper. The node builds it (src/cetak/cetak.ts) and the same shape comes back from
// /v1/cetak/<kind>/<id>; the Kamus sheet builds one in the browser from the entries it already holds.
export type Access = 'publik' | 'terbatas'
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
export type BookKind = 'kamus' | 'cerita' | 'marga' | 'suku'
export type Book = {
  kind: BookKind
  id: string
  title: string
  subtitle: string
  url: string
  printed: string
  chapters: Chapter[]
  sources: BookSource[]
  licences: string[]
  nonCommercial: boolean
  contributors: string[]
  notes: string[]
  withheld: number
}
export type PageSize = 'A4' | 'A5'

export const TK_NOTICE: Mark = { name: 'TK Notice', url: 'https://localcontexts.org/notice/tk-notice/' }

/** The live address without its scheme, as printed: etnos.space/silsilah/marga/nawipa. */
export function shortUrl(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '')
}

/** A CSS string literal for `content:` in the page margin boxes. */
export function cssString(text: string): string {
  return '"' + text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\n\r]+/g, ' ') + '"'
}

/** The print rules for one book: paper size, margins, and the footer on every page but the cover. */
export function pageRules(size: PageSize, footer: string, pageWord: string): string {
  const margin = size === 'A5' ? '14mm 13mm 17mm' : '18mm 18mm 20mm'
  const box = 'font-family: "Geist Variable", sans-serif; font-size: 7.5pt; color: #555;'
  return `@page { size: ${size} portrait; margin: ${margin};
  @bottom-left { content: ${cssString(footer)}; ${box} }
  @bottom-right { content: ${cssString(pageWord + ' ')} counter(page); ${box} } }
@page :first { @bottom-left { content: none } @bottom-right { content: none } }`
}

/** The source labels a block cites, as the bracketed numbers the sources page uses. */
export function citeNumbers(book: Book, cite: string[] | undefined): string {
  if (!cite?.length) return ''
  const index = new Map(book.sources.map((s, i) => [s.id, i + 1]))
  const out: string[] = []
  for (const c of cite) {
    const [id, page] = c.split('@')
    const n = index.get(id ?? '')
    if (n) out.push(page ? `${n}:${page}` : String(n))
  }
  return out.length ? '[' + out.join('; ') + ']' : ''
}

/** Blocks the reader may not see never reach the page: a restricted story becomes its mark. */
export function sealed(book: Book): Book {
  let withheld = book.withheld
  const chapters = book.chapters.map((ch) => ({
    ...ch,
    blocks: ch.blocks.map((b): Block => {
      if (b.kind !== 'story' || b.access === 'publik') return b
      withheld++
      return { kind: 'withheld', title: b.title, mark: b.mark ?? TK_NOTICE }
    }),
  }))
  return { ...book, chapters, withheld }
}

type KamusEntry = { id: string; lemma: string; gloss: string; pos: string; source: string; licence: string; page: number | null; variants: { form: string }[]; examples: { text: string }[]; sensitive?: boolean }

const isNcLicence = (licence: string | null | undefined) => /\bby-nc\b|\bby-nc-(sa|nd)\b|noncommercial|non-commercial|\bnc\b/i.test(String(licence ?? ''))

/** Matches server forSale/forPaidOutput rules: keeps openly licenced seed entries and community-owned entries. */
export function isPaidSafeKamusEntry(e: Pick<KamusEntry, 'source' | 'licence'>): boolean {
  const licence = (e.licence ?? '').trim()
  if (licence) return !isNcLicence(licence)
  return !e.source.startsWith('seed:')
}

/** A Kamus list as a word book, for the sheet a member prints from the Kamus tab. Words marked "Jangan disebarkan"
 * stay out and are counted, so the book says that something was held back. */
export function kamusBook(entries: KamusEntry[], o: { communityId: string; title: string; language: string; origin: string; printed: string; byMembers: string; sourceName: (key: string) => string; notes: string[]; bebasNc?: boolean; edition?: string }): Book {
  const openWords = entries.filter((e) => !e.sensitive)
  const words = (o.bebasNc ? openWords.filter(isPaidSafeKamusEntry) : openWords).sort((a, b) => a.lemma.localeCompare(b.lemma, 'id'))
  const letters = new Map<string, KamusEntry[]>()
  for (const e of words) { const k = e.lemma.slice(0, 1).toUpperCase(); letters.set(k, [...(letters.get(k) ?? []), e]) }
  const key = (e: KamusEntry) => (e.source === 'room' || e.source === 'concept' ? 'anggota' : e.source.replace(/^seed:/, ''))
  const sources = new Map<string, BookSource>()
  for (const e of words) if (!sources.has(key(e))) sources.set(key(e), { id: key(e), text: key(e) === 'anggota' ? o.byMembers : o.sourceName(key(e)), ...(e.licence ? { licence: e.licence } : {}) })
  const licences = [...new Set(words.map((e) => e.licence).filter(Boolean))]
  const edition = (o.edition ?? '').trim()
  return {
    kind: 'kamus', id: o.communityId, title: o.language, subtitle: edition ? o.title + ' · ' + edition : o.title,
    url: o.origin + '/communities/' + encodeURIComponent(o.communityId) + '?tab=kamus', printed: o.printed,
    chapters: [...letters].map(([letter, list]) => ({
      id: 'huruf-' + letter.toLowerCase(), title: letter,
      blocks: list.map((e): Block => ({ kind: 'entry', head: e.lemma, ...(e.variants.length ? { note: e.variants.map((v) => v.form).join(', ') } : {}), body: (e.pos ? e.pos + '. ' : '') + e.gloss, ...(e.examples[0] ? { extra: e.examples[0].text } : {}), cite: [key(e) + (e.page ? '@' + e.page : '')] })),
    })),
    sources: [...sources.values()], licences, nonCommercial: licences.some(isNcLicence),
    contributors: [], notes: o.notes, withheld: entries.length - openWords.length,
  }
}
