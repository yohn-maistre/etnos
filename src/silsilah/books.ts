/** Marga and suku books for Cetak, built from the graph as a visitor reads it. Every line keeps its sources; versions
 * stand side by side; a restricted story reaches the book only as its mark (Cetak's `seal`). */
import { Fault } from '../core/core.ts'
import { seal, type Block, type Book, type BookSource, type Chapter, type Version as BookVersion } from '../cetak/cetak.ts'
import { BASIS_LABEL, RELATIONS, STATE_LABEL } from './model.ts'
import type { Graph, Link, Page, SourceRef, Version } from './graph.ts'

export const OAP_NOTE = 'ETNOS mencatat siapa mengatakan apa. Buku ini tidak menentukan status Orang Asli Papua dan tidak menentukan keabsahan sebuah marga.'
const SEED_NOTE = 'Data awal disusun dari sumber tertulis dengan rujukan bagiannya. Isi sumber tidak disalin. Semua klaim belum diperiksa.'

const cite = (sources: SourceRef[]) => sources.map((s) => s.id + (s.at ? '@' + s.at : ''))
const bookVersion = (v: { sources: SourceRef[]; bases: string[]; holders: string[]; state?: string; note?: string }, text: string): BookVersion => ({
  text, basis: v.bases.map((b) => BASIS_LABEL[b as keyof typeof BASIS_LABEL] ?? b).join(', '), holder: v.holders.join(', '), state: STATE_LABEL[(v.state ?? 'belum-diperiksa') as keyof typeof STATE_LABEL] ?? '', cite: cite(v.sources), ...(v.note ? { note: v.note } : {}),
})
const factVersion = (v: Version) => bookVersion(v, v.text + (v.qualifier ? ' (' + v.qualifier + ')' : '') + (v.attested.length ? ' Ditandatangani ' + v.attested.join(', ') + '.' : ''))

/** A link as a sentence with its subject first: "Nakapa memberi istri kepada Nawipa Amoyepaa (Istri kedua Tounawude)". */
const PAIR: Record<string, string> = {
  'saudara-cerita': 'bersaudara menurut cerita dan tidak saling kawin', 'satu-darah': 'satu darah dari leluhur dan tidak saling kawin',
  'satu-garis': 'satu garis keturunan dan tidak saling kawin', 'boleh-kawin': 'boleh saling kawin', aliansi: 'bersekutu atau saling bertukar', konflik: 'pernah berkonflik',
}
export function sentence(self: string, l: Link): string {
  const r = RELATIONS[l.relation]!
  const [a, b] = l.direction === 'out' ? [self, l.other.name] : [l.other.name, self]
  const core = PAIR[l.relation] ? `${a} dan ${b} ${PAIR[l.relation]}` : l.relation === 'keturunan-di' ? `Keturunan ${a} tinggal di ${b}` : `${a} ${r.label} ${b}`
  return core + (l.term ? ` (${l.term})` : '') + (l.qualifier ? `. ${l.qualifier}` : '') + '.'
}
const linkVersion = (self: string, l: Link) => bookVersion({ ...l, state: 'belum-diperiksa' }, sentence(self, l) + (l.attested.length ? ' Ditandatangani ' + l.attested.join(', ') + '.' : ''))

function sourcesOf(pages: Page[], g: Graph): BookSource[] {
  const out = new Map<string, BookSource>()
  const add = (r: SourceRef) => {
    if (out.has(r.id)) return
    const s = g.sources.get(r.id)
    out.set(r.id, s
      ? { id: s.id, text: `${s.author} (${s.year}). ${s.title}. ${s.published}. ${s.rights}`, ...(s.url ? { url: s.url } : {}) }
      : { id: r.id, text: `${r.title}. Ditambahkan oleh ${r.author}, ${r.year}.`, ...(r.url ? { url: r.url } : {}) })
  }
  for (const p of pages) {
    for (const f of p.facts) for (const v of f.versions) v.sources.forEach(add)
    for (const l of [...p.relations]) l.sources.forEach(add)
    for (const x of p.placements) x.sources.forEach(add)
    for (const m of p.members) m.sources.forEach(add)
    for (const s of p.stories) s.sources.forEach(add)
    if (p.point) add(p.point.source)
    for (const sp of p.spellings) sp.sources.forEach(add)
    for (const gr of p.groups) { gr.sources.forEach(add); gr.origin.forEach((v) => v.sources.forEach(add)) }
  }
  // Seed sources first, in the order the seed lists them, then contributions.
  const order = [...g.sources.keys()]
  return [...out.values()].sort((a, b) => (order.indexOf(a.id) + 1 || 1e6) - (order.indexOf(b.id) + 1 || 1e6) || a.id.localeCompare(b.id))
}

