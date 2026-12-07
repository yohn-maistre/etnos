import { m } from '../../paraglide/messages.js'
import { intlLocale } from '../../lib/i18n.ts'
// Types and formatting for the Dasbor (the internal note "dasbor"; server: src/ops/angka.ts and src/ops/dasbor.ts).
// Counts arrive already masked: a community's small numbers come as "<5" and are never seen here as numbers.

export type DasborSection = 'ringkasan' | 'angka' | 'undangan' | 'moderasi' | 'aksara' | 'konten' | 'sistem' | 'agents'
export type Count = number | '<5'
export type Range = { low: Count; high: Count }
export type Metric = 'people' | 'members' | 'posts' | 'replies' | 'reactions' | 'rsvps' | 'uploads' | 'upload_bytes' | 'voice' | 'aksara_jobs' | 'model_calls' | 'invite_requests' | 'reports'
export type Numbers = {
  scope: { kind: 'node' } | { kind: 'community'; id: string; title: string; visibility: string }
  asOf: number
  active: { day: Range; week: Range; month: Range }
  series: { day: string; people: Count }[]
  week: Partial<Record<Metric, Count>>
  month: Partial<Record<Metric, Count>>
  totals: { members: Count; pushSubscribers: Count }
  waiting: { inviteRequests?: number; joinRequests?: number; reports: number }
}
export type CostDay = { day: string; requests: number; alarms: number; rowsRead: number; rowsWritten: number; errors: number; percent: { requests: number; rowsRead: number; rowsWritten: number }; heaviest?: { route: string; n: number; read: number; written: number }[] }
export type Capacity =
  | { ready: false; days: number }
  | {
      ready: true
      days: number
      perPerson: { requests: [number, number]; rowsRead: [number, number]; rowsWritten: [number, number] }
      membersPerActive: number
      free: { visitors: [number, number]; members: [number, number]; limitedBy: 'requests' | 'rowsRead' | 'rowsWritten' }
      paid: { visitors: [number, number]; members: [number, number]; limitedBy: 'requests' | 'rowsRead' | 'rowsWritten'; extraPer1000: [number, number]; monthly: number }
    }
export type Broken = { kind: 'backup' | 'model-key' | 'free-plan'; message: string; since: number | null }
export type NodeNumbers = Numbers & {
  cost: { limits: { requests: number; rowsRead: number; rowsWritten: number }; note: string; days: CostDay[] } | null
  capacity: Capacity
  communities: { id: string; title: string; visibility: string; activeWeek: Range; postsWeek: Count }[]
  system: {
    backups: { configured: boolean; last: { created: number; size: number; rows: number } | null; error: string | null }
    model: { keyed: boolean; keyFailing: { at: number; status: number } | null }
    broken: Broken[]
  } | null
}
export type StewardCard = { id: string; title: string; visibility: string; role: 'owner' | 'moderator'; activeWeek: Range; newMembersWeek: Count; waiting: { joinRequests?: number; reports: number } }

const id = { format: (n: number) => new Intl.NumberFormat(intlLocale()).format(n) }
export const num = (n: Count) => (n === '<5' ? '<5' : id.format(n))
/** One number, or a range when a window crosses a month boundary and the two months cannot be matched. */
export const range = (r: Range) => (r.low === r.high ? num(r.low) : num(r.low) + '–' + num(r.high))
export const pair = (r: [number, number]) => (r[0] === r[1] ? id.format(r[0]) : id.format(r[0]) + '–' + id.format(r[1]))
export function bytes(n: Count) {
  if (n === '<5') return '<5 B'
  if (n < 1024) return id.format(n) + ' B'
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n / 1024, i = 0
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++ }
  return new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: v < 10 ? 1 : 0 }).format(v) + ' ' + units[i]
}
export const percent = (n: number) => new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: 1 }).format(n) + '%'

export const METRIC_LABELS: { key: Metric; label: string; node?: boolean }[] = [
  { key: 'people', label: m.db_m_people(), node: true },
  { key: 'members', label: m.db_m_members() },
  { key: 'posts', label: m.db_m_posts() },
  { key: 'replies', label: m.db_m_replies() },
  { key: 'reactions', label: m.db_m_reactions() },
  { key: 'rsvps', label: m.db_m_rsvps() },
  { key: 'uploads', label: m.db_m_uploads() },
  { key: 'upload_bytes', label: m.db_m_upload_bytes() },
  { key: 'voice', label: m.db_m_voice() },
  { key: 'aksara_jobs', label: m.db_m_aksara_jobs() },
  { key: 'model_calls', label: m.db_m_model_calls(), node: true },
  { key: 'invite_requests', label: m.db_m_invite_requests(), node: true },
  { key: 'reports', label: m.db_m_reports() },
]
export const LIMIT_LABELS = { requests: m.db_l_requests(), rowsRead: m.db_l_rows_read(), rowsWritten: m.db_l_rows_written() } as const

/**
 * The ready message for an approved invitation request, and a WhatsApp link when the contact looks like a phone
 * number. The link only opens the steward's own WhatsApp with the message filled in; ETNOS sends nothing.
 */
export const readyMessage = (name: string, url: string) => 'Halo ' + name.trim() + ', ini undangan ETNOS kamu: ' + url
export function phoneNumber(contact: string): string | null {
  const text = contact.trim()
  // Only a contact that is a phone number and nothing else: digits with spaces, dots, dashes, brackets and one +.
  if (!/^\+?[\d\s().-]{8,24}$/.test(text)) return null
  let digits = text.replace(/\D/g, '')
  if (text.startsWith('+')) return digits.length >= 8 && digits.length <= 15 ? digits : null
  if (digits.startsWith('0')) digits = '62' + digits.slice(1)
  else if (digits.startsWith('8')) digits = '62' + digits
  return digits.length >= 10 && digits.length <= 15 ? digits : null
}
export const whatsappLink = (phone: string, message: string) => 'https://wa.me/' + phone + '?text=' + encodeURIComponent(message)
