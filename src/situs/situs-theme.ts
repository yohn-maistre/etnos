/**
 * The fixed choices a Situs can make: three families plus Bahasa, seven templates, a contrast-checked palette,
 * and subset OFL-1.1 display faces served directly by ETNOS. A lembaga picks from these lists; it never writes
 * a colour, a font name or any CSS of its own. `schemas/situs.schema.json` lists the same ids, verified by test.
 */
export const TEMPLATE_FAMILIES = [
  { id: 'komunitas', label: 'Komunitas', note: 'Foto, acara, dan kegiatan harian di garis depan.' },
  { id: 'adat', label: 'Lembaga adat', note: 'Wilayah acuan dan kabupaten menjadi pembuka halaman.' },
  { id: 'institusi', label: 'Institusi', note: 'Identitas singkat, publikasi, dan kontak resmi yang jelas.' },
  { id: 'bahasa', label: 'Bahasa', note: 'Kata hari ini dari Kamus publik komunitas.' },
] as const
export type TemplateFamily = (typeof TEMPLATE_FAMILIES)[number]['id']

export type DisplayFontKey = 'schibsted' | 'bigshoulders' | 'newsreader' | 'cormorant' | 'literata'

export const TEMPLATES = [
  { id: 'sampul', family: 'komunitas', displayFont: 'schibsted', label: 'Sampul', note: 'Nama lembaga dengan potongan foto sampul di tengahnya.' },
  { id: 'poster', family: 'komunitas', displayFont: 'bigshoulders', label: 'Poster', note: 'Tipografi penuh satu bidang warna, cocok tanpa foto sampul.' },
  { id: 'tanah', family: 'adat', displayFont: 'newsreader', label: 'Tanah', note: 'Peta wilayah acuan dan kabupaten menyatu di bidang warna.' },
  { id: 'pesisir', family: 'adat', displayFont: 'schibsted', label: 'Pesisir', note: 'Garis kontur kabupaten berlapis seperti peta kedalaman.' },
  { id: 'kampus', family: 'institusi', displayFont: 'schibsted', label: 'Kampus dan kantor', note: 'Nama pendek berukuran besar diikuti bab berwarna.' },
  { id: 'gereja', family: 'institusi', displayFont: 'cormorant', label: 'Gereja', note: 'Jendela lengkung terpusat dengan huruf serif tenang.' },
  { id: 'bahasa', family: 'bahasa', displayFont: 'literata', label: 'Bahasa', note: 'Spesimen kata harian dan deret huruf dari Kamus terperiksa.' },
] as const
export type ActiveTemplateId = (typeof TEMPLATES)[number]['id']

export const LEGACY_TEMPLATE_IDS = ['editorial', 'lembaga'] as const
export type LegacyTemplateId = (typeof LEGACY_TEMPLATE_IDS)[number]
export type TemplateId = ActiveTemplateId | LegacyTemplateId
export const ALL_TEMPLATE_IDS = [...TEMPLATES.map((t) => t.id), ...LEGACY_TEMPLATE_IDS] as const

export const DISPLAY_FONT_META: Record<DisplayFontKey, { family: string; file: string; weight: number; serif: boolean }> = {
  schibsted: { family: 'Schibsted Grotesk', file: 'schibsted.woff2', weight: 800, serif: false },
  bigshoulders: { family: 'Big Shoulders Display', file: 'bigshoulders.woff2', weight: 900, serif: false },
  newsreader: { family: 'Newsreader', file: 'newsreader.woff2', weight: 500, serif: true },
  cormorant: { family: 'Cormorant Garamond', file: 'cormorant.woff2', weight: 600, serif: true },
  literata: { family: 'Literata', file: 'literata.woff2', weight: 600, serif: true },
}

export const HIGHLAND_WILAYAH = new Set(['meepago', 'la-pago'])

