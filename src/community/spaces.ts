/**
 * AT Protocol Spaces Public Beta (`at:space/`) and legacy bridge for private ETNOS communities.
 *
 * Implements the community-side control plane for permissioned spaces on the ETNOS
 * identity host and self-hosted Node Aksara deployments:
 * - Supports Public Beta URIs `at:space/{authority}/{spaceType}/{skey}` alongside legacy
 *   `at://{authority}/space/com.atproto.{spaceType}/{skey}` rows.
 * - Supports `personalspace`, `memberspace`, and `managedspace` (Lembaga Authority DID).
 * - Exposes honest custody ring metadata (`1A` hosted operator-trusted with zero hosted AI,
 *   `1B` self-hosted Node Aksara custodial, `0` reserved for E2EE).
 * - ETNOS membership remains strictly authoritative: removing a member revokes their
 *   space access atomically in the same transaction.
 */
import { createHash } from 'node:crypto'
import { Fault, type EtnosCore } from '../core/core.ts'
import { custodyRingForMode, type EtnosMode } from '../core/env.ts'

export type AtSpaceState = 'active' | 'paused' | 'revoked'
export type AtSpaceType = 'personalspace' | 'memberspace' | 'managedspace'
export type CustodyRing = '1A' | '1B' | '0'

export type AtSpaceRow = {
  community_id: string
  space_uri: string
  authority_did: string
  host_origin: string
  state: AtSpaceState
  created_by: string
  created: number
  updated: number
  space_type?: string | null
  beta_uri?: string | null
  custody_ring?: string | null
}

export type AtSpaceMemberRow = {
  community_id: string
  actor_id: string
  member_did: string
  role: string
  synced: number
  revoked: number | null
}

export type CustodyRingInfo = {
  ring: CustodyRing
  label: string
  hostedAiAllowed: false
  description: string
}

export type AtSpaceView = {
  enabled: boolean
  state: AtSpaceState | null
  spaceUri: string | null
  betaSpaceUri: string | null
  spaceType: AtSpaceType
  authorityDid: string | null
  lembagaAuthority: { groupId: string; handle: string; authorityDid: string } | null
  hostOrigin: string | null
  ring: CustodyRing
  ringLabel: string
  hostedAiAllowed: false
  activeMembers: number
  revokedMembers: number
  updated: number | null
  notice: string
  canManage: boolean
}

const VALID_SPACE_TYPES = new Set<AtSpaceType>(['personalspace', 'memberspace', 'managedspace'])

const RING_NOTICES: Record<CustodyRing, { label: string; description: string }> = {
  '1A': {
    label: 'Ring 1A · Server bersama (tanpa AI awan)',
    description:
      'Ruang privat di server bersama dengan kendali akses anggota. Tidak pernah dibaca model AI awan; pengelola server masih memegang penyimpanan.',
  },
  '1B': {
    label: 'Ring 1B · Server sendiri (Node Aksara)',
    description:
      'Ruang privat di server milik lembaga sendiri (Node Aksara). Penyimpanan penuh di tangan lembaga dan tidak dikirim ke AI awan.',
  },
  '0': {
    label: 'Ring 0 · Enkripsi ujung ke ujung',
    description:
      'Ruang terenkripsi ujung ke ujung. Hanya perangkat anggota yang memegang kunci baca.',
  },
}

export function custodyRingInfo(ring: CustodyRing): CustodyRingInfo {
  const meta = RING_NOTICES[ring] ?? RING_NOTICES['1A']
  return {
    ring: RING_NOTICES[ring] ? ring : '1A',
    label: meta.label,
    hostedAiAllowed: false,
    description: meta.description,
  }
}

export function normalizeCustodyRing(raw: unknown, fallback: CustodyRing = '1A'): CustodyRing {
  if (raw === '1A' || raw === '1B' || raw === '0') return raw
  return fallback
}

