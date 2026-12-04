/**
 * Reading event details from Indonesian conversation (docs/plan/events-2026-12-04.md).
 *
 * Pure code: no clock, no model, no database. Every date and time is read relative to the time the
 * reply was written, in WIT (Asia/Jayapura, UTC+9, no daylight saving). When a reply can be read two
 * ways, the answer is `unclear` (the card shows *belum jelas* and asks); it is never a guess.
 */

export const WIT_OFFSET_MS = 9 * 3600000
const DAY = 86400000

export type Ymd = { y: number; m: number; d: number }
export type Hm = { h: number; min: number }
export type Period = 'pagi' | 'siang' | 'sore' | 'malam'
/** What one reply says about one field. */
export type Read<T> = { state: 'found'; value: T } | { state: 'unclear' } | { state: 'none' }

const none = { state: 'none' } as const
const unclear = { state: 'unclear' } as const
const found = <T>(value: T): Read<T> => ({ state: 'found', value })

/** The calendar date in WIT of an instant. */
export function witDate(ms: number): Ymd {
  const d = new Date(ms + WIT_OFFSET_MS)
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }
}
/** Day of the week in WIT, 0 for Sunday. */
export function witWeekday(ymd: Ymd) { return new Date(Date.UTC(ymd.y, ymd.m - 1, ymd.d)).getUTCDay() }
export function addDays(ymd: Ymd, n: number): Ymd {
  const d = new Date(Date.UTC(ymd.y, ymd.m - 1, ymd.d) + n * DAY)
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }
}
/** The instant of a WIT date and clock time. */
export function witInstant(ymd: Ymd, hm: Hm = { h: 0, min: 0 }) { return Date.UTC(ymd.y, ymd.m - 1, ymd.d, hm.h, hm.min) - WIT_OFFSET_MS }
export const ymdText = (v: Ymd) => `${v.y}-${String(v.m).padStart(2, '0')}-${String(v.d).padStart(2, '0')}`
export const hmText = (v: Hm) => `${String(v.h).padStart(2, '0')}:${String(v.min).padStart(2, '0')}`
export function parseYmd(raw: unknown): Ymd | null {
  const m = typeof raw === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw) : null
  if (!m) return null
  const v = { y: +m[1], m: +m[2], d: +m[3] }
  return validDate(v) ? v : null
}
export function parseHm(raw: unknown): Hm | null {
  const m = typeof raw === 'string' ? /^(\d{2}):(\d{2})$/.exec(raw) : null
  if (!m || +m[1] > 23 || +m[2] > 59) return null
  return { h: +m[1], min: +m[2] }
}
function validDate(v: Ymd) {
  if (v.y < 2000 || v.y > 2100 || v.m < 1 || v.m > 12 || v.d < 1) return false
  return v.d <= new Date(Date.UTC(v.y, v.m, 0)).getUTCDate()
}
const same = (a: Ymd, b: Ymd) => a.y === b.y && a.m === b.m && a.d === b.d
const before = (a: Ymd, b: Ymd) => Date.UTC(a.y, a.m - 1, a.d) < Date.UTC(b.y, b.m - 1, b.d)

