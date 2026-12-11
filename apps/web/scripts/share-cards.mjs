// Renders the link preview images in public/share/ (1200 x 630 JPEG) with Playwright. Run from apps/web:
//   node scripts/share-cards.mjs [file ...]   (with names, only those cards are drawn again, e.g. wiki)
// Swiss cards: the wordmark, a heavy Geist title and Tanah Papua drawn from the site's own atlas shapes (no
// illustrations, no map tiles). Output is committed; nothing renders at request time.
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// Playwright is resolved from NODE_PATH or the project, whichever has it.
const { chromium } = createRequire(import.meta.url)('playwright')
const here = (p) => fileURLToPath(new URL('../' + p, import.meta.url))
const atlas = JSON.parse(readFileSync(here('src/features/maps/papua-atlas.json'), 'utf8'))
const wordmark = readFileSync(here('src/components/BrandWordmark.svelte'), 'utf8').match(/<svg[\s\S]*<\/svg>/)[0].replace(/class="[^"]*"|class:reveal=\{animate\}/g, '')
// The full stop drawn as the mauve dot of the icon (public/branding/favicon.svg).
const DOT = '#b35fd9'
const dotted = wordmark.replace(/<path d="M129 0V150H279V0Z" fill="var\(--brand\)"\/>/, `<circle cx="204" cy="84" r="84" fill="${DOT}"/>`)
const jpg = (p) => 'data:image/jpeg;base64,' + readFileSync(here(p)).toString('base64')
const webp = (p) => 'data:image/webp;base64,' + readFileSync(here(p)).toString('base64')
// AI illustrations from owner references (public/branding/artwork-manifest.json); the riso pair is their two-colour
// print treatment from the launch film. Always credited as Ilustrasi.
const art = { tigi: [webp('public/branding/tigi-print.webp'), 'Danau Tigi, Papua Tengah'], tigiRiso: [jpg('scripts/share-art/tigi-riso.jpg'), 'Danau Tigi, Papua Tengah'], rajaRiso: [jpg('scripts/share-art/raja-ampat-riso.jpg'), 'Raja Ampat, Papua Barat Daya'] }
const font = (p) => 'data:font/woff2;base64,' + readFileSync(here(p)).toString('base64')

function bbox(d) {
  const n = d.match(/-?\d+(\.\d+)?/g).map(Number), xs = n.filter((_, i) => i % 2 === 0), ys = n.filter((_, i) => i % 2 === 1)
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}
// Tanah Papua as linework: every wilayah adat drawn in ink, the one a card is about filled in the accent.
function mapPanel(lit) {
  const aspect = 540 / 400
  let [x0, y0, x1, y1] = lit ? bbox(atlas.regions[lit].d) : [atlas.box[0], atlas.box[1], atlas.box[0] + atlas.box[2], atlas.box[1] + atlas.box[3]]
  let w = (x1 - x0) * (lit ? 2.1 : 1.04), h = (y1 - y0) * (lit ? 2.1 : 1.04)
  w = Math.max(w, h * aspect, lit ? 380 : 0); h = w / aspect
  const box = [(x0 + x1) / 2 - w / 2, (y0 + y1) / 2 - h / 2, w, h], k = w / 540
  const shapes = Object.entries(atlas.regions).map(([id, r]) => `<path d="${r.d}" fill="${ACCENT}" fill-opacity="${id === lit ? '.9' : lit ? '0' : '.13'}" stroke="${INK}" stroke-opacity="${id === lit ? '1' : '.6'}" stroke-width="${(id === lit ? 1.8 : 1.3) * k}" stroke-linejoin="round"/>`).join('')
  return `<svg class="map" viewBox="${box.join(' ')}" preserveAspectRatio="xMidYMid meet">${shapes}</svg>`
}

