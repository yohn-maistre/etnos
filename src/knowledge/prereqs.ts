import { randomUUID } from 'node:crypto'
import { Fault, type EtnosCore } from '../core/core.ts'

export const PREREQ_ITEM_KINDS = ['entry', 'kamus', 'wiki', 'topic'] as const
export type PrereqItemKind = (typeof PREREQ_ITEM_KINDS)[number]
export type PrereqStrength = 'hard' | 'soft'

export type PrereqEdge = {
  id: string
  communityId: string
  fromKind: PrereqItemKind
  fromId: string
  toKind: PrereqItemKind
  toId: string
  kind: PrereqStrength
  reason: string
  createdBy: string
  created: number
}

export type PrereqOrderNode = {
  key: string
  itemKind: PrereqItemKind
  itemId: string
  depth: number
}

type EdgeRow = {
  id: string
  community_id: string
  from_kind: PrereqItemKind
  from_id: string
  to_kind: PrereqItemKind
  to_id: string
  kind: PrereqStrength
  reason: string
  created_by: string
  created: number
}

const nodeKey = (kind: PrereqItemKind, id: string) => `${kind}:${id}`
const cleanId = (v: unknown, label: string) => {
  if (typeof v !== 'string') throw new Fault(400, `${label} wajib diisi.`)
  const s = v.trim()
  if (!s || s.length > 160 || !/^[A-Za-z0-9_.:/-]+$/.test(s)) throw new Fault(400, `${label} tidak valid.`)
  return s
}

function toView(r: EdgeRow): PrereqEdge {
  return {
    id: r.id,
    communityId: r.community_id,
    fromKind: r.from_kind,
    fromId: r.from_id,
    toKind: r.to_kind,
    toId: r.to_id,
    kind: r.kind,
    reason: r.reason,
    createdBy: r.created_by,
    created: r.created,
  }
}

function hasHardCycle(edges: readonly { from: string; to: string; kind: PrereqStrength }[]): boolean {
  const adj = new Map<string, string[]>()
  for (const e of edges) {
    if (e.kind !== 'hard') continue
    let next = adj.get(e.from)
    if (!next) {
      next = []
      adj.set(e.from, next)
    }
    next.push(e.to)
  }
  const color = new Map<string, 1 | 2>()
  const dfs = (u: string): boolean => {
    color.set(u, 1)
    for (const v of adj.get(u) ?? []) {
      const c = color.get(v)
      if (c === 1) return true
      if (!c && dfs(v)) return true
    }
    color.set(u, 2)
    return false
  }
  for (const node of adj.keys()) {
    if (!color.get(node) && dfs(node)) return true
  }
  return false
}

/** Topological order across hard prerequisites (with soft targets included at depth >= 0). */
export function topologicalPrereqOrder(edges: readonly PrereqEdge[]): PrereqOrderNode[] {
  const nodes = new Map<string, { itemKind: PrereqItemKind; itemId: string }>()
  const indeg = new Map<string, number>()
  const adj = new Map<string, string[]>()
  const ensure = (k: PrereqItemKind, id: string) => {
    const key = nodeKey(k, id)
    if (!nodes.has(key)) {
      nodes.set(key, { itemKind: k, itemId: id })
      indeg.set(key, 0)
      adj.set(key, [])
    }
    return key
  }
  for (const e of edges) {
    const u = ensure(e.fromKind, e.fromId)
    const v = ensure(e.toKind, e.toId)
    if (e.kind === 'hard') {
      adj.get(u)!.push(v)
      indeg.set(v, (indeg.get(v) ?? 0) + 1)
    }
  }
  const depth = new Map<string, number>()
  const queue = [...nodes.keys()].filter((k) => (indeg.get(k) ?? 0) === 0).sort()
  for (const k of queue) depth.set(k, 0)
  const ordered: PrereqOrderNode[] = []
  while (queue.length) {
    const u = queue.shift()!
    const d = depth.get(u) ?? 0
    const meta = nodes.get(u)!
    ordered.push({ key: u, itemKind: meta.itemKind, itemId: meta.itemId, depth: d })
    for (const v of adj.get(u) ?? []) {
      const nextDepth = Math.max(depth.get(v) ?? 0, d + 1)
      depth.set(v, nextDepth)
      const nextIn = (indeg.get(v) ?? 1) - 1
      indeg.set(v, nextIn)
      if (nextIn === 0) queue.push(v)
    }
    queue.sort((a, b) => (depth.get(a) ?? 0) - (depth.get(b) ?? 0) || a.localeCompare(b))
  }
  return ordered
}

