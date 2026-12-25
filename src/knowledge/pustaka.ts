/**
 * Scoped Derived Pustaka and Publish Derivative Gate (`space.etnos.wiki.entry`).
 *
 * Security and custody invariants:
 * - Reader eligibility is enforced at read time: private communities NEVER leak
 *   into public Pustaka, public Lembaga views, or the public Ensiklopedia.
 * - Custodial originals and approved public derivatives ALWAYS have distinct IDs
 *   (`derivativeId !== sourceId` and `targetWikiPageId !== sourceId`).
 * - Private/internal citations and PII are stripped before publication.
 * - Public derivative record, optional local public Ensiklopedia page, and
 *   outbox intent commit atomically inside one SQLite transaction.
 */
import { createHash, randomUUID } from 'node:crypto'
import type { EtnosCore, Community } from '../core/core.ts'
import { Fault } from '../core/core.ts'
import type { EtnosMode } from '../core/env.ts'
import { redactPublicModelText } from '../core/redaction.ts'
import { communityCustodyMeta, type CustodyRing } from '../community/spaces.ts'
import type { Groups } from '../community/groups.ts'

export const DERIVATIVE_NSID = 'space.etnos.wiki.entry'

export type PustakaSourceKind = 'wiki' | 'note' | 'claim' | 'kamus'

export type PustakaWikiItem = {
  id: string
  kind: 'wiki' | 'note'
  communityId: string
  communityTitle: string
  visibility: Community['visibility']
  custodyRing: CustodyRing | null
  title: string
  excerpt: string
  body: string
  citations: string[]
  language: string
  updated: number
}

export type PustakaClaimItem = {
  id: string
  communityId: string
  communityTitle: string
  visibility: Community['visibility']
  custodyRing: CustodyRing | null
  kind: string
  subject: string
  statement: string
  state: string
  citations: string[]
  updated: number
}

export type PustakaGlossItem = {
  id: string
  communityId: string
  communityTitle: string
  visibility: Community['visibility']
  custodyRing: CustodyRing | null
  lemma: string
  gloss: string
  pos: string
  source: string
  licence: string
  updated: number
}

export type PustakaDatasetItem = {
  id: string
  kind: 'dataset' | 'capture'
  communityId: string | null
  title: string
  description: string
  licence: string
  landingPage: string
  updated: number
}

export type DerivativeReceipt = {
  derivativeId: string
  nsid: typeof DERIVATIVE_NSID
  rkey: string
  sourceKind: PustakaSourceKind
  sourceId: string
  sourceCommunityId: string
  targetCommunityId: string | null
  targetWikiPageId: string | null
  targetOrigin: string
  title: string
  body: string
  citations: string[]
  strippedCitationsCount: number
  strippedMetadata: string[]
  licence: string
  digest: string
  outboxState: 'pending' | 'local-committed' | 'delivered' | 'uncertain' | 'cancelled'
  contract: {
    $type: typeof DERIVATIVE_NSID
    derivativeId: string
    title: string
    body: string
    citations: string[]
    licence: string
    language: string
    createdAt: string
  }
  created: number
}

export type ScopedPustakaView = {
  scope: 'community' | 'group'
  id: string
  title: string
  visibility: string
  custodyRing: CustodyRing | null
  canPublishDerivative: boolean
  counts: {
    wiki: number
    claims: number
    glosses: number
    datasets: number
    derivatives: number
  }
  wiki: PustakaWikiItem[]
  claims: PustakaClaimItem[]
  glosses: PustakaGlossItem[]
  datasets: PustakaDatasetItem[]
  derivatives: DerivativeReceipt[]
}

function parseJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function parseClaimCitations(evidenceRaw: string): string[] {
  try {
    const parsed = JSON.parse(evidenceRaw) as unknown
    if (!Array.isArray(parsed)) return []
    const out: string[] = []
    for (const row of parsed) {
      if (row && typeof row === 'object') {
        const url = (row as { url?: unknown; source?: unknown }).url ?? (row as { source?: unknown }).source
        if (typeof url === 'string' && url.trim()) out.push(url.trim())
      } else if (typeof row === 'string' && row.trim()) {
        out.push(row.trim())
      }
    }
    return out
  } catch {
    return []
  }
}