export function normalizeSpaceType(raw: unknown, fallback: AtSpaceType = 'memberspace'): AtSpaceType {
  if (typeof raw === 'string') {
    const clean = raw.trim().replace(/^com\.atproto\./, '') as AtSpaceType
    if (VALID_SPACE_TYPES.has(clean)) return clean
  }
  return fallback
}

export function formatBetaSpaceUri(authorityDid: string, spaceType: AtSpaceType, skey: string): string {
  return `at:space/${authorityDid}/${spaceType}/${skey}`
}

export function formatLegacySpaceUri(authorityDid: string, spaceType: AtSpaceType, skey: string): string {
  return `at://${authorityDid}/space/com.atproto.${spaceType}/${skey}`
}

export function parseAtSpaceUri(
  uri: string,
): { format: 'beta' | 'alpha'; authorityDid: string; spaceType: AtSpaceType; skey: string } | null {
  const beta = /^at:space\/(did:[^/]+)\/(personalspace|memberspace|managedspace)\/([A-Za-z0-9._:~-]+)$/.exec(uri)
  if (beta) {
    return { format: 'beta', authorityDid: beta[1]!, spaceType: beta[2] as AtSpaceType, skey: beta[3]! }
  }
  const alpha = /^at:\/\/(did:[^/]+)\/space\/(?:com\.atproto\.)?(personalspace|memberspace|managedspace)\/([A-Za-z0-9._:~-]+)$/.exec(
    uri,
  )
  if (alpha) {
    return { format: 'alpha', authorityDid: alpha[1]!, spaceType: alpha[2] as AtSpaceType, skey: alpha[3]! }
  }
  return null
}

/** Honest custody metadata for any community row (public communities have ring=null, private rooms get Ring 1A/1B/0). */
export function communityCustodyMeta(
  store: EtnosCore,
  community: { id: string; visibility: string },
  nodeMode: EtnosMode = 'home',
): { custodyRing: CustodyRing | null; custodyLabel: string | null; hostedAiAllowed: boolean; betaSpaceUri: string | null } {
  if (community.visibility === 'public') {
    return { custodyRing: null, custodyLabel: null, hostedAiAllowed: true, betaSpaceUri: null }
  }
  const spaceRow = store.get<{ custody_ring: string | null; beta_uri: string | null; space_uri: string | null; authority_did: string | null; space_type: string | null }>(
    'SELECT custody_ring, beta_uri, space_uri, authority_did, space_type FROM community_at_spaces WHERE community_id=?',
    community.id,
  )
  const defaultRing = custodyRingForMode(nodeMode)
  let ring: CustodyRing = defaultRing
  if (spaceRow?.custody_ring) {
    ring = normalizeCustodyRing(spaceRow.custody_ring, defaultRing)
  } else {
    const lembagaRing = store.get<{ custody_ring: string }>(
      `SELECT la.custody_ring FROM spaces s
       JOIN lembaga_authorities la ON la.group_id=s.group_id
       WHERE s.community_id=?`,
      community.id,
    )
    if (lembagaRing?.custody_ring) {
      ring = normalizeCustodyRing(lembagaRing.custody_ring, defaultRing)
    }
  }
  const info = custodyRingInfo(ring)
  const betaSpaceUri =
    spaceRow?.beta_uri ??
    (spaceRow?.authority_did
      ? formatBetaSpaceUri(
          spaceRow.authority_did,
          normalizeSpaceType(spaceRow.space_type, 'memberspace'),
          deterministicSkey(community.id),
        )
      : null)
  return {
    custodyRing: info.ring,
    custodyLabel: info.label,
    hostedAiAllowed: false,
    betaSpaceUri,
  }
}

const HONEST_NOTICE =
  'Ruang AT mengatur izin akses lintas server (ATProto Spaces Beta). Ruang privat tidak pernah dibaca AI awan; pada Ring 1A pengelola server bersama masih dapat membaca penyimpanan, sedangkan Ring 1B disimpan penuh di Node Aksara sendiri. Gunakan Pesan langsung untuk enkripsi ujung ke ujung.'

