// Client types and pure helpers for Silsilah (/silsilah). Labels come from Paraglide messages so no interface copy
// lives in TypeScript strings. Places are points only; routes carry no closeness scores.

export type ThingKind = 'suku' | 'kelompok' | 'marga' | 'leluhur' | 'tempat' | 'bahasa'
export type Basis = 'cerita' | 'tulisan' | 'ingatan-keluarga' | 'pernyataan-lembaga'
export type ClaimState = 'belum-diperiksa' | 'diperiksa' | 'dipersoalkan'

export const BASES: Basis[] = ['cerita', 'tulisan', 'ingatan-keluarga', 'pernyataan-lembaga']

export type SourceRef = {
  id: string
  title: string
  author: string
  year: string
  kind: string
  url?: string
  at: string
  rights?: string
}

export type ThingRef = { slug: string; name: string; kind: ThingKind; wiki?: string }

export type Version = {
  text: string
  sources: SourceRef[]
  bases: Basis[]
  holders: string[]
  state: ClaimState
  claims: string[]
  qualifier?: string
  note?: string
  attested: string[]
}

export type Fact = { field: string; versions: Version[] }

export type Link = {
  relation: string
  direction: 'out' | 'in'
  other: ThingRef
  sources: SourceRef[]
  bases: Basis[]
  holders: string[]
  qualifier?: string
  note?: string
  claims: string[]
  attested: string[]
  term?: string
}

export type Placement = {
  group: ThingRef
  sources: SourceRef[]
  bases: Basis[]
  claims: string[]
  attested: string[]
}

export type Mark = { name: string; url: string }

export type StoryView = {
  id: string
  about: string[]
  title: string
  access: 'publik' | 'terbatas'
  text?: string
  sources: SourceRef[]
  mark?: Mark
  contributed: boolean
}

export type Attestation = {
  id: string
  group: { id: string; title: string }
  subject: string
  claims: string[]
  note: string
  created: number
}

export type Kinship = {
  descent: { value: string; term?: string; cite: { source: string; at: string }[] }
  exogamy: { value: string; cite: { source: string; at: string }[] }
  mothersLine: string
  terms: { term: string; meaning: string; relation?: string; cite: { source: string; at: string }[] }[]
}

export type SilsilahPageData = {
  slug: string
  kind: ThingKind
  name: string
  spellings: { form: string; sources: SourceRef[] }[]
  joined: boolean
  wiki?: string
  suku?: ThingRef
  placeKind?: string
  where?: string
  point?: { lat: number; lon: number; at: string; note?: string; source: SourceRef }
  facts: Fact[]
  placements: Placement[]
  disputed: boolean
  relations: Link[]
  members: { thing: ThingRef; sources: SourceRef[]; claims: string[]; also: ThingRef[] }[]
  groups: {
    slug: string
    name: string
    sources: SourceRef[]
    origin: Version[]
    members: number
    list: (ThingRef & { also: ThingRef[] })[]
  }[]
  stories: StoryView[]
  attestations: Attestation[]
  lookalikes: { slug: string; name: string }[]
  withdrawn: number
  sources: SourceRef[]
  kinship?: Kinship
}

export type SilsilahIndex = {
  suku: { slug: string; name: string; kind: ThingKind; wiki?: string; about: string; marga: number; sources: number; claims: number }[]
  marga: { slug: string; name: string; kind: ThingKind; suku?: string; claims: number; groups: string[] }[]
  kelompok: { slug: string; name: string; kind: ThingKind; suku?: string }[]
  claims: number
}

export type DisambiguationPage = {
  slug: string
  name: string
  note: string
  things: (ThingRef & { placeKind?: string; spellings: { form: string; sources: SourceRef[] }[] })[]
}

export type PathStep = {
  from: ThingRef
  to: ThingRef
  relation: string
  direction: 'out' | 'in'
  sources: SourceRef[]
  bases: Basis[]
  claims: string[]
  qualifier?: string
}