/** Keeps ONLY verified public HTTPS citations; strips internal, loopback, AT Space, and private room URLs. */
export function sanitizePublicCitations(
  rawCitations: readonly string[],
  forbiddenIds: readonly string[] = [],
): { kept: string[]; strippedCount: number; strippedReasons: string[] } {
  const kept: string[] = []
  const seen = new Set<string>()
  const reasons = new Set<string>()
  let strippedCount = 0

  for (const raw of rawCitations) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    if (trimmed.startsWith('at:space/') || trimmed.startsWith('at://')) {
      strippedCount++
      reasons.add('private_space_uri')
      continue
    }
    if (trimmed.startsWith('/')) {
      strippedCount++
      reasons.add('internal_path_citation')
      continue
    }
    if (forbiddenIds.some((id) => id && trimmed.includes(id))) {
      strippedCount++
      reasons.add('private_room_reference')
      continue
    }
    try {
      const u = new URL(trimmed)
      const host = u.hostname.toLowerCase()
      const isPrivateHost =
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        /^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(host)
      if (u.protocol !== 'https:' || isPrivateHost || u.username || u.password) {
        strippedCount++
        reasons.add('non_public_url')
        continue
      }
      const clean = u.href
      if (!seen.has(clean)) {
        seen.add(clean)
        kept.push(clean)
      }
    } catch {
      strippedCount++
      reasons.add('invalid_citation_url')
    }
  }
  return { kept, strippedCount, strippedReasons: [...reasons] }
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

export class PustakaService {
  private readonly store: EtnosCore
  private readonly groups: Groups
  private readonly nodeMode: EtnosMode

  constructor(store: EtnosCore, groups: Groups, options: { nodeMode?: EtnosMode } = {}) {
    this.store = store
    this.groups = groups
    this.nodeMode = options.nodeMode ?? 'home'
  }

  /** Scoped Pustaka for one community. Strictly checks read eligibility at point of use. */
  forCommunity(actorId: string | undefined, communityId: string): ScopedPustakaView {
    const comm = this.store.community(communityId)
    if (!this.store.canRead(actorId, comm)) throw new Fault(404, 'Not found')
    const custody = communityCustodyMeta(this.store, comm, this.nodeMode)
    const member = actorId ? this.store.membership(actorId, comm.id) : undefined
    const isHumanSteward =
      !!actorId &&
      this.store.actor(actorId).kind === 'human' &&
      (member?.role === 'owner' || member?.role === 'moderator')

    const items = this.collectForCommunities(actorId, [comm])
    return {
      scope: 'community',
      id: comm.id,
      title: comm.title,
      visibility: comm.visibility,
      custodyRing: custody.custodyRing,
      canPublishDerivative: isHumanSteward,
      counts: {
        wiki: items.wiki.length,
        claims: items.claims.length,
        glosses: items.glosses.length,
        datasets: items.datasets.length,
        derivatives: items.derivatives.length,
      },
      ...items,
    }
  }

  /** Scoped Pustaka for one Lembaga (group).
   * Public visitors and `publicOnly: true` readers receive ONLY public child communities.
   * Active members additionally see private child rooms they are currently eligible to read. */
  forGroup(
    actorId: string | undefined,
    groupId: string,
    opts: { publicOnly?: boolean } = {},
  ): ScopedPustakaView {
    const g = this.groups.read(actorId, groupId)
    const eligible: Community[] = []
    for (const sp of g.spaces) {
      const comm = this.store.community(sp.id)
      if (opts.publicOnly || !actorId) {
        if (comm.visibility === 'public') eligible.push(comm)
      } else if (this.store.canRead(actorId, comm)) {
        eligible.push(comm)
      }
    }
    const canManage =
      !!actorId &&
      this.store.actor(actorId).kind === 'human' &&
      this.groups.allows(actorId, groupId, 'manage')

    const items = this.collectForCommunities(opts.publicOnly ? undefined : actorId, eligible)
    return {
      scope: 'group',
      id: g.id,
      title: g.title,
      visibility: g.visibility,
      custodyRing: g.visibility === 'public' ? null : (this.nodeMode === 'node' ? '1B' : '1A'),
      canPublishDerivative: canManage,
      counts: {
        wiki: items.wiki.length,
        claims: items.claims.length,
        glosses: items.glosses.length,
        datasets: items.datasets.length,
        derivatives: items.derivatives.length,
      },
      ...items,
    }
  }

