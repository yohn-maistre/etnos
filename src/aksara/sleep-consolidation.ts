import { randomUUID } from 'node:crypto'
import type { EtnosCore } from '../core/core.ts'
import { Fault } from '../core/core.ts'
import { MODEL, modelMayRead, visiblePosts } from '../posts/visibility.ts'
import { redactPublicModelText } from '../core/redaction.ts'
import type { Models } from './models.ts'
import { AKSARA_VOICE_TENANG, tidyPost } from './aksara-voice.ts'
import { evaluateSentinel } from './sentinel.ts'
import { SqliteMemoryPort } from './memory-store.ts'

export type ContestedAccount = {
  claim: string
  attribution: string
  state: string
}

export type ContestedTopic = {
  topic: string
  accounts: ContestedAccount[]
}

export type CommunityMemoryRow = {
  id: string
  communityId: string
  day: string
  windowFromSeq: number
  windowToSeq: number
  digest: string
  contested: ContestedTopic[]
  citations: string[]
  model: string
  created: number
}

export type SleepTarget = {
  communityId: string
  communityTitle: string
  agentId: string
}

export type SleepDeps = {
  models?: () => Promise<Models | undefined>
}

export type SleepPrepared = {
  model: string
  inputTokens: number
  outputTokens: number
  commit: () => { resultKind: 'memory'; resultId: string }
}

type ClaimRow = {
  id: string
  subject: string
  statement: string
  state: string
  evidence: string
  proposer_name: string
}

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

function normalizeText(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()
}

/** Detect conflicting attributed accounts across Periksa claims on the same subject.
 * Never picks a winner: differing accounts stay side by side with attribution. */
export function findContestedTopics(claims: readonly ClaimRow[]): ContestedTopic[] {
  const bySubject = new Map<string, ClaimRow[]>()
  for (const cl of claims) {
    if (cl.state === 'withdrawn') continue
    const key = normalizeText(cl.subject)
    if (!key) continue
    let list = bySubject.get(key)
    if (!list) {
      list = []
      bySubject.set(key, list)
    }
    list.push(cl)
  }
  const contested: ContestedTopic[] = []
  for (const rows of bySubject.values()) {
    const distinctStatements = new Set(rows.map((r) => normalizeText(r.statement)))
    const hasSplit = rows.some((r) => r.state === 'split' || r.state === 'rejected')
    if (rows.length >= 2 && (distinctStatements.size >= 2 || hasSplit)) {
      contested.push({
        topic: rows[0].subject,
        accounts: rows.slice(0, 6).map((r) => {
          let source = r.proposer_name || 'anggota'
          try {
            const ev = JSON.parse(r.evidence) as Array<{ source?: string }>
            if (typeof ev?.[0]?.source === 'string' && ev[0].source.trim()) {
              source = ev[0].source.trim().slice(0, 80)
            }
          } catch {
            // Keep author fallback.
          }
          return {
            claim: r.statement.slice(0, 220),
            attribution: source,
            state: r.state,
          }
        }),
      })
    }
  }
  return contested.slice(0, 8)
}

/** Pure deterministic fallback summary when no model is configured or model output fails checks. */
export function buildDeterministicDigest(input: {
  communityTitle: string
  eventCount: number
  postCount: number
  wikiCount: number
  kamusCount: number
  contested: readonly ContestedTopic[]
}): string {
  const parts: string[] = []
  if (input.eventCount === 0 && input.postCount === 0 && input.wikiCount === 0 && input.kamusCount === 0) {
    return `Catatan publik ${input.communityTitle} hari ini tenang tanpa pembaruan baru.`
  }
  const items: string[] = []
  if (input.postCount > 0) items.push(`${input.postCount} kiriman publik`)
  if (input.wikiCount > 0) items.push(`${input.wikiCount} pembaruan wiki`)
  if (input.kamusCount > 0) items.push(`${input.kamusCount} entri kamus non-sensitif`)
  parts.push(`Di ${input.communityTitle}, tercatat ${items.length ? items.join(', ') : `${input.eventCount} peristiwa publik`}.`)
  if (input.contested.length > 0) {
    const names = input.contested.map((t) => t.topic).slice(0, 3).join(', ')
    parts.push(`Perbedaan versi pada ${names} tetap disimpan berdampingan beserta sumbernya untuk tinjauan manusia.`)
  }
  return parts.join(' ').slice(0, 600)
}

/** Nightly Sleep Consolidation pass: reads recent public domain_events, posts, claims, wiki revisions,
 * and non-sensitive kamus entries for one public community. Never reads private rooms or sensitive rows. */
