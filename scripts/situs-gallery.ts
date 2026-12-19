/**
 * Generates static HTML previews for all 7 Situs v1 templates plus sparse and contested variants
 * into /tmp/situs-gallery/ using strictly marked *(data uji)* fixtures, real subset OFL fonts,
 * and the real server renderer (`src/situs/situs-render.ts`).
 */
import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderSitus } from '../src/situs/situs-render.ts'
import { SITUS_CSS, SITUS_STYLE_VERSION } from '../src/situs/situs-style.ts'
import type { SitusConfig, SitusPage, Snapshot } from '../src/situs/situs.ts'
import { DEFAULT_BLOCKS_BY_TEMPLATE, type ActiveTemplateId, type BlockType } from '../src/situs/situs-theme.ts'

const OUT = '/tmp/situs-gallery'
const FONT_SRC = 'apps/web/public/fonts/situs'
const ORIGIN = 'https://etnos.space'
const NOW = Date.parse('2026-12-19T06:00:00Z')

mkdirSync(join(OUT, 'situs/_'), { recursive: true })
mkdirSync(join(OUT, 'fonts/situs'), { recursive: true })
mkdirSync(join(OUT, 'v1/media'), { recursive: true })

writeFileSync(join(OUT, 'situs/_/situs.css'), SITUS_CSS)
for (const file of readdirSync(FONT_SRC)) {
  if (file.endsWith('.woff2')) {
    copyFileSync(join(FONT_SRC, file), join(OUT, 'fonts/situs', file))
  }
}

// Use local ETNOS ink-print landscape artwork strictly as clearly-labelled stand-in gallery imagery.
const standIn1 = 'apps/web/public/branding/tigi-print.webp'
const standIn2 = 'apps/web/public/branding/raja-ampat-print.webp'
try {
  copyFileSync(standIn1, join(OUT, 'v1/media/fixture-photo-1'))
  copyFileSync(standIn2, join(OUT, 'v1/media/fixture-photo-2'))
} catch {
  // Optional fallback if branding artwork path differs.
}

const PIC1 = { id: 'fixture-photo-1', alt: 'Gambar pengganti lanskap Papua (data uji)', width: 1200, height: 800 }
const PIC2 = { id: 'fixture-photo-2', alt: 'Gambar pengganti pesisir Papua (data uji)', width: 1200, height: 800 }

function makeBlocks(tpl: ActiveTemplateId) {
  return DEFAULT_BLOCKS_BY_TEMPLATE[tpl].map((type: BlockType) => {
    if (type === 'hero') return { id: 'pembuka', type: 'hero' as const, image: 'cover' as const }
    if (type === 'kegiatan') return { id: 'kegiatan', type: 'kegiatan' as const, limit: 6 }
    if (type === 'acara') return { id: 'acara', type: 'acara' as const, limit: 6 }
    if (type === 'galeri') return { id: 'galeri', type: 'galeri' as const, images: ['media:fixture-photo-1', 'media:fixture-photo-2'] }
    return { id: type, type }
  })
}

