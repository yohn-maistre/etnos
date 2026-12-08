/** Silsilah: the public clan-history graph (the internal Silsilah plan of 8 December 2026).
 *
 * Things are marga, groups (phratries or moieties), suku, ancestors, places, languages and stories. Every link
 * between two things, and every fact about one, is a claim: subject, relation, object or value, the basis it rests
 * on, the source with the place in it, who holds that version and its Periksa state. A correction adds a claim
 * beside the old one; nothing is overwritten, and a page shows the versions side by side.
 *
 * Two rules shape the vocabulary. No relation says that something is NOT part of something (Orang Asli Papua status
 * rests on marga, and ETNOS must never read as that register), and a place is a point or a named area of mention,
 * never a boundary. */
import { Fault } from '../core/core.ts'

export type ThingKind = 'suku' | 'kelompok' | 'marga' | 'leluhur' | 'tempat' | 'bahasa'
export type Basis = 'cerita' | 'tulisan' | 'ingatan-keluarga' | 'pernyataan-lembaga'
export const BASES: Basis[] = ['cerita', 'tulisan', 'ingatan-keluarga', 'pernyataan-lembaga']
export const BASIS_LABEL: Record<Basis, string> = { cerita: 'cerita', tulisan: 'tulisan', 'ingatan-keluarga': 'ingatan keluarga', 'pernyataan-lembaga': 'pernyataan lembaga' }
export type ClaimState = 'belum-diperiksa' | 'diperiksa' | 'dipersoalkan'
export const STATE_LABEL: Record<ClaimState, string> = { 'belum-diperiksa': 'belum diperiksa', diperiksa: 'sudah diperiksa', dipersoalkan: 'dipersoalkan' }

export type Cite = { source: string; at: string }
export type Spelling = { form: string; sources: string[] }
export type Point = { lat: number; lon: number; source: string; at: string; note?: string }
export type Thing = {
  slug: string
  kind: ThingKind
  name: string
  spellings?: Spelling[]
  /** Spellings joined under one name by whoever compiled the seed; shown as such. */
  joined?: boolean
  /** The Ensiklopedia entry with this thing, if one exists (a wiki-style link, not a claim). */
  wiki?: string
  suku?: string
  language?: string
  gender?: 'perempuan' | 'laki-laki'
  placeKind?: string
  where?: string
  near?: string
  point?: Point
}
export type SeedClaim = { id: string; subject: string; relation: string; object?: string; value?: string; basis: Basis; cite: Cite[]; qualifier?: string; note?: string }
export type Source = { id: string; author: string; title: string; kind: string; year: string; published: string; url?: string; original?: string; rights: string; basis: Basis }
export type SeedStory = { id: string; about: string[]; title: string; access: 'publik'; summary: string; cite: Cite[]; basis: Basis }
export type Disambiguation = { slug: string; name: string; note: string; things: string[] }
export type Term = { term: string; meaning: string; relation?: string; cite: Cite[] }
export type Kinship = { descent: { value: string; term?: string; cite: Cite[] }; exogamy: { value: string; cite: Cite[] }; mothersLine: string; terms: Term[] }
export type Seed = { format: string; version: number; suku: string; about: string; sources: Source[]; kinship: Kinship; things: Thing[]; claims: SeedClaim[]; stories: SeedStory[]; disambiguation: Disambiguation[] }

/** One relation of the core vocabulary. `path` relations are walked by the path view; the others are facts,
 * places of mention or membership in a whole suku, which say nothing about how two marga are related. */