function safeHost(raw: unknown, fallback: string): string {
  const value = typeof raw === 'string' && raw.trim() ? raw.trim() : fallback
  try {
    const u = new URL(value)
    const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback)) throw new Error()
    return u.origin
  } catch {
    throw new Fault(400, 'Alamat server akun AT harus berupa HTTPS yang valid')
  }
}

function deterministicSkey(communityId: string): string {
  return 'etnos-' + createHash('sha256').update('space:' + communityId).digest('hex').slice(0, 20)
}

export class AtSpaces {
  private s: EtnosCore
  private defaultHost: string
  private nodeMode: EtnosMode

  constructor(
    store: EtnosCore,
    optionsOrHost: string | { defaultHost?: string; nodeMode?: EtnosMode } = 'https://akun.etnos.space',
  ) {
    this.s = store
    if (typeof optionsOrHost === 'string') {
      this.defaultHost = optionsOrHost
      this.nodeMode = 'home'
    } else {
      this.defaultHost = optionsOrHost.defaultHost ?? 'https://akun.etnos.space'
      this.nodeMode = optionsOrHost.nodeMode ?? 'home'
    }
  }

  private assertPrivate(communityId: string) {
    const c = this.s.community(communityId)
    if (c.visibility === 'public') {
      throw new Fault(409, 'Ruang AT hanya untuk komunitas privat')
    }
    return c
  }

  private assertHumanSteward(actorId: string, communityId: string) {
    this.s.requireSteward(actorId, communityId)
    if (this.s.actor(actorId).kind !== 'human') {
      throw new Fault(403, 'Hanya pengurus manusia yang dapat mengatur Ruang AT')
    }
  }

  private lembagaAuthorityFor(
    communityId: string,
  ): { groupId: string; handle: string; authorityDid: string; custodyRing: CustodyRing; hostOrigin: string } | null {
    const row = this.s.get<{
      group_id: string
      handle: string
      authority_did: string
      custody_ring: string
      host_origin: string
    }>(
      `SELECT la.group_id, la.handle, la.authority_did, la.custody_ring, la.host_origin
       FROM spaces s
       JOIN lembaga_authorities la ON la.group_id=s.group_id
       WHERE s.community_id=?`,
      communityId,
    )
    if (!row) return null
    return {
      groupId: row.group_id,
      handle: row.handle,
      authorityDid: row.authority_did,
      custodyRing: normalizeCustodyRing(row.custody_ring, custodyRingForMode(this.nodeMode)),
      hostOrigin: row.host_origin,
    }
  }

