/**
 * Push notifications (src/accounts/web-push.ts does the sending). SQLite triggers (schema.ts) queue a row in push_outbox
 * when someone with a subscription gets a reply, is mentioned, or sees a member's Kamus question cite their post
 * (event reminders and the note request after an event are queued by src/events/events.ts);
 * the node's alarm sends the queue. A message carries one fixed line and a link, never post text, a name or a
 * community. Access is checked again when the message is sent, so a post that was hidden, deleted or moved out of
 * the reader's reach is never announced.
 */
import type { EtnosCore } from '../core/core.ts'
import { postState } from '../posts/visibility.ts'
import { Fault } from '../core/core.ts'
import { json } from '../core/api.ts'
import { pushEndpointAllowed, sendPush, unb64u, type PushMessage, type VapidKeys } from './web-push.ts'

/** A subscription not renewed by its device for this long stops. The app renews it each time it starts. */
export const PUSH_SUBSCRIPTION_DAYS = 60
/** A subscription made with an invitation request lasts as long as an unanswered request is worth waiting for. */
export const PUSH_REQUEST_DAYS = 30
const DAY = 86400000
const PER_ACTOR = 10
/** A steward hears about new items at most once in this long (the internal note "dasbor"). */
export const STEWARD_BATCH_MS = 600000
export type BrokeKind = 'backup' | 'model-key' | 'free-plan'
const BROKE: Record<BrokeKind, string> = {
  backup: 'Cadangan harian belum berhasil.',
  'model-key': 'Kunci model ditolak penyedia.',
  'free-plan': 'Pemakaian paket gratis hari ini sudah lewat 80%.',
}

export type PushInput = { endpoint: string; p256dh: string; auth: string; expires: number | null }

