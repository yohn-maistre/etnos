import type { Binding } from './database.ts'
import type { EtnosCore } from './core.ts'

export type DomainEventVisibility = 'public' | 'private' | 'node'
export type DomainEventRow = {
  seq: number
  entity_kind: string
  entity_id: string
  action: string
  community_id: string | null
  visibility: DomainEventVisibility
  actor_id: string | null
  payload: Record<string, unknown>
  created: number
}

export type DomainEventQuery = {
  afterSeq?: number
  limit?: number
  entityKind?: string
  communityId?: string
  visibility?: DomainEventVisibility
}

export type ChangesQuery = {
  since?: string | null
  limit?: number
}

export type ChangesResult = {
  epoch: string
  cursor: string
  events: DomainEventRow[]
  hasMore: boolean
  reset: boolean
}

function parseEventPayload(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
  } catch {
    /* ignore malformed payload */
  }
  return {}
}

function parseSinceCursor(raw: string | null | undefined): { epoch: string; seq: number } | null {
  if (!raw || typeof raw !== 'string') return null
  const m = /^([A-Za-z0-9_-]{4,64}):(\d{1,15})$/.exec(raw.trim())
  if (!m) return null
  const seq = Number(m[2])
  if (!Number.isSafeInteger(seq) || seq < 0) return null
  return { epoch: m[1], seq }
}

function eligibilityClause(actorId: string | undefined): { sql: string; args: Binding[] } {
  const publicBranch =
    "(de.visibility = 'public' AND (de.community_id IS NULL OR EXISTS (SELECT 1 FROM communities c WHERE c.id = de.community_id AND c.visibility = 'public' AND COALESCE(c.archived, 0) = 0)))"
  if (!actorId) return { sql: publicBranch, args: [] }
  const memberBranch =
    "(de.visibility IN ('public', 'private') AND de.community_id IS NOT NULL AND EXISTS (SELECT 1 FROM communities c JOIN memberships m ON m.community_id = c.id WHERE c.id = de.community_id AND COALESCE(c.archived, 0) = 0 AND m.actor_id = ? AND m.active = 1))"
  return { sql: `(${publicBranch} OR ${memberBranch})`, args: [actorId] }
}

/** Read interface over the append-only domain_events CDC log.
 * Operator-only via HTTP (/v1/ops/events); internal callers like Sleep Consolidation
 * pass visibility: 'public' explicitly; client delta sync uses changes() with strict
 * request-time eligibility filtering. */
export class DomainEvents {
  private readonly store: EtnosCore
  constructor(store: EtnosCore) {
    this.store = store
  }

  latestSeq(): number {
    return this.store.get<{ seq: number }>('SELECT COALESCE(MAX(seq),0) seq FROM domain_events')?.seq ?? 0
  }

  /** Stable node/DB epoch persisted in changes_meta. A fresh DB generates a new epoch so stale cursors self-heal. */
  epoch(): string {
    const existing = this.store.get<{ value: string }>("SELECT value FROM changes_meta WHERE key='epoch'")
    if (existing?.value) return existing.value
    const fresh = crypto.randomUUID().replace(/-/g, '').slice(0, 16)
    this.store.run("INSERT OR IGNORE INTO changes_meta(key,value) VALUES('epoch',?)", fresh)
    return this.store.get<{ value: string }>("SELECT value FROM changes_meta WHERE key='epoch'")?.value ?? fresh
  }

