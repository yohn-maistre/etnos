/**
 * Jejak Hari daily chronicles and Catatan Aksara briefings.
 *
 * Strict invariants:
 * - Works 100% deterministically when AI is off or a community is private.
 * - Public Lembaga (`scope='group'`) and node (`scope='node'`) heatmaps and
 *   day pages aggregate ONLY public child communities, so private room activity
 *   timing NEVER leaks onto public surfaces.
 */
import type { EtnosCore } from '../core/core.ts'
import { Fault } from '../core/core.ts'
import { postState } from '../posts/visibility.ts'
import type { ContestedTopic } from './sleep-consolidation.ts'

export type ChronicleScope = 'node' | 'community' | 'group'

export type ChronicleTile = {
  day: string
  count: number
  level: 0 | 1 | 2 | 3 | 4
  hasSummary: boolean
}

export type ChronicleDayCounts = {
  posts: number
  wiki: number
  kamus: number
  periksa: number
}

export type ChronicleDay = {
  day: string
  scope: ChronicleScope
  id: string
  summary: string
  aiUsed: boolean
  counts: ChronicleDayCounts
  posts: Array<{ id: string; text: string; communityId: string; authorName: string; created: number }>
  wikiUpdates: Array<{ id: string; title: string; communityId: string; created: number }>
  kamusUpdates: Array<{ id: string; lemma: string; gloss: string; communityId: string; updated: number }>
  contested: ContestedTopic[]
  citations: string[]
}

export type CatatanCard = {
  communityId: string
  day: string
  summary: string
  aiUsed: boolean
  contested: ContestedTopic[]
  citations: string[]
  counts: ChronicleDayCounts
}

const WIT_OFFSET_MS = 9 * 3600_000

function dayInJayapura(ms: number): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jayapura',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(ms)
  const map: Record<string, string> = {}
  for (const p of parts) map[p.type] = p.value
  return `${map.year}-${map.month}-${map.day}`
}

function dayRangeUtcMs(day: string): { startMs: number; endMs: number } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    throw new Fault(400, 'Format tanggal harus YYYY-MM-DD')
  }
  const [y, mo, d] = day.split('-').map(Number)
  const utcMidnight = Date.UTC(y, mo - 1, d)
  if (!Number.isFinite(utcMidnight)) throw new Fault(400, 'Tanggal tidak valid')
  // Check rollover (e.g., 2026-02-31).
  const check = new Date(utcMidnight)
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    throw new Fault(400, 'Tanggal tidak valid')
  }
  const startMs = utcMidnight - WIT_OFFSET_MS
  return { startMs, endMs: startMs + 86_400_000 }
}

function parseArray<T>(raw: string | null | undefined): T[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed as T[]) : []
  } catch {
    return []
  }
}

function activityLevel(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0
  if (count === 1) return 1
  if (count <= 3) return 2
  if (count <= 6) return 3
  return 4
}

export class Chronicles {
  private readonly store: EtnosCore
  constructor(store: EtnosCore) {
    this.store = store
  }