const INK = '#151515', ACCENT = '#6b2550'
const css = `
@font-face{font-family:Serif;src:url(${font('public/fonts/GeistSerif-Regular.woff2')}) format('woff2')}
@font-face{font-family:Sans;src:url(${font('node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2')}) format('woff2');font-weight:100 900}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;background:#f3f1ea;color:${INK};font-family:Sans;-webkit-font-smoothing:antialiased}
.top{position:absolute;left:64px;right:64px;top:56px;height:40px;display:flex;align-items:center;justify-content:space-between}
.mark{height:38px}.mark svg{height:38px;width:auto;display:block}
.kicker{font-size:20px;font-weight:560;letter-spacing:-.005em;color:#55534d}
.rule{position:absolute;left:64px;right:64px;height:2px;background:${INK}}
.rule.a{top:120px}.rule.b{bottom:84px;height:1px;opacity:.35}
.copy{position:absolute;left:64px;bottom:118px;width:620px}
h1{font-weight:780;font-size:92px;line-height:.98;letter-spacing:-.05em;text-wrap:balance}
p{margin-top:24px;font-size:26px;line-height:1.36;color:#4a4842;max-width:27ch;text-wrap:pretty}
.foot{position:absolute;left:64px;right:64px;bottom:40px;display:flex;justify-content:space-between;font-size:18px;color:#55534d}.foot b{color:${INK};font-weight:640}
.art{position:absolute;right:48px;top:136px;width:540px;height:400px;overflow:hidden}
.map{width:100%;height:100%;display:block}
.word{position:absolute;right:64px;top:150px;width:440px;text-align:right}
.word b{display:block;font-size:120px;font-weight:780;letter-spacing:-.055em;line-height:1;color:${ACCENT}}
.word span{display:block;margin-top:14px;font-size:22px;color:#55534d}
`
function cover(c) {
  const [src, place] = art[c.cover]
  return `<!doctype html><meta charset="utf-8"><style>${css}
  .bleed{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:${c.pos ?? '50% 45%'}}
  .veil{position:absolute;inset:0;background:linear-gradient(90deg,rgba(243,241,234,.92) 0,rgba(243,241,234,.78) 40%,rgba(243,241,234,0) 70%)}
  .shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(10,10,10,0) 70%,rgba(10,10,10,.5) 100%)}
  .big{position:absolute;left:58px;top:50px;height:178px;color:${INK}}.big svg{height:178px;width:auto;display:block}
  .lede{position:absolute;left:66px;top:252px;width:560px}
  .lede h1{font-family:Serif;font-weight:400;font-size:66px;line-height:1.02;letter-spacing:-.025em;text-wrap:balance}
  .lede p{margin-top:16px;font-size:32px;line-height:1.25;color:#2f2d29;max-width:none;text-wrap:balance}
  .cap{position:absolute;left:66px;bottom:38px;font-size:18px;color:#f3f1ea}.cap b{font-weight:640}
  .cap span{margin-left:14px;opacity:.85}</style>
  <img class="bleed" src="${src}"><div class="veil"></div><div class="shade"></div>
  <div class="big">${dotted}</div>
  <div class="lede"><h1>${c.title}</h1><p>${c.text}</p></div>
  <div class="cap"><b>etnos.space</b><span>Ilustrasi · ${place}</span></div>`
}
function page(c) {
  if (c.cover && c.hero) return cover(c)
  if (c.cover) return riso(c)
  const art = c.word ? `<div class="word"><b>${c.word[0]}</b><span>${c.word[1]}</span></div>` : `<div class="art">${mapPanel(c.region)}</div>`
  return `<!doctype html><meta charset="utf-8"><style>${css}</style>
  <div class="top"><div class="mark">${dotted}</div><div class="kicker">${c.kicker ?? 'Tanah Papua'}</div></div><div class="rule a"></div>
  ${art}<div class="copy"><h1>${c.title}</h1>${c.text ? `<p>${c.text}</p>` : ''}</div>
  <div class="rule b"></div><div class="foot"><b>etnos.space</b><span>${c.foot ?? 'Media sosial, kabar dan pengetahuan bersama'}</span></div>`
}