/** Five contrast-checked roles per theme: field (band), on (text on field), ink (colour text), tint (ground), step (panel). */
export type PaletteTone = { field: string; on: string; ink: string; tint: string; step: string }
export type PaletteEntry = {
  id: string
  label: string
  retired?: boolean
  light: PaletteTone
  dark: PaletteTone
}

export const PALETTE: PaletteEntry[] = [
  {
    id: 'biru',
    label: 'Biru',
    light: { field: '#1f4e8c', on: '#ffffff', ink: '#1f4e8c', tint: '#f3f5f8', step: '#e6ebf2' },
    dark: { field: '#16294a', on: '#e9effa', ink: '#9dbdf0', tint: '#0d1118', step: '#151b26' },
  },
  {
    id: 'hutan',
    label: 'Hijau hutan',
    light: { field: '#24613f', on: '#ffffff', ink: '#24613f', tint: '#f2f5f3', step: '#e3ebe6' },
    dark: { field: '#163323', on: '#e8f4ec', ink: '#8fd0a9', tint: '#0c120f', step: '#141d18' },
  },
  {
    id: 'tanah',
    label: 'Tanah',
    light: { field: '#7a4320', on: '#ffffff', ink: '#7a4320', tint: '#f4f3f1', step: '#e9e5e1' },
    dark: { field: '#3a2213', on: '#f6ebe2', ink: '#e8ad86', tint: '#12100e', step: '#1c1815' },
  },
  {
    id: 'merah',
    label: 'Merah',
    light: { field: '#9b2c2c', on: '#ffffff', ink: '#9b2c2c', tint: '#f6f3f3', step: '#eee4e3' },
    dark: { field: '#401717', on: '#f9e9e9', ink: '#f4a5a5', tint: '#120e0e', step: '#1d1616' },
  },
  {
    id: 'laut',
    label: 'Laut',
    light: { field: '#0f5f6b', on: '#ffffff', ink: '#0f5f6b', tint: '#f1f6f6', step: '#e1ecec' },
    dark: { field: '#0f3238', on: '#e4f5f6', ink: '#8ad3db', tint: '#0b1213', step: '#131d1e' },
  },
  {
    id: 'kunyit',
    label: 'Kunyit',
    light: { field: '#d19a1d', on: '#1d1505', ink: '#7d5600', tint: '#f6f5f1', step: '#ede9de' },
    dark: { field: '#3d2e08', on: '#f7ecd0', ink: '#ecc965', tint: '#12110d', step: '#1c1a14' },
  },
  {
    id: 'grafit',
    label: 'Grafit',
    light: { field: '#171717', on: '#ffffff', ink: '#171717', tint: '#f5f5f5', step: '#e9e9e9' },
    dark: { field: '#e8e8e8', on: '#111111', ink: '#f0f0f0', tint: '#0d0d0d', step: '#181818' },
  },
  {
    id: 'ungu',
    label: 'Ungu',
    retired: true,
    light: { field: '#5b3f8c', on: '#ffffff', ink: '#5b3f8c', tint: '#f4f2f7', step: '#e9e4f1' },
    dark: { field: '#2d2045', on: '#efe9f9', ink: '#c6b2ee', tint: '#100e14', step: '#191620' },
  },
]
export type ColourId = string

/** Legacy font pairing ids kept valid for saved configs; v1 templates pick their own display face. */
export const FONTS = [
  { id: 'geist', label: 'Geist', heading: 'Geist', body: 'Geist', files: ['geist'] },
  { id: 'newsreader', label: 'Newsreader dan Geist', heading: 'Newsreader', body: 'Geist', files: ['newsreader', 'geist'] },
  { id: 'source', label: 'Source Serif dan Source Sans', heading: 'Source Serif 4', body: 'Source Sans 3', files: ['source-serif-4', 'source-sans-3'] },
  { id: 'jakarta', label: 'Plus Jakarta Sans', heading: 'Plus Jakarta Sans', body: 'Plus Jakarta Sans', files: ['plus-jakarta-sans'] },
] as const
export type FontId = (typeof FONTS)[number]['id']

