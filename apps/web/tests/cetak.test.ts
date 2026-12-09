import assert from 'node:assert/strict'
import test from 'node:test'
import { citeNumbers, cssString, kamusBook, pageRules, sealed, shortUrl, type Book } from '../src/features/cetak/book.ts'

// Test data only (data uji).
const book = (over: Partial<Book> = {}): Book => ({ kind: 'cerita', id: 'x', title: 'Uji', subtitle: 'Uji', url: 'https://etnos.space/x', printed: '2026-12-08', chapters: [], sources: [], licences: [], nonCommercial: false, contributors: [], notes: [], withheld: 0, ...over })

test('the page footer is a safe CSS string, and the cover carries no footer', () => {
  assert.equal(cssString('Kata "uji" \\ baris\nbaru'), '"Kata \\"uji\\" \\\\ baris baru"')
  const css = pageRules('A5', 'etnos · etnos.space/x · dicetak 8 Desember 2026', 'hlm.')
  assert.match(css, /size: A5 portrait/)
  assert.match(css, /@bottom-left \{ content: "etnos · etnos.space\/x · dicetak 8 Desember 2026"/)
  assert.match(css, /counter\(page\)/)
  assert.match(css, /@page :first \{ @bottom-left \{ content: none \}/)
  assert.equal(shortUrl('https://etnos.space/silsilah/marga/nawipa/'), 'etnos.space/silsilah/marga/nawipa')
})

test('citations print as the numbers of the sources page, with pages', () => {
  const b = book({ sources: [{ id: 'nawipa', text: 'A' }, { id: 'goo2023', text: 'B' }] })
  assert.equal(citeNumbers(b, ['goo2023@60-70', 'nawipa', 'unknown']), '[2:60-70; 1]')
  assert.equal(citeNumbers(b, []), '')
})

test('a restricted story in a book reaches the page only as its mark', () => {
  const b = sealed(book({ chapters: [{ id: 'c', title: 'C', blocks: [{ kind: 'story', title: 'Dijaga', access: 'terbatas', text: 'RAHASIA-UJI' }] }] }))
  assert.doesNotMatch(JSON.stringify(b), /RAHASIA-UJI/)
  assert.equal(b.withheld, 1)
})

test('the Kamus sheet leaves out words marked "Jangan disebarkan" and counts them', () => {
  const entry = (lemma: string, sensitive = false, source = 'room', licence = '') => ({ id: lemma, lemma, gloss: 'arti uji', pos: '', source, licence, page: null, variants: [], examples: [], sensitive })
  const b = kamusBook([entry('bage'), entry('ahii'), entry('rahasiauji', true)], { communityId: 'k', title: 'Ruang uji', language: 'Kamus Uji', origin: 'https://etnos.space', printed: '2026-12-08', byMembers: 'Anggota', sourceName: (k) => k, notes: [] })
  assert.deepEqual(b.chapters.map((c) => c.title), ['A', 'B'])
  assert.doesNotMatch(JSON.stringify(b), /rahasiauji/)
  assert.equal(b.withheld, 1)

  const paid = kamusBook(
    [
      entry('ugee', false, 'seed:steltenpool1969', 'CC BY-NC 3.0'),
      entry('uwo', false, 'seed:tng', 'CC BY 4.0'),
      entry('tugi', false, 'room', ''),
      entry('rahasiauji', true, 'room', ''),
    ],
    { communityId: 'k', title: 'Ruang uji', language: 'Kamus Uji', edition: 'Edisi Sekolah', bebasNc: true, origin: 'https://etnos.space', printed: '2026-12-08', byMembers: 'Anggota', sourceName: (k) => k, notes: [] },
  )
  const heads = paid.chapters.flatMap((c) => c.blocks).map((bk) => (bk.kind === 'entry' ? bk.head : ''))
  assert.deepEqual(heads, ['tugi', 'uwo'])
  assert.equal(paid.nonCommercial, false)
  assert.equal(paid.withheld, 1)
  assert.equal(paid.subtitle, 'Ruang uji · Edisi Sekolah')
})