function makeSnapshot(opts: {
  id: string
  title: string
  kind: 'institution' | 'collective'
  jenis: string
  jenisSlug: string
  place: { slug: string; title: string } | null
  cover?: boolean
  sparse?: boolean
  kamus?: boolean
  kios?: boolean
}): Snapshot {
  const sparse = Boolean(opts.sparse)
  return {
    lembaga: {
      id: opts.id,
      title: opts.title,
      kind: opts.kind,
      jenis: opts.jenis,
      jenisSlug: opts.jenisSlug,
      description: 'Deskripsi singkat lembaga uji (data uji).',
      about: sparse
        ? ''
        : 'Teks ini ditulis lembaga sendiri di halaman lembaganya di etnos (data uji). Situs hanya menampilkan apa yang sudah publik di sana.\n\nParagraf kedua dari lembaga (data uji). Bagian ini selalu memakai kata lembaga sendiri.',
      logo: false,
      cover: opts.cover && !sparse ? PIC1 : null,
      places: opts.place ? [opts.place] : [],
      languages: opts.kamus ? [{ slug: 'mee', title: 'Bahasa Mee' }] : [],
      contacts: [
        { label: 'Surel', value: 'kontak@contoh.id' },
        { label: 'Sekretariat', value: 'Jalan Contoh 1 (data uji)' },
      ],
      recognition: sparse ? [] : [{ by: 'Lembaga Uji Lain', source: 'https://contoh.id/sumber' }],
      website: '',
      whatsapp: '6281100000000',
    },
    posts: sparse
      ? []
      : [
          { id: 'p1', revision: 1, title: 'Latihan bersama di halaman sekolah (data uji)', excerpt: 'Catatan latihan.', created: NOW - 86400_000 * 3, community: { id: 'c1', title: 'Komunitas Uji' }, image: opts.cover ? PIC2 : null },
          { id: 'p2', revision: 1, title: 'Pentas akhir tahun sudah dijadwalkan (data uji)', excerpt: 'Jadwal terbaru.', created: NOW - 86400_000 * 8, community: { id: 'c1', title: 'Komunitas Uji' }, image: opts.cover ? PIC1 : null },
          { id: 'p3', revision: 1, title: 'Catatan rapat anggota bulan ini (data uji)', excerpt: 'Ringkasan rapat.', created: NOW - 86400_000 * 14, community: { id: 'c1', title: 'Komunitas Uji' }, image: null },
        ],
    events: sparse
      ? []
      : [
          { id: 'e1', revision: 1, title: 'Pertemuan anggota (data uji)', startsAt: NOW + 86400_000 * 4, endsAt: null, location: opts.place?.title ?? 'Jayapura', community: { id: 'c1', title: 'Komunitas Uji' } },
          { id: 'e2', revision: 1, title: 'Latihan terbuka (data uji)', startsAt: NOW + 86400_000 * 19, endsAt: null, location: opts.place?.title ?? 'Jayapura', community: { id: 'c1', title: 'Komunitas Uji' } },
        ],
    gallery: opts.cover && !sparse ? [PIC1, PIC2, PIC1, PIC2, PIC1] : [],
    communities: sparse
      ? []
      : [
          { id: 'c1', title: 'Komunitas Anggota Uji', description: 'Ruang terbuka (data uji).' },
          { id: 'c2', title: 'Kelompok Belajar Uji', description: 'Diskusi mingguan (data uji).' },
        ],
    entry: sparse ? null : { slug: 'paniai', title: 'Entri ensiklopedia lembaga ini (data uji)' },
    pages: sparse ? [] : [{ id: 'w1', title: 'Cerita dan catatan Komunitas Uji (data uji)' }],
    books: sparse ? [] : [{ kind: 'kamus', communityId: 'c1', title: 'Kamus Komunitas Uji (data uji)', subtitle: 'Buku kamus siap cetak (data uji)' }],
    kamusHero: opts.kamus
      ? {
          communityId: 'c1',
          words: [
            { lemma: 'ekowai', gloss: 'bekerja bersama (data uji)' },
            { lemma: 'paniya', gloss: 'tempat berkumpul di tepi danau (data uji)' },
          ],
          alphabet: ['a', 'b', 'd', 'e', 'g', 'i', 'k', 'm', 'n', 'o', 'p', 't', 'u', 'w', 'y'],
          total: 32,
        }
      : null,
    kios: opts.kios && !sparse
      ? {
          whatsapp: '6281100000000',
          items: [
            { id: 'k1', title: 'Noken kecil (data uji)', price: 150000, unit: 'buah', place: 'Nabire' },
            { id: 'k2', title: 'Kaos sanggar (data uji)', price: 90000, unit: 'buah', place: 'Nabire' },
            { id: 'k3', title: 'Tiket pentas (data uji)', price: null, unit: '', place: 'Nabire' },
          ],
        }
      : null,
  }
}