/** Lowercase text with markdown links reduced to their label and Aksara mentions removed. */
export function plain(text: string) {
  return text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/@aksara\b/gi, ' ')
    .replace(/[’`]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

const MONTHS: Record<string, number> = {
  januari: 1, jan: 1, februari: 2, feb: 2, pebruari: 2, maret: 3, mar: 3, april: 4, apr: 4, mei: 5, juni: 6, jun: 6,
  juli: 7, jul: 7, agustus: 8, agu: 8, agt: 8, ags: 8, agus: 8, september: 9, sep: 9, sept: 9, oktober: 10, okt: 10,
  november: 11, nov: 11, nopember: 11, desember: 12, des: 12,
}
const WEEKDAYS: Record<string, number> = { minggu: 0, ahad: 0, senin: 1, selasa: 2, rabu: 3, kamis: 4, jumat: 5, "jum'at": 5, sabtu: 6 }
const MONTH_WORDS = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|')
const VAGUE = new RegExp(String.raw`\b(minggu|pekan|bulan) depan\b|\bbesok[- ]?besok\b|\bbesok2\b|\bbesok lusa\b|\bkapan[- ]kapan\b|\bakhir (minggu|pekan|bulan)\b|\b(tanggal|tgl\.?) \d{1,2}\b(?! ?(?:[/-] ?\d|(?:${MONTH_WORDS})\b))`)

/** The event date a reply names, relative to the reply's own time. */
export function readDate(text: string, writtenAt: number): Read<Ymd> {
  const t = plain(text), today = witDate(writtenAt)
  const values: Ymd[] = []
  let doubt = false
  // Words that name a time but not a day: the thread still has to say which day.
  if (VAGUE.test(t)) doubt = true
  if (/\b(hari ini|malam ini|sore ini|siang ini|pagi ini|nanti (pagi|siang|sore|malam))\b/.test(t)) values.push(today)
  if (/\bbesok\b/.test(t) && !/\bbesok[- ]?besok\b|\bbesok2\b|\bbesok lusa\b/.test(t)) values.push(addDays(today, 1))
  if (/\blusa\b/.test(t) && !/\bbesok lusa\b/.test(t)) values.push(addDays(today, 2))
  const explicit: Ymd[] = []
  for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2})\\s*(?:-\\s*)?(${MONTH_WORDS})\\b\\.?(?:\\s*(\\d{4})\\b)?`, 'g'))) {
    const v = dated(+m[1], MONTHS[m[2]], m[3] ? +m[3] : null, today)
    if (v) explicit.push(v); else doubt = true
  }
  for (const m of t.matchAll(/(?<![\d.:/-])(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?(?![\d/])/g)) {
    const year = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : null
    const v = dated(+m[1], +m[2], year, today)
    if (v) explicit.push(v); else doubt = true
  }
  // "12 atau 13 Desember", "12-13 Desember": more than one day.
  if (new RegExp(String.raw`\b\d{1,2}\s*(?:atau|dan|,|-|–|sampai|s/d)\s*\d{1,2}\s*(?:${MONTH_WORDS})\b`).test(t)) doubt = true
  values.push(...explicit)
  for (const m of t.matchAll(/\b(hari )?(minggu|ahad|senin|selasa|rabu|kamis|jumat|jum'at|sabtu)\b( (?:ini|depan|lalu|kemarin|kemaren))?( (?:pagi|siang|sore|malam))?/g)) {
    const [, hari, name, qualifier = '', period = ''] = m
    // "minggu" is also "week": it names Sunday only as "hari minggu", or "minggu pagi" and the like.
    if (name === 'minggu' && !hari && !period && !/^,? ?\d/.test(t.slice(m.index + m[0].length))) continue
    const q = qualifier.trim()
    if (q === 'lalu' || q === 'kemarin' || q === 'kemaren') continue
    const want = WEEKDAYS[name], gap = (want - witWeekday(today) + 7) % 7
    if (explicit.length) { if (!explicit.some(v => witWeekday(v) === want)) doubt = true; continue }
    // "Sabtu depan" said on a Saturday is a week away; said on another day it can mean either Saturday.
    if (q === 'depan') { if (gap === 0) values.push(addDays(today, 7)); else doubt = true; continue }
    values.push(addDays(today, gap))
  }
  if (doubt) return unclear
  const distinct = values.filter((v, i) => values.findIndex(w => same(v, w)) === i)
  if (distinct.length > 1) return unclear
  return distinct.length ? found(distinct[0]) : none
}
function dated(d: number, m: number, year: number | null, today: Ymd): Ymd | null {
  if (year !== null) { const v = { y: year, m, d }; return validDate(v) ? v : null }
  const v = { y: today.y, m, d }
  if (!validDate({ ...v, y: 2028 })) return null
  // Without a year, the next such date on or after the day the reply was written.
  const next = before(v, today) ? { ...v, y: today.y + 1 } : v
  return validDate(next) ? next : null
}

const PERIOD = /\b(pagi|siang|sore|malam)\b/g
/** The part of day a reply names on its own ("besok sore"), for a bare hour in a later reply. */
export function readPeriod(text: string): Period | null | 'unclear' {
  const t = plain(text).replace(/\b(selamat|tadi|kemarin|kemaren|semalam) (pagi|siang|sore|malam)\b/g, ' ')
  const all = [...new Set([...t.matchAll(PERIOD)].map(m => m[1] as Period))]
  return all.length === 1 ? all[0] : all.length ? 'unclear' : null
}
/** A clock hour said with a part of day, in 24-hour time, or null when the pair does not fit. */
export function withPeriod(h: number, min: number, period: Period): Hm | null {
  if (period === 'pagi') return h >= 1 && h <= 11 ? { h, min } : null
  if (period === 'siang') return h === 11 || h === 12 ? { h, min } : h >= 1 && h <= 3 ? { h: h + 12, min } : h >= 13 && h <= 15 ? { h, min } : null
  if (period === 'sore') return h >= 2 && h <= 6 ? { h: h + 12, min } : h >= 14 && h <= 18 ? { h, min } : null
  return h >= 6 && h <= 11 ? { h: h + 12, min } : h >= 18 && h <= 23 ? { h, min } : null
}

type Mention = { h: number; min: number; dotted: boolean; period: Period | null; end: boolean; zone: boolean }
const TIME = String.raw`(\d{1,2})(?:[.:](\d{2}))?`
const PERIOD_AFTER = String.raw`(?:\s*(?:an\b)?\s*(pagi|siang|sore|malam))?`
const ZONE = String.raw`(?:\s*(wib|wita|wit)\b)?`

/** Start and end clock times a reply names. `context` is the part of day said earlier in the thread. */
export function readTimes(text: string, context: Period | null = null): { start: Read<Hm>; end: Read<Hm> } {
  const t = plain(text).replace(/\b(selamat|tadi|kemarin|kemaren|semalam) (pagi|siang|sore|malam)\b/g, ' ')
  const mentions: Mention[] = []
  let doubt = false
  let rest = t
  // Ranges first: "jam 5-9 malam", "17.00-21.00", "jam 5 sampai jam 9 malam".
  const range = new RegExp(String.raw`(?:\b(jam|pukul|pkl\.?)\s*)?(?<![\d.:/-])${TIME}(?:an)?${PERIOD_AFTER}${ZONE}\s*(?:-|–|sampai|sampe|hingga|s\.?\s?d\.?|s/d)\s*(?:jam\s*|pukul\s*)?${TIME}(?![\d/]|[.:]\d)${PERIOD_AFTER}${ZONE}`, 'g')
  rest = rest.replace(range, (whole, word, h1, m1, p1, z1, h2, m2, p2, z2) => {
    // Without "jam" or minutes on both sides, "5-7" may be a count or a date.
    if (!word && (m1 === undefined || m2 === undefined)) return whole
    const a = mention(h1, m1, p1, z1, false), b = mention(h2, m2, p2, z2, true)
    if (!a || !b) { doubt = true; return ' ' }
    if (!a.period && b.period) a.period = b.period
    mentions.push(a, b)
    return ' '
  })
  const single = new RegExp(String.raw`(?:\b(sampai|sampe|hingga|selesai|s/d|s\.d\.?)\s*)?(?:\b(jam|pukul|pkl\.?)\s*)?(?<![\d.:/-])${TIME}(?![\d/]|[.:]\d)(?:an)?${PERIOD_AFTER}${ZONE}`, 'g')
  for (const m of rest.matchAll(single)) {
    const [, until, word, h, min, period, zone] = m
    if (!word && min === undefined) continue
    const v = mention(h, min, period, zone, !!until)
    if (!v) { doubt = true; continue }
    mentions.push(v)
  }
  const own = readPeriod(t)
  const resolve = (v: Mention): Hm | 'unclear' => {
    if (v.zone) return 'unclear'
    const period = v.period ?? (own === 'unclear' ? null : own) ?? context
    if (v.h > 12 || v.h === 0) {
      if (v.h > 23 || (v.h === 0 && !v.dotted)) return 'unclear'
      if (v.period && !withPeriod(v.h, v.min, v.period)) return 'unclear'
      return { h: v.h, min: v.min }
    }
    if (period) return withPeriod(v.h, v.min, period) ?? 'unclear'
    if (own === 'unclear' && !v.period) return 'unclear'
    // "07.00" and "7.30" are already clock times; a bare "jam 7" could be morning or evening.
    return v.dotted ? { h: v.h, min: v.min } : 'unclear'
  }
  const pick = (list: Mention[]): Read<Hm> => {
    if (!list.length) return none
    const values = list.map(resolve)
    if (values.some(v => v === 'unclear')) return unclear
    const distinct = (values as Hm[]).filter((v, i, all) => all.findIndex(w => w.h === v.h && w.min === v.min) === i)
    return distinct.length === 1 ? found(distinct[0]) : unclear
  }
  if (doubt) return { start: unclear, end: unclear }
  const start = pick(mentions.filter(m => !m.end)), end = pick(mentions.filter(m => m.end))
  return { start, end }
}
function mention(h: string, min: string | undefined, period: string | undefined, zone: string | undefined, end: boolean): Mention | null {
  const hour = +h, minute = min === undefined ? 0 : +min
  if (hour > 24 || minute > 59) return null
  return { h: hour, min: minute, dotted: min !== undefined, period: (period as Period) ?? null, end, zone: !!zone && zone !== 'wit' }
}

const STOP = '(?:jam|pukul|pkl|hari|besok|lusa|nanti|tanggal|tgl|pagi|siang|sore|malam|ya|yah|saja|aja|kah|ka|jadi|dan|atau|sama|untuk|biar|supaya|karena|kalau|kalo|setelah|sebelum|habis|sampai|mulai|ini|itu|sudah|su|to|toh|e|eh|kah|mo|mau|bisa|deng|dengan|tong|kam|ko|sa|kita|kami|kalian|minggu|senin|selasa|rabu|kamis|jumat|sabtu|ahad)'
const PLACE_NOUNS = /^(rumah|gereja|masjid|pantai|lapangan|gedung|kantor|sekolah|kampus|pasar|balai|aula|taman|halaman|jalan|jl\.?|kali|danau|kampung|pondok|honai|para-para|dermaga|pelabuhan|bandara|hotel|kafe|warung|kios|asrama|lapang|tanjung|bukit|gunung)\b/i
/** The place a reply names after "di", "ke", "tempat" or "lokasi", as written. */
export function readPlace(text: string): Read<string> {
  const t = text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/@aksara\b/gi, ' ').replace(/\s+/g, ' ')
  const re = new RegExp(String.raw`(?:^|[\s(])(?:di|ke|tempat(?:nya)?|lokasi(?:nya)?)\s*:?\s+((?:(?!${STOP}\b)[\p{L}\p{N}'’&./-]+)(?:\s+(?!${STOP}\b)[\p{L}\p{N}'’&./-]+){0,5})`, 'giu')
  const places: string[] = []
  for (const m of t.matchAll(re)) {
    const raw = m[1].replace(/[.,/-]+$/, '').trim()
    if (!raw || /^(sini|situ|sana|mana|atas|bawah|dalam|luar|depan|belakang|samping|tengah|antara|grup|group|wa|whatsapp|acara|sebelah)$/i.test(raw.split(' ')[0])) continue
    if (!/[\p{Lu}\d]/u.test(raw) && !PLACE_NOUNS.test(raw)) continue
    places.push(raw)
  }
  const distinct = [...new Set(places.map(p => p.toLocaleLowerCase('id')))]
  if (distinct.length > 1) return unclear
  return places.length ? found(places[places.length - 1]) : none
}

/** A short title from the opening post: its own title, else its first sentence, tidied. */
export function titleFrom(title: string | undefined, text: string): string | null {
  if (title?.trim()) return title.trim().slice(0, 120)
  const first = text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/@aksara\b/gi, ' ').split(/\n|(?<=[.!?])\s/)[0] ?? ''
  let out = first.replace(/[*_#>`~]/g, '').replace(/\s+/g, ' ').trim()
  out = out.replace(/^(gimana|bagaimana|bgmn) kalau\s+|^(ayo|yuk|mari|kuy)\s+|^(tong|kita|kam|kami)\s+/i, '')
  out = out.replace(/^(tong|kita|kam|kami)\s+/i, '')
  // The day and time have their own fields: "bakar-bakar di Base-G hari Sabtu jam 5" keeps "bakar-bakar di Base-G".
  out = out.replace(new RegExp(String.raw`\s+(?:(?:pada\s+)?(?:hari|besok|lusa|nanti|jam|pukul|pkl|tanggal|tgl|minggu depan|malam ini|sore ini|siang ini|pagi ini)\b|\d{1,2}[.:]\d{2}\b|(?:${Object.keys(WEEKDAYS).join('|')})\b).*$`, 'i'), '')
  out = out.replace(/[?!.,\s]+$/, '')
  if (!out) return null
  if (out.length > 80) out = out.slice(0, 80).replace(/\s+\S*$/, '')
  return out.charAt(0).toLocaleUpperCase('id') + out.slice(1)
}

export type EventIntent = { kind: 'draft' } | { kind: 'list'; from: Ymd; days: number; label: string }
const EVENT_WORD = String.raw`(?:acara|event|agenda|kegiatan)(?:nya)?`
/** Whether a post that mentions Aksara asks it to list events or to draft one. */
export function eventIntent(text: string, writtenAt: number): EventIntent | null {
  if (!/@aksara\b/i.test(text)) return null
  const t = plain(text)
  if (new RegExp(String.raw`\b(bikin|bikinkan|bikinin|buat|buatkan|buatin|siapkan|siapin|catat|catatkan|jadikan|susun|susunkan|rapikan)\b[^.?!\n]{0,30}\b${EVENT_WORD}\b`).test(t)) return { kind: 'draft' }
  if (!new RegExp(String.raw`\b${EVENT_WORD}\b`).test(t)) return null
  if (!/\b(apa|ada|mana|kapan|daftar|lihat|cek|info)\b|\?/.test(t)) return null
  const today = witDate(writtenAt)
  if (/\bhari ini\b|\bmalam ini\b|\bnanti malam\b/.test(t)) return { kind: 'list', from: today, days: 1, label: 'hari ini' }
  if (/\bbesok\b/.test(t)) return { kind: 'list', from: addDays(today, 1), days: 1, label: 'besok' }
  if (/\blusa\b/.test(t)) return { kind: 'list', from: addDays(today, 2), days: 1, label: 'lusa' }
  if (/\b(minggu|pekan) ini\b/.test(t)) return { kind: 'list', from: today, days: 7, label: 'minggu ini' }
  if (/\b(minggu|pekan) depan\b/.test(t)) return { kind: 'list', from: addDays(today, 7 - ((witWeekday(today) + 6) % 7)), days: 7, label: 'minggu depan' }
  if (/\bbulan ini\b/.test(t)) {
    const last = new Date(Date.UTC(today.y, today.m, 0)).getUTCDate()
    return { kind: 'list', from: today, days: last - today.d + 1, label: 'bulan ini' }
  }
  const day = readDate(text, writtenAt)
  if (day.state === 'found') return { kind: 'list', from: day.value, days: 1, label: 'tanggal ' + day.value.d + ' ' + MONTH_NAMES[day.value.m - 1] }
  return { kind: 'list', from: today, days: 30, label: '' }
}
export const MONTH_NAMES = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
export const DAY_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']

/** One field of a draft, with the reply it came from. */
export type DraftField<T> = { value: T | null; source: string | null; state: 'found' | 'unclear' | 'none' | 'edited' }
export type ThreadPost = { id: string; text: string; title?: string; created: number }
export type ThreadReading = { title: DraftField<string>; date: DraftField<string>; start: DraftField<string>; end: DraftField<string>; place: DraftField<string> }

/** Reads the event in a thread: the opening post first, then each reply in the order written. A later
 * reply that names a field replaces an earlier one; when the latest one is unclear, so is the field. */
export function readThread(posts: ThreadPost[]): ThreadReading {
  const sorted = [...posts].sort((a, b) => a.created - b.created || a.id.localeCompare(b.id))
  const root = sorted[0]
  const field = <T>(): DraftField<T> => ({ value: null, source: null, state: 'none' })
  const out: ThreadReading = { title: field(), date: field(), start: field(), end: field(), place: field() }
  const set = <T>(f: DraftField<T>, r: Read<T>, source: string, show: (v: T) => string | T = v => v) => {
    if (r.state === 'none') return
    f.source = source
    if (r.state === 'unclear') { f.value = null; f.state = 'unclear' } else { f.value = show(r.value) as T; f.state = 'found' }
  }
  if (root) {
    const title = titleFrom(root.title, root.text)
    if (title) out.title = { value: title, source: root.id, state: 'found' }
  }
  let context: Period | null = null
  for (const p of sorted) {
    set(out.date as DraftField<unknown>, readDate(p.text, p.created) as Read<unknown>, p.id, v => ymdText(v as Ymd))
    const times = readTimes(p.text, context)
    set(out.start as DraftField<unknown>, times.start as Read<unknown>, p.id, v => hmText(v as Hm))
    set(out.end as DraftField<unknown>, times.end as Read<unknown>, p.id, v => hmText(v as Hm))
    set(out.place, readPlace(p.text), p.id)
    const period = readPeriod(p.text)
    if (period && period !== 'unclear') context = period
  }
  return out
}