export async function runSleepConsolidation(
  store: EtnosCore,
  target: SleepTarget,
  deps: SleepDeps,
  reserveModel: () => void,
): Promise<SleepPrepared> {
  const comm = store.community(target.communityId)
  if (!modelMayRead(comm)) {
    throw new Fault(403, 'Konsolidasi malam hanya berjalan pada komunitas publik.')
  }
  const now = store.clock()
  const day = dayInJayapura(now)
  const lastMem = store.get<{ window_to_seq: number }>(
    'SELECT window_to_seq FROM aksara_memory WHERE community_id=? ORDER BY day DESC LIMIT 1',
    target.communityId,
  )
  const fromSeq = lastMem?.window_to_seq ?? 0
  const events = store.all<{ seq: number; entity_kind: string; entity_id: string; action: string }>(
    "SELECT seq,entity_kind,entity_id,action FROM domain_events WHERE community_id=? AND visibility='public' AND seq>? ORDER BY seq ASC LIMIT 200",
    target.communityId,
    fromSeq,
  )
  const toSeq = events.length ? events.at(-1)!.seq : fromSeq

  const since = now - 86_400_000
  const vis = visiblePosts(MODEL, { state: 'live' })
  const posts = store.all<{ id: string; text: string; created: number }>(
    `SELECT p.id,p.text,p.created FROM posts p JOIN communities c ON c.id=p.community_id WHERE ${vis.sql} AND p.community_id=? AND p.created>=? ORDER BY p.created DESC LIMIT 20`,
    ...vis.args,
    target.communityId,
    since,
  )
  const claims = store.all<ClaimRow>(
    `SELECT cl.id,cl.subject,cl.statement,cl.state,cl.evidence,COALESCE(a.name,'anggota') proposer_name
     FROM claims cl
     JOIN communities c ON c.id=cl.community_id
     LEFT JOIN actors a ON a.id=cl.proposer_id
     WHERE c.visibility='public' AND cl.community_id=? AND cl.state<>'withdrawn' AND (cl.created>=? OR cl.state='split')
     ORDER BY cl.created DESC LIMIT 40`,
    target.communityId,
    since - 6 * 86_400_000,
  )
  const wikiCount = store.get<{ n: number }>(
    'SELECT COUNT(*) n FROM wiki_revisions wr JOIN wiki_pages wp ON wp.id=wr.page_id JOIN communities c ON c.id=wp.community_id WHERE c.visibility=\'public\' AND wp.community_id=? AND wr.created>=?',
    target.communityId,
    since,
  )!.n
  const kamusCount = store.get<{ n: number }>(
    'SELECT COUNT(*) n FROM kamus_entries k JOIN communities c ON c.id=k.community_id WHERE c.visibility=\'public\' AND k.community_id=? AND k.sensitive=0 AND k.updated>=?',
    target.communityId,
    since,
  )!.n

  const contested = findContestedTopics(claims)
  const citations = [
    ...posts.slice(0, 6).map((p) => `/square/${p.id}`),
    ...claims.slice(0, 4).map((cl) => `/communities/${target.communityId}?tab=periksa`),
  ]
  const uniqueCitations = [...new Set(citations)].slice(0, 10)

  const deterministic = buildDeterministicDigest({
    communityTitle: target.communityTitle,
    eventCount: events.length,
    postCount: posts.length,
    wikiCount,
    kamusCount,
    contested,
  })

  let digest = deterministic
  let modelName = 'model-free:konsolidasi-malam'
  let inputTokens = 0
  let outputTokens = 0

  const models = await deps.models?.()
  if (models && (posts.length > 0 || claims.length > 0)) {
    reserveModel()
    const payload = {
      komunitas: redactPublicModelText(target.communityTitle).text,
      kiriman: posts.slice(0, 10).map((p) => redactPublicModelText(p.text.slice(0, 240)).text),
      periksa: claims.slice(0, 12).map((cl) => ({
        subjek: redactPublicModelText(cl.subject).text,
        pernyataan: redactPublicModelText(cl.statement.slice(0, 180)).text,
        status: cl.state,
      })),
      versiBerbeda: contested,
    }
    try {
      const reply = await models.chat({
        purpose: 'synthesis',
        temperature: 0.2,
        maxTokens: 320,
        messages: [
          {
            role: 'system',
            content:
              AKSARA_VOICE_TENANG +
              ' Ringkas perkembangan publik komunitas ini menjadi catatan memori malam (2 sampai 4 kalimat pendek). ' +
              'Jaga semua versi yang berbeda tetap berdampingan dengan atribusi; jangan pernah memilih satu pemenang jika ada perbedaan cerita atau klaim.',
          },
          { role: 'user', content: JSON.stringify(payload) },
        ],
      })
      const cleaned = tidyPost(redactPublicModelText(reply.text.replace(/<think>[\s\S]*?<\/think>/gi, '')).text)
      if (cleaned.length >= 20 && cleaned.length <= 700 && !/[—–]/.test(cleaned)) {
        digest = cleaned
        modelName = reply.model
      }
      inputTokens = reply.inputTokens
      outputTokens = reply.outputTokens
    } catch {
      // Keep deterministic digest if model fails.
    }
  }

  return {
    model: modelName,
    inputTokens,
    outputTokens,
    commit: () => {
      if (!modelMayRead(store.community(target.communityId))) {
        throw new Fault(403, 'Komunitas menjadi privat sebelum konsolidasi disimpan.')
      }
      const privateIds = store
        .all<{ id: string }>("SELECT id FROM communities WHERE visibility<>'public'")
        .map((r) => r.id)
      const swapped = stageAndSwapChronicle(store, {
        scopeKind: 'community',
        scopeId: target.communityId,
        day,
        windowFromSeq: fromSeq,
        windowToSeq: toSeq,
        postCount: posts.length,
        wikiCount,
        kamusCount,
        periksaCount: claims.length,
        summary: digest,
        fallbackSummary: deterministic,
        contested,
        citations: uniqueCitations,
        model: modelName,
        forbiddenCommunityIds: privateIds,
      })

      // Update public Lembaga mental models bound to this public community.
      const memoryPort = new SqliteMemoryPort(store)
      const publicGroups = store.all<{ group_id: string }>(
        "SELECT s.group_id FROM spaces s JOIN groups g ON g.id=s.group_id WHERE s.community_id=? AND g.visibility='public'",
        target.communityId,
      )
      for (const g of publicGroups) {
        try {
          memoryPort.compileLembagaMentalModel(g.group_id)
        } catch {
          // Mental model compilation never rolls back a valid chronicle swap.
        }
      }

      return { resultKind: 'memory', resultId: swapped.id }
    },
  }
}

