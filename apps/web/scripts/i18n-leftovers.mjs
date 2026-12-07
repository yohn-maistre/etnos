// Lists Indonesian interface text that is still written into a component that has moved to message keys
// (docs/plan/english-interface-2026-12-06.md). A component counts as converted once it imports the generated
// messages. The check is a heuristic: it looks for common Indonesian words in text between tags and in quoted
// strings. Proper names and content that stays Indonesian go in scripts/i18n-allow.json.
// Run `node scripts/i18n-leftovers.mjs` to print the list; tests/i18n.test.ts fails while it is not empty.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const src = join(root, 'src')

// Everyday Indonesian words that are rare in English interface text.
const WORDS = new Set(
  `yang dan di ke dari untuk dengan ini itu belum tidak sudah akan bisa atau juga ada tanpa oleh pada saat jika kalau
  lalu masih hanya semua setiap sini kamu anda kami kita mereka dia nya agar supaya karena sehingga tentang sebagai
  lihat tulis simpan kirim masuk keluar cari buka tutup kembali muat ulang hapus ubah batal pilih tambah buat bagikan
  salin gabung bergabung ikuti mengikuti balas tampilkan sembunyikan coba terapkan tandai laporkan undang minta
  beranda jelajah komunitas pengaturan tampilan terang gelap otomatis pesan aktivitas tersimpan profil akun kata
  bahasa tempat topik berita sumber tulisan posting kiriman balasan halaman navigasi pencarian anggota pengelola
  privat publik terbuka baru hari jam menit kemarin minggu bulan tahun sedang dibicarakan sorotan lainnya
  selengkapnya semuanya memuat dimuat gagal berhasil terkirim tersedia belum diperiksa lewati sebelumnya berikutnya
  kosong permintaan undangan daftar sandi nama surel diketuk ketuk geser lanjut lanjutkan selesai mulai
  diterima ditolak usulan revisi diskusi acara suara penawaran pemilik kelola gambar laporan draf buang terima tolak
  pulihkan dikunci disematkan disembunyikan tamu agen dijeda lisensi kode terkait warna tekstur halus penuh polos
  serat privasi konteks gulir pasangan huruf sendiri ponsel sampul judul pemutar perangkat atribusi orang kabar
  peta ruang lembaga tanggal waktu bagian semua lain lagi gabungkan pengetahuan cerita tanya jawab pilihan ganti
  membalas menulis membaca menjawab mengirim menyimpan menunggu dibuat ditambahkan dihapus diubah disalin tugas
  keterangan catatan ringkasan jenis peran batas izin kunci cadangan`.split(/\s+/).filter(Boolean),
)

/** Every .svelte and .ts file under src. Files that stay Indonesian on purpose are listed, with the reason, under
 * "files" in scripts/i18n-allow.json. */
export function convertedFiles() {
  const out = []
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (name === 'paraglide' || name === 'node_modules') continue
      if (statSync(path).isDirectory()) walk(path)
      else if (name.endsWith('.svelte') || (name.endsWith('.ts') && !name.endsWith('.d.ts'))) out.push(path)
    }
  }
  walk(src)
  return out.sort()
}

const indonesian = (text) => {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? []
  return words.some((w) => WORDS.has(w))
}

// Remove comments, styles and the bodies of `{...}` expressions from markup, keeping line numbers.
const blank = (s) => s.replace(/[^\n]/g, ' ')
function strip(source) {
  return source
    .replace(/<style[\s\S]*?<\/style>/g, blank)
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/(^|[^:'"`\\])\/\/[^\n]*/g, (m, p) => p + blank(m.slice(p.length)))
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length
}

/** Findings for one file: `{ line, text }`. */
export function scan(source, markupToo = true) {
  const text = strip(source)
  const found = []
  // Quoted strings anywhere (script and markup expressions and attribute values).
  for (const match of text.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)) {
    const value = (match[1] ?? match[2] ?? match[3] ?? '').replace(/\$\{[^}]*\}/g, ' ')
    const before = text.slice(Math.max(0, match.index - 12), match.index)
    if (/\b(class|id|href|for|name|type|src|lang|data-[\w-]+|style|role|key|import|from)=?\s*$/.test(before)) continue
    if (/\bfrom\s*$|\bimport\s*$/.test(before)) continue
    const trimmed = value.trim()
    if (!trimmed) continue
    // A single lowercase word is usually an identifier or a route; labels start with a capital.
    if (!/\s/.test(trimmed) && !/^[A-Z]/.test(trimmed)) continue
    if (/^[\w./:#?=&-]+$/.test(trimmed) && /[/_.#]/.test(trimmed)) continue
    if (indonesian(trimmed)) found.push({ line: lineOf(text, match.index), text: trimmed })
  }
  if (!markupToo) return found
  // Text between tags, outside `{...}`.
  const markup = text.replace(/<script[\s\S]*?<\/script>/g, blank)
  let depth = 0, buf = '', start = 0, inTag = false, quote = ''
  for (let i = 0; i < markup.length; i++) {
    const c = markup[i]
    if (depth) { if (c === '{') depth++; else if (c === '}') depth--; continue }
    if (inTag) {
      if (quote) { if (c === quote) quote = '' }
      else if (c === '"' || c === "'") quote = c
      else if (c === '{') depth++
      else if (c === '>') inTag = false
      continue
    }
    if (c === '<') { flush(); inTag = true; continue }
    if (c === '{') { flush(); depth++; continue }
    if (!buf) start = i
    buf += c
  }
  flush()
  function flush() {
    const t = buf.replace(/\s+/g, ' ').trim()
    if (t && indonesian(t)) found.push({ line: lineOf(markup, start), text: t })
    buf = ''
  }
  return found
}

/** Every finding in converted components that the allow list does not cover. */
export function leftovers() {
  const allow = JSON.parse(readFileSync(join(root, 'scripts/i18n-allow.json'), 'utf8'))
  const out = []
  for (const file of convertedFiles()) {
    const rel = relative(root, file)
    if (allow.files?.[rel]) continue
    const allowed = new Set([...(allow['*'] ?? []), ...(allow[rel] ?? [])])
    for (const f of scan(readFileSync(file, 'utf8'), file.endsWith('.svelte'))) if (!allowed.has(f.text)) out.push({ file: rel, ...f })
  }
  return out
}

/** Allow-list entries that no longer match anything: a file that is gone or now passes, or text that changed. */
export function staleAllows() {
  const allow = JSON.parse(readFileSync(join(root, 'scripts/i18n-allow.json'), 'utf8'))
  const out = []
  const findings = (rel) => {
    try { return scan(readFileSync(join(root, rel), 'utf8'), rel.endsWith('.svelte')).map((f) => f.text) } catch { return null }
  }
  for (const [rel, why] of Object.entries(allow.files ?? {})) {
    const found = findings(rel)
    if (!found?.length) out.push(`${rel} (${why})`)
  }
  for (const [rel, texts] of Object.entries(allow)) {
    if (rel === '*' || rel === 'files') continue
    const found = new Set(findings(rel) ?? [])
    for (const t of texts) if (!found.has(t)) out.push(`${rel}: ${t}`)
  }
  return out
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const files = convertedFiles()
  const list = leftovers()
  for (const f of list) console.log(`${f.file}:${f.line}  ${f.text}`)
  for (const s of staleAllows()) console.log(`stale allow entry: ${s}`)
  console.log(`${files.length} files scanned, ${list.length} Indonesian literals left`)
}