const storyBlocks = (p: Page): Block[] => p.stories.map((s) => ({ kind: 'story', title: s.title || 'Cerita terbatas', access: s.access, ...(s.access === 'publik' && s.text ? { text: s.text } : {}), ...(s.mark ? { mark: s.mark } : {}), cite: cite(s.sources) }))
const spellingRow = (p: Page) => ({ label: 'Ejaan di sumber', value: p.spellings.map((s) => s.form + (s.sources.length ? ' (' + s.sources.map((x) => x.author).join(', ') + ')' : '')).join('; ') })

const KIN = new Set(['leluhur-dari', 'istri-dari', 'anak-dari', 'sub-marga', 'pemberi-istri'])
const PLACE = new Set(['mendirikan-kampung', 'bergabung-kampung', 'menempati', 'asal-dari', 'singgah-di', 'berpindah-ke', 'terletak-di', 'keturunan-di'])

/** The pages of the ancestors and sub-marga of a marga, so its book carries their lines too. */
function lineage(g: Graph, page: Page): Page[] {
  const seen = new Set([page.slug]), out: Page[] = []
  const visit = (p: Page, depth: number) => {
    for (const l of p.relations) {
      const ancestor = (l.relation === 'leluhur-dari' && l.direction === 'in') || (l.relation === 'sub-marga' && l.direction === 'in') || (l.relation === 'istri-dari' && l.direction === 'in') || (l.relation === 'anak-dari' && l.direction === 'in')
      if (!ancestor || seen.has(l.other.slug) || depth > 3) continue
      seen.add(l.other.slug)
      const q = g.page(l.other.slug)
      if (q) { out.push(q); visit(q, depth + 1) }
    }
  }
  visit(page, 0)
  return out
}