const fixtures: { slug: string; template: ActiveTemplateId; primary: string; shortName?: string; snap: Snapshot }[] = [
  { slug: 'sampul', template: 'sampul', primary: 'hutan', snap: makeSnapshot({ id: 'g1', title: 'Sanggar Tifa Pagi', kind: 'collective', jenis: 'Kelompok', jenisSlug: 'lsm', place: { slug: 'nabire', title: 'Nabire' }, cover: true, kios: true }) },
  { slug: 'sampul-sparse', template: 'sampul', primary: 'hutan', snap: makeSnapshot({ id: 'g1s', title: 'Sanggar Tifa Pagi', kind: 'collective', jenis: 'Kelompok', jenisSlug: 'lsm', place: { slug: 'nabire', title: 'Nabire' }, cover: false, sparse: true }) },
  { slug: 'poster', template: 'poster', primary: 'kunyit', snap: makeSnapshot({ id: 'g2', title: 'IPMADU Jayapura', kind: 'collective', jenis: 'Ikatan pelajar dan mahasiswa', jenisSlug: 'lsm', place: { slug: 'kota-jayapura', title: 'Kota Jayapura' } }) },
  { slug: 'tanah', template: 'tanah', primary: 'tanah', snap: makeSnapshot({ id: 'g3', title: 'Dewan Adat Wilayah Uji', kind: 'institution', jenis: 'Adat', jenisSlug: 'dewan-adat', place: { slug: 'paniai', title: 'Paniai' } }) },
  { slug: 'tanah-nabire', template: 'tanah', primary: 'tanah', snap: makeSnapshot({ id: 'g3n', title: 'Dewan Adat Nabire Uji', kind: 'institution', jenis: 'Adat', jenisSlug: 'dewan-adat', place: { slug: 'nabire', title: 'Nabire' } }) },
  { slug: 'tanah-sparse', template: 'tanah', primary: 'tanah', snap: makeSnapshot({ id: 'g3s', title: 'Dewan Adat Wilayah Uji', kind: 'institution', jenis: 'Adat', jenisSlug: 'dewan-adat', place: { slug: 'paniai', title: 'Paniai' }, sparse: true }) },
  { slug: 'pesisir', template: 'pesisir', primary: 'laut', snap: makeSnapshot({ id: 'g4', title: 'Lembaga Adat Teluk Uji', kind: 'institution', jenis: 'Adat', jenisSlug: 'dewan-adat', place: { slug: 'biak-numfor', title: 'Biak Numfor' } }) },
  { slug: 'kampus', template: 'kampus', primary: 'biru', shortName: 'UNUJI', snap: makeSnapshot({ id: 'g5', title: 'Universitas Uji Papua', kind: 'institution', jenis: 'Pendidikan', jenisSlug: 'sekolah-universitas', place: { slug: 'manokwari', title: 'Manokwari' } }) },
  { slug: 'gereja', template: 'gereja', primary: 'merah', snap: makeSnapshot({ id: 'g6', title: 'Sinode Jemaat Uji di Tanah Papua', kind: 'institution', jenis: 'Agama', jenisSlug: 'gereja', place: { slug: 'kota-jayapura', title: 'Kota Jayapura' } }) },
  { slug: 'bahasa', template: 'bahasa', primary: 'kunyit', snap: makeSnapshot({ id: 'g7', title: 'Sanggar Bahasa Uji', kind: 'collective', jenis: 'Kelompok', jenisSlug: 'lsm', place: { slug: 'deiyai', title: 'Deiyai' }, kamus: true }) },
]

for (const fx of fixtures) {
  const config: SitusConfig = {
    version: 1,
    ...(fx.shortName ? { shortName: fx.shortName } : {}),
    template: fx.template,
    theme: { primary: fx.primary },
    navigation: [
      { block: 'tentang', label: 'Tentang' },
      { block: 'kegiatan', label: 'Kegiatan' },
      { block: 'kontak', label: 'Kontak' },
    ],
    blocks: makeBlocks(fx.template),
  }
  const page: SitusPage = {
    name: fx.slug,
    config,
    snapshot: fx.snap,
    version: 1,
    published: NOW,
    draft: true,
  }
  const html = renderSitus(page, {
    origin: ORIGIN,
    canonical: `${ORIGIN}/situs/${fx.slug}`,
    siteName: 'etnos',
    styleVersion: SITUS_STYLE_VERSION,
    now: NOW,
  })
  if (/<script/i.test(html)) throw new Error(`Script tag leaked into ${fx.slug}`)
  if (/ style=/i.test(html)) throw new Error(`Inline style leaked into ${fx.slug}`)
  writeFileSync(join(OUT, `${fx.slug}.html`), html)
}

console.log(`Generated ${fixtures.length} Situs gallery pages in ${OUT}`)
