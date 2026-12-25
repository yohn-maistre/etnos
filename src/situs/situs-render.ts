/**
 * Renders a Situs page (src/situs/situs.ts) to static HTML on the server:
 * - zero JavaScript, zero inline styles, zero event attributes
 * - 7 templates across 3 families (Komunitas, Lembaga adat, Institusi) plus Bahasa
 * - at most 2 preloaded subset OFL font files per page (Geist + 1 display face, <= 40 KB)
 * - compact BIG/RPJMN inline SVG maps (< 12 KB) for Tanah, Pesisir, and Wilayah blocks
 */
import type { Contact } from '../community/lembaga.ts'
import type { Picture, SitusBlock, SitusPage, Snapshot } from './situs.ts'
import { fitName } from './situs-fit.ts'
import { WILAYAH_CAVEAT, heroMapSvg, locatorSvg, resolveWilayah, ringMapSvg } from './situs-maps.ts'
import {
  BLOCK_LABELS,
  DISPLAY_FONT_META,
  resolveTemplateId,
  templateMeta,
  type ActiveTemplateId,
} from './situs-theme.ts'

export type RenderOptions = {
  /** The ETNOS origin, for links back into ETNOS and for share-card image addresses. */
  origin: string
  /** Where this page is served, for the canonical link. */
  canonical: string
  /** The deployment name for "Bagian dari ...". */
  siteName: string
  /** Version of the stylesheet, so a new deploy is fetched. */
  styleVersion: string
  /** Optional deterministic clock override for gallery/tests (epoch ms). */
  now?: number
  /** Multi-page sub-path ('', 'karya', 'pustaka', 'kontak'). */
  subpath?: '' | 'karya' | 'pustaka' | 'kontak'
  /** Language ('id' | 'en', active when config.bilingual is true). */
  lang?: 'id' | 'en'
  /** Base path prefix for internal subpage links ('' on subdomains/custom domains, '/situs/<name>' on main origin). */
  basePath?: string
}
export const SITUS_STYLE_PATH = '/situs/_/situs.css'

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const date = (t: number) =>
  new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jayapura' }).format(new Date(t))
