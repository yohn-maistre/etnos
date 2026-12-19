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

/** Read interface over the append-only domain_events CDC log.
 * Operator-only via HTTP (/v1/ops/events); internal callers like Sleep Consolidation
 * pass visibility: 'public' explicitly so private metadata never leaks. */
export class DomainEvents {
  private readonly store: EtnosCore
  constructor(store: EtnosCore) {
    this.store = store
  }

  latestSeq(): number {
    return this.store.get<{ seq: number }>('SELECT COALESCE(MAX(seq),0) seq FROM domain_events')?.seq ?? 0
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
    const events: DomainEventRow[] = slice.map((r) => {
      let payload: Record<string, unknown> = {}
      try {
        const parsed = JSON.parse(r.payload) as unknown
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) payload = parsed as Record<string, unknown>
      } catch {
        payload = {}
      }
      return {
        seq: r.seq,
        entity_kind: r.entity_kind,
        entity_id: r.entity_id,
        action: r.action,
        community_id: r.community_id,
        visibility: r.visibility,
        actor_id: r.actor_id,
        payload,
        created: r.created,
      }
    })
    return {
      events,
      latestSeq: this.latestSeq(),
      nextAfterSeq: rows.length > limit && events.length ? events.at(-1)!.seq : null,
    }
  }
}