  /** Request-time eligibility-filtered incremental delta feed over domain_events (`GET /v1/changes`).
   * Anonymous callers see only public events and never observe private event counts or timing. */
  changes(actorId: string | undefined, opts: ChangesQuery = {}): ChangesResult {
    const rawLimit = opts.limit ?? 50
    const limit = Math.max(1, Math.min(100, Number.isSafeInteger(rawLimit) ? rawLimit : 50))
    const epoch = this.epoch()
    const elig = eligibilityClause(actorId)

    const visibleHeadSeq =
      this.store.get<{ seq: number }>(
        `SELECT COALESCE(MAX(de.seq),0) seq FROM domain_events de WHERE ${elig.sql}`,
        ...elig.args,
      )?.seq ?? 0

    const minRetainedRow = this.store.get<{ min_seq: number | null }>('SELECT MIN(seq) min_seq FROM domain_events')
    const minRetainedSeq = minRetainedRow?.min_seq ?? null

    const parsed = parseSinceCursor(opts.since)
    const needsReset =
      !parsed ||
      parsed.epoch !== epoch ||
      parsed.seq > visibleHeadSeq ||
      (minRetainedSeq !== null && minRetainedSeq > 1 && parsed.seq < minRetainedSeq - 1)

    if (needsReset) {
      return {
        epoch,
        cursor: `${epoch}:${visibleHeadSeq}`,
        events: [],
        hasMore: false,
        reset: true,
      }
    }

    const rows = this.store.all<{
      seq: number
      entity_kind: string
      entity_id: string
      action: string
      community_id: string | null
      visibility: DomainEventVisibility
      actor_id: string | null
      payload: string
      created: number
    }>(
      `SELECT de.seq,de.entity_kind,de.entity_id,de.action,de.community_id,de.visibility,de.actor_id,de.payload,de.created FROM domain_events de WHERE de.seq > ? AND ${elig.sql} ORDER BY de.seq ASC LIMIT ?`,
      parsed.seq,
      ...elig.args,
      limit + 1,
    )

    const hasMore = rows.length > limit
    const slice = rows.slice(0, limit)
    const events: DomainEventRow[] = slice.map((r) => ({
      seq: r.seq,
      entity_kind: r.entity_kind,
      entity_id: r.entity_id,
      action: r.action,
      community_id: r.community_id,
      visibility: r.visibility,
      actor_id: r.actor_id,
      payload: parseEventPayload(r.payload),
      created: r.created,
    }))
    const nextSeq = events.length ? events.at(-1)!.seq : parsed.seq
    return {
      epoch,
      cursor: `${epoch}:${nextSeq}`,
      events,
      hasMore,
      reset: false,
    }
  }

  list(query: DomainEventQuery = {}): { events: DomainEventRow[]; latestSeq: number; nextAfterSeq: number | null } {
    const afterSeq = Number.isSafeInteger(query.afterSeq) && (query.afterSeq ?? 0) >= 0 ? query.afterSeq! : 0
    const rawLimit = query.limit ?? 50
    const limit = Math.max(1, Math.min(200, Number.isSafeInteger(rawLimit) ? rawLimit : 50))
    const where: string[] = ['seq > ?']
    const args: Binding[] = [afterSeq]
    if (query.entityKind && /^[a-z0-9_-]{1,32}$/.test(query.entityKind)) {
      where.push('entity_kind = ?')
      args.push(query.entityKind)
    }
    if (query.communityId && /^[a-f0-9-]{1,64}$/i.test(query.communityId)) {
      where.push('community_id = ?')
      args.push(query.communityId)
    }
    if (query.visibility && ['public', 'private', 'node'].includes(query.visibility)) {
      where.push('visibility = ?')
      args.push(query.visibility)
    }
    const rows = this.store.all<{
      seq: number
      entity_kind: string
      entity_id: string
      action: string
      community_id: string | null
      visibility: DomainEventVisibility
      actor_id: string | null
      payload: string
      created: number
    }>(
      `SELECT seq,entity_kind,entity_id,action,community_id,visibility,actor_id,payload,created FROM domain_events WHERE ${where.join(' AND ')} ORDER BY seq ASC LIMIT ?`,
      ...args,
      limit + 1,
    )
    const slice = rows.slice(0, limit)
    const events: DomainEventRow[] = slice.map((r) => ({
      seq: r.seq,
      entity_kind: r.entity_kind,
      entity_id: r.entity_id,
      action: r.action,
      community_id: r.community_id,
      visibility: r.visibility,
      actor_id: r.actor_id,
      payload: parseEventPayload(r.payload),
      created: r.created,
    }))
    return {
      events,
      latestSeq: this.latestSeq(),
      nextAfterSeq: rows.length > limit && events.length ? events.at(-1)!.seq : null,
    }
  }
}
