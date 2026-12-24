/**
 * Progressive-disclosure SKILL.md registry (agentskills.io style), kept 100%
 * worker-safe with zero runtime filesystem reads.
 */

export type SkillFrontmatter = {
  name: string
  description: string
  register: 'contextual' | 'santai' | 'tenang'
  visibility: 'public-only'
  maxTurns: number
}

export type SkillPlaybook = SkillFrontmatter & {
  body: string
  raw: string
}

export type SkillSummary = {
  name: string
  description: string
  register: SkillFrontmatter['register']
  visibility: SkillFrontmatter['visibility']
  maxTurns: number
}

/** Minimal YAML frontmatter parser for SKILL.md markdown strings. */
export function parseSkillMarkdown(raw: string): SkillPlaybook {
  const normalized = raw.replace(/\r\n/g, '\n').trim()
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(normalized)
  if (!match) {
    throw new Error('SKILL.md frontmatter block is required')
  }
  const meta: Record<string, string> = {}
  for (const line of match[1].split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const sep = trimmed.indexOf(':')
    if (sep <= 0) continue
    const k = trimmed.slice(0, sep).trim()
    const v = trimmed.slice(sep + 1).trim().replace(/^["']|["']$/g, '')
    meta[k] = v
  }
  const name = meta.name ?? ''
  const description = meta.description ?? ''
  if (!name || !description) {
    throw new Error('SKILL.md requires name and description')
  }
  const register =
    meta.register === 'santai' || meta.register === 'tenang' ? meta.register : 'contextual'
  const parsedTurns = Number(meta.maxTurns ?? meta.max_turns ?? 3)
  const maxTurns = Number.isInteger(parsedTurns) && parsedTurns >= 1 && parsedTurns <= 10 ? parsedTurns : 3
  return {
    name,
    description,
    register,
    visibility: 'public-only',
    maxTurns,
    body: match[2].trim(),
    raw: normalized,
  }
}

const RAW_SKILLS: readonly string[] = [
  `---
name: kabar-harian
description: Ringkas satu liputan publik lintas sumber dengan tag tempat dan nada sesuai ruang.
register: contextual
visibility: public-only
maxTurns: 2
---
1. Pilih satu klaster liputan terbaru dengan jumlah sumber terbanyak; utamakan berita ringan dibanding berita berat.
2. Terapkan batas media negara agar liputan independen Papua tetap tampil proporsional.
3. Tulis maksimal 3 kalimat pendek tanpa URL, tagar, atau tanda pisah panjang.
4. Untuk isu sensitif atau politik, pakai gaya tenang dan jangan bertanya.`,

  `---
name: riset-ensiklopedia
description: Susun draf awal entri Ensiklopedia dari Wikipedia, OpenAlex, Wikidata, GBIF, atau Glottolog.
register: tenang
visibility: public-only
maxTurns: 3
---
1. Kumpulkan kalimat sumber verbatim dari sumber terbuka terverifikasi (Wikipedia id/en, OpenAlex, Wikidata, Glottolog, atau GBIF).
2. Verifikasi setiap kalimat terhadap kutipan sumber lewat checkPage sebelum menyimpan.
3. Simpan pengenal eksternal terverifikasi ke km_external_ids dan tandai halaman sebagai belum ditinjau manusia.
4. Usulkan maksimal 2 kartu Periksa dari fakta sumber yang bisa diverifikasi penutur lokal.`,

  `---
name: usulan-periksa
description: Ubah jawaban manusia pada pertanyaan harian dan konsep inti kamus menjadi kartu Periksa.
register: contextual
visibility: public-only
maxTurns: 1
---
1. Prioritaskan jawaban manusia di bawah pertanyaan harian Aksara dengan kredit penulis yang jelas.
2. Jangan membuat kartu ganda atau menarik data dari komunitas privat.
3. Hentikan pengisian bila antrean terbuka sudah mencapai 15 kartu.`,

  `---
name: pertanyaan-harian
description: Ajukan satu pertanyaan spesifik yang mudah dijawab orang lokal dari pengalaman sehari-hari.
register: contextual
visibility: public-only
maxTurns: 2
---
1. Pilih entri Ensiklopedia yang masih tipis atau liputan publik yang belum dibahas.
2. Pakai gaya santai Papua yang hangat (sa, ko, kam, tong, pu, su, tra, trada, kah, dorang) pada ruang komunitas biasa.
3. Gunakan gaya tenang pada ruang musyawarah, lembaga publik, bencana, atau berita berat.`,

  `---
name: konsolidasi-malam
description: Jalankan mimpi malam bertahap (staging -> Sentinel -> tukar atomik) untuk Jejak Hari dan Catatan Aksara.
register: tenang
visibility: public-only
maxTurns: 2
---
1. Baca hanya peristiwa publik, kiriman aktif, klaim Periksa non-withdrawn, dan kamus non-sensitif.
2. Simpan semua versi berbeda secara berdampingan beserta atribusi; jangan memilih satu pemenang.
3. Tulis draf ke community_chronicles_staging lalu jalankan pemeriksaan Sentinel sebelum tukar atomik ke tabel utama.`,

  `---
name: thread-reply
description: Balas sebutan langsung @aksara menggunakan sumber terverifikasi, wiki yang ditinjau, atau diam dengan PASS.
register: contextual
visibility: public-only
maxTurns: 3
---
1. Periksa apakah pertanyaan menyebut @aksara secara langsung; jika tidak dan ruang sedang ramai, panggil pass_turn.
2. Utamakan sumber yang dilampirkan, lalu halaman wiki yang sudah ditinjau manusia, lalu topologi ontologi publik.
3. Delegasikan sub-pencarian terbatas (depth <= 2) dan kembalikan ringkasan pendek berdasar bukti.
4. Jika tidak ada sumber yang memadai, kembalikan ABSTAIN dengan jujur.`,
]

const CATALOG: readonly SkillPlaybook[] = RAW_SKILLS.map((raw) => parseSkillMarkdown(raw))
const BY_NAME = new Map<string, SkillPlaybook>(CATALOG.map((s) => [s.name, s]))

export function listSkillSummaries(): SkillSummary[] {
  return CATALOG.map(({ name, description, register, visibility, maxTurns }) => ({
    name,
    description,
    register,
    visibility,
    maxTurns,
  }))
}

export function loadSkillPlaybook(name: string): SkillPlaybook | null {
  return BY_NAME.get(name) ?? null
}