  private collectForCommunities(actorId: string | undefined, communities: readonly Community[]) {
    if (communities.length === 0) {
      return { wiki: [], claims: [], glosses: [], datasets: [], derivatives: [] }
    }
    const commById = new Map<string, { comm: Community; ring: CustodyRing | null }>()
    for (const c of communities) {
      commById.set(c.id, { comm: c, ring: communityCustodyMeta(this.store, c, this.nodeMode).custodyRing })
    }
    const idsJson = JSON.stringify(communities.map((c) => c.id))

    const wikiPages = this.store.all<{
      id: string
      community_id: string
      title: string
      text: string | null
      citations: string | null
      language: string | null
      updated: number
    }>(
      `SELECT wp.id, wp.community_id, wp.title, wr.text, wr.citations, wr.language, COALESCE(wr.created, wp.created) updated
       FROM wiki_pages wp
       LEFT JOIN wiki_revisions wr ON wr.id = wp.revision_id
       WHERE wp.community_id IN (SELECT value FROM json_each(?))
       ORDER BY updated DESC LIMIT 80`,
      idsJson,
    )

    const notes = this.store.all<{
      id: string
      community_id: string
      title: string
      text: string
      citations: string
      language: string
      updated: number
    }>(
      `SELECT id, community_id, title, text, citations, language, updated
       FROM knowledge_notes
       WHERE community_id IN (SELECT value FROM json_each(?)) AND state <> 'withdrawn'
       ORDER BY updated DESC LIMIT 80`,
      idsJson,
    )

    const wiki: PustakaWikiItem[] = [
      ...wikiPages.map((p) => {
        const meta = commById.get(p.community_id)!
        const body = p.text ?? ''
        return {
          id: p.id,
          kind: 'wiki' as const,
          communityId: p.community_id,
          communityTitle: meta.comm.title,
          visibility: meta.comm.visibility,
          custodyRing: meta.ring,
          title: p.title,
          excerpt: body.slice(0, 220),
          body,
          citations: parseJsonArray(p.citations),
          language: p.language ?? 'id',
          updated: p.updated,
        }
      }),
      ...notes.map((n) => {
        const meta = commById.get(n.community_id)!
        return {
          id: n.id,
          kind: 'note' as const,
          communityId: n.community_id,
          communityTitle: meta.comm.title,
          visibility: meta.comm.visibility,
          custodyRing: meta.ring,
          title: n.title,
          excerpt: n.text.slice(0, 220),
          body: n.text,
          citations: parseJsonArray(n.citations),
          language: n.language || 'id',
          updated: n.updated,
        }
      }),
    ].sort((a, b) => b.updated - a.updated)

    const claimRows = this.store.all<{
      id: string
      community_id: string
      kind: string
      subject: string
      statement: string
      evidence: string
      state: string
      updated: number
    }>(
      `SELECT id, community_id, kind, subject, statement, evidence, state, COALESCE(settled, created) updated
       FROM claims
       WHERE community_id IN (SELECT value FROM json_each(?)) AND state = 'checked'
       ORDER BY updated DESC LIMIT 80`,
      idsJson,
    )
    const claims: PustakaClaimItem[] = claimRows.map((cl) => {
      const meta = commById.get(cl.community_id)!
      return {
        id: cl.id,
        communityId: cl.community_id,
        communityTitle: meta.comm.title,
        visibility: meta.comm.visibility,
        custodyRing: meta.ring,
        kind: cl.kind,
        subject: cl.subject,
        statement: cl.statement,
        state: cl.state,
        citations: parseClaimCitations(cl.evidence),
        updated: cl.updated,
      }
    })

    const glossRows = this.store.all<{
      id: string
      community_id: string
      lemma: string
      gloss: string
      pos: string
      source: string
      licence: string
      updated: number
    }>(
      `SELECT id, community_id, lemma, gloss, pos, source, licence, updated
       FROM kamus_entries
       WHERE community_id IN (SELECT value FROM json_each(?)) AND sensitive = 0
       ORDER BY updated DESC LIMIT 80`,
      idsJson,
    )
    const glosses: PustakaGlossItem[] = glossRows.map((g) => {
      const meta = commById.get(g.community_id)!
      return {
        id: g.id,
        communityId: g.community_id,
        communityTitle: meta.comm.title,
        visibility: meta.comm.visibility,
        custodyRing: meta.ring,
        lemma: g.lemma,
        gloss: g.gloss,
        pos: g.pos,
        source: g.source,
        licence: g.licence,
        updated: g.updated,
      }
    })

    // Collect accepted open/community datasets linked via contexts of these communities + ready 3D captures.
    const dsRows = this.store.all<{
      id: string
      title: string
      description: string
      licence: string
      landing_page: string
      updated: number
    }>(
      `SELECT DISTINCT d.id, d.title, d.description, d.licence, d.landing_page, d.updated
       FROM datasets d
       JOIN dataset_about da ON da.dataset_id = d.id
       JOIN contexts cx ON cx.slug = da.entity
       JOIN community_contexts cc ON cc.context_id = cx.id
       WHERE cc.community_id IN (SELECT value FROM json_each(?))
         AND d.state = 'accepted'
         AND d.access_tier IN ('open','community')
       ORDER BY d.updated DESC LIMIT 40`,
      idsJson,
    )
    const captureRows = this.store.all<{
      id: string
      community_id: string
      title: string
      summary: string
      updated: number
    }>(
      `SELECT id, community_id, title, summary, updated
       FROM captures_3d
       WHERE community_id IN (SELECT value FROM json_each(?)) AND state = 'ready'
       ORDER BY updated DESC LIMIT 40`,
      idsJson,
    )
    const datasets: PustakaDatasetItem[] = [
      ...dsRows.map((d) => ({
        id: d.id,
        kind: 'dataset' as const,
        communityId: null,
        title: d.title,
        description: d.description.slice(0, 220),
        licence: d.licence,
        landingPage: d.landing_page,
        updated: d.updated,
      })),
      ...captureRows.map((cap) => ({
        id: cap.id,
        kind: 'capture' as const,
        communityId: cap.community_id,
        title: cap.title,
        description: (cap.summary || 'Tangkapan 3D komunitas').slice(0, 220),
        licence: 'CC BY 4.0',
        landingPage: `/wiki/lihat/capture:${cap.id}`,
        updated: cap.updated,
      })),
    ].sort((a, b) => b.updated - a.updated)

    // Derivatives published from these communities (only shown to members/stewards of the source community, or target public community).
    const derivRows = this.store.all<{
      id: string
      nsid: string
      rkey: string
      source_kind: PustakaSourceKind
      source_id: string
      source_community_id: string
      target_community_id: string | null
      target_wiki_page_id: string | null
      target_origin: string
      title: string
      body: string
      citations_json: string
      stripped_citations_count: number
      stripped_metadata_json: string
      licence: string
      contract_json: string
      digest: string
      outbox_state: DerivativeReceipt['outboxState']
      created: number
    }>(
      `SELECT * FROM federation_derivatives
       WHERE source_community_id IN (SELECT value FROM json_each(?))
          OR target_community_id IN (SELECT value FROM json_each(?))
       ORDER BY created DESC LIMIT 40`,
      idsJson,
      idsJson,
    )
    const derivatives: DerivativeReceipt[] = []
    for (const r of derivRows) {
      const srcComm = this.store.community(r.source_community_id)
      const canSeeSource = this.store.canRead(actorId, srcComm)
      if (!canSeeSource && r.target_community_id && !commById.has(r.target_community_id)) continue
      derivatives.push({
        derivativeId: r.id,
        nsid: DERIVATIVE_NSID,
        rkey: r.rkey,
        sourceKind: r.source_kind,
        // Never leak private source IDs to non-members of the source room!
        sourceId: canSeeSource ? r.source_id : 'redacted',
        sourceCommunityId: canSeeSource ? r.source_community_id : 'redacted',
        targetCommunityId: r.target_community_id,
        targetWikiPageId: r.target_wiki_page_id,
        targetOrigin: r.target_origin,
        title: r.title,
        body: r.body,
        citations: parseJsonArray(r.citations_json),
        strippedCitationsCount: r.stripped_citations_count,
        strippedMetadata: parseJsonArray(r.stripped_metadata_json),
        licence: r.licence,
        digest: r.digest,
        outboxState: r.outbox_state,
        contract: JSON.parse(r.contract_json) as DerivativeReceipt['contract'],
        created: r.created,
      })
    }

    return { wiki, claims, glosses, datasets, derivatives }
  }

