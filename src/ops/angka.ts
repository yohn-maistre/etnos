/**
 * Angka: the numbers behind the Dasbor (the internal note "dasbor").
 *
 * One service answers by scope, the whole node or one community, and checks access each time it is asked: the node
 * scope is for the operator only, a community scope for that community's current owners and moderators and for the
 * operator. Everything here is a count. No name, handle, id of a person or piece of content leaves this file.
 *
 * Active people. A person is active on a day (UTC, like the free plan's daily limits) when they are signed in and make
 * a request. For each scope and day the node keeps an HMAC of the scope and the actor id, made with a key that changes
 * each month. A key is deleted 31 days after it was made and the hashes go after 31 days, so 7- and 30-day uniques
 * work inside a month and no list of who was active is kept; after that only the daily count stays. A request counts
 * for a community's scope only when it is about that community (its page, one of its posts, a post written in it),
 * so a private community's activity shows only in its own scope and in the node total. Across a month boundary the
 * two months' hashes cannot be matched, so a window that spans it is given as a range.
 *
 * Counts in a community scope below MIN_SHOWN show as "<5".
 */
import { createHmac, randomBytes } from 'node:crypto'
import { Fault, type EtnosCore } from '../core/core.ts'
import { FREE_TIER } from './usage.ts'

export const ACTIVITY_KEEP_DAYS = 31
export const MIN_SHOWN = 5
const DAY = 86400000

/** Workers Paid allowances per month for a SQLite Durable Object (Cloudflare pricing, checked 6 December 2026). */
export const PAID_PLAN = {
  monthly: 5,
  included: { requests: 1_000_000, rowsRead: 25_000_000_000, rowsWritten: 50_000_000 },
  perMillion: { requests: 0.15, rowsRead: 0.001, rowsWritten: 1 },
} as const

export type Count = number | '<5'
export type Range = { low: Count; high: Count }
export type Scope = { kind: 'node' } | { kind: 'community'; id: string }
export const METRICS = ['people', 'members', 'posts', 'replies', 'reactions', 'rsvps', 'uploads', 'upload_bytes', 'voice', 'aksara_jobs', 'model_calls', 'invite_requests', 'reports'] as const
export type Metric = typeof METRICS[number]

/** The meter's days (src/ops/usage.ts report()), newest first. */
export type CostDay = { day: string; requests: number; alarms: number; rowsRead: number; rowsWritten: number; errors: number; percent: { requests: number; rowsRead: number; rowsWritten: number } }
export type CostReport = { limits: typeof FREE_TIER; note: string; days: CostDay[] }

export const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10)
const monthOf = (t: number) => new Date(t).toISOString().slice(0, 7)
const scopeKey = (scope: Scope) => scope.kind === 'node' ? 'node' : 'c:' + scope.id

type NodeSqlSnapshot = {
  at: number
  day: string
  version: number | undefined
  communities: { id: string; title: string; visibility: string; activeWeek: Range; postsWeek: Count }[]
  shaped: {
    active: { day: Range; week: Range; month: Range }
    series: { day: string; people: Count }[]
    week: Record<Metric, Count>
    month: Record<Metric, Count>
    totals: { members: Count; pushSubscribers: Count }
  }
  series: { day: string; people: number }[]
  members: number
  waiting: { inviteRequests: number; reports: number }
}

const SQL_CHUNK = 200