  /** Returns the AT Space status of a private community. Always 404 to non-members. */
  view(actorId: string | undefined, communityId: string): AtSpaceView {
    const c = this.s.community(communityId)
    if (!this.s.canRead(actorId, c)) throw new Fault(404, 'Not found')
    const member = actorId ? this.s.membership(actorId, communityId) : null
    if (!member) throw new Fault(404, 'Not found')
    const canManage =
      this.s.actor(actorId!).kind === 'human' && (member.role === 'owner' || member.role === 'moderator')
    const row = this.s.get<AtSpaceRow>('SELECT * FROM community_at_spaces WHERE community_id=?', communityId)
    const lembagaAuth = this.lembagaAuthorityFor(communityId)
    const defaultRing = lembagaAuth?.custodyRing ?? custodyRingForMode(this.nodeMode)

    if (!row) {
      const ringMeta = custodyRingInfo(defaultRing)
      return {
        enabled: false,
        state: null,
        spaceUri: null,
        betaSpaceUri: null,
        spaceType: lembagaAuth ? 'managedspace' : 'memberspace',
        authorityDid: lembagaAuth?.authorityDid ?? null,
        lembagaAuthority: lembagaAuth
          ? { groupId: lembagaAuth.groupId, handle: lembagaAuth.handle, authorityDid: lembagaAuth.authorityDid }
          : null,
        hostOrigin: lembagaAuth?.hostOrigin ?? this.defaultHost,
        ring: ringMeta.ring,
        ringLabel: ringMeta.label,
        hostedAiAllowed: false,
        activeMembers: 0,
        revokedMembers: 0,
        updated: null,
        notice: HONEST_NOTICE,
        canManage,
      }
    }
    const counts = this.s.get<{ active: number; revoked: number }>(
      'SELECT COALESCE(SUM(CASE WHEN revoked IS NULL THEN 1 ELSE 0 END),0) active, COALESCE(SUM(CASE WHEN revoked IS NOT NULL THEN 1 ELSE 0 END),0) revoked FROM community_at_space_members WHERE community_id=?',
      communityId,
    )!
    const spaceType = normalizeSpaceType(row.space_type, lembagaAuth ? 'managedspace' : 'memberspace')
    const betaSpaceUri =
      row.beta_uri ?? formatBetaSpaceUri(row.authority_did, spaceType, deterministicSkey(communityId))
    const ring = normalizeCustodyRing(row.custody_ring, defaultRing)
    const ringMeta = custodyRingInfo(ring)
    return {
      enabled: row.state === 'active',
      state: row.state,
      spaceUri: row.space_uri,
      betaSpaceUri,
      spaceType,
      authorityDid: row.authority_did,
      lembagaAuthority: lembagaAuth
        ? { groupId: lembagaAuth.groupId, handle: lembagaAuth.handle, authorityDid: lembagaAuth.authorityDid }
        : null,
      hostOrigin: row.host_origin,
      ring: ringMeta.ring,
      ringLabel: ringMeta.label,
      hostedAiAllowed: false,
      activeMembers: counts.active,
      revokedMembers: counts.revoked,
      updated: row.updated,
      notice: HONEST_NOTICE,
      canManage,
    }
  }

  /** Creates or re-activates an AT Space for a private community and syncs current active human members. */
  enable(
    actorId: string,
    communityId: string,
    input: { hostOrigin?: unknown; spaceType?: unknown; format?: unknown; ring?: unknown } = {},
  ): AtSpaceView {
    return this.s.tx(() => {
      this.assertHumanSteward(actorId, communityId)
      this.assertPrivate(communityId)
      const steward = this.s.actor(actorId)
      const lembagaAuth = this.lembagaAuthorityFor(communityId)
      const hostOrigin = safeHost(input.hostOrigin, lembagaAuth?.hostOrigin ?? this.defaultHost)
      const now = this.s.clock()
      const existing = this.s.get<AtSpaceRow>('SELECT * FROM community_at_spaces WHERE community_id=?', communityId)
      const authorityDid = lembagaAuth?.authorityDid ?? existing?.authority_did ?? steward.did
      const defaultType: AtSpaceType = lembagaAuth ? 'managedspace' : 'memberspace'
      const spaceType = normalizeSpaceType(input.spaceType, normalizeSpaceType(existing?.space_type, defaultType))
      const skey = deterministicSkey(communityId)
      const betaUri = formatBetaSpaceUri(authorityDid, spaceType, skey)
      const useBetaPrimary = input.format === 'beta' || !!lembagaAuth
      const spaceUri = existing?.space_uri ?? (useBetaPrimary ? betaUri : formatLegacySpaceUri(authorityDid, spaceType, skey))
      const defaultRing = lembagaAuth?.custodyRing ?? custodyRingForMode(this.nodeMode)
      const ring = normalizeCustodyRing(input.ring, normalizeCustodyRing(existing?.custody_ring, defaultRing))

      this.s.run(
        `INSERT INTO community_at_spaces(community_id,space_uri,authority_did,host_origin,state,created_by,created,updated,space_type,beta_uri,custody_ring)
         VALUES(?,?,?,?,'active',?,?,?,?,?,?)
         ON CONFLICT(community_id) DO UPDATE SET
           space_uri=excluded.space_uri,
           authority_did=excluded.authority_did,
           host_origin=excluded.host_origin,
           state='active',
           updated=excluded.updated,
           space_type=excluded.space_type,
           beta_uri=excluded.beta_uri,
           custody_ring=excluded.custody_ring`,
        communityId,
        useBetaPrimary && !existing ? betaUri : spaceUri,
        authorityDid,
        hostOrigin,
        actorId,
        now,
        now,
        spaceType,
        betaUri,
        ring,
      )
      this.syncMembersTx(communityId, now)
      this.s.audit(actorId, 'at_space.enable', communityId)
      return this.view(actorId, communityId)
    })
  }