  /** Publish Derivative Gate: steward reviews a custodial Pustaka item, strips private citations/metadata,
   * assigns a distinct public derivative ID (`space.etnos.wiki.entry`), and atomically commits
   * the public derivative + outbox intent (+ public Ensiklopedia page when targeting a local public room). */
  publishDerivative(
    actorId: string,
    input: {
      sourceKind?: unknown
      sourceId?: unknown
      sourceCommunityId?: unknown
      targetCommunityId?: unknown
      targetOrigin?: unknown
      title?: unknown
      body?: unknown
      citations?: unknown
      licence?: unknown
      language?: unknown
      stripPrivateCitations?: unknown
    },
  ): DerivativeReceipt {
    const actor = this.store.actor(actorId)
    if (actor.kind !== 'human') throw new Fault(403, 'Hanya pengurus manusia yang dapat menerbitkan turunan publik')

    const sourceKind = input.sourceKind as PustakaSourceKind
    if (!['wiki', 'note', 'claim', 'kamus'].includes(sourceKind)) {
      throw new Fault(400, 'Jenis sumber harus wiki, note, claim, atau kamus')
    }
    if (typeof input.sourceId !== 'string' || !input.sourceId.trim()) {
      throw new Fault(400, 'sourceId wajib diisi')
    }
    if (typeof input.sourceCommunityId !== 'string' || !input.sourceCommunityId.trim()) {
      throw new Fault(400, 'sourceCommunityId wajib diisi')
    }
    const sourceId = input.sourceId.trim()
    const sourceCommunityId = input.sourceCommunityId.trim()

    // Re-check steward authority on the source community at the moment of publication.
    this.store.requireSteward(actorId, sourceCommunityId)
    const sourceComm = this.store.community(sourceCommunityId)

    // Load custodial original and verify it belongs to sourceCommunityId.
    let origTitle = ''
    let origBody = ''
    let origCitations: string[] = []
    let origLanguage = 'id'

    if (sourceKind === 'wiki') {
      const row = this.store.get<{ id: string; title: string; text: string | null; citations: string | null; language: string | null }>(
        `SELECT wp.id, wp.title, wr.text, wr.citations, wr.language
         FROM wiki_pages wp
         LEFT JOIN wiki_revisions wr ON wr.id = wp.revision_id
         WHERE wp.id=? AND wp.community_id=?`,
        sourceId,
        sourceCommunityId,
      )
      if (!row) throw new Fault(404, 'Halaman sumber tidak ditemukan di komunitas ini')
      origTitle = row.title
      origBody = row.text ?? ''
      origCitations = parseJsonArray(row.citations)
      origLanguage = row.language ?? 'id'
    } else if (sourceKind === 'note') {
      const row = this.store.get<{ id: string; title: string; text: string; citations: string; language: string }>(
        "SELECT id, title, text, citations, language FROM knowledge_notes WHERE id=? AND community_id=? AND state<>'withdrawn'",
        sourceId,
        sourceCommunityId,
      )
      if (!row) throw new Fault(404, 'Catatan sumber tidak ditemukan di komunitas ini')
      origTitle = row.title
      origBody = row.text
      origCitations = parseJsonArray(row.citations)
      origLanguage = row.language || 'id'
    } else if (sourceKind === 'claim') {
      const row = this.store.get<{ id: string; subject: string; statement: string; evidence: string; state: string }>(
        "SELECT id, subject, statement, evidence, state FROM claims WHERE id=? AND community_id=? AND state<>'withdrawn'",
        sourceId,
        sourceCommunityId,
      )
      if (!row) throw new Fault(404, 'Klaim sumber tidak ditemukan di komunitas ini')
      origTitle = row.subject
      origBody = row.statement
      origCitations = parseClaimCitations(row.evidence)
    } else if (sourceKind === 'kamus') {
      const row = this.store.get<{ id: string; lemma: string; gloss: string; definition: string; source: string; sensitive: number }>(
        'SELECT id, lemma, gloss, definition, source, sensitive FROM kamus_entries WHERE id=? AND community_id=?',
        sourceId,
        sourceCommunityId,
      )
      if (!row) throw new Fault(404, 'Entri kamus sumber tidak ditemukan di komunitas ini')
      if (row.sensitive === 1) {
        throw new Fault(409, 'Entri kamus bertanda sensitif tidak dapat diterbitkan ke publik')
      }
      origTitle = row.lemma
      origBody = row.definition ? `${row.lemma}: ${row.gloss}. ${row.definition}` : `${row.lemma}: ${row.gloss}`
      origCitations = row.source ? [row.source] : []
    }

    // Resolve target origin & optional local public community.
    const targetOrigin =
      typeof input.targetOrigin === 'string' && input.targetOrigin.trim()
        ? (() => {
            try {
              const u = new URL(input.targetOrigin.trim())
              const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)
              if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback)) throw new Error()
              return u.origin
            } catch {
              throw new Fault(400, 'Alamat tujuan publikasi tidak valid')
            }
          })()
        : this.store.base
    const isRemote = targetOrigin !== this.store.base

    let targetCommunityId: string | null = null
    if (typeof input.targetCommunityId === 'string' && input.targetCommunityId.trim()) {
      const tc = this.store.community(input.targetCommunityId.trim())
      if (tc.visibility !== 'public') {
        throw new Fault(409, 'Target publikasi turunan harus berupa komunitas publik')
      }
      targetCommunityId = tc.id
    } else if (!isRemote) {
      // Pick an eligible public community in the same Lembaga or on this node if caller did not pick one.
      const sameGroupPublic = this.store.get<{ id: string }>(
        `SELECT c.id FROM spaces s1
         JOIN spaces s2 ON s2.group_id = s1.group_id
         JOIN communities c ON c.id = s2.community_id
         WHERE s1.community_id=? AND c.visibility='public' AND COALESCE(c.archived,0)=0
         ORDER BY c.rowid ASC LIMIT 1`,
        sourceCommunityId,
      )
      if (sameGroupPublic) {
        targetCommunityId = sameGroupPublic.id
      } else if (sourceComm.visibility === 'public') {
        targetCommunityId = sourceComm.id
      } else {
        const anyPublic = this.store.get<{ id: string }>(
          "SELECT id FROM communities WHERE visibility='public' AND COALESCE(archived,0)=0 ORDER BY rowid ASC LIMIT 1",
        )
        if (!anyPublic) throw new Fault(409, 'Belum ada komunitas publik tujuan untuk menerbitkan turunan')
        targetCommunityId = anyPublic.id
      }
    }

    // Prepare edited/sanitized public derivative text and citations.
    const rawTitle = typeof input.title === 'string' && input.title.trim() ? input.title.trim() : origTitle
    const rawBody = typeof input.body === 'string' && input.body.trim() ? input.body.trim() : origBody
    if (!rawTitle || rawTitle.length > 160) throw new Fault(400, 'Judul turunan publik harus 1 sampai 160 karakter')
    if (!rawBody || rawBody.length > 20000) throw new Fault(400, 'Isi turunan publik harus 1 sampai 20000 karakter')

    // Strip PII and private room IDs from public derivative text.
    const redactedTitle = redactPublicModelText(rawTitle).text.replaceAll(sourceCommunityId, '[ruang]').trim()
    const redactedBodyRes = redactPublicModelText(rawBody)
    const cleanBody = redactedBodyRes.text.replaceAll(sourceCommunityId, '[ruang]').trim()
    const strippedMetadata: string[] = []
    if (sourceComm.visibility !== 'public') {
      strippedMetadata.push('private_room_id', 'private_membership_list', 'custodial_source_id')
    }
    if (redactedBodyRes.redactions > 0) strippedMetadata.push('personal_contact_pii')

    const candidateCitations = Array.isArray(input.citations)
      ? input.citations.filter((c): c is string => typeof c === 'string')
      : origCitations
    const citSanitized = sanitizePublicCitations(candidateCitations, [sourceCommunityId, sourceId])
    if (citSanitized.strippedReasons.length) {
      for (const r of citSanitized.strippedReasons) {
        if (!strippedMetadata.includes(r)) strippedMetadata.push(r)
      }
    }

    const licence =
      typeof input.licence === 'string' && input.licence.trim()
        ? input.licence.trim().slice(0, 64)
        : 'CC BY-SA 4.0'
    const language =
      typeof input.language === 'string' && input.language.trim()
        ? input.language.trim().slice(0, 32)
        : origLanguage

    const now = this.store.clock()
    // Custodial original and approved public derivative ALWAYS have distinct IDs!
    const derivativeId = randomUUID()
    const rkey = 'deriv-' + derivativeId.replace(/-/g, '').slice(0, 16)
    const contract: DerivativeReceipt['contract'] = {
      $type: DERIVATIVE_NSID,
      derivativeId,
      title: redactedTitle,
      body: cleanBody,
      citations: citSanitized.kept,
      licence,
      language,
      createdAt: new Date(now).toISOString(),
    }
    const contractJson = JSON.stringify(contract)
    const digest = sha256Hex(contractJson)
    const outboxState: DerivativeReceipt['outboxState'] = isRemote ? 'pending' : 'local-committed'

    return this.store.tx(() => {
      // Re-verify steward role inside the commit transaction.
      this.store.requireSteward(actorId, sourceCommunityId)

      let targetWikiPageId: string | null = null
      if (targetCommunityId) {
        targetWikiPageId = randomUUID()
        const propId = randomUUID()
        const revId = randomUUID()
        const revDigest = sha256Hex(`${targetWikiPageId}|${redactedTitle}|${cleanBody}|${now}`)
        const publicCitations = citSanitized.kept.length
          ? citSanitized.kept
          : [`${this.store.base}/wiki/${targetWikiPageId}`]

        this.store.run(
          'INSERT INTO wiki_pages(id,community_id,title,revision_id,created) VALUES(?,?,?,?,?)',
          targetWikiPageId,
          targetCommunityId,
          redactedTitle,
          revId,
          now,
        )
        this.store.run(
          `INSERT INTO wiki_proposals(id,page_id,author_id,base_revision_id,text,citations,language,perspective,digest,state,created)
           VALUES(?,?,?,NULL,?,?,?,?,?,'accepted',?)`,
          propId,
          targetWikiPageId,
          actorId,
          cleanBody,
          JSON.stringify(publicCitations),
          language,
          'turunan-terverifikasi',
          revDigest,
          now,
        )
        this.store.run(
          `INSERT INTO wiki_revisions(id,page_id,parent_id,proposal_id,author_id,reviewer_id,text,citations,language,perspective,digest,created)
           VALUES(?,?,NULL,?,?,?,?,?,?,?,?,?)`,
          revId,
          targetWikiPageId,
          propId,
          actorId,
          actorId,
          cleanBody,
          JSON.stringify(publicCitations),
          language,
          'turunan-terverifikasi',
          revDigest,
          now,
        )
      }

      this.store.run(
        `INSERT INTO federation_derivatives(
           id,nsid,rkey,source_kind,source_id,source_community_id,target_community_id,target_wiki_page_id,
           target_origin,title,body,citations_json,stripped_citations_count,stripped_metadata_json,
           licence,contract_json,digest,outbox_state,published_by,created
         ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        derivativeId,
        DERIVATIVE_NSID,
        rkey,
        sourceKind,
        sourceId,
        sourceCommunityId,
        targetCommunityId,
        targetWikiPageId,
        targetOrigin,
        redactedTitle,
        cleanBody,
        JSON.stringify(citSanitized.kept),
        citSanitized.strippedCount,
        JSON.stringify(strippedMetadata),
        licence,
        contractJson,
        digest,
        outboxState,
        actorId,
        now,
      )

      if (targetCommunityId && targetWikiPageId) {
        this.store.run(
          `INSERT INTO domain_events(entity_kind,entity_id,community_id,visibility,action,actor_id,payload,created)
           VALUES('wiki',?,?,'public','derivative_published',?,?,?)`,
          targetWikiPageId,
          targetCommunityId,
          actorId,
          JSON.stringify({ derivativeId, nsid: DERIVATIVE_NSID, rkey, title: redactedTitle }),
          now,
        )
      }

      this.store.audit(actorId, 'federation.publish_derivative', derivativeId)

      return {
        derivativeId,
        nsid: DERIVATIVE_NSID,
        rkey,
        sourceKind,
        sourceId,
        sourceCommunityId,
        targetCommunityId,
        targetWikiPageId,
        targetOrigin,
        title: redactedTitle,
        body: cleanBody,
        citations: citSanitized.kept,
        strippedCitationsCount: citSanitized.strippedCount,
        strippedMetadata,
        licence,
        digest,
        outboxState,
        contract,
        created: now,
      }
    })
  }
}
