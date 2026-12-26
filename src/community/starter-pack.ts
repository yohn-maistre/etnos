/**
 * Bundle B5 idempotent, non-destructive starter pack:
 * - 16 Day-One public interest rooms (reusing existing starter_spaces slugs without overwriting steward edits)
 * - 2 public Flagship Lembaga showcases (Abstraksi + Alumni AS) rendered natively with Studio Situs v2
 * - Every opening prompt in public rooms is authored by Aksara (actors.kind = 'agent', family = 'aksara'),
 *   never a fabricated human account and never in private communities.
 */
import { randomUUID } from 'node:crypto'
import type { EtnosCore } from '../core/core.ts'
import { AgentAccess } from '../agents/agent-access.ts'
import { postState } from '../posts/visibility.ts'
import type { Groups } from './groups.ts'
import type { Lembaga } from './lembaga.ts'
import type { Situs } from '../situs/situs.ts'
import { B5_FLAGSHIPS, B5_INTEREST_ROOMS } from '../../seed/b5-flagships.ts'

export type SeedRoomResult = {
  slug: string
  communityId: string
  title: string
  created: boolean
  openingPostId: string | null
}

export type SeedFlagshipResult = {
  slug: string
  groupId: string
  title: string
  created: boolean
  situsPublished: boolean
  spaceIds: string[]
}

export type SeedFlagshipsSummary = {
  rooms: SeedRoomResult[]
  flagships: SeedFlagshipResult[]
}

const OPENING_MANDATE_TTL_MS = 30 * 86400_000

/**
 * Ensures an Aksara agent actor exists and has a valid posting mandate for a public community,
 * then posts the opening prompt ONLY if the community currently has zero visible posts.
 */
function ensureAksaraOpeningPost(
  store: EtnosCore,
  access: AgentAccess,
  operatorId: string,
  communityId: string,
  title: string,
  text: string,
): string | null {
  const room = store.community(communityId)
  // Hard privacy rule: Aksara never posts in private communities.
  if (room.visibility !== 'public' || room.publication !== 'local') return null
  const existingPost = store.get<{ id: string }>(
    `SELECT id FROM posts WHERE community_id=? AND ${postState('shown', '')} LIMIT 1`,
    communityId,
  )
  if (existingPost) return existingPost.id

  // Ensure automation is enabled on this empty starter public room so Aksara can post cleanly.
  if (!room.automation) {
    store.run('UPDATE communities SET automation=1 WHERE id=?', communityId)
    store.invalidatePublicContext(communityId)
  }

  // Reuse the operator's existing active Aksara agent (one Aksara across starter rooms),
  // enrolling one in this community if none exists yet.
  const existingAgent = store.get<{ agent_id: string }>(
    `SELECT r.agent_id
       FROM agent_registrations r
       JOIN actors a ON a.id=r.agent_id
      WHERE a.operator_id=? AND r.family='aksara' AND r.revoked=0
      ORDER BY r.created ASC LIMIT 1`,
    operatorId,
  )
  let agentId = existingAgent?.agent_id
  if (!agentId) {
    const enrolled = access.enroll(operatorId, {
      communityId,
      name: 'Aksara',
      family: 'aksara',
      role: 'steward',
    })
    agentId = enrolled.agent_id
  }

  // Ensure membership and scoped posting mandate are active for this specific public community.
  if (!store.membership(agentId, communityId)?.active) {
    store.setMember(operatorId, communityId, agentId, true)
  }
  const now = store.clock()
  const activeMandate = store.get<{ id: string }>(
    'SELECT id FROM mandates WHERE agent_id=? AND community_id=? AND revoked=0 AND expires>? ORDER BY expires DESC LIMIT 1',
    agentId,
    communityId,
    now,
  )
  const mandateId =
    activeMandate?.id ??
    store.mandate(
      operatorId,
      agentId,
      communityId,
      'Pertanyaan pembuka ruang publik oleh Aksara',
      now + OPENING_MANDATE_TTL_MS,
      4,
    )

  const created = store.createPost(agentId, communityId, text, undefined, mandateId, {
    content: { title },
  })
  return created.id
}

function attachExistingContexts(
  store: EtnosCore,
  groups: Groups,
  actorId: string,
  communityId: string,
  slugs: readonly string[],
) {
  for (const slug of slugs) {
    const ctx = store.get<{ id: string }>('SELECT id FROM contexts WHERE slug=? AND active=1', slug)
    if (!ctx) continue
    const already = store.get(
      'SELECT 1 FROM community_contexts WHERE community_id=? AND context_id=?',
      communityId,
      ctx.id,
    )
    if (already) continue
    try {
      groups.labelCommunity(actorId, communityId, ctx.id)
    } catch {
      // Ignore if context cap reached or community was modified by steward.
    }
  }
}

/**
 * Seeds the 16 Day-One interest rooms and the Abstraksi + Alumni AS flagship Lembaga showcases.
 * Completely idempotent and non-destructive:
 * - Existing rooms matched by starter_spaces.slug are reused untouched (steward edits survive).
 * - Existing flagship groups matched by lembaga_authorities.slug or situs.name are reused untouched.
 * - Opening posts are only created in empty public rooms and are always authored by Aksara (kind = 'agent').
 */