function riso(c) {
  const [src, place] = art[c.cover]
  return `<!doctype html><meta charset="utf-8"><style>${css}
  .plate{position:absolute;right:0;top:122px;bottom:0;width:640px;overflow:hidden}.plate img{width:100%;height:100%;object-fit:cover}
  .plate span{position:absolute;right:16px;bottom:12px;font-size:13px;color:#f3f1ea;opacity:.9}
  .copy{width:500px}h1{font-size:84px}</style>
  <div class="plate"><img src="${src}"><span>Ilustrasi · ${place}</span></div>
  <div class="top"><div class="mark">${dotted}</div><div class="kicker">${c.kicker}</div></div><div class="rule a"></div>
  <div class="copy"><h1>${c.title}</h1><p>${c.text}</p></div>
  <div class="foot" style="right:auto"><b>etnos.space</b></div>`
}

const regionText = 'Baca kabar dan halaman tentang wilayah ini.'
const names = { meepago: 'Mee Pago', 'la-pago': 'La Pago', 'ha-anim': 'Ha Anim', 'mamta-tabi': 'Mamta (Tabi)', saireri: 'Saireri', domberai: 'Domberai', bomberai: 'Bomberai' }
const cards = [
  { file: 'default', cover: 'tigi', hero: true, title: 'Ruang digital Tanah Papua', text: 'Media sosial, kabar dan pengetahuan bersama.' },
  { file: 'explore', kicker: 'Jelajah', title: 'Jelajah', text: 'Lihat apa yang sedang dibicarakan orang Papua hari ini.' },
  { file: 'news', kicker: 'Kabar', title: 'Kabar', text: 'Kabar terbaru dari Papua beserta sumber aslinya.' },
  { file: 'communities', kicker: 'Komunitas', title: 'Komunitas', text: 'Cari komunitas yang cocok, lalu ikut berdiskusi.' },
  { file: 'jadwal', kicker: 'Aksara', title: 'Jadwal Aksara', text: 'Lihat jam berapa Aksara menulis setiap hari.' },
  { file: 'aksara', kicker: 'Aksara', title: 'Aksara', text: 'Pustakawan AI di ETNOS. Setiap tulisannya disertai sumber.' },
  { file: 'wiki', kicker: 'Ensiklopedia', title: 'Ensiklopedia', text: 'Apa yang sudah tercatat tentang Tanah Papua beserta sumbernya.' },
  { file: 'kamus', kicker: 'Kamus', title: 'Peta Kata', text: 'Kata dasar dalam bahasa-bahasa Tanah Papua, beserta sumbernya.' },
  { file: 'silsilah', kicker: 'Silsilah', title: 'Silsilah', text: 'Sejarah marga dan keluarga yang dicatat bersama.' },
  { file: 'cetak', kicker: 'Cetak', title: 'Cetak', text: 'Halaman ETNOS yang siap dicetak dan dibagikan.' },
  { file: 'about', kicker: 'Tentang', title: 'Tentang ETNOS', text: 'Perangkat lunak terbuka untuk percakapan yang menjadi pengetahuan bersama.' },
  { file: 'invite', kicker: 'Undangan', title: 'Kamu diundang ke ETNOS', text: 'Buka tautan ini untuk membuat akun dan bergabung.' },
  ...Object.keys(atlas.regions).map((id) => ({ file: 'region-' + id, region: id, cover: { meepago: 'tigiRiso', domberai: 'rajaRiso' }[id], kicker: 'Wilayah adat', title: names[id] ?? id, text: regionText })),
]

mkdirSync(here('public/share'), { recursive: true })
const browser = await chromium.launch()
const p = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })
const only = process.argv.slice(2)
for (const c of cards.filter((c) => !only.length || only.includes(c.file))) {
  await p.setContent(page(c), { waitUntil: 'networkidle' })
  await p.evaluate(() => document.fonts.ready)
  writeFileSync(here(`public/share/${c.file}.jpg`), await p.screenshot({ type: 'jpeg', quality: 86 }))
  console.log(c.file)
}
await browser.close()