export type StageSwapInput = {
  scopeKind: 'node' | 'community' | 'group'
  scopeId: string
  day: string
  windowFromSeq: number
  windowToSeq: number
  postCount: number
  wikiCount: number
  kamusCount: number
  periksaCount: number
  summary: string
  fallbackSummary?: string
  contested: readonly ContestedTopic[]
  citations: readonly string[]
  model: string
  forbiddenCommunityIds?: readonly string[]
  visibility?: string
}

export type StageSwapResult = {
  id: string
  stagedId: string
  swapped: boolean
  sentinelPassed: boolean
  sentinelReasons: string[]
  usedFallback: boolean
}

/** Staged non-destructive write: inserts into community_chronicles_staging first, runs
 * Sentinel verification, falls back when provided, and atomically swaps into
 * community_chronicles (plus aksara_memory for community scopes) only when Sentinel passes. */
export function stageAndSwapChronicle(store: EtnosCore, input: StageSwapInput): StageSwapResult {
  const now = store.clock()
  const stagedId = randomUUID()
  const vis = input.visibility ?? 'public'

  const check = evaluateSentinel({
    visibility: vis,
    text: input.summary,
    citations: input.citations,
    forbiddenCommunityIds: input.forbiddenCommunityIds,
  })

  if (!check.ok) {
    store.run(
      `INSERT INTO community_chronicles_staging(
         id,scope_kind,scope_id,day,window_from_seq,window_to_seq,post_count,wiki_count,kamus_count,periksa_count,
         summary,contested_json,citations_json,model,sentinel_passed,sentinel_reasons,created
       ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?)`,
      stagedId,
      input.scopeKind,
      input.scopeId,
      input.day,
      input.windowFromSeq,
      input.windowToSeq,
      input.postCount,
      input.wikiCount,
      input.kamusCount,
      input.periksaCount,
      input.summary,
      JSON.stringify(input.contested),
      JSON.stringify(input.citations),
      input.model,
      JSON.stringify(check.reasons),
      now,
    )
    if (!input.fallbackSummary) {
      return {
        id: stagedId,
        stagedId,
        swapped: false,
        sentinelPassed: false,
        sentinelReasons: check.reasons,
        usedFallback: false,
      }
    }
    const fallbackCheck = evaluateSentinel({
      visibility: vis,
      text: input.fallbackSummary,
      citations: input.citations,
      forbiddenCommunityIds: input.forbiddenCommunityIds,
    })
    if (!fallbackCheck.ok) {
      return {
        id: stagedId,
        stagedId,
        swapped: false,
        sentinelPassed: false,
        sentinelReasons: [...check.reasons, ...fallbackCheck.reasons],
        usedFallback: true,
      }
    }
    return commitAtomicSwap(store, stagedId, {
      ...input,
      summary: input.fallbackSummary,
      model: 'model-free:konsolidasi-malam',
    }, now, true, check.reasons)
  }

  store.run(
    `INSERT INTO community_chronicles_staging(
       id,scope_kind,scope_id,day,window_from_seq,window_to_seq,post_count,wiki_count,kamus_count,periksa_count,
       summary,contested_json,citations_json,model,sentinel_passed,sentinel_reasons,created
     ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,'[]',?)`,
    stagedId,
    input.scopeKind,
    input.scopeId,
    input.day,
    input.windowFromSeq,
    input.windowToSeq,
    input.postCount,
    input.wikiCount,
    input.kamusCount,
    input.periksaCount,
    input.summary,
    JSON.stringify(input.contested),
    JSON.stringify(input.citations),
    input.model,
    now,
  )
  return commitAtomicSwap(store, stagedId, input, now, false, [])
}

