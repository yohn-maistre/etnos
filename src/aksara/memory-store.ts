/**
 * Pure-TypeScript MemoryPort implementation over EtnosCore SQLite:
 * - Dated public thread observations & reflections (`aksara_observations`)
 * - Opt-in user-editable public Peer Cards (`aksara_peer_cards`, "siapa tahu apa")
 * - Public-only per-Lembaga Mental Models (`lembaga_mental_models`)
 *
 * Strictly enforces Invariant 8: private communities are never read, summarized,
 * or exposed to hosted models, peer discovery, or public Lembaga mental models.
 */
import { randomUUID } from 'node:crypto'
import type { EtnosCore } from '../core/core.ts'
import { Fault } from '../core/core.ts'
import { modelMayRead, postState, visiblePosts, VISITOR } from '../posts/visibility.ts'
import { redactPublicModelText } from '../core/redaction.ts'
import type {
  LembagaMentalModel,
  MemoryPort,
  ObservationInput,
  ObservationRecord,
  PeerCard,
  PeerCardPatch,
} from './harness-port.ts'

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

function cleanStringList(input: unknown, maxItems = 12, maxLen = 60): string[] {
  if (!Array.isArray(input)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of input) {
    if (typeof raw !== 'string') continue
    const cleaned = raw.replace(/[—–]/g, ', ').replace(/\s+/g, ' ').trim().slice(0, maxLen)
    if (!cleaned) continue
    const key = cleaned.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(cleaned)
    if (out.length >= maxItems) break
  }
  return out
}

function parseJsonStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export class SqliteMemoryPort implements MemoryPort {
  private readonly store: EtnosCore
  constructor(store: EtnosCore) {
    this.store = store
  }

  recordObservation(input: ObservationInput): ObservationRecord {
    const comm = this.store.community(input.communityId)
    if (!modelMayRead(comm)) {
      throw new Fault(403, 'Observasi Aksara hanya tersedia untuk komunitas publik.')
    }
    const now = this.store.clock()
    const day = input.day && /^\d{4}-\d{2}-\d{2}$/.test(input.day) ? input.day : dayInJayapura(now)
    const kind = input.kind === 'reflection' ? 'reflection' : 'observation'
    const summary = redactPublicModelText(input.summary)
      .text.replace(/[—–]/g, ', ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 600)
    if (!summary) throw new Fault(400, 'Ringkasan observasi wajib diisi.')
    const citations = cleanStringList(input.citations ?? [], 8, 240)
    const id = randomUUID()
    const threadRootId = input.threadRootId?.trim() || null

    this.store.run(
      `INSERT INTO aksara_observations(id,community_id,thread_root_id,day,kind,summary,citations,visibility,created)
       VALUES(?,?,?,?,?,?,?,'public',?)`,
      id,
      input.communityId,
      threadRootId,
      day,
      kind,
      summary,
      JSON.stringify(citations),
      now,
    )

    // Compress older raw observations when a public community accumulates > 12 raw rows.
    if (kind === 'observation') {
      this.compressObservationsIfNeeded(input.communityId, day, now)
    }

    return {
      id,
      communityId: input.communityId,
      threadRootId,
      day,
      kind,
      summary,
      citations,
      visibility: 'public',
      created: now,
    }
  }

  private compressObservationsIfNeeded(communityId: string, day: string, now: number): void {
    const rawRows = this.store.all<{
      id: string
      summary: string
      citations: string
      created: number
    }>(
      "SELECT id,summary,citations,created FROM aksara_observations WHERE community_id=? AND kind='observation' AND visibility='public' ORDER BY created ASC, id ASC",
      communityId,
    )
    if (rawRows.length <= 12) return
    const batch = rawRows.slice(0, rawRows.length - 8)
    const snippets = batch.slice(-4).map((r) => r.summary.slice(0, 90))
    const refCitations = [
      ...new Set(batch.flatMap((r) => parseJsonStringArray(r.citations))),
    ].slice(0, 8)
    const reflectionText = `Refleksi ${batch.length} catatan publik sebelumnya: ${snippets.join('; ')}`
      .replace(/[—–]/g, ', ')
      .slice(0, 600)
    this.store.tx(() => {
      this.store.run(
        `INSERT INTO aksara_observations(id,community_id,thread_root_id,day,kind,summary,citations,visibility,created)
         VALUES(?,?,NULL,?,'reflection',?,?,'public',?)`,
        randomUUID(),
        communityId,
        day,
        reflectionText,
        JSON.stringify(refCitations),
        now,
      )
      for (const old of batch) {
        this.store.run('DELETE FROM aksara_observations WHERE id=?', old.id)
      }
    })
  }

  listObservations(communityId: string, limit = 12): ObservationRecord[] {
    const comm = this.store.community(communityId)
    if (!modelMayRead(comm)) return []
    const cap = Math.max(1, Math.min(50, Math.floor(limit)))
    const rows = this.store.all<{
      id: string
      community_id: string
      thread_root_id: string | null
      day: string
      kind: 'observation' | 'reflection'
      summary: string
      citations: string
      visibility: 'public'
      created: number
    }>(
      "SELECT * FROM aksara_observations WHERE community_id=? AND visibility='public' ORDER BY day DESC, created DESC LIMIT ?",
      communityId,
      cap,
    )
    return rows.map((r) => ({
      id: r.id,
      communityId: r.community_id,
      threadRootId: r.thread_root_id,
      day: r.day,
      kind: r.kind,
      summary: r.summary,
      citations: parseJsonStringArray(r.citations),
      visibility: 'public',
      created: r.created,
    }))
  }

  getPeerCard(actorId: string, viewerActorId?: string): PeerCard | null {
    const row = this.store.get<{
      actor_id: string
      opt_in: number
      topics_json: string
      languages_json: string
      places_json: string
      note: string
      updated: number
    }>('SELECT * FROM aksara_peer_cards WHERE actor_id=?', actorId)
    if (!row) {
      if (viewerActorId && viewerActorId === actorId) {
        return {
          actorId,
          optIn: false,
          topics: [],
          languages: [],
          places: [],
          note: '',
          updated: 0,
        }
      }
      return null
    }
    const isSelf = !!viewerActorId && viewerActorId === actorId
    if (!isSelf && row.opt_in !== 1) return null
    return {
      actorId: row.actor_id,
      optIn: row.opt_in === 1,
      topics: parseJsonStringArray(row.topics_json),
      languages: parseJsonStringArray(row.languages_json),
      places: parseJsonStringArray(row.places_json),
      note: row.note,
      updated: row.updated,
    }
  }

  upsertPeerCard(actorId: string, patch: PeerCardPatch): PeerCard {
    const actor = this.store.actor(actorId)
    if (actor.kind !== 'human') {
      throw new Fault(403, 'Kartu pengetahuan hanya dapat diatur oleh akun manusia.')
    }
    const existing = this.getPeerCard(actorId, actorId)
    const optIn = patch.optIn !== undefined ? Boolean(patch.optIn) : existing?.optIn ?? false
    const topics = patch.topics !== undefined ? cleanStringList(patch.topics, 12, 60) : existing?.topics ?? []
    const languages =
      patch.languages !== undefined ? cleanStringList(patch.languages, 8, 60) : existing?.languages ?? []
    const places = patch.places !== undefined ? cleanStringList(patch.places, 8, 60) : existing?.places ?? []
    const note =
      patch.note !== undefined
        ? patch.note.replace(/[—–]/g, ', ').replace(/\s+/g, ' ').trim().slice(0, 280)
        : existing?.note ?? ''
    const now = this.store.clock()
    this.store.run(
      `INSERT INTO aksara_peer_cards(actor_id,opt_in,topics_json,languages_json,places_json,note,updated)
       VALUES(?,?,?,?,?,?,?)
       ON CONFLICT(actor_id) DO UPDATE SET
         opt_in=excluded.opt_in,
         topics_json=excluded.topics_json,
         languages_json=excluded.languages_json,
         places_json=excluded.places_json,
         note=excluded.note,
         updated=excluded.updated`,
      actorId,
      optIn ? 1 : 0,
      JSON.stringify(topics),
      JSON.stringify(languages),
      JSON.stringify(places),
      note,
      now,
    )
    return { actorId, optIn, topics, languages, places, note, updated: now }
  }

  getLembagaMentalModel(groupId: string): LembagaMentalModel | null {
    const group = this.store.get<{ id: string; visibility: string }>(
      'SELECT id,visibility FROM groups WHERE id=?',
      groupId,
    )
    if (!group || group.visibility !== 'public') return null
    const row = this.store.get<{
      group_id: string
      summary: string
      open_questions_json: string
      priorities_json: string
      citations_json: string
      model: string
      updated: number
    }>('SELECT * FROM lembaga_mental_models WHERE group_id=?', groupId)
    if (!row) return null
    return {
      groupId: row.group_id,
      summary: row.summary,
      openQuestions: parseJsonStringArray(row.open_questions_json),
      priorities: parseJsonStringArray(row.priorities_json),
      citations: parseJsonStringArray(row.citations_json),
      model: row.model,
      updated: row.updated,
    }
  }

  saveLembagaMentalModel(model: LembagaMentalModel): LembagaMentalModel {
    const group = this.store.get<{ id: string; visibility: string }>(
      'SELECT id,visibility FROM groups WHERE id=?',
      model.groupId,
    )
    if (!group || group.visibility !== 'public') {
      throw new Fault(403, 'Model mental lembaga publik hanya tersedia untuk grup publik.')
    }
    const cleanSummary = model.summary.replace(/[—–]/g, ', ').replace(/\s+/g, ' ').trim().slice(0, 800)
    const openQuestions = cleanStringList(model.openQuestions, 10, 200)
    const priorities = cleanStringList(model.priorities, 10, 140)
    const citations = cleanStringList(model.citations, 12, 240)
    const updated = model.updated || this.store.clock()
    this.store.run(
      `INSERT INTO lembaga_mental_models(group_id,summary,open_questions_json,priorities_json,citations_json,model,updated)
       VALUES(?,?,?,?,?,?,?)
       ON CONFLICT(group_id) DO UPDATE SET
         summary=excluded.summary,
         open_questions_json=excluded.open_questions_json,
         priorities_json=excluded.priorities_json,
         citations_json=excluded.citations_json,
         model=excluded.model,
         updated=excluded.updated`,
      model.groupId,
      cleanSummary,
      JSON.stringify(openQuestions),
      JSON.stringify(priorities),
      JSON.stringify(citations),
      model.model,
      updated,
    )
    return {
      groupId: model.groupId,
      summary: cleanSummary,
      openQuestions,
      priorities,
      citations,
      model: model.model,
      updated,
    }
  }

  /** Deterministically compiles a public-only Lembaga mental model from bound public spaces. */
  compileLembagaMentalModel(groupId: string): LembagaMentalModel | null {
    const group = this.store.get<{ id: string; title: string; visibility: string }>(
      'SELECT id,title,visibility FROM groups WHERE id=?',
      groupId,
    )
    if (!group || group.visibility !== 'public') return null
    const publicSpaces = this.store.all<{ id: string; title: string }>(
      `SELECT c.id,c.title
       FROM spaces s
       JOIN communities c ON c.id=s.community_id
       WHERE s.group_id=? AND c.visibility='public' AND COALESCE(c.archived,0)=0
       ORDER BY c.title`,
      groupId,
    )
    const now = this.store.clock()
    if (!publicSpaces.length) {
      return this.saveLembagaMentalModel({
        groupId,
        summary: `${group.title} belum memiliki ruang publik aktif yang dirangkum.`,
        openQuestions: [],
        priorities: [],
        citations: [],
        model: 'model-free:lembaga-mental-model',
        updated: now,
      })
    }
    const spaceIds = publicSpaces.map((s) => s.id)
    const vis = visiblePosts(VISITOR, { p: 'p', c: 'c' })
    const postCount = this.store.get<{ n: number }>(
      `SELECT COUNT(*) n FROM posts p JOIN communities c ON c.id=p.community_id
       WHERE ${vis.sql} AND p.community_id IN (SELECT value FROM json_each(?)) AND p.created>=?`,
      JSON.stringify(spaceIds),
      now - 7 * 86_400_000,
    )!.n
    const openClaims = this.store.all<{ id: string; community_id: string; subject: string }>(
      `SELECT cl.id,cl.community_id,cl.subject
       FROM claims cl JOIN communities c ON c.id=cl.community_id
       WHERE c.visibility='public' AND cl.community_id IN (SELECT value FROM json_each(?))
         AND cl.state IN ('open','split')
       ORDER BY cl.created DESC LIMIT 6`,
      JSON.stringify(spaceIds),
    )
    const openQuestions = openClaims.map((cl) => `Verifikasi terbuka untuk ${cl.subject}`)
    const priorities = publicSpaces.slice(0, 6).map((sp) => sp.title)
    const citations = [
      ...publicSpaces.slice(0, 6).map((sp) => `/communities/${sp.id}`),
      ...openClaims.slice(0, 4).map((cl) => `/communities/${cl.community_id}?tab=periksa`),
    ]
    const liveCheck = this.store.get<{ n: number }>(
      `SELECT COUNT(*) n FROM posts p
       WHERE p.community_id IN (SELECT value FROM json_each(?)) AND ${postState('live', 'p')}`,
      JSON.stringify(spaceIds),
    )!.n
    const summary =
      `${group.title} mengelola ${publicSpaces.length} ruang publik (${postCount} kiriman baru 7 hari terakhir, ${liveCheck} kiriman aktif)` +
      (openClaims.length ? ` dengan ${openClaims.length} pokok verifikasi terbuka.` : '.')
    return this.saveLembagaMentalModel({
      groupId,
      summary,
      openQuestions,
      priorities,
      citations: [...new Set(citations)].slice(0, 12),
      model: 'model-free:lembaga-mental-model',
      updated: now,
    })
  }
}