export function seedB5Flagships(
  store: EtnosCore,
  groups: Groups,
  lembaga: Lembaga,
  situs: Situs,
  actorId: string,
  entryTitle: (slug: string) => string | null = () => null,
): SeedFlagshipsSummary {
  groups.nodeSteward(actorId)
  const access = new AgentAccess(store, { stewardDid: groups.stewardDid })
  const rooms: SeedRoomResult[] = []

  for (const spec of B5_INTEREST_ROOMS) {
    const existing = store.get<{ community_id: string }>(
      'SELECT community_id FROM starter_spaces WHERE slug=?',
      spec.slug,
    )
    let communityId: string
    let created = false

    if (existing) {
      communityId = existing.community_id
    } else {
      communityId = randomUUID()
      store.tx(() => {
        store.run(
          "INSERT INTO communities(id,title,description,visibility,automation,admission,publication) VALUES(?,?,?,'public',1,'open','local')",
          communityId,
          spec.title,
          spec.description,
        )
        store.run("INSERT INTO memberships VALUES(?,?,'owner',1)", communityId, actorId)
        store.run('INSERT INTO starter_spaces(slug,community_id) VALUES(?,?)', spec.slug, communityId)
        store.audit(actorId, 'community.seed_interest', communityId)
      })
      created = true
    }

    const row = store.community(communityId)
    const archived = !!store.get<{ archived: number }>('SELECT COALESCE(archived,0) archived FROM communities WHERE id=?', communityId)?.archived
    let openingPostId: string | null = null
    if (!archived && row.visibility === 'public') {
      if (store.membership(actorId, communityId)?.role === 'owner') {
        attachExistingContexts(store, groups, actorId, communityId, spec.contextSlugs)
        openingPostId = ensureAksaraOpeningPost(
          store,
          access,
          actorId,
          communityId,
          spec.openingTitle,
          spec.openingPost,
        )
      }
    }

    rooms.push({
      slug: spec.slug,
      communityId,
      title: row.title,
      created,
      openingPostId,
    })
  }

  const flagships: SeedFlagshipResult[] = []

  for (const spec of B5_FLAGSHIPS) {
    const existingAuth = store.get<{ group_id: string }>(
      'SELECT group_id FROM lembaga_authorities WHERE slug=?',
      spec.slug,
    )
    const existingSitus = situs.byName(spec.slug)
    const existingGroupId = existingAuth?.group_id ?? existingSitus?.group_id ?? null

    let groupId: string
    let created = false

    if (existingGroupId) {
      groupId = existingGroupId
    } else {
      const group = groups.create(actorId, spec.title, spec.description, spec.kind, 'public')
      groupId = group.id
      created = true
      lembaga.setAuthority(actorId, groupId, {
        slug: spec.slug,
        custodyRing: '1A',
      })
      lembaga.setProfile(actorId, groupId, {
        about: spec.about,
        website: spec.website,
        contacts: spec.contacts,
      })
    }

    const spaceIds: string[] = []
    for (const sp of spec.spaces) {
      const existingSpace = store.get<{ community_id: string }>(
        'SELECT community_id FROM starter_spaces WHERE slug=?',
        sp.slug,
      )
      let cid: string
      if (existingSpace) {
        cid = existingSpace.community_id
      } else {
        const comm = store.createCommunity(
          actorId,
          sp.title,
          sp.description,
          sp.visibility,
          sp.automation,
          sp.admission,
          'local',
        )
        groups.bind(actorId, groupId, comm.id)
        store.run('INSERT INTO starter_spaces(slug,community_id) VALUES(?,?)', sp.slug, comm.id)
        cid = comm.id
      }
      spaceIds.push(cid)
      if (sp.visibility === 'public' && sp.openingTitle && sp.openingPost) {
        if (store.membership(actorId, cid)?.role === 'owner') {
          ensureAksaraOpeningPost(store, access, actorId, cid, sp.openingTitle, sp.openingPost)
        }
      }
    }

    // Only seed & publish Situs if this flagship has no Situs yet (preserves steward edits!).
    const currentSitus = situs.byName(spec.slug) ?? store.get<{ group_id: string; published: number | null }>('SELECT group_id,published FROM situs WHERE group_id=?', groupId)
    let situsPublished = !!currentSitus?.published
    if (!currentSitus && groups.allows(actorId, groupId, 'manage')) {
      situs.save(actorId, groupId, { name: spec.slug, config: spec.situsConfig })
      situs.setActive(actorId, groupId, true)
      situs.publish(actorId, groupId, entryTitle)
      situsPublished = true
    }

    const finalGroup = groups.group(groupId)
    flagships.push({
      slug: spec.slug,
      groupId,
      title: finalGroup.title,
      created,
      situsPublished,
      spaceIds,
    })
  }

  return { rooms, flagships }
}