function commitAtomicSwap(
  store: EtnosCore,
  stagedId: string,
  input: StageSwapInput,
  now: number,
  usedFallback: boolean,
  originalReasons: string[],
): StageSwapResult {
  const id = store.tx(() => {
    const existing = store.get<{ id: string }>(
      'SELECT id FROM community_chronicles WHERE scope_kind=? AND scope_id=? AND day=?',
      input.scopeKind,
      input.scopeId,
      input.day,
    )
    const liveId = existing?.id ?? randomUUID()
    store.run(
      `INSERT INTO community_chronicles(
         id,scope_kind,scope_id,day,window_from_seq,window_to_seq,post_count,wiki_count,kamus_count,periksa_count,
         summary,contested_json,citations_json,model,created
       ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(scope_kind,scope_id,day) DO UPDATE SET
         window_from_seq=excluded.window_from_seq,
         window_to_seq=excluded.window_to_seq,
         post_count=excluded.post_count,
         wiki_count=excluded.wiki_count,
         kamus_count=excluded.kamus_count,
         periksa_count=excluded.periksa_count,
         summary=excluded.summary,
         contested_json=excluded.contested_json,
         citations_json=excluded.citations_json,
         model=excluded.model,
         created=excluded.created`,
      liveId,
      input.scopeKind,
      input.scopeId,
      input.day,
      input.windowFromSeq,
      input.windowToSeq,
      input.postCount,
      input.wikiCount,
      input.kamusCount,
      input.periksaCount,
      input.summary,
      JSON.stringify(input.contested),
      JSON.stringify(input.citations),
      input.model,
      now,
    )
    if (input.scopeKind === 'community') {
      const memExisting = store.get<{ id: string }>(
        'SELECT id FROM aksara_memory WHERE community_id=? AND day=?',
        input.scopeId,
        input.day,
      )
      const memId = memExisting?.id ?? liveId
      store.run(
        `INSERT INTO aksara_memory(id,community_id,day,window_from_seq,window_to_seq,digest,contested,citations,model,created)
         VALUES(?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(community_id,day) DO UPDATE SET
           window_from_seq=excluded.window_from_seq,
           window_to_seq=excluded.window_to_seq,
           digest=excluded.digest,
           contested=excluded.contested,
           citations=excluded.citations,
           model=excluded.model,
           created=excluded.created`,
        memId,
        input.scopeId,
        input.day,
        input.windowFromSeq,
        input.windowToSeq,
        input.summary,
        JSON.stringify(input.contested),
        JSON.stringify(input.citations),
        input.model,
        now,
      )
    }
    store.run('DELETE FROM community_chronicles_staging WHERE id=?', stagedId)
    return liveId
  })
  return {
    id,
    stagedId,
    swapped: true,
    sentinelPassed: true,
    sentinelReasons: originalReasons,
    usedFallback,
  }
}

/** Recent public nightly memory digests for one community. Always returns [] for private communities. */
export function recentCommunityMemory(store: EtnosCore, communityId: string, limit = 3): CommunityMemoryRow[] {
  const comm = store.community(communityId)
  if (!modelMayRead(comm)) return []
  const capped = Math.max(1, Math.min(14, limit))
  const rows = store.all<{
    id: string
    community_id: string
    day: string
    window_from_seq: number
    window_to_seq: number
    digest: string
    contested: string
    citations: string
    model: string
    created: number
  }>(
    'SELECT * FROM aksara_memory WHERE community_id=? ORDER BY day DESC LIMIT ?',
    communityId,
    capped,
  )
  return rows.map((r) => {
    let contested: ContestedTopic[] = []
    let citations: string[] = []
    try {
      const parsed = JSON.parse(r.contested) as unknown
      if (Array.isArray(parsed)) contested = parsed as ContestedTopic[]
    } catch {
      contested = []
    }
    try {
      const parsed = JSON.parse(r.citations) as unknown
      if (Array.isArray(parsed)) citations = parsed.filter((x): x is string => typeof x === 'string')
    } catch {
      citations = []
    }
    return {
      id: r.id,
      communityId: r.community_id,
      day: r.day,
      windowFromSeq: r.window_from_seq,
      windowToSeq: r.window_to_seq,
      digest: r.digest,
      contested,
      citations,
      model: r.model,
      created: r.created,
    }
  })
}