  /** Resolves eligible community IDs for the requested scope and reader.
   * For `node` and public `group`, ONLY public communities are ever included. */
  private resolveScope(
    actorId: string | undefined,
    scope: ChronicleScope,
    id?: string,
  ): { scopeKind: ChronicleScope; scopeId: string; scopeTitle: string; communityIds: string[]; allowAi: boolean } {
    if (scope === 'node') {
      const comms = this.store.all<{ id: string }>(
        "SELECT id FROM communities WHERE visibility='public' AND COALESCE(archived,0)=0",
      )
      return {
        scopeKind: 'node',
        scopeId: 'public',
        scopeTitle: 'etnos',
        communityIds: comms.map((c) => c.id),
        allowAi: true,
      }
    }
    if (scope === 'community') {
      if (!id) throw new Fault(400, 'communityId wajib diisi')
      const comm = this.store.community(id)
      if (!this.store.canRead(actorId, comm)) throw new Fault(404, 'Not found')
      return {
        scopeKind: 'community',
        scopeId: comm.id,
        scopeTitle: comm.title,
        communityIds: [comm.id],
        allowAi: comm.visibility === 'public',
      }
    }
    if (scope === 'group') {
      if (!id) throw new Fault(400, 'groupId wajib diisi')
      const group = this.store.get<{ id: string; title: string; visibility: string }>(
        'SELECT id,title,visibility FROM groups WHERE id=?',
        id,
      )
      if (!group) throw new Fault(404, 'Not found')
      if (group.visibility !== 'public') {
        if (!actorId) throw new Fault(404, 'Not found')
        const member = this.store.get(
          'SELECT 1 FROM group_members WHERE group_id=? AND actor_id=? AND active=1',
          group.id,
          actorId,
        )
        if (!member) throw new Fault(404, 'Not found')
        const comms = this.store.all<{ id: string }>(
          'SELECT c.id FROM spaces s JOIN communities c ON c.id=s.community_id WHERE s.group_id=? AND COALESCE(c.archived,0)=0',
          group.id,
        )
        return {
          scopeKind: 'group',
          scopeId: group.id,
          scopeTitle: group.title,
          communityIds: comms.map((c) => c.id),
          allowAi: false,
        }
      }
      // Public Lembaga: strictly public child communities only (zero private timing leak).
      const comms = this.store.all<{ id: string }>(
        "SELECT c.id FROM spaces s JOIN communities c ON c.id=s.community_id WHERE s.group_id=? AND c.visibility='public' AND COALESCE(c.archived,0)=0",
        group.id,
      )
      return {
        scopeKind: 'group',
        scopeId: group.id,
        scopeTitle: group.title,
        communityIds: comms.map((c) => c.id),
        allowAi: true,
      }
    }
    throw new Fault(400, 'Cakupan tidak valid')
  }

  private bumpCounts(
    map: Map<string, number>,
    rows: readonly { ts: number }[],
  ): void {
    for (const r of rows) {
      const day = dayInJayapura(r.ts)
      map.set(day, (map.get(day) ?? 0) + 1)
    }
  }

  /** 12-week (default 84 days, clamped 7..84) daily activity heatmap tiles in Asia/Jayapura dates. */
  tiles(
    actorId: string | undefined,
    opts: { scope?: string; id?: string; days?: number } = {},
  ): { scope: ChronicleScope; id: string; timezone: string; days: number; tiles: ChronicleTile[] } {
    const scope = (opts.scope === 'community' || opts.scope === 'group' ? opts.scope : 'node') as ChronicleScope
    const rawDays = opts.days ?? 84
    const days = Math.max(7, Math.min(84, Number.isFinite(rawDays) ? Math.floor(rawDays) : 84))
    const resolved = this.resolveScope(actorId, scope, opts.id)
    const now = this.store.clock()
    const today = dayInJayapura(now)
    const { endMs } = dayRangeUtcMs(today)
    const startMs = endMs - days * 86_400_000

    const counts = new Map<string, number>()
    if (resolved.communityIds.length > 0) {
      const jsonIds = JSON.stringify(resolved.communityIds)
      this.bumpCounts(
        counts,
        this.store.all<{ ts: number }>(
          `SELECT p.created ts FROM posts p WHERE p.community_id IN (SELECT value FROM json_each(?)) AND ${postState('live', 'p')} AND p.created>=? AND p.created<?`,
          jsonIds,
          startMs,
          endMs,
        ),
      )
      this.bumpCounts(
        counts,
        this.store.all<{ ts: number }>(
          `SELECT wr.created ts FROM wiki_revisions wr JOIN wiki_pages wp ON wp.id=wr.page_id WHERE wp.community_id IN (SELECT value FROM json_each(?)) AND wr.created>=? AND wr.created<?`,
          jsonIds,
          startMs,
          endMs,
        ),
      )
      this.bumpCounts(
        counts,
        this.store.all<{ ts: number }>(
          `SELECT k.updated ts FROM kamus_entries k WHERE k.community_id IN (SELECT value FROM json_each(?)) AND k.sensitive=0 AND k.updated>=? AND k.updated<?`,
          jsonIds,
          startMs,
          endMs,
        ),
      )
      this.bumpCounts(
        counts,
        this.store.all<{ ts: number }>(
          `SELECT cl.created ts FROM claims cl WHERE cl.community_id IN (SELECT value FROM json_each(?)) AND cl.state<>'withdrawn' AND cl.created>=? AND cl.created<?`,
          jsonIds,
          startMs,
          endMs,
        ),
      )
    }

    const summaryDays = new Set<string>()
    if (resolved.allowAi) {
      const rows = this.store.all<{ day: string }>(
        'SELECT day FROM community_chronicles WHERE scope_kind=? AND scope_id=?',
        resolved.scopeKind,
        resolved.scopeId,
      )
      for (const r of rows) summaryDays.add(r.day)
    }

    const tiles: ChronicleTile[] = []
    for (let i = days - 1; i >= 0; i--) {
      const day = dayInJayapura(endMs - 1 - i * 86_400_000)
      const count = counts.get(day) ?? 0
      tiles.push({
        day,
        count,
        level: activityLevel(count),
        hasSummary: summaryDays.has(day),
      })
    }

    return {
      scope: resolved.scopeKind,
      id: resolved.scopeId,
      timezone: 'Asia/Jayapura',
      days,
      tiles,
    }
  }