export type PathResponse = {
  from: ThingRef
  to: ThingRef
  basis: Basis | null
  routes: { steps: PathStep[] }[]
}

export const LINEAGE_RELATIONS = new Set(['leluhur-dari', 'istri-dari', 'anak-dari', 'sub-marga', 'pemberi-istri'])
export const PLACE_RELATIONS = new Set([
  'mendirikan-kampung',
  'bergabung-kampung',
  'menempati',
  'asal-dari',
  'singgah-di',
  'berpindah-ke',
  'terletak-di',
  'keturunan-di',
])

export const SYMMETRIC_RELATIONS = new Set(['saudara-cerita', 'satu-darah', 'satu-garis', 'boleh-kawin', 'aliansi'])

export const VALUE_RELATIONS = [
  'arti-nama',
  'nama-lain',
  'garis-keturunan',
  'jumlah-kelompok',
  'jumlah-marga',
  'aturan-kawin',
  'asal-kelompok',
  'istri',
  'catatan',
] as const

export const LINK_RELATIONS = [
  'anggota-kelompok',
  'sub-marga',
  'saudara-cerita',
  'satu-darah',
  'satu-garis',
  'boleh-kawin',
  'pemberi-istri',
  'pecah-dari',
  'bergabung-ke',
  'aliansi',
  'leluhur-dari',
  'istri-dari',
  'anak-dari',
  'mendirikan-kampung',
  'bergabung-kampung',
  'menempati',
  'asal-dari',
  'singgah-di',
  'berpindah-ke',
  'keturunan-di',
  'totem',
  'berbahasa',
] as const

export const isValueRelation = (rel: string) => (VALUE_RELATIONS as readonly string[]).includes(rel)
export const isLineageRelation = (rel: string) => LINEAGE_RELATIONS.has(rel)
export const isPlaceRelation = (rel: string) => PLACE_RELATIONS.has(rel)

export function osmPointUrl(lat: number, lon: number): string {
  const a = Number(lat.toFixed(5))
  const b = Number(lon.toFixed(5))
  return `https://www.openstreetmap.org/?mlat=${a}&mlon=${b}#map=12/${a}/${b}`
}

export function formatSourceChip(s: SourceRef): string {
  const who = s.author || s.title || s.id
  const head = s.year ? `${who} (${s.year})` : who
  return s.at ? `${head} · ${s.at}` : head
}

export function uniqueSources(list: SourceRef[]): SourceRef[] {
  const seen = new Set<string>()
  const out: SourceRef[] = []
  for (const s of list) {
    const key = `${s.id}\u0000${s.at}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(s)
  }
  return out
}

export type MessageLookup = Record<string, () => string>

export function kindLabel(kind: ThingKind, msg: MessageLookup): string {
  const fn = msg['silsilah_kind_' + kind]
  return fn ? fn() : kind
}

export function basisLabel(basis: Basis, msg: MessageLookup): string {
  const map: Record<Basis, string> = {
    cerita: 'silsilah_basis_cerita',
    tulisan: 'silsilah_basis_tulisan',
    'ingatan-keluarga': 'silsilah_basis_ingatan',
    'pernyataan-lembaga': 'silsilah_basis_lembaga',
  }
  const fn = msg[map[basis]]
  return fn ? fn() : basis
}

export function stateLabel(state: ClaimState, msg: MessageLookup): string {
  const map: Record<ClaimState, string> = {
    'belum-diperiksa': 'silsilah_state_unchecked',
    diperiksa: 'silsilah_state_checked',
    dipersoalkan: 'silsilah_state_disputed',
  }
  const fn = msg[map[state]]
  return fn ? fn() : state
}

export function relationLabel(relation: string, direction: 'out' | 'in', msg: MessageLookup): string {
  const slug = relation.replaceAll('-', '_')
  const useIn = direction === 'in' && !SYMMETRIC_RELATIONS.has(relation)
  const key = 'silsilah_rel_' + slug + (useIn ? '_in' : '')
  const fn = msg[key] ?? msg['silsilah_rel_' + slug]
  return fn ? fn() : relation
}