/** Community-scoped curriculum DAG seam for Kamus and Muatan Lokal learning paths. */
export class PrereqDag {
  private readonly store: EtnosCore
  constructor(store: EtnosCore) {
    this.store = store
  }

  private rows(communityId: string): EdgeRow[] {
    return this.store.all<EdgeRow>('SELECT * FROM prereq_edges WHERE community_id=? ORDER BY created ASC, id ASC', communityId)
  }

  list(actorId: string | undefined, communityId: string): { edges: PrereqEdge[]; order: PrereqOrderNode[] } {
    const c = this.store.community(communityId)
    if (!this.store.canRead(actorId, c)) throw new Fault(404, 'Not found')
    const edges = this.rows(communityId).map(toView)
    return { edges, order: topologicalPrereqOrder(edges) }
  }

  order(actorId: string | undefined, communityId: string): PrereqOrderNode[] {
    return this.list(actorId, communityId).order
  }

  add(
    actorId: string,
    communityId: string,
    input: { fromKind?: unknown; fromId?: unknown; toKind?: unknown; toId?: unknown; kind?: unknown; reason?: unknown },
  ): PrereqEdge {
    const s = this.store
    return s.tx(() => {
      s.requireSteward(actorId, communityId)
      if (s.actor(actorId).kind !== 'human') throw new Fault(403, 'Human steward required')
      const fromKind = input.fromKind as PrereqItemKind
      const toKind = input.toKind as PrereqItemKind
      if (!PREREQ_ITEM_KINDS.includes(fromKind) || !PREREQ_ITEM_KINDS.includes(toKind)) {
        throw new Fault(400, 'Jenis item prasyarat tidak dikenal.')
      }
      const fromId = cleanId(input.fromId, 'Item asal')
      const toId = cleanId(input.toId, 'Item tujuan')
      if (fromKind === toKind && fromId === toId) {
        throw new Fault(400, 'Item tidak bisa menjadi prasyarat bagi dirinya sendiri.')
      }
      const kind: PrereqStrength = input.kind === 'hard' ? 'hard' : 'soft'
      const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 240) : ''
      const existing = this.rows(communityId)
      if (existing.some((e) => e.from_kind === fromKind && e.from_id === fromId && e.to_kind === toKind && e.to_id === toId)) {
        throw new Fault(409, 'Prasyarat ini sudah ada.')
      }
      if (
        kind === 'hard' &&
        hasHardCycle([
          ...existing.map((e) => ({ from: nodeKey(e.from_kind, e.from_id), to: nodeKey(e.to_kind, e.to_id), kind: e.kind })),
          { from: nodeKey(fromKind, fromId), to: nodeKey(toKind, toId), kind },
        ])
      ) {
        throw new Fault(409, 'Prasyarat ini membentuk lingkaran.')
      }
      const id = randomUUID()
      const created = s.clock()
      s.run(
        'INSERT INTO prereq_edges(id,community_id,from_kind,from_id,to_kind,to_id,kind,reason,created_by,created) VALUES(?,?,?,?,?,?,?,?,?,?)',
        id,
        communityId,
        fromKind,
        fromId,
        toKind,
        toId,
        kind,
        reason,
        actorId,
        created,
      )
      s.audit(actorId, 'prereq.add', id)
      return { id, communityId, fromKind, fromId, toKind, toId, kind, reason, createdBy: actorId, created }
    })
  }

  remove(actorId: string, edgeId: string): { deleted: true; id: string } {
    const s = this.store
    return s.tx(() => {
      const row = s.get<EdgeRow>('SELECT * FROM prereq_edges WHERE id=?', edgeId)
      if (!row) throw new Fault(404, 'Not found')
      s.requireSteward(actorId, row.community_id)
      if (s.actor(actorId).kind !== 'human') throw new Fault(403, 'Human steward required')
      s.run('DELETE FROM prereq_edges WHERE id=?', edgeId)
      s.audit(actorId, 'prereq.delete', edgeId)
      return { deleted: true, id: edgeId }
    })
  }
}