  /** Daily chronicle for one YYYY-MM-DD date in Asia/Jayapura, with deterministic AI-off fallback. */
  day(
    actorId: string | undefined,
    dayStr: string,
    opts: { scope?: string; id?: string } = {},
  ): ChronicleDay {
    const { startMs, endMs } = dayRangeUtcMs(dayStr)
    const scope = (opts.scope === 'community' || opts.scope === 'group' ? opts.scope : 'node') as ChronicleScope
    const resolved = this.resolveScope(actorId, scope, opts.id)

    let posts: ChronicleDay['posts'] = []
    let wikiUpdates: ChronicleDay['wikiUpdates'] = []
    let kamusUpdates: ChronicleDay['kamusUpdates'] = []
    let periksaCount = 0

    if (resolved.communityIds.length > 0) {
      const jsonIds = JSON.stringify(resolved.communityIds)
      posts = this.store.all<{ id: string; text: string; communityId: string; authorName: string; created: number }>(
        `SELECT p.id,p.text,p.community_id communityId,COALESCE(a.name,'anggota') authorName,p.created
         FROM posts p
         LEFT JOIN actors a ON a.id=p.author_id
         WHERE p.community_id IN (SELECT value FROM json_each(?)) AND ${postState('live', 'p')}
           AND p.created>=? AND p.created<?
         ORDER BY p.created DESC, p.id DESC LIMIT 30`,
        jsonIds,
        startMs,
        endMs,
      )
      wikiUpdates = this.store.all<{ id: string; title: string; communityId: string; created: number }>(
        `SELECT wp.id,wp.title,wp.community_id communityId,wr.created
         FROM wiki_revisions wr JOIN wiki_pages wp ON wp.id=wr.page_id
         WHERE wp.community_id IN (SELECT value FROM json_each(?)) AND wr.created>=? AND wr.created<?
         ORDER BY wr.created DESC LIMIT 20`,
        jsonIds,
        startMs,
        endMs,
      )
      kamusUpdates = this.store.all<{ id: string; lemma: string; gloss: string; communityId: string; updated: number }>(
        `SELECT k.id,k.lemma,k.gloss,k.community_id communityId,k.updated
         FROM kamus_entries k
         WHERE k.community_id IN (SELECT value FROM json_each(?)) AND k.sensitive=0
           AND k.updated>=? AND k.updated<?
         ORDER BY k.updated DESC LIMIT 20`,
        jsonIds,
        startMs,
        endMs,
      )
      periksaCount = this.store.get<{ n: number }>(
        `SELECT COUNT(*) n FROM claims cl
         WHERE cl.community_id IN (SELECT value FROM json_each(?)) AND cl.state<>'withdrawn'
           AND cl.created>=? AND cl.created<?`,
        jsonIds,
        startMs,
        endMs,
      )!.n
    }

    const counts: ChronicleDayCounts = {
      posts: posts.length,
      wiki: wikiUpdates.length,
      kamus: kamusUpdates.length,
      periksa: periksaCount,
    }

    const stored = resolved.allowAi
      ? this.store.get<{
          summary: string
          contested_json: string
          citations_json: string
          model: string
        }>(
          'SELECT summary,contested_json,citations_json,model FROM community_chronicles WHERE scope_kind=? AND scope_id=? AND day=?',
          resolved.scopeKind,
          resolved.scopeId,
          dayStr,
        )
      : undefined

    const aiUsed = !!stored && !stored.model.startsWith('model-free:')
    const defaultParts: string[] = []
    if (counts.posts > 0) defaultParts.push(`${counts.posts} kiriman`)
    if (counts.wiki > 0) defaultParts.push(`${counts.wiki} pembaruan wiki`)
    if (counts.kamus > 0) defaultParts.push(`${counts.kamus} entri kamus`)
    if (counts.periksa > 0) defaultParts.push(`${counts.periksa} kartu Periksa`)
    const deterministicSummary = defaultParts.length
      ? `Catatan ${resolved.scopeTitle} pada ${dayStr}: ${defaultParts.join(', ')}.`
      : `Tidak ada pembaruan tercatat di ${resolved.scopeTitle} pada ${dayStr}.`

    const fallbackCitations = [
      ...posts.slice(0, 6).map((p) => `/square/${p.id}`),
      ...wikiUpdates.slice(0, 4).map((w) => `/wiki/${w.id}`),
    ]

    return {
      day: dayStr,
      scope: resolved.scopeKind,
      id: resolved.scopeId,
      summary: stored?.summary ?? deterministicSummary,
      aiUsed,
      counts,
      posts: posts.map((p) => ({ ...p, text: p.text.slice(0, 280) })),
      wikiUpdates,
      kamusUpdates,
      contested: stored ? parseArray<ContestedTopic>(stored.contested_json) : [],
      citations: stored ? parseArray<string>(stored.citations_json) : fallbackCitations,
    }
  }