export type Relation = { label: string; inverse: string; symmetric?: boolean; value?: boolean; path?: boolean; restricted?: boolean; term?: string }
export const RELATIONS: Record<string, Relation> = {
  'anggota-kelompok': { label: 'anggota kelompok', inverse: 'beranggotakan', path: true },
  'bagian-suku': { label: 'disebut bagian dari suku', inverse: 'disebut memuat' },
  'sub-marga': { label: 'sub-marga dari', inverse: 'punya sub-marga', path: true },
  'saudara-cerita': { label: 'saudara menurut cerita, tidak saling kawin', inverse: 'saudara menurut cerita, tidak saling kawin', symmetric: true, path: true, term: 'keneka' },
  'satu-darah': { label: 'satu darah dari leluhur, tidak saling kawin', inverse: 'satu darah dari leluhur, tidak saling kawin', symmetric: true, path: true, term: 'wiyetumaa' },
  'satu-garis': { label: 'satu garis keturunan, tidak saling kawin', inverse: 'satu garis keturunan, tidak saling kawin', symmetric: true, path: true },
  'boleh-kawin': { label: 'boleh saling kawin dengan', inverse: 'boleh saling kawin dengan', symmetric: true, path: true },
  'pemberi-istri': { label: 'memberi istri kepada', inverse: 'menerima istri dari', path: true },
  'pecah-dari': { label: 'pecah dari', inverse: 'asal pecahan', path: true },
  'bergabung-ke': { label: 'bergabung ke', inverse: 'menerima marga', path: true },
  'aliansi': { label: 'bersekutu atau bertukar dengan', inverse: 'bersekutu atau bertukar dengan', symmetric: true, path: true },
  'konflik': { label: 'pernah berkonflik dengan', inverse: 'pernah berkonflik dengan', symmetric: true, restricted: true },
  'mendirikan-kampung': { label: 'mendirikan kampung', inverse: 'didirikan oleh', path: true, term: 'yame kopaa' },
  'bergabung-kampung': { label: 'bergabung di kampung', inverse: 'tempat bergabung', path: true, term: 'api kopaa' },
  'menempati': { label: 'tinggal di', inverse: 'tempat tinggal' },
  'asal-dari': { label: 'berasal dari', inverse: 'tempat asal' },
  'singgah-di': { label: 'singgah di', inverse: 'tempat singgah' },
  'berpindah-ke': { label: 'berpindah ke', inverse: 'tempat tujuan' },
  'terletak-di': { label: 'terletak di', inverse: 'memuat tempat' },
  'berbahasa': { label: 'berbahasa', inverse: 'dituturkan oleh' },
  'totem': { label: 'totem dan pantangan', inverse: 'totem dari', term: 'wijee' },
  'leluhur-dari': { label: 'leluhur dari', inverse: 'leluhur', path: true },
  'istri-dari': { label: 'istri dari', inverse: 'istri', path: true },
  'anak-dari': { label: 'anak dari', inverse: 'anak', path: true },
  'keturunan-di': { label: 'keturunannya tinggal di', inverse: 'tempat tinggal keturunan', path: true },
  // Facts with a written value.
  'arti-nama': { label: 'arti nama', inverse: '', value: true },
  'nama-lain': { label: 'nama lain', inverse: '', value: true },
  'garis-keturunan': { label: 'garis keturunan', inverse: '', value: true },
  'jumlah-kelompok': { label: 'jumlah kelompok', inverse: '', value: true },
  'jumlah-marga': { label: 'jumlah marga', inverse: '', value: true },
  'aturan-kawin': { label: 'aturan kawin', inverse: '', value: true },
  'asal-kelompok': { label: 'asal kelompok', inverse: '', value: true },
  'istri': { label: 'istri', inverse: '', value: true },
  'catatan': { label: 'catatan', inverse: '', value: true },
}

/** Wording that would read as a verdict on whether a marga is Papuan, valid or part of a suku. Returns the matched
 * phrase, or null. A source that disagrees is recorded as another placement, never as a denial. */
const VERDICT = [
  /\bbukan\s+(orang\s+)?(asli\s+)?(papua|oap)\b/i,
  /\bbukan\s+(bagian|anggota|marga|suku|keturunan)\b/i,
  /\btidak\s+termasuk\b/i,
  /\btidak\s+(sah|asli|diakui)\b/i,
  /\b(palsu|gadungan)\b/i,
  /\bbukan\s+marga\s+asli\b/i,
  /\bnot\s+(papuan|part\s+of|a\s+real|valid)\b/i,
]
export function verdictWording(text: string): string | null {
  for (const re of VERDICT) { const m = re.exec(text); if (m) return m[0] }
  return null
}

const clean = (v: unknown, max: number, label: string, required = true): string => {
  if (v === undefined || v === null || v === '') { if (required) throw new Fault(400, label + ' required'); return '' }
  if (typeof v !== 'string') throw new Fault(400, label + ' must be text')
  const t = v.replace(/\s+/g, ' ').trim()
  if (required && !t) throw new Fault(400, label + ' required')
  if (t.length > max) throw new Fault(400, label + ' too long')
  const verdict = verdictWording(t)
  if (verdict) throw new Fault(400, 'Write who says what, without a verdict ("' + verdict + '"). Add another version instead.')
  return t
}
export { clean as cleanText }

export type SourceInput = { title: string; at: string; url?: string }
export function sourceInput(v: unknown): SourceInput {
  if (!v || typeof v !== 'object') throw new Fault(400, 'A source is required: a book with its page, a recording or a statement')
  const s = v as Record<string, unknown>
  const url = clean(s.url, 300, 'Source link', false)
  if (url && !/^https:\/\//.test(url)) throw new Fault(400, 'Source link must start with https://')
  return { title: clean(s.title, 200, 'Source'), at: clean(s.at, 80, 'Page or place in the source'), ...(url ? { url } : {}) }
}