function chunks<T>(items: readonly T[], size = SQL_CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

export class Angka {
  private s: EtnosCore
  private isOperator: (actorId: string) => boolean
  private cost: () => CostReport | null
  private cacheTtlMs: number
  private cacheVersion?: () => number
  private nodeCache: NodeSqlSnapshot | null = null
  private key: { month: string; secret: string } | null = null
  private seen = new Set<string>()
  private maintained = ''
  constructor(s: EtnosCore, options: { isOperator: (actorId: string) => boolean; cost?: () => CostReport | null; cache?: { ttlMs: number; version?: () => number } }) {
    this.s = s
    this.isOperator = options.isOperator
    this.cost = options.cost ?? (() => null)
    this.cacheTtlMs = Math.max(0, options.cache?.ttlMs ?? 0)
    this.cacheVersion = options.cache?.version
  }

  /** Clear cached node snapshot (called on local writes or externally if needed). */
  invalidate() { this.nodeCache = null }

  // ---- Recording -------------------------------------------------------------------------------------------------

  /** This month's key, made the first time it is needed. */
  private secret(now: number) {
    const month = monthOf(now)
    if (this.key?.month === month) return this.key.secret
    let row = this.s.get<{ secret: string }>('SELECT secret FROM activity_keys WHERE month=?', month)
    if (!row) {
      row = { secret: randomBytes(32).toString('base64url') }
      this.s.run('INSERT OR IGNORE INTO activity_keys(month,secret,created) VALUES(?,?,?)', month, row.secret, now)
      row = this.s.get<{ secret: string }>('SELECT secret FROM activity_keys WHERE month=?', month)!
    }
    this.key = { month, secret: row.secret }
    return row.secret
  }

  /** A signed-in person made a request, about a community or not. Written once per person, scope and day. */
  touch(actorId: string, communityId?: string | null) {
    const now = this.s.clock(), day = dayOf(now)
    if (this.maintained !== day) { this.maintain(); this.seen.clear() }
    const secret = this.secret(now)
    let wrote = false
    for (const scope of communityId ? ['node', 'c:' + communityId] : ['node']) {
      const hash = createHmac('sha256', secret).update(scope + '\n' + actorId).digest('base64url').slice(0, 22)
      const mark = scope + '\n' + hash
      if (this.seen.has(mark)) continue
      this.s.run('INSERT OR IGNORE INTO activity_seen(scope,day,hash) VALUES(?,?,?)', scope, day, hash)
      wrote = true
      if (this.seen.size > 20000) this.seen.clear()
      this.seen.add(mark)
    }
    if (wrote) this.nodeCache = null
  }

  /** A model call through the node's own model route (node scope only: the call names no community). */
  countModelCall() {
    this.s.run("INSERT INTO metric_days VALUES('node','model_calls',?,1) ON CONFLICT(scope,metric,day) DO UPDATE SET n=n+1", dayOf(this.s.clock()))
    this.nodeCache = null
  }

  /** Once a day: keep the finished days' counts, then delete hashes and keys older than 31 days. */
  maintain() {
    const s = this.s, now = s.clock(), today = dayOf(now)
    s.tx(() => {
      s.run(`INSERT OR IGNORE INTO activity_days(scope,day,people) SELECT scope,day,count(*) FROM activity_seen a WHERE day<?
        AND NOT EXISTS(SELECT 1 FROM activity_days d WHERE d.scope=a.scope AND d.day=a.day) GROUP BY scope,day`, today)
      // Today and the 30 days before it: 31 days of hashes.
      s.run('DELETE FROM activity_seen WHERE day<?', dayOf(now - (ACTIVITY_KEEP_DAYS - 1) * DAY))
      s.run('DELETE FROM activity_keys WHERE created<?', now - ACTIVITY_KEEP_DAYS * DAY)
    })
    if (this.key && !s.get('SELECT 1 FROM activity_keys WHERE month=?', this.key.month)) this.key = null
    this.maintained = today
    this.nodeCache = null
  }

  // ---- Access ----------------------------------------------------------------------------------------------------

  operator(viewerId: string | undefined) { return !!viewerId && this.isOperator(viewerId) }
  private requireOperator(viewerId: string | undefined) {
    if (!viewerId) throw new Fault(401, 'Authentication required')
    if (!this.isOperator(viewerId)) throw new Fault(403, 'Hanya pengelola node yang dapat melihat angka seluruh node.')
  }
  /** Checked at use: a current owner or moderator (a person, active), or the operator. */
  private requireCommunity(viewerId: string | undefined, communityId: string) {
    if (!viewerId) throw new Fault(401, 'Authentication required')
    const c = this.s.get<{ id: string; title: string; visibility: string }>('SELECT id,title,visibility FROM communities WHERE id=?', communityId)
    if (!c) throw new Fault(404, 'Not found')
    if (this.isOperator(viewerId)) return c
    this.s.requireSteward(viewerId, communityId)
    return c
  }

  // ---- Reading ---------------------------------------------------------------------------------------------------

  private mask(scope: Scope) { return (n: number): Count => scope.kind === 'community' && n < MIN_SHOWN ? '<5' : n }

  /** Unique active people over the last `days` days, today included, as a range across a month boundary. */
  private uniques(scope: Scope, days: number) {
    const now = this.s.clock()
    const rows = this.s.all<{ m: string; n: number }>('SELECT substr(day,1,7) m,count(DISTINCT hash) n FROM activity_seen WHERE scope=? AND day>=? GROUP BY m', scopeKey(scope), dayOf(now - (days - 1) * DAY))
    return { low: Math.max(0, ...rows.map(r => r.n)), high: rows.reduce((n, r) => n + r.n, 0) }
  }
  /** People active each day, oldest first, for the last `days` days (today so far last), plus today's live count. */
  private dailyWithLive(scope: Scope, days: number) {
    const now = this.s.clock(), today = dayOf(now), since = dayOf(now - (days - 1) * DAY), key = scopeKey(scope)
    const live = new Map(this.s.all<{ day: string; n: number }>('SELECT day,count(*) n FROM activity_seen WHERE scope=? AND day>=? GROUP BY day', key, since).map(r => [r.day, r.n]))
    const kept = new Map(this.s.all<{ day: string; people: number }>('SELECT day,people FROM activity_days WHERE scope=? AND day>=?', key, since).map(r => [r.day, r.people]))
    const series: { day: string; people: number }[] = []
    for (let i = days - 1; i >= 0; i--) { const d = dayOf(now - i * DAY); series.push({ day: d, people: live.get(d) ?? kept.get(d) ?? 0 }) }
    let hasFuture = false
    for (const d of live.keys()) if (d > today) { hasFuture = true; break }
    return { series, todayLive: live.get(today) ?? 0, hasFuture }
  }
  private daily(scope: Scope, days: number) { return this.dailyWithLive(scope, days).series }
  private sums(scope: Scope) {
    const now = this.s.clock(), week = dayOf(now - 6 * DAY), month = dayOf(now - 29 * DAY)
    const rows = this.s.all<{ metric: string; w: number; m: number }>('SELECT metric,sum(CASE WHEN day>=? THEN n ELSE 0 END) w,sum(n) m FROM metric_days WHERE scope=? AND day>=? GROUP BY metric', week, scopeKey(scope), month)
    const byMetric = new Map(rows.map(r => [r.metric, r]))
    const pick = (field: 'w' | 'm') => Object.fromEntries(METRICS.map(k => [k, byMetric.get(k)?.[field] ?? 0])) as Record<Metric, number>
    return { week: pick('w'), month: pick('m') }
  }

  /** The numbers for one scope. Raw: unmasked, for use inside this file only. */
  private raw(scope: Scope) {
    const s = this.s, now = s.clock()
    const communityId = scope.kind === 'community' ? scope.id : null
    const members = communityId
      ? s.get<{ n: number }>("SELECT count(*) n FROM memberships m JOIN actors a ON a.id=m.actor_id AND a.kind='human' WHERE m.community_id=? AND m.active=1", communityId)!.n
      : s.get<{ n: number }>("SELECT count(*) n FROM actors WHERE kind='human'")!.n
    const pushSubscribers = communityId
      ? s.get<{ n: number }>('SELECT count(DISTINCT p.actor_id) n FROM push_subscriptions p JOIN memberships m ON m.actor_id=p.actor_id AND m.community_id=? AND m.active=1 WHERE p.expires>?', communityId, now)!.n
      : s.get<{ n: number }>('SELECT count(DISTINCT actor_id) n FROM push_subscriptions WHERE actor_id IS NOT NULL AND expires>?', now)!.n
    const { series, todayLive, hasFuture } = this.dailyWithLive(scope, 30)
    const dayActive = hasFuture ? this.uniques(scope, 1) : { low: todayLive, high: todayLive }
    return {
      active: { day: dayActive, week: this.uniques(scope, 7), month: this.uniques(scope, 30) },
      series,
      sums: this.sums(scope),
      totals: { members, pushSubscribers },
    }
  }

  private shapeFrom(scope: Scope, r: ReturnType<Angka['raw']>) {
    const m = this.mask(scope)
    const range = (x: { low: number; high: number }): Range => ({ low: m(x.low), high: m(x.high) })
    const counts = (x: Record<Metric, number>) => Object.fromEntries(Object.entries(x).filter(([k]) => scope.kind === 'node' || !['people', 'model_calls', 'invite_requests'].includes(k)).map(([k, v]) => [k, m(v)])) as Record<Metric, Count>
    return {
      active: { day: range(r.active.day), week: range(r.active.week), month: range(r.active.month) },
      series: r.series.map(d => ({ day: d.day, people: m(d.people) })),
      week: counts(r.sums.week), month: counts(r.sums.month),
      totals: { members: m(r.totals.members), pushSubscribers: m(r.totals.pushSubscribers) },
    }
  }

  private shape(scope: Scope) { return this.shapeFrom(scope, this.raw(scope)) }

  /** Open report counts per community, for current stewards only. */
  private openReportsByCommunity(ids: readonly string[]) {
    const out = new Map<string, number>()
    for (const part of chunks(ids)) {
      const qs = part.map(() => '?').join(',')
      for (const r of this.s.all<{ community_id: string; n: number }>(`SELECT p.community_id,count(*) n FROM reports r JOIN posts p ON p.id=r.post_id WHERE p.community_id IN (${qs}) AND r.state='open' GROUP BY p.community_id`, ...part))
        out.set(r.community_id, r.n)
    }
    return out
  }

  /** What waits for a decision. Exact numbers: the steward can open each queue and read every item in it. */
  private waiting(scope: Scope) {
    const s = this.s
    if (scope.kind === 'node') return {
      inviteRequests: s.get<{ n: number }>("SELECT count(*) n FROM invite_requests WHERE state='pending'")!.n,
      reports: s.get<{ n: number }>("SELECT (SELECT count(*) FROM reports WHERE state='open')+(SELECT count(*) FROM operator_reports WHERE state='open')+(SELECT count(*) FROM problem_reports WHERE state='open') n")!.n,
    }
    return {
      joinRequests: s.get<{ n: number }>("SELECT count(*) n FROM join_requests WHERE community_id=? AND state='pending'", scope.id)!.n,
      reports: this.openReportsByCommunity([scope.id]).get(scope.id) ?? 0,
    }
  }

  /** Fold per-month unique rows into a { low, high } range per scope. */
  private foldUniques(rows: { scope: string; m: string; n: number }[]) {
    const byScope = new Map<string, { low: number; high: number }>()
    for (const r of rows) {
      const cur = byScope.get(r.scope)
      if (!cur) byScope.set(r.scope, { low: r.n, high: r.n })
      else { cur.low = Math.max(cur.low, r.n); cur.high += r.n }
    }
    return byScope
  }

  /** Build the SQL-derived node snapshot in O(1) batched queries instead of 2N per-community scans. */
  private computeNodeSql(now: number, version: number | undefined): NodeSqlSnapshot {
    const scope: Scope = { kind: 'node' }, s = this.s, week = dayOf(now - 6 * DAY)
    const rows = s.all<{ id: string; title: string; visibility: string }>('SELECT id,title,visibility FROM communities WHERE COALESCE(archived,0)=0 ORDER BY title')
    const activeByScope = rows.length
      ? this.foldUniques(s.all<{ scope: string; m: string; n: number }>("SELECT scope,substr(day,1,7) m,count(DISTINCT hash) n FROM activity_seen WHERE day>=? AND scope>='c:' AND scope<'c;' GROUP BY scope,m", week))
      : new Map<string, { low: number; high: number }>()
    const postsByScope = rows.length
      ? new Map(s.all<{ scope: string; n: number }>("SELECT scope,sum(n) n FROM metric_days WHERE day>=? AND scope>='c:' AND scope<'c;' AND metric IN ('posts','replies') GROUP BY scope", week).map(r => [r.scope, r.n]))
      : new Map<string, number>()
    const communities = rows.map(c => {
      const one: Scope = { kind: 'community', id: c.id }, key = 'c:' + c.id, m = this.mask(one)
      const w = activeByScope.get(key) ?? { low: 0, high: 0 }
      const posts = postsByScope.get(key) ?? 0
      return { id: c.id, title: c.title, visibility: c.visibility, activeWeek: { low: m(w.low), high: m(w.high) }, postsWeek: m(posts) }
    })
    const rawNode = this.raw(scope)
    const shaped = this.shapeFrom(scope, rawNode)
    const waiting = this.waiting(scope) as { inviteRequests: number; reports: number }
    return { at: now, day: dayOf(now), version, communities, shaped, series: rawNode.series, members: rawNode.totals.members, waiting }
  }

  /** The whole node, for the operator: every count, the free plan's meter, the capacity estimate, every community. */
  node(viewerId: string | undefined) {
    this.requireOperator(viewerId)
    const now = this.s.clock(), today = dayOf(now), version = this.cacheVersion?.()
    let snap = this.nodeCache
    const valid = !!snap && this.cacheTtlMs > 0 && now >= snap.at && now - snap.at < this.cacheTtlMs && snap.day === today && (!this.cacheVersion || snap.version === version)
    if (!valid) {
      snap = this.computeNodeSql(now, version)
      if (this.cacheTtlMs > 0) this.nodeCache = snap
    }
    const cost = this.cost()
    return {
      scope: { kind: 'node' as const },
      asOf: now,
      ...snap!.shaped,
      waiting: snap!.waiting,
      cost,
      capacity: this.capacity(cost, { series: snap!.series, members: snap!.members }),
      communities: snap!.communities,
    }
  }

  /** One community, for its current stewards and the operator. Small counts show as "<5". */
  community(viewerId: string | undefined, communityId: string) {
    const c = this.requireCommunity(viewerId, communityId)
    const scope: Scope = { kind: 'community', id: c.id }
    return { scope: { kind: 'community' as const, id: c.id, title: c.title, visibility: c.visibility }, asOf: this.s.clock(), ...this.shape(scope), waiting: this.waiting(scope) }
  }

  /** One card per community the viewer looks after now. Batched across communities to avoid N+1 scans. */
  stewarded(viewerId: string | undefined) {
    if (!viewerId) throw new Fault(401, 'Authentication required')
    const s = this.s
    if (s.actor(viewerId).kind !== 'human') return []
    const rows = s.all<{ id: string; title: string; visibility: string; role: string }>(`SELECT c.id,c.title,c.visibility,m.role FROM communities c JOIN memberships m ON m.community_id=c.id
      WHERE m.actor_id=? AND m.active=1 AND m.role IN ('owner','moderator') AND COALESCE(c.archived,0)=0 ORDER BY c.title`, viewerId)
    if (!rows.length) return []
    const week = dayOf(s.clock() - 6 * DAY)
    const activeByScope = new Map<string, { low: number; high: number }>()
    const membersByScope = new Map<string, number>()
    const joinsById = new Map<string, number>()
    const reportsById = this.openReportsByCommunity(rows.map(r => r.id))
    for (const part of chunks(rows)) {
      const ids = part.map(r => r.id)
      const scopes = ids.map(id => 'c:' + id)
      const qs = ids.map(() => '?').join(',')
      for (const [k, v] of this.foldUniques(s.all<{ scope: string; m: string; n: number }>(`SELECT scope,substr(day,1,7) m,count(DISTINCT hash) n FROM activity_seen WHERE scope IN (${qs}) AND day>=? GROUP BY scope,m`, ...scopes, week)))
        activeByScope.set(k, v)
      for (const r of s.all<{ scope: string; n: number }>(`SELECT scope,sum(n) n FROM metric_days WHERE scope IN (${qs}) AND metric='members' AND day>=? GROUP BY scope`, ...scopes, week))
        membersByScope.set(r.scope, r.n)
      for (const r of s.all<{ community_id: string; n: number }>(`SELECT community_id,count(*) n FROM join_requests WHERE community_id IN (${qs}) AND state='pending' GROUP BY community_id`, ...ids))
        joinsById.set(r.community_id, r.n)
    }
    return rows.map(c => {
      const scope: Scope = { kind: 'community', id: c.id }, key = 'c:' + c.id, m = this.mask(scope)
      const w = activeByScope.get(key) ?? { low: 0, high: 0 }
      return {
        id: c.id,
        title: c.title,
        visibility: c.visibility,
        role: c.role,
        activeWeek: { low: m(w.low), high: m(w.high) },
        newMembersWeek: m(membersByScope.get(key) ?? 0),
        waiting: { joinRequests: joinsById.get(c.id) ?? 0, reports: reportsById.get(c.id) ?? 0 },
      }
    })
  }

  /**
   * How many daily visitors and members fit the free plan and Workers Paid, from the requests and rows each active
   * person needed on each of the last 7 full days. A range: the lowest and highest of the 7 days.
   */
  capacity(cost: CostReport | null, precomputed?: { series: { day: string; people: number }[]; members: number }) {
    const s = this.s, today = dayOf(s.clock())
    if (!cost) return { ready: false as const, days: 0 }
    const series = precomputed ? precomputed.series.slice(-8) : this.daily({ kind: 'node' }, 8)
    const people = new Map(series.map(d => [d.day, d.people]))
    const days = cost.days.filter(d => d.day < today && (people.get(d.day) ?? 0) > 0).slice(0, 7)
    if (days.length < 7) return { ready: false as const, days: days.length }
    const per = days.map(d => { const n = people.get(d.day)!; return { requests: (d.requests + d.alarms) / n, rowsRead: d.rowsRead / n, rowsWritten: d.rowsWritten / n, people: n } })
    const span = (f: (p: typeof per[number]) => number) => { const v = per.map(f); return [Math.min(...v), Math.max(...v)] as [number, number] }
    const fit = (limits: { requests: number; rowsRead: number; rowsWritten: number }) => (p: typeof per[number]) => Math.floor(Math.min(limits.requests / p.requests, limits.rowsRead / Math.max(p.rowsRead, 1e-9), limits.rowsWritten / Math.max(p.rowsWritten, 1e-9)))
    const limiting = (limits: { requests: number; rowsRead: number; rowsWritten: number }) => {
      const worst = per.reduce((a, b) => fit(limits)(a) <= fit(limits)(b) ? a : b)
      const by = { requests: limits.requests / worst.requests, rowsRead: limits.rowsRead / Math.max(worst.rowsRead, 1e-9), rowsWritten: limits.rowsWritten / Math.max(worst.rowsWritten, 1e-9) }
      return (Object.entries(by).sort((a, b) => a[1] - b[1])[0][0]) as 'requests' | 'rowsRead' | 'rowsWritten'
    }
    const members = precomputed ? precomputed.members : s.get<{ n: number }>("SELECT count(*) n FROM actors WHERE kind='human'")!.n
    const averageActive = per.reduce((n, p) => n + p.people, 0) / per.length
    const membersPerActive = Math.max(1, members / averageActive)
    const free = FREE_TIER, paidDaily = { requests: PAID_PLAN.included.requests / 30, rowsRead: PAID_PLAN.included.rowsRead / 30, rowsWritten: PAID_PLAN.included.rowsWritten / 30 }
    const visitorsFree = span(fit(free)), visitorsPaid = span(fit(paidDaily))
    const extra = span(p => 1000 * 30 * (p.requests * PAID_PLAN.perMillion.requests + p.rowsRead * PAID_PLAN.perMillion.rowsRead + p.rowsWritten * PAID_PLAN.perMillion.rowsWritten) / 1e6)
    const round = (x: [number, number]) => [Math.floor(x[0]), Math.floor(x[1])] as [number, number]
    return {
      ready: true as const, days: 7,
      perPerson: { requests: span(p => p.requests), rowsRead: span(p => p.rowsRead), rowsWritten: span(p => p.rowsWritten) },
      membersPerActive: Math.round(membersPerActive * 10) / 10,
      free: { visitors: visitorsFree, members: round([visitorsFree[0] * membersPerActive, visitorsFree[1] * membersPerActive]), limitedBy: limiting(free) },
      paid: { visitors: visitorsPaid, members: round([visitorsPaid[0] * membersPerActive, visitorsPaid[1] * membersPerActive]), limitedBy: limiting(paidDaily), extraPer1000: [Math.round(extra[0] * 100) / 100, Math.round(extra[1] * 100) / 100] as [number, number], monthly: PAID_PLAN.monthly },
    }
  }

  /** Members of a community the viewer looks after now: names and roles for the steward, never in any count. */
  members(viewerId: string | undefined, communityId: string) {
    if (!viewerId) throw new Fault(401, 'Authentication required')
    this.s.requireSteward(viewerId, communityId)
    return this.s.all<{ id: string; name: string; kind: string; role: string }>(`SELECT a.id,a.name,a.kind,m.role FROM memberships m JOIN actors a ON a.id=m.actor_id
      WHERE m.community_id=? AND m.active=1 ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'moderator' THEN 1 ELSE 2 END,a.name LIMIT 500`, communityId)
  }
}

/** The community a request is about, from its path, for the community scope of active people. */
export function requestCommunity(s: EtnosCore, method: string, path: string): string | null {
  const parts = path.split('/').filter(Boolean)
  if (parts[0] !== 'v1' || !parts[2]) return null
  if (parts[1] === 'communities') return s.get<{ id: string }>('SELECT id FROM communities WHERE id=?', parts[2])?.id ?? null
  if (parts[1] === 'posts' && method !== 'POST' || parts[1] === 'posts' && parts.length > 3) return s.get<{ community_id: string }>('SELECT community_id FROM posts WHERE id=?', parts[2])?.community_id ?? null
  return null
}