export function margaBook(g: Graph, slug: string, base: string, printed: string): Book {
  const page = g.page(slug)
  if (!page || page.kind !== 'marga') throw new Fault(404, 'Not found')
  const lines = lineage(g, page)
  const chapters: Chapter[] = []
  chapters.push({
    id: 'nama', title: 'Nama dan kelompok',
    blocks: [
      { kind: 'facts', rows: [spellingRow(page), ...(page.suku ? [{ label: 'Suku', value: page.suku.name }] : [])] },
      ...page.facts.map((f): Block => ({ kind: 'versions', title: RELATIONS[f.field]!.label.replace(/^./, (c) => c.toUpperCase()), rows: f.versions.map(factVersion) })),
      ...(page.placements.length ? [{ kind: 'versions', title: page.disputed ? 'Kelompok menurut sumber. Sumber tidak sepakat.' : 'Kelompok menurut sumber', rows: page.placements.map((p) => bookVersion({ ...p, holders: [...new Set(p.sources.map((s) => s.author))] }, `Anggota kelompok ${p.group.name}.` + (p.attested.length ? ' Ditandatangani ' + p.attested.join(', ') + '.' : ''))) } as Block] : []),
      ...(page.joined ? [{ kind: 'paragraph', text: 'Ejaan yang berbeda digabung di sini oleh penyusun data awal. Penggabungan ini juga perlu diperiksa.' } as Block] : []),
    ],
  })
  const kin = [page, ...lines].flatMap((p) => p.relations.filter((l) => KIN.has(l.relation)).map((l) => ({ p, l })))
  const kinFacts = lines.flatMap((p) => p.facts.map((f) => ({ p, f })))
  if (kin.length || kinFacts.length) chapters.push({
    id: 'garis', title: 'Leluhur dan garis keturunan', lede: 'Perempuan dan garis ibu dicatat bersama leluhurnya.',
    blocks: [
      ...kinFacts.map(({ p, f }): Block => ({ kind: 'versions', title: `${p.name}, ${RELATIONS[f.field]!.label}`, rows: f.versions.map(factVersion) })),
      { kind: 'versions', title: 'Hubungan keluarga yang tercatat', rows: uniqueBy(kin, ({ l }) => l.claims.join()).map(({ p, l }) => linkVersion(p.name, l)) },
    ],
  })
  const ties = page.relations.filter((l) => !KIN.has(l.relation) && !PLACE.has(l.relation) && l.other.kind === 'marga')
  if (ties.length) chapters.push({ id: 'hubungan', title: 'Hubungan dengan marga lain', blocks: [{ kind: 'versions', title: 'Menurut sumber', rows: ties.map((l) => linkVersion(page.name, l)) }] })
  const places = [page, ...lines].flatMap((p) => p.relations.filter((l) => PLACE.has(l.relation)).map((l) => ({ p, l })))
  const points = places.map(({ l }) => g.page(l.other.slug)).filter((q): q is Page => !!q?.point)
  if (places.length) chapters.push({
    id: 'tempat', title: 'Tempat', lede: 'Tempat dicatat sebagai titik atau nama yang disebut sumber. Buku ini tidak memuat batas wilayah.',
    blocks: [
      ...(points.length ? [{ kind: 'facts', rows: uniqueBy(points, (q) => q.slug).map((q) => ({ label: q.name, value: `Titik ${q.point!.note ?? q.point!.lat + ', ' + q.point!.lon}`, cite: cite([q.point!.source]) })) } as Block] : []),
      { kind: 'versions', title: 'Tempat yang disebut', rows: uniqueBy(places, ({ l }) => l.claims.join()).map(({ p, l }) => linkVersion(p.name, l))  } as Block,
    ].filter((b) => b.kind !== 'versions' || (b as { rows: unknown[] }).rows.length),
  })
  const stories = [page, ...lines].flatMap(storyBlocks)
  if (stories.length) chapters.push({ id: 'cerita', title: 'Cerita', blocks: uniqueBy(stories, (b) => JSON.stringify(b)) })
  chapters.push({
    id: 'lembaga', title: 'Versi lembaga adat',
    blocks: page.attestations.length
      ? page.attestations.map((a): Block => ({ kind: 'entry', head: a.group.title, body: a.note || 'Menandatangani versi yang dipegangnya.', extra: `${a.claims.length} klaim ditandatangani pada ${new Date(a.created).toISOString().slice(0, 10)}.` }))
      : [{ kind: 'paragraph', text: 'Belum ada lembaga adat yang menandatangani versinya untuk marga ini. Lebih dari satu lembaga dapat menandatangani versinya masing-masing, dan semua versi tetap tampil berdampingan.' }],
  })
  return seal({
    kind: 'marga', id: slug, title: 'Marga ' + page.name, subtitle: page.suku ? 'Suku ' + page.suku.name : 'Silsilah marga', url: base + '/silsilah/' + slug, printed,
    chapters, sources: sourcesOf([page, ...lines, ...points], g), licences: [], nonCommercial: false, contributors: [],
    notes: [OAP_NOTE, SEED_NOTE, ...(page.withdrawn ? [`${page.withdrawn} versi sudah ditarik oleh yang menambahkannya.`] : [])], withheld: 0,
  })
}