/** The PushSubscription JSON a browser gives (subscription.toJSON()). */
export function pushInput(value: unknown): PushInput {
  const v = value as { endpoint?: unknown; expirationTime?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null
  const p256dh = v?.keys?.p256dh, auth = v?.keys?.auth
  if (!pushEndpointAllowed(v?.endpoint)) throw new Fault(400, 'Layanan notifikasi browser ini tidak didukung.')
  if (typeof p256dh !== 'string' || !/^[A-Za-z0-9_-]{87}$/.test(p256dh) || unb64u(p256dh)[0] !== 4) throw new Fault(400, 'Langganan notifikasi tidak valid.')
  if (typeof auth !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(auth)) throw new Fault(400, 'Langganan notifikasi tidak valid.')
  const expires = typeof v?.expirationTime === 'number' && Number.isFinite(v.expirationTime) ? v.expirationTime : null
  return { endpoint: v!.endpoint as string, p256dh, auth, expires }
}

type Row = { id: number; actor_id: string | null; request_id: string | null; kind: string; target: string }
type Sub = { id: string; endpoint: string; p256dh: string; auth: string }

export class PushCenter {
  private s: EtnosCore
  private keys: () => VapidKeys | null
  private fetcher: typeof fetch
  /** Who the node's operator is, checked again when a steward push is sent. */
  isOperator: (actorId: string) => boolean = () => false
  constructor(s: EtnosCore, keys: () => VapidKeys | null, fetcher: typeof fetch = fetch) { this.s = s; this.keys = keys; this.fetcher = fetcher }

  /** One item for one steward: kept only for someone with a device that can hear it. */
  queueSteward(actorId: string, kind: 'invite' | 'report' | 'broke', target: string) {
    this.s.run('INSERT OR IGNORE INTO steward_alerts(actor_id,kind,target,created) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM push_subscriptions WHERE actor_id=?)', actorId, kind, target, this.s.clock(), actorId)
  }
  /** "Something broke", to every operator, at most once a day for each kind. */
  queueBroke(operatorIds: string | readonly string[] | undefined, kind: BrokeKind) {
    const day = new Date(this.s.clock()).toISOString().slice(0, 10)
    if (this.s.get('SELECT 1 FROM broke_days WHERE kind=? AND day=?', kind, day)) return false
    this.s.run('INSERT OR IGNORE INTO broke_days(kind,day) VALUES(?,?)', kind, day)
    this.s.run('DELETE FROM broke_days WHERE day<?', new Date(this.s.clock() - 7 * DAY).toISOString().slice(0, 10))
    const ids = typeof operatorIds === 'string' ? [operatorIds] : (operatorIds ?? [])
    for (const id of ids) if (id) this.queueSteward(id, 'broke', kind + ':' + day)
    return true
  }
  /** When the next steward push may go: ten minutes after the person's last one. */
  stewardWake(): number | undefined {
    const row = this.s.get<{ at: number | null }>('SELECT min(max(a.created,COALESCE(t.sent,0)+?)) at FROM steward_alerts a LEFT JOIN steward_alert_sent t ON t.actor_id=a.actor_id', STEWARD_BATCH_MS)
    return typeof row?.at === 'number' ? row.at : undefined
  }
  /** Whether an item still belongs to this person now: the operator for invites and breakages, a current owner or
   * moderator of the reported post's community for a report, and the item still open. */
  private stewardItem(actorId: string, kind: string, target: string): { community?: string } | null {
    const s = this.s
    if (kind === 'invite') return this.isOperator(actorId) && s.get("SELECT 1 FROM invite_requests WHERE id=? AND state='pending'", target) ? {} : null
    if (kind === 'broke') return this.isOperator(actorId) ? {} : null
    if (kind === 'report') {
      const r = s.get<{ community_id: string }>("SELECT p.community_id FROM reports r JOIN posts p ON p.id=r.post_id WHERE r.id=? AND r.state='open'", target)
      if (!r) return null
      const steward = s.get("SELECT 1 FROM memberships m JOIN actors a ON a.id=m.actor_id AND a.kind='human' WHERE m.actor_id=? AND m.community_id=? AND m.active=1 AND m.role IN ('owner','moderator')", actorId, r.community_id)
      return steward ? { community: r.community_id } : null
    }
    return null
  }
  /** One message per person for everything that arrived since their last one. No names, no community, no text. */
  stewardMessages(): { actorId: string; message: PushMessage }[] {
    const s = this.s, now = s.clock()
    const due = s.all<{ actor_id: string }>('SELECT DISTINCT a.actor_id FROM steward_alerts a LEFT JOIN steward_alert_sent t ON t.actor_id=a.actor_id WHERE COALESCE(t.sent,0)+?<=?', STEWARD_BATCH_MS, now)
    const out: { actorId: string; message: PushMessage }[] = []
    for (const { actor_id } of due) {
      const rows = s.all<{ id: number; kind: string; target: string }>('SELECT id,kind,target FROM steward_alerts WHERE actor_id=? ORDER BY id', actor_id)
      s.run('DELETE FROM steward_alerts WHERE actor_id=? AND id<=?', actor_id, rows[rows.length - 1].id)
      let invites = 0, reports = 0
      const communities = new Set<string>(), broke: string[] = []
      for (const row of rows) {
        const item = this.stewardItem(actor_id, row.kind, row.target)
        if (!item) continue
        if (row.kind === 'invite') invites++
        if (row.kind === 'report') { reports++; communities.add(item.community!) }
        if (row.kind === 'broke') { const text = BROKE[row.target.split(':')[0] as BrokeKind]; if (text && !broke.includes(text)) broke.push(text) }
      }
      if (!invites && !reports && !broke.length) continue
      const lines: string[] = []
      if (invites) lines.push(invites === 1 ? 'Ada 1 permintaan undangan baru.' : 'Ada ' + invites + ' permintaan undangan baru.')
      if (reports) lines.push(reports === 1 ? 'Ada 1 laporan baru di komunitas yang kamu kelola.' : 'Ada ' + reports + ' laporan baru di komunitas yang kamu kelola.')
      lines.push(...broke)
      const url = broke.length ? '/dashboard/sistem' : invites && !reports ? '/dashboard/undangan' : reports && !invites && communities.size === 1 ? '/communities/' + [...communities][0] + '?tab=kelola' : '/dashboard'
      s.run('INSERT INTO steward_alert_sent(actor_id,sent) VALUES(?,?) ON CONFLICT(actor_id) DO UPDATE SET sent=excluded.sent', actor_id, now)
      out.push({ actorId: actor_id, message: { title: 'ETNOS', body: lines.join(' '), url, tag: 'dasbor' } })
    }
    return out
  }

  /** Upsert by endpoint: a device signed in to another account moves to that account. */
  subscribe(owner: { actorId: string } | { requestId: string }, input: PushInput) {
    const s = this.s, now = s.clock()
    const days = 'actorId' in owner ? PUSH_SUBSCRIPTION_DAYS : PUSH_REQUEST_DAYS
    const expires = Math.min(input.expires ?? Infinity, now + days * DAY)
    const actorId = 'actorId' in owner ? owner.actorId : null, requestId = 'requestId' in owner ? owner.requestId : null
    s.tx(() => {
      s.run(
        'INSERT INTO push_subscriptions(id,actor_id,request_id,endpoint,p256dh,auth,created,expires) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET actor_id=excluded.actor_id,request_id=excluded.request_id,p256dh=excluded.p256dh,auth=excluded.auth,created=excluded.created,expires=excluded.expires',
        crypto.randomUUID(), actorId, requestId, input.endpoint, input.p256dh, input.auth, now, expires,
      )
      // A person keeps at most ten devices; the oldest goes first.
      if (actorId) s.run('DELETE FROM push_subscriptions WHERE actor_id=? AND id NOT IN (SELECT id FROM push_subscriptions WHERE actor_id=? ORDER BY created DESC LIMIT ?)', actorId, actorId, PER_ACTOR)
    })
  }
  unsubscribe(actorId: string, endpoint: unknown) {
    if (typeof endpoint !== 'string') throw new Fault(400, 'Langganan notifikasi tidak valid.')
    this.s.run('DELETE FROM push_subscriptions WHERE actor_id=? AND endpoint=?', actorId, endpoint)
  }
  /** Everything queued for or held by an invitation request goes when the request goes. */
  forgetRequest(requestId: string) {
    this.s.run('DELETE FROM push_subscriptions WHERE request_id=?', requestId)
    this.s.run('DELETE FROM push_outbox WHERE request_id=?', requestId)
  }
  /** The approved request's device, if it asked to hear back. */
  queueInviteApproved(requestId: string) {
    this.s.run("INSERT OR IGNORE INTO push_outbox(request_id,kind,target,created) SELECT ?, 'invite', ?, ? WHERE EXISTS(SELECT 1 FROM push_subscriptions WHERE request_id=?)", requestId, requestId, this.s.clock(), requestId)
  }
  pending() {
    return !!this.s.get('SELECT 1 FROM push_outbox LIMIT 1')
  }
  /** The next time the alarm has push work: now for the queue, later for a steward still inside their ten minutes. */
  nextWake(): number | undefined {
    if (this.pending()) return this.s.clock() + 1000
    return this.stewardWake()
  }

  /** What to say for one queued row, after checking the reader may still see what it points at. */
  message(row: Row): PushMessage | null {
    const s = this.s
    if (row.kind === 'invite') {
      const r = s.get<{ state: string }>('SELECT state FROM invite_requests WHERE id=?', row.target)
      return r?.state === 'approved' ? { title: 'ETNOS', body: 'Permintaan undanganmu disetujui. Pengelola akan mengirim tautan undangan lewat kontak yang kamu berikan.', url: '/gabung', tag: 'invite' } : null
    }
    if (!row.actor_id) return null
    const post = s.get<{ root_id: string | null; id: string; community_id: string }>(`SELECT id,root_id,community_id FROM posts WHERE id=? AND ${postState('live', '')}`, row.target)
    if (!post) return null
    const community = s.get<{ id: string; visibility: string }>('SELECT id,visibility FROM communities WHERE id=?', post.community_id)
    if (!community || !s.canRead(row.actor_id, community as never)) return null
    // A reply also needs the post it answers to still be there.
    const root = post.root_id ?? post.id
    if (!s.get(`SELECT 1 FROM posts WHERE id=? AND ${postState('live', '')}`, root)) return null
    const url = '/square/' + root
    if (row.kind === 'reply') return { title: 'ETNOS', body: 'Ada balasan baru untuk postinganmu.', url, tag: 'reply:' + root }
    if (row.kind === 'mention') return { title: 'ETNOS', body: 'Kamu disebut dalam sebuah postingan.', url, tag: 'mention:' + root }
    if (row.kind === 'kamus') return { title: 'ETNOS', body: 'Ada pertanyaan Kamus tentang postinganmu.', url, tag: 'kamus:' + root }
    // An event reminder goes only to someone still going; the note request only to the event's author (src/events/events.ts).
    if (row.kind === 'event') return s.get("SELECT 1 FROM event_responses WHERE post_id=? AND actor_id=? AND response='going'", post.id, row.actor_id) ? { title: 'ETNOS', body: 'Acara yang kamu ikuti mulai sekitar satu jam lagi.', url, tag: 'event:' + root } : null
    if (row.kind === 'event-note') return s.get('SELECT 1 FROM posts WHERE id=? AND author_id=?', post.id, row.actor_id) ? { title: 'ETNOS', body: 'Acaramu sudah selesai. Kirim satu foto atau catatan pendek di percakapannya.', url, tag: 'event-note:' + root } : null
    return null
  }

  /** Send up to `limit` queued rows. Rows leave the queue before sending, so a message is sent at most once. */
  async flush(limit = 50) {
    const s = this.s, now = s.clock()
    s.run('DELETE FROM push_subscriptions WHERE expires<=?', now)
    s.run('DELETE FROM push_outbox WHERE created<?', now - DAY)
    s.run('DELETE FROM steward_alerts WHERE created<?', now - DAY)
    const rows = s.all<Row>('SELECT id,actor_id,request_id,kind,target FROM push_outbox ORDER BY id LIMIT ?', limit)
    if (rows.length) s.run('DELETE FROM push_outbox WHERE id<=?', rows[rows.length - 1].id)
    const keys = this.keys()
    const stewards = keys ? this.stewardMessages() : []
    if (!keys) return { sent: 0, dropped: rows.length }
    let sent = 0, dropped = 0
    for (const { actorId, message } of stewards) {
      for (const sub of s.all<Sub>('SELECT id,endpoint,p256dh,auth FROM push_subscriptions WHERE actor_id=?', actorId)) {
        const outcome = await sendPush(sub, message, keys, this.fetcher)
        if (outcome === 'gone') s.run('DELETE FROM push_subscriptions WHERE id=?', sub.id)
        if (outcome === 'sent') sent++
      }
    }
    for (const row of rows) {
      const message = this.message(row)
      if (!message) { dropped++; continue }
      const subs = row.actor_id
        ? s.all<Sub>('SELECT id,endpoint,p256dh,auth FROM push_subscriptions WHERE actor_id=?', row.actor_id)
        : s.all<Sub>('SELECT id,endpoint,p256dh,auth FROM push_subscriptions WHERE request_id=?', row.request_id!)
      for (const sub of subs) {
        const outcome = await sendPush(sub, message, keys, this.fetcher)
        if (outcome === 'gone') s.run('DELETE FROM push_subscriptions WHERE id=?', sub.id)
        if (outcome === 'sent') sent++
      }
      // The request's device has heard back; nothing more is sent to it.
      if (row.kind === 'invite') s.run('DELETE FROM push_subscriptions WHERE request_id=?', row.target)
    }
    return { sent, dropped }
  }

  /** GET /v1/push/key (public), and for a signed-in person POST /v1/push/subscribe, /unsubscribe and /status. */
  async route(request: Request, url: URL, principal: (r: Request) => { id: string } | undefined, writeGuard: (r: Request) => void): Promise<Response | undefined> {
    if (!url.pathname.startsWith('/v1/push/')) return undefined
    const keys = this.keys()
    if (url.pathname === '/v1/push/key' && request.method === 'GET') return json(200, { enabled: !!keys, publicKey: keys?.publicKey ?? null })
    if (request.method !== 'POST' || !['/v1/push/subscribe', '/v1/push/unsubscribe', '/v1/push/status'].includes(url.pathname)) return json(404, { error: 'Not found' })
    try {
      writeGuard(request)
      const actor = principal(request)
      if (!actor) throw new Fault(401, 'Authentication required')
      let body: { subscription?: unknown; endpoint?: unknown }
      try { body = await request.json() } catch { throw new Fault(400, 'Invalid JSON') }
      if (url.pathname === '/v1/push/unsubscribe') { this.unsubscribe(actor.id, body?.endpoint); return json(200, { subscribed: false }) }
      if (url.pathname === '/v1/push/status') {
        const endpoint = typeof body?.endpoint === 'string' ? body.endpoint : ''
        return json(200, { enabled: !!keys, subscribed: !!this.s.get('SELECT 1 FROM push_subscriptions WHERE actor_id=? AND endpoint=? AND expires>?', actor.id, endpoint, this.s.clock()) })
      }
      if (!keys) throw new Fault(409, 'Notifikasi belum dipasang di node ini.')
      this.subscribe({ actorId: actor.id }, pushInput(body?.subscription))
      return json(200, { subscribed: true })
    } catch (error) {
      return json(error instanceof Fault ? error.status : 400, { error: error instanceof Fault ? error.message : 'Permintaan tidak valid.' })
    }
  }
}