const shortDate = (t: number) => {
  const parts = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jayapura' }).formatToParts(new Date(t))
  const get = (k: string) => parts.find((p) => p.type === k)?.value ?? ''
  return { day: get('day'), month: get('month').replace('.', ''), year: get('year') }
}
const jayapuraDayIndex = (ms: number) => {
  const iso = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Jayapura' }).format(new Date(ms))
  const [y, m, d] = iso.split('-').map(Number)
  return Math.floor(Date.UTC(y, (m || 1) - 1, d || 1) / 86400_000)
}
const rupiah = (n: number) => 'Rp' + new Intl.NumberFormat('id-ID').format(n)
const initials = (t: string) =>
  t.split(/\s+/).filter((w) => /^[A-Za-zÀ-ÿ0-9]/.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || 'L'

/** Where a contact value leads, or '' when it is plain text. */
export function contactHref(v: string) {
  if (/^https:\/\/[^\s"'<>]+$/.test(v)) return v
  if (/^[^@\s"'<>]+@[^@\s"'<>]+\.[a-z]{2,}$/i.test(v)) return 'mailto:' + v
  if (/^\+?[0-9][0-9\s-]{6,}$/.test(v)) return 'tel:' + v.replace(/[\s-]/g, '')
  return ''
}
const domain = (u: string) => u.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')

const ARROW = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg>'

type Ctx = {
  page: SitusPage
  snap: Snapshot
  o: RenderOptions
  lembagaHref: string
  template: ActiveTemplateId
  wilayah: ReturnType<typeof resolveWilayah>
  now: number
}

const etnos = (c: Ctx, path: string) => c.o.origin + path
const img = (p: Picture, cls: string, eager = false) =>
  `<img class="${cls}" src="/v1/media/${esc(p.id)}" alt="${esc(p.alt)}" width="${p.width}" height="${p.height}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`
const logo = (c: Ctx, cls: string) =>
  c.snap.lembaga.logo
    ? `<img class="${cls}" src="/v1/groups/${esc(c.snap.lembaga.id)}/logo" alt="" width="28" height="28">`
    : `<span class="mono-logo" aria-hidden="true">${esc(initials(c.snap.lembaga.title))}</span>`
const paragraphs = (t: string) =>
  t.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p, i) => `<p${i === 0 ? ' class="lead"' : ''}>${esc(p).replace(/\n/g, '<br>')}</p>`).join('')
const heading = (b: SitusBlock) => `<h2 class="h2">${esc(b.title?.trim() || BLOCK_LABELS[b.type])}</h2>`
const kindPlace = (c: Ctx) => {
  const l = c.snap.lembaga
  const kind = l.jenis ?? (l.kind === 'institution' ? 'Lembaga' : 'Kelompok')
  const parts = [kind, ...l.places.slice(0, 1).map((p) => p.title)]
  if ((c.template === 'tanah' || c.template === 'pesisir') && c.wilayah) {
    parts.push(c.wilayah.wilayahNames.join(' / '))
  }
  return parts.join(' · ')
}
const primaryCta = (c: Ctx, cls = 'btn') => {
  const l = c.snap.lembaga
  const wa = l.whatsapp || c.snap.kios?.whatsapp || ''
  if (wa && (c.template === 'sampul' || c.template === 'poster')) {
    return `<a class="${cls}" href="https://wa.me/${esc(wa)}" rel="noreferrer">WhatsApp</a>`
  }
  if (c.template === 'bahasa' && (c.snap.books?.length || c.snap.pages.length || c.snap.entry)) {
    return `<a class="${cls}" href="#publikasi">Kamus komunitas ${ARROW}</a>`
  }
  if (c.template === 'tanah' || c.template === 'pesisir') {
    return `<a class="${cls}" href="#kontak">Hubungi sekretariat</a>`
  }
  return `<a class="${cls}" href="#kontak">Kontak</a>`
}

function fitSpans(lines: string[]) {
  return lines.map((l) => `<span>${esc(l)}</span>`).join('')
}

function renderHero(c: Ctx, b: Extract<SitusBlock, { type: 'hero' }>): string {
  const l = c.snap.lembaga
  const title = b.title?.trim() || l.title
  const cover = (b.image ?? 'cover') === 'cover' ? l.cover : null
  const placeSlugs = l.places.map((p) => p.slug)
  const kindLabel = l.jenis ?? (l.kind === 'institution' ? 'Lembaga' : 'Kelompok')
  const placeLabel = l.places[0]?.title ?? ''

  if (c.template === 'sampul' && cover) {
    const words = title.split(/\s+/).filter(Boolean)
    const a = words.slice(0, 1).join(' ')
    const rest = words.slice(1).join(' ')
    const longest = rest.length > a.length ? rest : a
    const f = fitName(longest, 'schibsted', { track: -0.05, maxLines: 1, cap: 150, fill: 100 })
    const inner = rest
      ? `<span aria-hidden="true">${esc(a)}</span>${img(cover, 'strip', true)}<span aria-hidden="true">${esc(rest)}</span>`
      : `<span aria-hidden="true">${esc(a)}</span>${img(cover, 'strip', true)}`
    return `<section class="hero"><div class="wrap"><h1 class="sr-only">${esc(title)}</h1><div class="sampul-title fit ${f.className}">${inner}</div><div class="sub"><p>${esc(kindPlace(c))}</p>${primaryCta(c)}</div></div></section>`
  }

  if (c.template === 'poster' || c.template === 'sampul') {
    const f = fitName(title, 'bigshoulders', { upper: true, maxLines: 3, cap: 230, minPhone: 54 })
    return `<section class="hero on-field"><div class="wrap"><h1 class="fit ${f.className}">${fitSpans(f.lines)}</h1><div class="row"><span>${esc(kindLabel)}</span><span>${esc(placeLabel)}</span></div>${primaryCta(c, 'btn btn-start')}</div></section>`
  }

  if (c.template === 'tanah') {
    const f = fitName(title, 'newsreader', { track: -0.025, maxLines: 3, cap: 128 })
    const svg = heroMapSvg(placeSlugs)
    return `<section class="hero on-field">${svg}<div class="wrap"><h1 class="fit ${f.className}">${fitSpans(f.lines)}</h1><p class="kind">${esc(kindPlace(c))}</p>${primaryCta(c)}</div></section>`
  }

  if (c.template === 'pesisir') {
    const f = fitName(title, 'schibsted', { track: -0.045, maxLines: 3, cap: 116, fill: 92 })
    const svg = ringMapSvg(placeSlugs)
    return `<section class="hero">${svg}<div class="wrap"><h1 class="fit ${f.className}">${fitSpans(f.lines)}</h1><p class="kind">${esc(kindPlace(c))}</p>${primaryCta(c, 'btn btn-start')}</div></section>`
  }

  if (c.template === 'kampus') {
    const short = c.page.config.shortName?.trim() || title.split(/\s+/)[0] || title
    const f = fitName(short, 'schibsted', { track: -0.06, maxLines: 1, cap: 420 })
    return `<section class="hero on-field"><div class="wrap"><span class="kind">${esc(kindPlace(c))}</span><div><h1 class="fit ${f.className}" aria-label="${esc(title)}"><span aria-hidden="true">${esc(f.lines[0])}</span></h1><p class="full">${esc(title)}</p>${primaryCta(c, 'btn btn-gap')}</div></div></section>`
  }

  if (c.template === 'gereja') {
    const f = fitName(title, 'cormorant', { track: -0.01, maxLines: 3, cap: 96, fill: 90 })
    const archContent = cover ? img(cover, '', true) : ''
    return `<section class="hero"><div class="wrap"><div class="arch" aria-hidden="true">${archContent}</div><h1 class="fit ${f.className}">${fitSpans(f.lines)}</h1><p class="kind">${esc(kindPlace(c))}</p>${primaryCta(c)}</div></section>`
  }

  // bahasa
  const heroWords = c.snap.kamusHero?.words ?? []
  if (heroWords.length) {
    const pick = heroWords[Math.abs(jayapuraDayIndex(c.now)) % heroWords.length]
    const alpha = (c.snap.kamusHero?.alphabet ?? []).slice(0, 32).join(' ')
    return `<section class="hero"><div class="wrap"><div class="spec"><span class="w">${esc(pick.lemma)}</span><span class="m">Kata hari ini dari Kamus komunitas. Arti kata ini adalah ${esc(pick.gloss)}.</span>${alpha ? `<span class="abc">${esc(alpha)}</span>` : ''}</div><h1>${esc(title)}</h1><p class="kind">${esc(kindPlace(c))}</p>${primaryCta(c)}</div></section>`
  }
  const f = fitName(title, 'literata', { track: -0.02, maxLines: 3, cap: 116 })
  return `<section class="hero"><div class="wrap"><h1 class="fit ${f.className}">${fitSpans(f.lines)}</h1><p class="kind">${esc(kindPlace(c))}</p>${primaryCta(c)}</div></section>`
}

const blocks: Record<SitusBlock['type'], (c: Ctx, b: SitusBlock) => string> = {
  hero(c, b) {
    return renderHero(c, b as Extract<SitusBlock, { type: 'hero' }>)
  },
  wilayah(c, b) {
    if (!c.wilayah) return ''
    const svg = locatorSvg(c.snap.lembaga.places.map((p) => p.slug))
    if (!svg) return ''
    const wTitle = c.wilayah.wilayahNames.join(' dan ')
    const sub = c.wilayah.regencyTitle ?? ''
    const contestedNote = c.wilayah.contested
      ? ' Kabupaten ini berada di pertemuan dua wilayah acuan pemerintah.'
      : ''
    return `${heading(b)}<div class="wil"><div><p class="wname">${esc(wTitle)}</p>${sub ? `<p class="mt-16 fw-600">${esc(sub)}</p>` : ''}<p class="note mt-12">${esc(WILAYAH_CAVEAT + contestedNote)}</p></div>${svg}</div>`
  },
  tentang(c, b) {
    const l = c.snap.lembaga
    const hasFacts = Boolean(l.jenis || l.places.length || l.languages.length || c.wilayah || l.recognition?.length)
    if (!l.about.trim() && !hasFacts) return ''
    const paras = l.about.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
    const lead = paras[0] ? `<p class="lead">${esc(paras[0]).replace(/\n/g, '<br>')}</p>` : ''
    const rest = paras.slice(1).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('')
    const cols = l.about.trim() ? `<div class="cols">${lead}${rest ? `<div class="prose">${rest}</div>` : '<div></div>'}</div>` : ''
    const recog = (l.recognition ?? []).slice(0, 2).map((r) => {
      const safe = contactHref(r.source)
      return `<div><dt>Diakui oleh</dt><dd>${esc(r.by)}<span class="src">${safe ? `<a href="${esc(safe)}" rel="noreferrer">Sumber</a>` : esc(r.source)}</span></dd></div>`
    }).join('')
    const facts = [
      l.jenis ? `<div><dt>Jenis</dt><dd>${esc(l.jenis)}</dd></div>` : '',
      l.places.length ? `<div><dt>Tempat</dt><dd>${l.places.map((p) => `<a href="${esc(etnos(c, '/wiki/' + encodeURIComponent(p.slug)))}">${esc(p.title)}</a>`).join(', ')}</dd></div>` : '',
      c.wilayah ? `<div><dt>Wilayah adat</dt><dd>${esc(c.wilayah.wilayahNames.join(' / '))}</dd></div>` : '',
      l.languages.length ? `<div><dt>Bahasa</dt><dd>${l.languages.map((p) => `<a href="${esc(etnos(c, '/wiki/' + encodeURIComponent(p.slug)))}">${esc(p.title)}</a>`).join(', ')}</dd></div>` : '',
      recog,
    ].join('')
    return `${heading(b)}<div class="tentang">${cols}${facts ? `<dl class="facts">${facts}</dl>` : ''}</div>`
  },
  acara(c, b) {
    const events = c.snap.events ?? []
    if (!events.length) return ''
    const limit = (b as Extract<SitusBlock, { type: 'acara' }>).limit ?? 6
    const rows = events.slice(0, limit).map((e) => {
      const d = shortDate(e.startsAt)
      return `<li><a href="${esc(etnos(c, '/square/' + encodeURIComponent(e.id)))}"><span class="d">${esc(d.day)}<small>${esc(d.month)} ${esc(d.year)}</small></span><span><strong>${esc(e.title)}</strong>${e.location ? `<span class="muted">${esc(e.location)}</span>` : ''}</span></a></li>`
    })
    return `${heading(b)}<ul class="acara">${rows.join('')}</ul>`
  },
  kegiatan(c, b) {
    if (!c.snap.posts.length) return ''
    const useFeature = c.template === 'sampul' && !!c.snap.posts[0].image
    const lead = useFeature ? c.snap.posts[0] : null
    const rest = useFeature ? c.snap.posts.slice(1) : c.snap.posts
    const featHtml = lead
      ? `<a class="feature" href="${esc(etnos(c, '/square/' + encodeURIComponent(lead.id)))}">${img(lead.image!, '', false)}<span><strong>${esc(lead.title)}</strong><span class="meta muted block-meta">${esc(date(lead.created))} · ${esc(lead.community.title)}</span></span></a>`
      : ''
    const rows = rest.map((p) => `<li><a href="${esc(etnos(c, '/square/' + encodeURIComponent(p.id)))}"><span><strong>${esc(p.title)}</strong><span class="meta">${esc(date(p.created))} · ${esc(p.community.title)}</span></span>${p.image ? img(p.image, '') : ''}</a></li>`)
    return `${heading(b)}${featHtml}${rows.length ? `<ol class="rows">${rows.join('')}</ol>` : ''}<p class="mt-12"><a class="link" href="${esc(c.lembagaHref)}">Kegiatan lain di etnos ${ARROW}</a></p>`
  },
  galeri(c, b) {
    if (!c.snap.gallery.length) return ''
    return `${heading(b)}<ul class="gal">${c.snap.gallery.map((p) => `<li>${img(p, '')}</li>`).join('')}</ul>`
  },
  publikasi(c, b) {
    const items = [
      ...(c.snap.entry ? [{ href: '/wiki/' + encodeURIComponent(c.snap.entry.slug), title: c.snap.entry.title, note: 'Entri ensiklopedia etnos' }] : []),
      ...(c.snap.books ?? []).map((bk) => ({
        href: `/cetak/${bk.kind}/${encodeURIComponent(bk.communityId)}`,
        title: bk.title,
        note: bk.subtitle,
      })),
      ...c.snap.pages.map((p) => ({ href: '/wiki/' + encodeURIComponent(p.id), title: p.title, note: 'Halaman ensiklopedia komunitas' })),
    ]
    if (!items.length) return ''
    return `<div class="pubwrap">${heading(b)}<ul class="pub">${items.map((i) => `<li><a href="${esc(etnos(c, i.href))}"><strong>${esc(i.title)}</strong>${ARROW}<span class="k">${esc(i.note)}</span></a></li>`).join('')}</ul></div>`
  },
  komunitas(c, b) {
    if (!c.snap.communities.length) return ''
    const names = c.snap.communities
      .map((m) => `<a href="${esc(etnos(c, '/communities/' + encodeURIComponent(m.id)))}">${esc(m.title)}</a>`)
      .join('<span class="sep">, </span>')
    return `${heading(b)}<p class="names">${names}</p><p class="muted mt-18">Komunitas ini terbuka di etnos. Siapa saja bisa membaca, dan anggota bisa ikut menulis.</p>`
  },
  kios(c, b) {
    const k = c.snap.kios
    if (!k || !k.items.length) return ''
    const items = k.items.map(
      (i) => `<li><a href="${esc(etnos(c, '/square/' + encodeURIComponent(i.id)))}"><strong>${esc(i.title)}</strong><span class="p">${i.price === null ? 'Tanya harga' : esc(rupiah(i.price)) + (i.unit ? ` per ${esc(i.unit)}` : '')}</span></a></li>`,
    )
    const contactNote = k.whatsapp
      ? `Pesan lewat <a href="https://wa.me/${esc(k.whatsapp)}" rel="noreferrer">WhatsApp</a> atau Kirim pesan di etnos.`
      : 'Pesan lewat Kirim pesan di etnos.'
    return `${heading(b)}<ul class="menu">${items.join('')}</ul><p class="muted mt-12">${contactNote} Pembayaran tidak lewat etnos.</p>`
  },
  kontak(c, b) {
    const l = c.snap.lembaga
    if (!l.contacts.length && !l.website && !l.whatsapp) return ''
    const phone = l.contacts.find((x: Contact) => contactHref(x.value).startsWith('tel:'))
    const mainLabel = l.whatsapp ? '+' + l.whatsapp : phone?.value || l.website.replace(/^https:\/\/(www\.)?/, '') || l.contacts[0]?.value || ''
    const mainHref = l.whatsapp ? 'https://wa.me/' + l.whatsapp : phone ? contactHref(phone.value) : l.website || contactHref(l.contacts[0]?.value ?? '')
    const rest: string[] = []
    for (const x of l.contacts) {
      if (phone && x === phone && !l.whatsapp) continue
      const href = contactHref(x.value)
      rest.push(`<div><dt>${esc(x.label)}</dt><dd>${href ? `<a href="${esc(href)}"${href.startsWith('https:') ? ' rel="noreferrer"' : ''}>${esc(x.value)}</a>` : esc(x.value)}</dd></div>`)
    }
    if (l.website && mainHref !== l.website) {
      rest.push(`<div><dt>Situs web</dt><dd><a href="${esc(l.website)}" rel="noreferrer">${esc(domain(l.website))}</a></dd></div>`)
    }
    const bigHtml = mainHref
      ? `<a class="big" href="${esc(mainHref)}"${mainHref.startsWith('https:') ? ' rel="noreferrer"' : ''}>${esc(mainLabel)}</a>`
      : `<p class="big">${esc(mainLabel)}</p>`
    return `${heading(b)}${bigHtml}${rest.length ? `<dl>${rest.join('')}</dl>` : ''}`
  },
  tautan(c, b) {
    const items = (b as Extract<SitusBlock, { type: 'tautan' }>).items ?? []
    const valid = items.filter((item) => /^https:\/\/[^\s"'<>]+$/.test(item.url) && item.label.trim())
    if (!valid.length) return ''
    const cards = valid
      .map(
        (item) =>
          `<li class="bento-card${item.primary ? ' primary' : ''}"><a href="${esc(item.url)}" rel="noreferrer"><span class="bt-copy"><strong>${esc(item.label.trim())}</strong>${item.note?.trim() ? `<span class="bt-note">${esc(item.note.trim())}</span>` : ''}</span>${ARROW}</a></li>`,
      )
      .join('')
    return `${heading(b)}<ul class="bento-links">${cards}</ul>`
  },
}

export type SitusRouteSubpage = '' | 'karya' | 'pustaka' | 'kontak'

const SUBPAGE_BLOCKS: Record<Exclude<SitusRouteSubpage, ''>, ReadonlySet<SitusBlock['type']>> = {
  karya: new Set(['kegiatan', 'acara', 'galeri', 'kios', 'tautan']),
  pustaka: new Set(['publikasi', 'tentang', 'wilayah']),
  kontak: new Set(['kontak', 'tautan', 'komunitas', 'wilayah']),
}

const SUBPAGE_COPY = {
  id: {
    home: 'Beranda',
    karya: 'Karya',
    pustaka: 'Pustaka',
    kontak: 'Kontak',
    karyaDesc: 'Kegiatan, acara, galeri, dan karya publik dari lembaga ini.',
    pustakaDesc: 'Publikasi, halaman ensiklopedia, dan catatan publik lembaga ini.',
    kontakDesc: 'Alamat resmi, tautan penting, dan komunitas terbuka lembaga ini.',
    partOf: 'Bagian dari',
    orgPage: 'Halaman lembaga',
    moreTitle: 'Lebih banyak di',
    moreBody: (title: string, site: string) =>
      `Kegiatan, komunitas dan kabar terbaru ${title} ada di halaman lembaga di ${site}. Siapa saja bisa membacanya tanpa akun.`,
    openOrg: 'Buka halaman lembaga',
    footerText: (title: string, site: string) => `Isi situs ini diambil dari data publik ${title} di ${site}.`,
    draftStatus: 'Pratinjau draf (belum terbit)',
    skip: 'Langsung ke isi',
  },
  en: {
    home: 'Home',
    karya: 'Work',
    pustaka: 'Library',
    kontak: 'Contact',
    karyaDesc: 'Public activities, events, gallery, and published work from this organization.',
    pustakaDesc: 'Public encyclopedia pages, publications, and community books from this organization.',
    kontakDesc: 'Official contacts, key links, and open communities of this organization.',
    partOf: 'Part of',
    orgPage: 'Organization page',
    moreTitle: 'More on',
    moreBody: (title: string, site: string) =>
      `Activities, communities, and updates from ${title} are available on its organization page on ${site}. Anyone can read without an account.`,
    openOrg: 'Open organization page',
    footerText: (title: string, site: string) => `This site is rendered from public records of ${title} on ${site}.`,
    draftStatus: 'Draft preview (unpublished)',
    skip: 'Skip to content',
  },
} as const

export function normalizeSitusSubpage(raw?: string | null): SitusRouteSubpage {
  if (raw === 'karya' || raw === 'pustaka' || raw === 'kontak') return raw
  return ''
}

export function renderSitus(page: SitusPage, o: RenderOptions) {
  const snap = page.snapshot
  const l = snap.lembaga
  const config = page.config
  const now = o.now ?? Date.now()
  const subpath = normalizeSitusSubpage(o.subpath)
  const lang: 'id' | 'en' = config.bilingual && o.lang === 'en' ? 'en' : 'id'
  const copy = SUBPAGE_COPY[lang]
  const basePath = (o.basePath ?? '').replace(/\/+$/, '')
  const draftQuery = page.draft ? 'versi=draf' : ''
  const routeHref = (targetSub: SitusRouteSubpage, targetLang: 'id' | 'en' = lang) => {
    const pathPart = targetSub ? `${basePath}/${targetSub}` : (basePath || '/')
    const params: string[] = []
    if (draftQuery) params.push(draftQuery)
    if (config.bilingual && targetLang === 'en') params.push('lang=en')
    else if (config.bilingual && targetLang === 'id' && o.lang === 'en') params.push('lang=id')
    return params.length ? `${pathPart}?${params.join('&')}` : pathPart
  }

  const wilayah = resolveWilayah(l.places.map((p) => p.slug))
  const template = resolveTemplateId(config.template, {
    jenisSlug: l.jenisSlug,
    hasCover: Boolean(l.cover),
    wilayahSlugs: wilayah?.wilayahSlugs ?? [],
  })
  const meta = templateMeta(template)
  const displayFont = DISPLAY_FONT_META[meta.displayFont]
  const c: Ctx = { page, snap, o, lembagaHref: o.origin + '/groups/' + encodeURIComponent(l.id), template, wilayah, now }

  const activeBlocks = subpath
    ? config.blocks.filter((b) => SUBPAGE_BLOCKS[subpath].has(b.type))
    : config.blocks

  const rendered = activeBlocks.map((b) => ({ b, html: blocks[b.type](c, b) })).filter((x) => x.html)
  const shown = new Set(rendered.map((x) => x.b.id))
  const nav = (config.navigation ?? [])
    .filter((n) => shown.has(n.block) && rendered.find((x) => x.b.id === n.block)?.b.type !== 'hero')
    .slice(0, 4)

  const enabledPages = config.pages?.length ? config.pages : (['karya', 'pustaka', 'kontak'] as const)
  const multiPageLinks = [
    { sub: '' as const, label: copy.home },
    ...enabledPages.map((p) => ({ sub: p, label: copy[p] })),
  ]
  const subpagesHtml = `<nav class="subpages" aria-label="Halaman situs">${multiPageLinks
    .map(
      (item) =>
        `<a href="${esc(routeHref(item.sub))}"${subpath === item.sub ? ' aria-current="page"' : ''}>${esc(item.label)}</a>`,
    )
    .join('')}${
    config.bilingual
      ? `<a class="lang-switch" href="${esc(routeHref(subpath, lang === 'id' ? 'en' : 'id'))}" hreflang="${lang === 'id' ? 'en' : 'id'}">${lang === 'id' ? 'EN' : 'ID'}</a>`
      : ''
  }</nav>`

  const subheadHtml = subpath
    ? `<section class="subhead"><div class="wrap"><h1>${esc(copy[subpath])}</h1><p>${esc(
        subpath === 'karya' ? copy.karyaDesc : subpath === 'pustaka' ? copy.pustakaDesc : copy.kontakDesc,
      )}</p></div></section>`
    : ''

  const body = rendered
    .map(({ b, html }) => (b.type === 'hero' ? html : `<section class="blk b-${b.type}" id="${esc(b.id)}"><div class="wrap">${html}</div></section>`))
    .join('\n')

  const lebih = `<section class="lebih"><div class="wrap"><div><h2>${esc(copy.moreTitle)} ${esc(o.siteName)}</h2><p class="mt-14">${esc(copy.moreBody(l.title, o.siteName))}</p></div><a class="btn" href="${esc(c.lembagaHref)}">${esc(copy.openOrg)} ${ARROW}</a></div></section>`
  const footFit = fitName(l.title, meta.displayFont, {
    track: template === 'poster' ? 0 : -0.025,
    upper: template === 'poster',
    maxLines: 2,
    cap: 150,
  })
  const footNameHtml = `<p class="fn fit ${footFit.className}">${fitSpans(footFit.lines)}</p>`

  const description = (l.description || l.about).replace(/\s+/g, ' ').trim().slice(0, 200)
  const shareImage = l.cover ? o.origin + '/v1/media/' + l.cover.id : l.logo ? o.origin + '/v1/groups/' + l.id + '/logo' : ''
  const classes = ['t-' + template, 'c-' + config.theme.primary].join(' ')
  const hasHero = !subpath && rendered.some((x) => x.b.type === 'hero')
  const updatedText = page.published ? `Diperbarui ${esc(date(page.published))}. ` : ''
  const pageTitle = subpath ? `${copy[subpath]} · ${l.title}` : l.title

  return `<!doctype html>
<html lang="${lang}" class="${esc(classes)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(pageTitle)}</title>
${description ? `<meta name="description" content="${esc(description)}">` : ''}
<link rel="canonical" href="${esc(o.canonical)}">
<link rel="preload" as="font" type="font/woff2" href="/fonts/situs/geist.woff2" crossorigin>
<link rel="preload" as="font" type="font/woff2" href="/fonts/situs/${esc(displayFont.file)}" crossorigin>
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(pageTitle)}">
${description ? `<meta property="og:description" content="${esc(description)}">` : ''}
<meta property="og:url" content="${esc(o.canonical)}">
<meta property="og:site_name" content="${esc(l.title)}">
${shareImage ? `<meta property="og:image" content="${esc(shareImage)}">` : ''}
<meta name="twitter:card" content="${l.cover ? 'summary_large_image' : 'summary'}">
${page.draft ? '<meta name="robots" content="noindex, nofollow">' : ''}
<link rel="stylesheet" href="${SITUS_STYLE_PATH}?v=${esc(o.styleVersion)}">
</head>
<body class="${esc(classes)}">
<a class="skip" href="#isi">${esc(copy.skip)}</a>
<div class="bar"><div class="wrap"><a href="${esc(o.origin)}">${esc(copy.partOf)}&nbsp;<b>${esc(o.siteName)}</b></a>${page.draft ? `<span class="uji" role="status">${esc(copy.draftStatus)}</span>` : ''}<a class="bar-right" href="${esc(c.lembagaHref)}">${esc(copy.orgPage)} ${ARROW}</a></div></div>
<header class="head"><div class="wrap"><a class="nm" href="${esc(routeHref(''))}">${logo(c, 'brand-logo')}<span>${esc(l.title)}</span></a>${subpagesHtml}${!subpath && nav.length ? `<nav aria-label="Bagian situs">${nav.map((n) => `<a href="#${esc(n.block)}">${esc(n.label)}</a>`).join('')}</nav>` : ''}</div></header>
<main id="isi">
${subpath ? subheadHtml : hasHero ? '' : `<div class="wrap plain-title"><h1>${esc(l.title)}</h1></div>`}
${body}
${lebih}
</main>
<footer class="foot"><div class="wrap">${footNameHtml}<p>${updatedText}${esc(copy.footerText(l.title, o.siteName))} <a href="${esc(c.lembagaHref)}">${esc(copy.partOf)} ${esc(o.siteName)}</a></p></div></footer>
</body>
</html>
`
}
