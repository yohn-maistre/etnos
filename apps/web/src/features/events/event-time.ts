// Event times in Tanah Papua are shown in WIT (Asia/Jayapura, UTC+9) whatever the device's own zone is,
// because an event happens in one place. The node stores instants (src/events/events.ts).
import { m } from '../../paraglide/messages.js'
import { getLocale, intlLocale } from '../../lib/i18n.ts'
const ZONE = 'Asia/Jayapura'
const part = (ms: number, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(intlLocale(), { timeZone: ZONE, ...options }).format(new Date(ms))

/** The pieces of a date tile: "Sab", "5", "Des". */
export function eventDay(ms: number) {
  return { weekday: part(ms, { weekday: 'short' }).replace('.', ''), day: part(ms, { day: 'numeric' }), month: part(ms, { month: 'short' }).replace('.', '') }
}
/** "17.00" */
export function eventClock(ms: number) { const clock = part(ms, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); return getLocale() === 'en' ? clock : clock.replace(':', '.') }
/** "Sabtu, 5 Desember 2026 · 17.00 sampai 21.00 WIT" (the year only when it is not this year). */
export function eventWhen(startsAt: number, endsAt?: number | null, now = Date.now()) {
  const year = part(startsAt, { year: 'numeric' }) !== part(now, { year: 'numeric' })
  const date = part(startsAt, { weekday: 'long', day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : {}) })
  const sameDay = endsAt && part(endsAt, { dateStyle: 'short' }) === part(startsAt, { dateStyle: 'short' })
  const until = ' ' + m.event_until() + ' '
  const end = !endsAt ? '' : sameDay ? until + eventClock(endsAt) : until + part(endsAt, { weekday: 'long', day: 'numeric', month: 'long' }) + ' ' + eventClock(endsAt)
  return `${date} · ${eventClock(startsAt)}${end} WIT`
}
/** "YYYY-MM-DD" and "HH:MM" in WIT, for the draft form's inputs. */
export function witParts(ms: number) {
  const d = new Date(ms + 9 * 3600000)
  return { date: d.toISOString().slice(0, 10), time: d.toISOString().slice(11, 16) }
}
/** Whether a post asks Aksara about events (the node decides; this only words the composer hint). */
export function eventAsk(text: string): 'draft' | 'list' | null {
  if (!/@aksara\b/i.test(text)) return null
  const t = text.toLowerCase()
  if (/\b(bikin|bikinkan|bikinin|buat|buatkan|buatin|siapkan|siapin|catat|catatkan|jadikan|susun|susunkan|rapikan)\b[^.?!\n]{0,30}\b(acara|event|agenda|kegiatan)(nya)?\b/.test(t)) return 'draft'
  if (/\b(acara|event|agenda|kegiatan)(nya)?\b/.test(t) && /\b(apa|ada|mana|kapan|daftar|lihat|cek|info)\b|\?/.test(t)) return 'list'
  return null
}