  /** Latest Catatan Aksara card for one community. Private rooms get a deterministic zero-AI card for active members only. */
  catatan(actorId: string | undefined, communityId: string): CatatanCard {
    const comm = this.store.community(communityId)
    if (!this.store.canRead(actorId, comm)) throw new Fault(404, 'Not found')
    const today = dayInJayapura(this.store.clock())
    if (comm.visibility === 'public') {
      const latest = this.store.get<{
        day: string
        post_count: number
        wiki_count: number
        kamus_count: number
        periksa_count: number
        summary: string
        contested_json: string
        citations_json: string
        model: string
      }>(
        "SELECT * FROM community_chronicles WHERE scope_kind='community' AND scope_id=? ORDER BY day DESC LIMIT 1",
        communityId,
      )
      if (latest) {
        return {
          communityId,
          day: latest.day,
          summary: latest.summary,
          aiUsed: !latest.model.startsWith('model-free:'),
          contested: parseArray<ContestedTopic>(latest.contested_json),
          citations: parseArray<string>(latest.citations_json),
          counts: {
            posts: latest.post_count,
            wiki: latest.wiki_count,
            kamus: latest.kamus_count,
            periksa: latest.periksa_count,
          },
        }
      }
    }
    const dayView = this.day(actorId, today, { scope: 'community', id: communityId })
    return {
      communityId,
      day: dayView.day,
      summary: dayView.summary,
      aiUsed: false,
      contested: dayView.contested,
      citations: dayView.citations,
      counts: dayView.counts,
    }
  }
}