export function sukuBook(g: Graph, slug: string, base: string, printed: string): Book {
  const page = g.page(slug)
  if (!page || page.kind !== 'suku') throw new Fault(404, 'Not found')
  const seed = g.seeds.find((s) => s.suku === slug)
  const chapters: Chapter[] = []
  chapters.push({
    id: 'suku', title: 'Suku ' + page.name, lede: seed?.about,
    blocks: [
      ...page.facts.map((f): Block => ({ kind: 'versions', title: RELATIONS[f.field]!.label.replace(/^./, (c) => c.toUpperCase()), rows: f.versions.map(factVersion) })),
      { kind: 'versions', title: 'Asal, perpindahan dan tempat yang disebut', rows: page.relations.filter((l) => PLACE.has(l.relation) || l.relation === 'berbahasa').map((l) => linkVersion(page.name, l)) },
    ],
  })
  const groupPages = page.groups.map((gr) => g.page(gr.slug)!).filter(Boolean)
  for (const gp of groupPages) {
    const gr = page.groups.find((x) => x.slug === gp.slug)!
    chapters.push({
      id: 'kelompok-' + gp.slug, title: 'Kelompok ' + gp.name,
      blocks: [
        { kind: 'facts', rows: [spellingRow(gp), { label: 'Disebut oleh', value: [...new Set(gr.sources.map((s) => s.author))].join(', '), cite: cite(gr.sources) }] },
        ...(gr.origin.length ? [{ kind: 'versions', title: 'Asal kelompok', rows: gr.origin.map(factVersion) } as Block] : []),
        { kind: 'heading', text: 'Marga yang disebut di kelompok ini' },
        ...gp.members.filter((m) => m.thing.kind === 'marga').sort((a, b) => a.thing.name.localeCompare(b.thing.name, 'id')).map((m): Block => {
          const other = g.page(m.thing.slug)!.placements.filter((p) => p.group.slug !== gp.slug)
          return { kind: 'entry', head: m.thing.name, body: 'Menurut ' + [...new Set(m.sources.map((s) => s.author))].join(' dan ') + '.', ...(other.length ? { extra: 'Sumber lain menyebut kelompok ' + other.map((o) => o.group.name + ' (' + [...new Set(o.sources.map((s) => s.author))].join(', ') + ')').join(', ') + '.' } : {}), cite: cite(m.sources) }
        }),
        ...gp.relations.filter((l) => l.relation === 'boleh-kawin').length ? [{ kind: 'versions', title: 'Aturan kawin antarkelompok', rows: gp.relations.filter((l) => l.relation === 'boleh-kawin').map((l) => linkVersion(gp.name, l)) } as Block] : [],
      ],
    })
  }
  const marga = g.list('marga').filter((m) => m.suku === slug).map((m) => g.page(m.slug)!)
  const ties = uniqueBy(marga.flatMap((p) => p.relations.filter((l) => !KIN.has(l.relation) && !PLACE.has(l.relation) && l.other.kind === 'marga' && l.direction === 'out').map((l) => ({ p, l }))), ({ l }) => l.claims.join())
  chapters.push({ id: 'hubungan', title: 'Hubungan antarmarga', blocks: [{ kind: 'versions', title: 'Menurut sumber', rows: ties.map(({ p, l }) => linkVersion(p.name, l)) }] })
  const ancestors = g.list('leluhur').map((a) => g.page(a.slug)!).filter((a) => a.relations.some((l) => l.relation === 'leluhur-dari' && marga.some((m) => m.slug === l.other.slug)))
  const kin = uniqueBy(g.list('leluhur').map((a) => g.page(a.slug)!).flatMap((p) => p.relations.filter((l) => KIN.has(l.relation)).map((l) => ({ p, l }))), ({ l }) => l.claims.join())
  if (ancestors.length) chapters.push({
    id: 'leluhur', title: 'Leluhur yang tercatat', lede: 'Perempuan dan garis ibu dicatat bersama leluhurnya.',
    blocks: [
      ...ancestors.flatMap((a) => a.facts.map((f): Block => ({ kind: 'versions', title: `${a.name}, ${RELATIONS[f.field]!.label}`, rows: f.versions.map(factVersion) }))),
      { kind: 'versions', title: 'Hubungan keluarga', rows: kin.map(({ p, l }) => linkVersion(p.name, l)) },
    ],
  })
  if (seed?.kinship) chapters.push({ id: 'istilah', title: 'Istilah kekerabatan', blocks: [{ kind: 'facts', rows: seed.kinship.terms.map((t) => ({ label: t.term, value: t.meaning, cite: t.cite.map((c) => c.source + '@' + c.at) })) }] })
  if (seed?.disambiguation.length) chapters.push({
    id: 'nama-mirip', title: 'Nama yang mirip',
    blocks: seed.disambiguation.map((d): Block => ({ kind: 'entry', head: d.name, body: d.note, extra: d.things.map((s) => g.things.get(s)?.name ?? s).join(', ') + '.' })),
  })
  const stories = [page, ...marga, ...g.list('leluhur').map((a) => g.page(a.slug)!)].flatMap(storyBlocks)
  if (stories.length) chapters.push({ id: 'cerita', title: 'Cerita', blocks: uniqueBy(stories, (b) => JSON.stringify(b)) })
  const allPages = [page, ...groupPages, ...marga, ...ancestors]
  return seal({
    kind: 'suku', id: slug, title: 'Suku ' + page.name, subtitle: 'Marga, kelompok dan cerita asal menurut ' + (seed?.sources.length ?? 0) + ' sumber tertulis', url: base + '/silsilah/' + slug, printed,
    chapters, sources: sourcesOf(allPages, g), licences: [], nonCommercial: false, contributors: [],
    notes: [OAP_NOTE, SEED_NOTE], withheld: 0,
  })
}

function uniqueBy<T>(xs: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>()
  return xs.filter((x) => { const k = key(x); if (seen.has(k)) return false; seen.add(k); return true })
}