  /** Reconciles the AT Space member list against CURRENT active human community memberships. */
  sync(actorId: string, communityId: string): AtSpaceView & { activeDids: string[]; revokedDids: string[] } {
    return this.s.tx(() => {
      this.assertHumanSteward(actorId, communityId)
      this.assertPrivate(communityId)
      const existing = this.s.get<AtSpaceRow>('SELECT * FROM community_at_spaces WHERE community_id=?', communityId)
      if (!existing || existing.state !== 'active') {
        throw new Fault(409, 'Ruang AT belum aktif untuk komunitas ini')
      }
      const now = this.s.clock()
      const diff = this.syncMembersTx(communityId, now)
      this.s.run('UPDATE community_at_spaces SET updated=? WHERE community_id=?', now, communityId)
      this.s.audit(actorId, 'at_space.sync', communityId)
      return { ...this.view(actorId, communityId), ...diff }
    })
  }

  /** Revokes the AT Space link and marks all synced members revoked immediately. */
  revoke(actorId: string, communityId: string): AtSpaceView {
    return this.s.tx(() => {
      this.assertHumanSteward(actorId, communityId)
      const existing = this.s.get<AtSpaceRow>('SELECT * FROM community_at_spaces WHERE community_id=?', communityId)
      if (!existing) throw new Fault(404, 'Ruang AT belum dibuat untuk komunitas ini')
      const now = this.s.clock()
      this.s.run("UPDATE community_at_spaces SET state='revoked',updated=? WHERE community_id=?", now, communityId)
      this.s.run(
        'UPDATE community_at_space_members SET revoked=? WHERE community_id=? AND revoked IS NULL',
        now,
        communityId,
      )
      this.s.audit(actorId, 'at_space.revoke', communityId)
      return this.view(actorId, communityId)
    })
  }

  /** Must be called inside the same transaction whenever a member is removed from a community. */
  revokeMemberTx(communityId: string, actorId: string) {
    const now = this.s.clock()
    this.s.run(
      'UPDATE community_at_space_members SET revoked=? WHERE community_id=? AND actor_id=? AND revoked IS NULL',
      now,
      communityId,
      actorId,
    )
  }

  private syncMembersTx(communityId: string, now: number): { activeDids: string[]; revokedDids: string[] } {
    const current = this.s.all<{ actor_id: string; did: string; role: string }>(
      `SELECT m.actor_id, a.did, m.role
       FROM memberships m
       JOIN actors a ON a.id=m.actor_id
       WHERE m.community_id=? AND m.active=1 AND a.kind='human'`,
      communityId,
    )
    const activeIds = new Set(current.map((c) => c.actor_id))
    for (const m of current) {
      this.s.run(
        `INSERT INTO community_at_space_members(community_id,actor_id,member_did,role,synced,revoked)
         VALUES(?,?,?,?,?,NULL)
         ON CONFLICT(community_id,actor_id) DO UPDATE SET member_did=excluded.member_did,role=excluded.role,synced=excluded.synced,revoked=NULL`,
        communityId,
        m.actor_id,
        m.did,
        m.role,
        now,
      )
    }
    const prior = this.s.all<AtSpaceMemberRow>(
      'SELECT * FROM community_at_space_members WHERE community_id=? AND revoked IS NULL',
      communityId,
    )
    const revokedDids: string[] = []
    for (const row of prior) {
      if (!activeIds.has(row.actor_id)) {
        this.s.run(
          'UPDATE community_at_space_members SET revoked=? WHERE community_id=? AND actor_id=?',
          now,
          communityId,
          row.actor_id,
        )
        revokedDids.push(row.member_did)
      }
    }
    return { activeDids: current.map((c) => c.did), revokedDids }
  }
}