export const BLOCK_TYPES = ['hero', 'wilayah', 'tentang', 'acara', 'kegiatan', 'galeri', 'publikasi', 'komunitas', 'kios', 'kontak', 'tautan'] as const
export type BlockType = (typeof BLOCK_TYPES)[number]
export const BLOCK_LABELS: Record<BlockType, string> = {
  hero: 'Pembuka',
  wilayah: 'Wilayah',
  tentang: 'Tentang',
  acara: 'Acara',
  kegiatan: 'Kegiatan',
  galeri: 'Galeri',
  publikasi: 'Publikasi',
  komunitas: 'Komunitas',
  kios: 'Kios',
  kontak: 'Kontak',
  tautan: 'Kartu tautan & aksi',
}

export const DEFAULT_BLOCKS_BY_TEMPLATE: Record<ActiveTemplateId, BlockType[]> = {
  sampul: ['hero', 'acara', 'kegiatan', 'galeri', 'kios', 'komunitas', 'tentang', 'kontak'],
  poster: ['hero', 'acara', 'kegiatan', 'komunitas', 'tentang', 'kontak'],
  tanah: ['hero', 'wilayah', 'tentang', 'kegiatan', 'komunitas', 'kontak'],
  pesisir: ['hero', 'wilayah', 'tentang', 'kegiatan', 'komunitas', 'kontak'],
  kampus: ['hero', 'tentang', 'publikasi', 'acara', 'kegiatan', 'kontak'],
  gereja: ['hero', 'tentang', 'acara', 'kegiatan', 'komunitas', 'kontak'],
  bahasa: ['hero', 'publikasi', 'tentang', 'kegiatan', 'komunitas', 'kontak'],
}

export function familyForJenis(jenisSlug: string | null | undefined, kind: string | null | undefined): TemplateFamily {
  if (jenisSlug === 'dewan-adat') return 'adat'
  if (jenisSlug === 'gereja' || jenisSlug === 'sekolah-universitas' || jenisSlug === 'pemerintah' || jenisSlug === 'layanan-kesehatan') {
    return 'institusi'
  }
  if (kind === 'collective') return 'komunitas'
  return 'komunitas'
}

export function recommendedTemplateFor(opts: {
  jenisSlug?: string | null
  kind?: string | null
  hasCover?: boolean
  wilayahSlugs?: string[]
}): ActiveTemplateId {
  const { jenisSlug = '', kind = 'collective', hasCover = false, wilayahSlugs = [] } = opts
  if (jenisSlug === 'dewan-adat') {
    if (!wilayahSlugs.length || wilayahSlugs.some((w) => HIGHLAND_WILAYAH.has(w))) return 'tanah'
    return 'pesisir'
  }
  if (jenisSlug === 'gereja') return 'gereja'
  if (jenisSlug === 'sekolah-universitas' || jenisSlug === 'pemerintah' || jenisSlug === 'layanan-kesehatan') return 'kampus'
  if (kind === 'collective' || !jenisSlug || ['lsm', 'usaha', 'media'].includes(jenisSlug)) {
    return hasCover ? 'sampul' : 'poster'
  }
  return hasCover ? 'sampul' : 'poster'
}

export function resolveTemplateId(
  id: TemplateId,
  opts: { jenisSlug?: string | null; hasCover?: boolean; wilayahSlugs?: string[] } = {},
): ActiveTemplateId {
  if (id === 'editorial') return opts.hasCover ? 'sampul' : 'poster'
  if (id === 'lembaga') return opts.jenisSlug === 'dewan-adat' ? 'tanah' : 'kampus'
  if (id === 'sampul' && opts.hasCover === false) return 'poster'
  return id
}

export function templateMeta(id: ActiveTemplateId) {
  return TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0]
}
