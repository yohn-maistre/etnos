import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { Buffer } from 'node:buffer'
import {offeringState,type OfferingRow,type OfferingView} from '../community/offering-contract.ts'
import { Media, type MediaView } from '../posts/media.ts'
import { Voice } from '../posts/voice.ts'
import {contentInput,contentOf,checkInlineMedia} from '../posts/post-content.ts'
import {checkSeason} from '../events/seasons.ts'
import {agentLabels} from '../agents/agent-labels.ts'
import { spreadAgentPosts, rerankBalancedFeed } from '../posts/feed-share.ts'
import { mayReach, postState, readerOf, visiblePosts } from '../posts/visibility.ts'
import { migrate } from './schema.ts'
import type { Database, Binding } from './database.ts'
import { PostContract, canonical, COLLECTION, type PublicRecord, type Publisher } from './transport.ts'

/** Longest an agent mandate may run. Mandates stay revocable and are checked at use time; a steward renews them. */
export const MANDATE_MAX_MS=30*86400000

export class Fault extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status=status }
}
export type Actor = { id: string; did: string; name: string; kind: 'human' | 'agent'; operator_id: string | null }
export type Community = { id: string; title: string; description: string; visibility: 'public' | 'listed-private' | 'hidden-private'; automation: number; admission: 'open' | 'approval' | 'invite'; publication:'local'|'atproto'; forming_until?: number | null; founding_visibility?: 'public' | 'listed-private' | 'hidden-private' | null; founding_admission?: 'open' | 'approval' | 'invite' | null }
type Membership = { role: 'owner' | 'moderator' | 'member'; active: number }
type Source = { id: string; owner_id: string; bytes: Uint8Array; revision: number; withdrawn: number; digest: string }
type Release = { id: string; source_id: string; source_revision: number; community_id: string; publisher_id: string; text: string; digest: string; approved: number; revoked: number; post_id: string | null }
type Mandate = { id: string; agent_id: string; community_id: string; expires: number; revoked: number; hourly_limit: number }
export type Post = { id: string; author_id: string; community_id: string; parent_id: string | null; text: string; created: number; hidden: number; mandate_id: string | null; release_id: string | null; uri: string | null;root_id:string;content:string;revision:number;updated:number|null;deleted:number;locked:number;pinned:number }
type Job = { id: string; post_id: string; operation: 'put' | 'delete'; state: string; repo: string; rkey: string; record: string; cid: string | null }
const digest = (input: string | Uint8Array) => createHash('sha256').update(input).digest('hex')
const id = () => randomUUID()
const input = (s: string, max = 6000) => {
  if (typeof s !== 'string' || !s.trim() || s.length > max) throw new Fault(400, 'Invalid input')
  return s.trim()
}
/** Poll results stay withheld until this many people have answered, so tiny polls cannot expose one person's choice. */
export const POLL_MIN_RESPONDENTS = 10
type PollVoteRow = { choice: number; n: number; mine: number }
type PollDiversity = { communities: number; places: number }
function pollView(
  poll: NonNullable<ReturnType<typeof contentOf>['poll']>,
  votes: PollVoteRow[],
  closed: boolean,
  diversity?: PollDiversity,
) {
  const respondents = votes.reduce((n, v) => n + v.n, 0), shown = respondents >= POLL_MIN_RESPONDENTS
  const myVote = votes.find(v => v.mine)?.choice ?? null
  const revealOpen = !!poll.reveal && (myVote !== null || closed)
  return {
    options: poll.options.map((label, i) => ({ label, votes: shown ? votes.find(v => v.choice === i)?.n ?? 0 : null })),
    closesAt: poll.closesAt,
    closed,
    results: shown ? 'shown' as const : 'withheld' as const,
    total: shown ? respondents : null,
    myVote,
    mode: poll.mode ?? ('standard' as const),
    consent: poll.consent ?? ('totals-only' as const),
    entrySlug: poll.entrySlug ?? null,
    category: poll.category ?? null,
    hasReveal: !!poll.reveal,
    reveal: revealOpen ? poll.reveal! : null,
    diversity: shown && diversity ? diversity : null,
  }
}
function missing(): never { throw new Fault(404, 'Not found') }

export class EtnosCore {
  db: Database
  base: string
  clock: () => number
  readonly contract:PostContract
  constructor(database: Database, base = 'http://127.0.0.1:7342', clock = () => Date.now(),options:{collection?:string}={}) {
    this.clock=clock
    const url = new URL(base)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('Expected an origin URL')
    this.base = url.origin
    this.db = database
    this.contract=new PostContract(options.collection??COLLECTION)
    migrate(database)
  }
  close() { this.db.close() }
  get<T>(sql: string, ...args: Binding[]) { return this.db.get<T>(sql,...args) }
  all<T>(sql: string, ...args: Binding[]) { return this.db.all<T>(sql,...args) }
  run(sql: string, ...args: Binding[]) { this.db.run(sql,...args) }
  tx<T>(fn: () => T): T { return this.db.transaction(fn) }
  audit(actor: string, action: string, target: string) { this.run('INSERT INTO audit(actor_id,action,target,created) VALUES(?,?,?,?)', actor, action, target, this.clock()) }
  // Trusted local provisioning only. A supplied DID is NOT AT identity verification.
  provision(did: string, name: string, operator?: string) {
    if (!/^did:(web:[A-Za-z0-9._%:-]+|plc:[a-z2-7]{24})$/.test(did)) throw new Fault(400, 'Invalid DID')
    return this.tx(() => {
      if (operator && this.actor(operator).kind !== 'human') throw new Fault(403, 'Human operator required')
      const actorId = id()
      this.run('INSERT INTO actors VALUES(?,?,?,?,?)', actorId, did, input(name, 100), operator ? 'agent' : 'human', operator ?? null)
      const token = randomBytes(32).toString('base64url')
      this.run('INSERT INTO credentials(hash,actor_id) VALUES(?,?)', digest(token), actorId)
      return { actor: this.actor(actorId), token }
    })
  }
  authenticate(token: string) {
    if (!token) throw new Fault(401, 'Authentication required')
    const found = this.get<{ actor_id: string }>('SELECT actor_id FROM credentials WHERE hash=? AND revoked=0', digest(token))
    if (!found) throw new Fault(401, 'Authentication required')
    return this.actor(found.actor_id)
  }
  actor(actorId: string) { return this.get<Actor>('SELECT * FROM actors WHERE id=?', actorId) ?? missing() }
  community(communityId: string) { return this.get<Community>('SELECT * FROM communities WHERE id=?', communityId) ?? missing() }
  membership(actorId: string | undefined, communityId: string) {
    return actorId ? this.get<Membership>('SELECT role,active FROM memberships WHERE actor_id=? AND community_id=? AND active=1', actorId, communityId) : undefined
  }
  requireMember(actorId: string, communityId: string) {
    this.actor(actorId)
    return this.membership(actorId, communityId) ?? missing()
  }
  requireSteward(actorId: string, communityId: string) {
    const member = this.requireMember(actorId, communityId)
    if (this.actor(actorId).kind !== 'human' || !['owner','moderator'].includes(member.role)) throw new Fault(403, 'Community steward required')
    return member
  }
  /** A community steward edits the title, description and admission. Visibility and publication never change here. */
  updateCommunity(actorId: string, communityId: string, change: { title?: string; description?: string; admission?: Community['admission'] }) {
    return this.tx(() => {
      this.requireSteward(actorId, communityId)
      const c = this.community(communityId)
      const admission = change.admission ?? c.admission
      if (!['open','approval','invite'].includes(admission) || (c.visibility !== 'public' && admission === 'open') || (c.visibility === 'hidden-private' && admission !== 'invite')) throw new Fault(400,'Invalid admission policy')
      const title = change.title === undefined ? c.title : input(change.title, 100), description = change.description === undefined ? c.description : input(change.description, 2000)
      if (!title.trim()) throw new Fault(400,'Title required')
      this.run('UPDATE communities SET title=?,description=?,admission=? WHERE id=?', title, description, admission, communityId)
      this.audit(actorId, 'community.update', communityId)
      return this.community(communityId)
    })
  }
  /** May this person (or a visitor) read this community now: src/posts/visibility.ts. */
  canRead(actorId: string | undefined, community: Community) { return mayReach(this, readerOf(actorId), community) }
  createCommunity(actorId: string, title: string, description: string, visibility: Community['visibility'], automation = false, admission: Community['admission'] = visibility === 'public' ? 'open' : 'invite', publication:Community['publication']='local') {
    if (this.actor(actorId).kind !== 'human') throw new Fault(403, 'Human owner required')
    if (!['public','listed-private','hidden-private'].includes(visibility)) throw new Fault(400, 'Invalid visibility')
    if (!['open','approval','invite'].includes(admission) || (visibility !== 'public' && admission === 'open') || (visibility === 'hidden-private' && admission !== 'invite')) throw new Fault(400,'Invalid admission policy')
    if(!['local','atproto'].includes(publication) || (visibility!=='public' && publication!=='local')) throw new Fault(400,'Private communities cannot publish to AT')
    return this.tx(() => {
      const cid = id()
      this.run('INSERT INTO communities(id,title,description,visibility,automation,admission,publication) VALUES(?,?,?,?,?,?,?)', cid, input(title, 100), input(description, 2000), visibility, Number(automation), admission,publication)
      this.run('INSERT INTO memberships VALUES(?,?,?,1)', cid, actorId, 'owner')
      this.audit(actorId, 'community.create', cid)
      return this.community(cid)
    })
  }
  /** A forming community opens once it has two people (see founding.ts). Every way in calls this. */
  openIfReady(actorId: string, communityId: string) {
    const c = this.get<{ forming_until: number | null }>('SELECT forming_until FROM communities WHERE id=?', communityId)
    if (c?.forming_until == null || c.forming_until <= this.clock()) return false
    const people = this.get<{ n: number }>("SELECT COUNT(*) n FROM memberships m JOIN actors a ON a.id=m.actor_id WHERE m.community_id=? AND m.active=1 AND a.kind='human'", communityId)!.n
    if (people < 2) return false
    this.run('UPDATE communities SET visibility=founding_visibility,admission=founding_admission,forming_until=NULL,founding_visibility=NULL,founding_admission=NULL WHERE id=? AND forming_until IS NOT NULL', communityId)
    this.audit(actorId, 'community.open', communityId)
    return true
  }
  listCommunities(actorId?: string) {
    return this.all<Community>(`SELECT c.* FROM communities c WHERE COALESCE(c.archived,0)=0 AND (visibility!='hidden-private'
      OR EXISTS(SELECT 1 FROM memberships m WHERE m.community_id=c.id AND m.actor_id=? AND m.active=1))`, actorId ?? null)
  }
  setMember(actorId: string, communityId: string, target: string, active: boolean, role: Membership['role'] = 'member') {
    return this.tx(() => {
      const caller = this.requireSteward(actorId, communityId)
      this.actor(target)
      if (!['moderator','member'].includes(role)) throw new Fault(400, 'Owner transfer is not implemented')
      const prior = this.membership(target, communityId)
      if (prior?.role === 'owner' || (caller.role !== 'owner' && (role === 'moderator' || prior?.role === 'moderator'))) throw new Fault(403, 'Owner required')
      if (role === 'moderator' && this.actor(target).kind !== 'human') throw new Fault(403, 'Human moderation required')
      this.run('INSERT INTO memberships VALUES(?,?,?,?) ON CONFLICT(community_id,actor_id) DO UPDATE SET role=excluded.role,active=excluded.active', communityId, target, role, Number(active))
      if(!active) this.run('UPDATE invitations SET revoked=1 WHERE community_id=? AND recipient_id=?',communityId,target)
      if(!active) this.run('UPDATE community_at_space_members SET revoked=? WHERE community_id=? AND actor_id=? AND revoked IS NULL',this.clock(),communityId,target)
      if(!active || role==='member') this.run('UPDATE invitations SET revoked=1 WHERE community_id=? AND issuer_id=?',communityId,target)
      this.audit(actorId, active ? 'membership.admit' : 'membership.revoke', communityId)
      if (active) this.openIfReady(actorId, communityId)
    })
  }
  join(actorId: string, communityId: string) {
    return this.tx(() => {
      this.actor(actorId)
      if (this.community(communityId).visibility !== 'public') missing()
      if (this.community(communityId).admission !== 'open') throw new Fault(403,'Admission requires approval or invitation')
      if (this.actor(actorId).kind !== 'human') throw new Fault(403,'Agents require steward admission')
      // Revoked membership cannot be bypassed with a self-join.
      if (this.get('SELECT 1 FROM memberships WHERE actor_id=? AND community_id=?', actorId, communityId)) throw new Fault(409, 'Membership already exists; contact a steward')
      this.run("INSERT INTO memberships VALUES(?,?,'member',1)", communityId, actorId)
    })
  }
  requestJoin(actorId: string, communityId: string, message: string) {
    return this.tx(()=>{
      const c=this.community(communityId)
      if(c.visibility==='hidden-private') missing()
      if(c.admission!=='approval') throw new Fault(403,'Applications are not enabled')
      if(this.actor(actorId).kind!=='human') throw new Fault(403,'Agents require steward admission')
      if(this.get('SELECT 1 FROM memberships WHERE community_id=? AND actor_id=?',communityId,actorId)) throw new Fault(409,'Contact a steward about existing membership')
      if(this.get('SELECT 1 FROM join_requests WHERE community_id=? AND actor_id=?',communityId,actorId)) throw new Fault(409,'Application already exists')
      this.run("INSERT INTO join_requests(community_id,actor_id,message,state,created) VALUES(?,?,?,'pending',?)",communityId,actorId,input(message,500),this.clock())
      this.audit(actorId,'membership.request',communityId)
      return {state:'pending'}
    })
  }
  joinRequests(actorId: string, communityId: string) {
    this.requireSteward(actorId,communityId)
    return this.all<{actor_id:string;message:string;state:string;created:number}>('SELECT actor_id,message,state,created FROM join_requests WHERE community_id=? ORDER BY created LIMIT 100',communityId)
  }
  decideJoin(actorId: string, communityId: string, target: string, approve: boolean) {
    this.tx(()=>{
      this.requireSteward(actorId,communityId)
      if(!this.get("SELECT 1 FROM join_requests WHERE community_id=? AND actor_id=? AND state='pending'",communityId,target)) missing()
      if(this.get('SELECT 1 FROM memberships WHERE community_id=? AND actor_id=?',communityId,target)) throw new Fault(409,'Membership changed; review separately')
      if(approve) this.run("INSERT INTO memberships VALUES(?,?,'member',1)",communityId,target)
      this.run('UPDATE join_requests SET state=?,decided=? WHERE community_id=? AND actor_id=?',approve?'approved':'declined',this.clock(),communityId,target)
      this.audit(actorId,approve?'membership.approve':'membership.decline',communityId)
    })
  }
  inviteMember(actorId: string, communityId: string, target: string, expires: number) {
    return this.tx(()=>{
      this.requireSteward(actorId,communityId)
      if(this.actor(target).kind!=='human') throw new Fault(403,'Agents require explicit steward admission')
      if(!Number.isSafeInteger(expires) || expires<=this.clock() || expires>this.clock()+86400000) throw new Fault(400,'Invitation expires within 24 hours')
      if(this.membership(target,communityId)) throw new Fault(409,'Already a member')
      const token=randomBytes(32).toString('base64url')
      this.run('INSERT INTO invitations(hash,community_id,issuer_id,recipient_id,expires) VALUES(?,?,?,?,?)',digest(token),communityId,actorId,target,expires)
      this.audit(actorId,'invitation.create',communityId)
      return {token,expires}
    })
  }
  acceptInvitation(actorId: string, token: string) {
    return this.tx(()=>{
      if(typeof token!=='string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) missing()
      const invitation=this.get<{community_id:string;issuer_id:string;recipient_id:string;expires:number;used:number;revoked:number}>('SELECT * FROM invitations WHERE hash=?',digest(token))
      if(!invitation || invitation.recipient_id!==actorId || invitation.used || invitation.revoked || invitation.expires<=this.clock()) missing()
      this.requireSteward(invitation.issuer_id,invitation.community_id)
      if(this.membership(actorId,invitation.community_id)) throw new Fault(409,'Already a member')
      this.run("INSERT INTO memberships VALUES(?,?,'member',1) ON CONFLICT(community_id,actor_id) DO UPDATE SET role='member',active=1",invitation.community_id,actorId)
      this.run('UPDATE invitations SET used=1 WHERE hash=?',digest(token))
      this.audit(actorId,'invitation.accept',invitation.community_id)
      this.openIfReady(actorId,invitation.community_id)
      return this.community(invitation.community_id)
    })
  }
  revokeInvitations(actorId: string, communityId: string, target: string) {
    this.tx(()=>{
      this.requireSteward(actorId,communityId)
      this.run('UPDATE invitations SET revoked=1 WHERE community_id=? AND recipient_id=?',communityId,target)
      this.audit(actorId,'invitation.revoke',communityId)
    })
  }
  mandate(operator: string, agent: string, communityId: string, purpose: string, expires: number, hourlyLimit = 5) {
    return this.tx(() => {
      const who = this.actor(agent)
      if (who.kind !== 'agent' || who.operator_id !== operator || this.actor(operator).kind !== 'human') throw new Fault(403, 'Agent operator required')
      this.requireMember(agent, communityId)
      if (!Number.isSafeInteger(expires) || expires <= this.clock() || expires > this.clock()+MANDATE_MAX_MS || !Number.isInteger(hourlyLimit) || hourlyLimit < 1 || hourlyLimit > 20) throw new Fault(400, 'Invalid mandate bounds')
      const mid = id()
      this.run('INSERT INTO mandates VALUES(?,?,?,?,?,0,?)', mid, agent, communityId, input(purpose, 500), expires, hourlyLimit)
      this.audit(operator, 'mandate.issue', mid)
      return mid
    })
  }
  revokeMandate(operator: string, mandateId: string) {
    this.tx(() => {
      const m = this.get<Mandate>('SELECT * FROM mandates WHERE id=?', mandateId) ?? missing()
      if (this.actor(m.agent_id).operator_id !== operator) throw new Fault(403, 'Agent operator required')
      this.run('UPDATE mandates SET revoked=1 WHERE id=?', mandateId)
      this.audit(operator, 'mandate.revoke', mandateId)
    })
  }
  /** One switch per agent per community, set by the agent's operator while a steward.
   * It stands in for posting and editorial mandates. It works only while it is on and
   * its issuer is still the agent's operator and a steward of the community. */
  setSwitch(operator: string, agentId: string, communityId: string, b: { posts: boolean; wiki: boolean; dailyLimit: number; enabled: boolean }) {
    return this.tx(() => {
      const who = this.actor(agentId)
      if (who.kind !== 'agent' || who.operator_id !== operator) throw new Fault(403, 'Agent operator required')
      this.requireSteward(operator, communityId)
      this.requireMember(agentId, communityId)
      if (typeof b.posts !== 'boolean' || typeof b.wiki !== 'boolean' || typeof b.enabled !== 'boolean' || !Number.isInteger(b.dailyLimit) || b.dailyLimit < 1 || b.dailyLimit > 200) throw new Fault(400, 'Invalid switch')
      this.run('INSERT INTO agent_switches VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(agent_id,community_id) DO UPDATE SET issuer_id=excluded.issuer_id,posts=excluded.posts,wiki=excluded.wiki,daily_limit=excluded.daily_limit,enabled=excluded.enabled,updated=excluded.updated', agentId, communityId, operator, b.posts ? 1 : 0, b.wiki ? 1 : 0, b.dailyLimit, b.enabled ? 1 : 0, this.clock())
      this.audit(operator, b.enabled ? 'agent.switch.on' : 'agent.switch.off', agentId)
      return this.switchView(agentId, communityId)
    })
  }
  switchView(agentId: string, communityId: string) {
    const r = this.get<{ posts: number; wiki: number; daily_limit: number; enabled: number; updated: number }>('SELECT posts,wiki,daily_limit,enabled,updated FROM agent_switches WHERE agent_id=? AND community_id=?', agentId, communityId)
    return r ? { posts: !!r.posts, wiki: !!r.wiki, dailyLimit: r.daily_limit, enabled: !!r.enabled, updated: r.updated } : { posts: false, wiki: false, dailyLimit: 10, enabled: false, updated: null }
  }
  /** The switch that currently authorizes an agent for one kind of write, or null. */
  activeSwitch(agentId: string, communityId: string, kind: 'posts' | 'wiki') {
    const r = this.get<{ issuer_id: string; posts: number; wiki: number; daily_limit: number; enabled: number }>('SELECT * FROM agent_switches WHERE agent_id=? AND community_id=?', agentId, communityId)
    if (!r || !r.enabled || !r[kind] || this.actor(agentId).operator_id !== r.issuer_id) return null
    try { this.requireSteward(r.issuer_id, communityId) } catch { return null }
    return { dailyLimit: r.daily_limit }
  }
  checkWrite(actorId: string, communityId: string, mandateId?: string | null, newPost = true) {
    this.requireMember(actorId, communityId)
    const forming = this.get<{ forming_until: number | null }>('SELECT forming_until FROM communities WHERE id=?', communityId)
    if (forming?.forming_until != null && forming.forming_until <= this.clock()) throw new Fault(403, 'This community did not open in time')
    const actor = this.actor(actorId)
    if (actor.kind === 'agent') {
      const c = this.community(communityId)
      const m = this.get<Mandate>('SELECT * FROM mandates WHERE id=?', mandateId ?? '')
      const mandated = !!m && m.agent_id === actorId && m.community_id === communityId && !m.revoked && m.expires > this.clock()
      const sw = mandated ? null : this.activeSwitch(actorId, communityId, 'posts')
      if (!c.automation || (!mandated && !sw)) throw new Fault(403, 'Current agent mandate required')
      if (mandated) {
        const count = this.get<{ n: number }>('SELECT COUNT(*) n FROM posts WHERE author_id=? AND community_id=? AND created>?', actorId, communityId, this.clock()-3600000)!.n
        if (newPost && count >= m!.hourly_limit) throw new Fault(429, 'Agent budget exceeded')
      } else {
        const count = this.get<{ n: number }>('SELECT COUNT(*) n FROM posts WHERE author_id=? AND community_id=? AND created>?', actorId, communityId, this.clock()-86400000)!.n
        if (newPost && count >= sw!.dailyLimit) throw new Fault(429, 'Agent budget exceeded')
      }
    }
  }
  createPost(actorId: string, communityId: string, text: string, parentId?: string, mandateId?: string,options:{content?:unknown;mediaIds?:string[];voiceIds?:string[]}={}) {
    return this.tx(() => {const p=this.insertPost(actorId, communityId, text, parentId, mandateId,undefined,options);new Media(this).attach(actorId,p.id,options.mediaIds??[]);new Voice(this).attachToPost(actorId,p.id,options.voiceIds??[]);checkInlineMedia(contentOf(p.content),options.mediaIds??[]);return this.view(p,actorId)})
  }
  private insertPost(actorId: string, communityId: string, text: string, parentId?: string, mandateId?: string, releaseId?: string,options:{content?:unknown;mediaIds?:string[];voiceIds?:string[]}={}) {
    this.checkWrite(actorId, communityId, mandateId)
    if(this.get('SELECT 1 FROM community_quarantine WHERE community_id=? AND actor_id=?',communityId,actorId))throw new Fault(403,'Akun Anda sedang dibatasi sementara di komunitas ini.')
    const c = this.community(communityId),content=contentInput(options.content,this.clock())
    const parent = parentId ? this.get<Post>(`SELECT * FROM posts WHERE id=? AND ${postState('shown','')}`, parentId) : undefined
    if (parentId && (!parent || parent.community_id !== communityId || parent.deleted)) missing()
    if(parent && this.get<Post>('SELECT * FROM posts WHERE id=?',parent.root_id)?.locked)throw new Fault(409,'This conversation is locked')
    if(parent && (content.poll||content.event))throw new Fault(400,'Polls and events belong in an opening post')
    if(!parent && content.answer)throw new Fault(400,'An answer is a reply')
    if(content.season)checkSeason(this,communityId,content.season)
    const pid = id(), actor = this.actor(actorId), created = this.clock()
    const uri = c.visibility === 'public' && c.publication==='atproto' ? `at://${actor.did}/${this.contract.collection}/${pid}` : null
    if(uri&&(Object.keys(content).some(k=>k!=='format'&&k!=='answer'&&k!=='season')||(options.mediaIds?.length??0)>0||(options.voiceIds?.length??0)>0||content.format==='markdown'))throw new Fault(409,'Rich AT publishing is not enabled')
    if(typeof text!=='string'||text.length>(uri?6000:20000))throw new Fault(400,'Post text is too long')
    if(!text.trim()&&!content.title&&!content.url&&!content.gif&&!content.longText&&!content.poll&&!content.event&&!content.peluang&&!content.bagasi&&!options.mediaIds?.length&&!options.voiceIds?.length)throw new Fault(400,'Add text, a link or media')
    this.run('INSERT INTO posts(id,author_id,community_id,parent_id,text,created,hidden,mandate_id,release_id,uri,root_id,content) VALUES(?,?,?,?,?,?,0,?,?,?,?,?)', pid, actorId, communityId, parentId ?? null, text.trim(), created, mandateId ?? null, releaseId ?? null, uri,parent?.root_id??pid,JSON.stringify(content))
    if (uri) {
      const record: PublicRecord = { $type: this.contract.collection, text: text.trim(), community: `${this.base}/v1/communities/${communityId}`, createdAt: new Date(created).toISOString(), actorKind:actor.kind, ...(parent?.uri ? { replyTo: parent.uri } : {}) }
      this.contract.validate(record)
      this.run("INSERT INTO outbox(id,post_id,operation,state,repo,rkey,record) VALUES(?,?,'put','pending',?,?,?)", id(), pid, actor.did, pid, JSON.stringify(record))
    }
    this.audit(actorId, 'post.create', pid)
    return this.get<Post>('SELECT * FROM posts WHERE id=?', pid)!
  }
  /** Reader views of posts that the caller has already chosen and checked (Percakapan reads only public ones). */
  postViews(posts: Post[], viewer?: string) {return this.views(posts,viewer)}
  private view(p: Post, viewer?: string) {return this.views([p],viewer)[0]}
  private views(posts:Post[],viewer?:string){
    if(!posts.length)return[]
    const ids=JSON.stringify(posts.map(p=>p.id)),roots=JSON.stringify([...new Set(posts.map(p=>p.root_id))]),communities=JSON.stringify([...new Set(posts.map(p=>p.community_id))])
    const authors=new Map(this.all<Actor>('SELECT * FROM actors WHERE id IN(SELECT value FROM json_each(?))',JSON.stringify([...new Set(posts.map(p=>p.author_id))])).map(a=>[a.id,a]))
    const attribution=agentLabels(this,[...authors.values()].filter(a=>a.kind==='agent').map(a=>a.id))
    const policy=new Map(this.all<Community>('SELECT * FROM communities WHERE id IN(SELECT value FROM json_each(?))',communities).map(c=>[c.id,c]))
    const roles=new Map(viewer?this.all<{community_id:string;role:string}>('SELECT community_id,role FROM memberships WHERE actor_id=? AND active=1 AND community_id IN(SELECT value FROM json_each(?))',viewer,communities).map(m=>[m.community_id,m.role]):[])
    const human=!!viewer&&this.actor(viewer).kind==='human'
    const scores=new Map(this.all<{post_id:string;score:number;mine:number}>('SELECT post_id,SUM(value) score,SUM(CASE WHEN actor_id=? THEN value ELSE 0 END) mine FROM votes WHERE post_id IN(SELECT value FROM json_each(?)) GROUP BY post_id',viewer??null,ids).map(v=>[v.post_id,v]))
    const bookmarks=new Set(viewer?this.all<{post_id:string}>('SELECT post_id FROM bookmarks WHERE actor_id=? AND post_id IN(SELECT value FROM json_each(?))',viewer,ids).map(b=>b.post_id):[])
    // Replies as the thread shows them: placeholders of deleted replies count, hidden ones do not.
    const counts=this.all<{id:string;kind:string;n:number}>(`SELECT root_id id,'root' kind,COUNT(*) n FROM posts WHERE root_id IN(SELECT value FROM json_each(?)) AND id!=root_id AND ${postState('thread','')} GROUP BY root_id UNION ALL SELECT parent_id id,'direct' kind,COUNT(*) n FROM posts WHERE parent_id IN(SELECT value FROM json_each(?)) AND ${postState('thread','')} GROUP BY parent_id`,roots,ids)
    const rootCounts=new Map(counts.filter(c=>c.kind==='root').map(c=>[c.id,c.n])),directCounts=new Map(counts.filter(c=>c.kind==='direct').map(c=>[c.id,c.n]))
    const contexts=this.all<{post_id:string;id:string;slug:string;title:string;kind:string}>("SELECT * FROM(SELECT l.record_id post_id,c.id,c.slug,c.title,c.kind,ROW_NUMBER() OVER(PARTITION BY l.record_id ORDER BY c.title) rank FROM record_contexts l JOIN contexts c ON c.id=l.context_id WHERE l.record_kind='post' AND l.record_id IN(SELECT value FROM json_each(?)) AND c.active=1) WHERE rank<=10",ids)
    // Entries a post is about that are not contexts (a lake, a species): Percakapan, src/knowledge/tentang.ts.
    const entries=this.all<{post_id:string;slug:string;title:string;label:string}>('SELECT post_id,slug,title,label FROM post_entries WHERE post_id IN(SELECT value FROM json_each(?)) ORDER BY created,slug',ids)
    const media=this.all<MediaView&{post_id:string}>('SELECT id,post_id,alt,width,height FROM media WHERE post_id IN(SELECT value FROM json_each(?)) ORDER BY position',ids)
    const voices=new Voice(this).forPosts(viewer,posts.filter(p=>!p.deleted).map(p=>p.id),new Set(roles.keys()))
    const jobs=new Map(this.all<{post_id:string;state:string}>("SELECT post_id,state FROM outbox WHERE operation='put' AND post_id IN(SELECT value FROM json_each(?))",ids).map(j=>[j.post_id,j.state]))
    const pollVotes=this.all<{post_id:string;choice:number;n:number;mine:number}>('SELECT post_id,choice,COUNT(*) n,MAX(CASE WHEN actor_id=? THEN 1 ELSE 0 END) mine FROM poll_votes WHERE post_id IN(SELECT value FROM json_each(?)) GROUP BY post_id,choice',viewer??null,ids)
    const pollIds=JSON.stringify([...new Set(pollVotes.map(v=>v.post_id))])
    const pollDiversity=new Map(pollIds==='[]'?[]:this.all<{post_id:string;communities:number;places:number}>(
      `SELECT pv.post_id,
        COUNT(DISTINCT mc.id) communities,
        COUNT(DISTINCT CASE WHEN cx.kind IN('place','region') THEN cx.id END) places
       FROM poll_votes pv
       LEFT JOIN memberships m ON m.actor_id=pv.actor_id AND m.active=1
       LEFT JOIN communities mc ON mc.id=m.community_id AND mc.visibility='public'
       LEFT JOIN record_contexts rc ON rc.record_kind='community' AND rc.record_id=mc.id
       LEFT JOIN contexts cx ON cx.id=rc.context_id AND cx.active=1
       WHERE pv.post_id IN(SELECT value FROM json_each(?))
       GROUP BY pv.post_id`,
      pollIds,
    ).map(r=>[r.post_id,{communities:r.communities,places:r.places}]))
    const offerings=new Map(this.all<OfferingRow>('SELECT * FROM offerings WHERE post_id IN(SELECT value FROM json_each(?))',ids).map(o=>[o.post_id,o]))
    const places=new Map(this.all<{id:string;title:string}>("SELECT id,title FROM contexts WHERE active=1 AND id IN(SELECT place_context_id FROM offerings WHERE post_id IN(SELECT value FROM json_each(?)))",ids).map(c=>[c.id,c]))
    // Answers to sourced posts: confirmations are their own rows; "wrong" and "more" are visible replies.
    const confirmations=new Map(this.all<{post_id:string;n:number;mine:number}>('SELECT post_id,COUNT(*) n,MAX(CASE WHEN actor_id=? THEN 1 ELSE 0 END) mine FROM post_confirmations WHERE post_id IN(SELECT value FROM json_each(?)) GROUP BY post_id',viewer??null,ids).map(r=>[r.post_id,r]))
    const answers=this.all<{parent_id:string;answer:string;n:number}>(`SELECT parent_id,json_extract(content,'$.answer') answer,COUNT(*) n FROM posts WHERE parent_id IN(SELECT value FROM json_each(?)) AND ${postState('live','')} AND json_extract(content,'$.answer') IN('wrong','more') GROUP BY parent_id,answer`,ids)
    const seasonIds=JSON.stringify([...new Set(posts.flatMap(p=>{const sid=p.deleted?undefined:contentOf(p.content).season;return sid?[sid]:[]}))])
    // Most pages carry no season; skip the lookup then, so a feed costs no extra read.
    const seasons=new Map(seasonIds==='[]'?[]:this.all<{id:string;community_id:string;name:string}>('SELECT id,community_id,name FROM community_seasons WHERE id IN(SELECT value FROM json_each(?))',seasonIds).map(r=>[r.id,r]))
    const responses=this.all<{post_id:string;response:string;n:number;mine:number}>('SELECT post_id,response,COUNT(*) n,MAX(CASE WHEN actor_id=? THEN 1 ELSE 0 END) mine FROM event_responses WHERE post_id IN(SELECT value FROM json_each(?)) GROUP BY post_id,response',viewer??null,ids)
    return posts.map(p=>{
      const author=authors.get(p.author_id)!,content=p.deleted?{}:contentOf(p.content),votes=pollVotes.filter(v=>v.post_id===p.id),rsvp=responses.filter(v=>v.post_id===p.id)
      const offering=offerings.get(p.id),state=offering?offeringState(offering,this.clock()):null
      const offeringView:OfferingView|null=!p.deleted&&offering?{kind:offering.kind,price:offering.price,currency:'IDR',unit:offering.unit,status:state!,expiresAt:offering.expires,place:offering.place_context_id?places.get(offering.place_context_id)??null:null,revision:offering.revision,updated:offering.updated,canManage:human&&viewer===p.author_id&&roles.has(p.community_id)&&!p.uri,canContact:human&&viewer!==p.author_id&&state==='open'}:null
      return{id:p.id,author_id:p.author_id,community_id:p.community_id,parent_id:p.parent_id,text:p.deleted?'':p.text,created:p.created,uri:p.uri,actorKind:author.kind,author:{id:author.id,did:author.did,name:author.name,kind:author.kind,...(author.kind==='agent'?{agent:attribution.get(author.id)??{role:'guest',family:'external',official:false}}:{})},rootId:p.root_id,
        offering:offeringView,content,season:(()=>{const r=content.season?seasons.get(content.season):undefined;return r&&r.community_id===p.community_id?{id:r.id,name:r.name}:null})(),revision:p.revision,updated:p.updated,deleted:!!p.deleted,locked:!!p.locked,pinned:!!p.pinned,
        permissions:{edit:human&&(viewer===p.author_id||(author.kind==='agent'&&['owner','moderator'].includes(roles.get(p.community_id)??'')))&&roles.has(p.community_id)&&!p.uri&&!p.deleted&&!p.release_id,moderate:human&&['owner','moderator'].includes(roles.get(p.community_id)??'')},
        contexts:p.deleted?[]:contexts.filter(c=>c.post_id===p.id).map(({id,slug,title,kind})=>({id,slug,title,kind})),
        entries:p.deleted?[]:entries.filter(e=>e.post_id===p.id).map(({slug,title,label})=>({slug,title,label})),
        replies:rootCounts.get(p.root_id)??0,directReplies:directCounts.get(p.id)??0,
        media:p.deleted?[]:media.filter(m=>m.post_id===p.id).map(({id,alt,width,height})=>({id,alt,width,height,url:'/v1/media/'+id})),
        voice:p.deleted?[]:voices.get(p.id)??[],
        publicationState:p.uri?jobs.get(p.id)??'unknown':policy.get(p.community_id)?.visibility==='public'?'local':'private',
        score:p.deleted?0:scores.get(p.id)?.score??0,myVote:p.deleted?0:scores.get(p.id)?.mine??0,bookmarked:!p.deleted&&bookmarks.has(p.id),
        poll:content.poll?pollView(content.poll,votes,this.clock()>=content.poll.closesAt||!!p.locked,pollDiversity.get(p.id)):null,
        answers:author.kind==='agent'&&!p.deleted?{right:confirmations.get(p.id)?.n??0,wrong:answers.find(a=>a.parent_id===p.id&&a.answer==='wrong')?.n??0,more:answers.find(a=>a.parent_id===p.id&&a.answer==='more')?.n??0,mine:!!confirmations.get(p.id)?.mine}:null,
        event:content.event?{...content.event,going:rsvp.find(v=>v.response==='going')?.n??0,interested:rsvp.find(v=>v.response==='interested')?.n??0,myResponse:rsvp.find(v=>v.mine)?.response??null}:null}
    })
  }
  /** Live and closed public polls linked to an Ensiklopedia entry (by poll.entrySlug, context or entry tag).
   * Strictly public-only: private community polls never appear. */
  entryPolls(slug: string, viewer?: string) {
    const clean = slug.trim().toLowerCase()
    if (!clean || !/^[a-z0-9-]{1,120}$/.test(clean)) return { slug: clean, items: [] }
    const vis = visiblePosts(readerOf(undefined), { state: 'live' })
    const rows = this.all<Post>(
      `SELECT p.* FROM posts p
       JOIN communities c ON c.id=p.community_id
       WHERE ${vis.sql}
         AND p.parent_id IS NULL
         AND json_type(p.content,'$.poll')='object'
         AND (
           lower(COALESCE(json_extract(p.content,'$.poll.entrySlug'),''))=?
           OR EXISTS(SELECT 1 FROM record_contexts rc JOIN contexts cx ON cx.id=rc.context_id WHERE rc.record_kind='post' AND rc.record_id=p.id AND cx.slug=? AND cx.active=1)
           OR EXISTS(SELECT 1 FROM post_entries pe WHERE pe.post_id=p.id AND pe.slug=?)
         )
       ORDER BY p.created DESC,p.id DESC LIMIT 20`,
      ...vis.args,
      clean,
      clean,
      clean,
    )
    if (!rows.length) return { slug: clean, items: [] }
    const views = this.views(rows, viewer)
    const commNames = new Map(
      this.all<{ id: string; title: string }>(
        'SELECT id,title FROM communities WHERE id IN(SELECT value FROM json_each(?))',
        JSON.stringify([...new Set(rows.map((r) => r.community_id))]),
      ).map((c) => [c.id, c.title]),
    )
    return {
      slug: clean,
      items: views
        .filter((v) => !!v.poll)
        .map((v) => ({
          postId: v.id,
          path: '/square/' + v.id,
          question: v.content.title || v.text,
          communityTitle: commNames.get(v.community_id) ?? '',
          created: v.created,
          poll: v.poll!,
        })),
    }
  }
  getPost(actorId: string | undefined, postId: string) {
    // One post by its address: a deleted one answers as its placeholder (src/posts/visibility.ts).
    const p = this.get<Post>(`SELECT * FROM posts WHERE id=? AND ${postState('shown','')}`, postId) ?? missing()
    if (!this.canRead(actorId, this.community(p.community_id))) missing()
    return this.view(p,actorId)
  }
  feed(actorId?: string, query = '') {
    const seen=visiblePosts(readerOf(actorId),{state:'thread'})
    const rows=this.all<Post>(`SELECT p.* FROM posts p JOIN communities c ON c.id=p.community_id WHERE ${seen.sql}
      AND instr(lower(p.text||' '||COALESCE(json_extract(p.content,'$.title'),'')),lower(?))>0 ORDER BY p.created DESC,p.id DESC LIMIT 100`, ...seen.args, query.slice(0,200));return spreadAgentPosts(this.views(rows,actorId),p=>p.actorKind==='agent')
  }
  feedPage(actorId?: string, options: {linkUrls?:string[];followingId?:string;authorId?:string;query?:string;communityId?:string;topicId?:string;cursor?:string;limit?:number;rootsOnly?:boolean;rootId?:string;branchId?:string;pollsOnly?:boolean;contextId?:string;aksara?:boolean;work?:boolean;programSkill?:string;sort?:'new'|'discussed';preferredContextIds?:string[];preferredLanguages?:string[]} = {}) {
    if(options.linkUrls && (!Array.isArray(options.linkUrls)||options.linkUrls.length>16||options.linkUrls.some(u=>typeof u!=='string'||u.length>2048||!/^https?:\/\//.test(u))))throw new Fault(400,'Invalid related links')
    const limit=options.limit ?? 30
    if(!Number.isInteger(limit) || limit<1 || limit>100) throw new Fault(400,'Limit must be between 1 and 100')
    if(options.communityId && !this.canRead(actorId,this.community(options.communityId))) missing()
    if(options.rootId)this.getPost(actorId,options.rootId)
    let before: [number,string] | undefined
    if(options.cursor) {
      try {
        if(options.cursor.length>300 || !/^[A-Za-z0-9_-]+$/.test(options.cursor)) throw Error()
        const decoded:unknown=JSON.parse(Buffer.from(options.cursor,'base64url').toString('utf8'))
        if(!Array.isArray(decoded) || decoded.length!==2 || !Number.isSafeInteger(decoded[0]) || typeof decoded[1]!=='string' || !/^[a-f0-9-]{36}$/.test(decoded[1])) throw Error()
        before=[decoded[0],decoded[1]]
      } catch { throw new Fault(400,'Invalid cursor') }
    }
    // Only the filters that apply go into the query, so SQLite can use the
    // matching index (root, community, author) instead of walking every post.
    // Who may see a post is src/posts/visibility.ts; a feed keeps placeholders of deleted replies.
    const seen=visiblePosts(readerOf(actorId),{state:'thread'})
    const where:string[]=[seen.sql,'NOT EXISTS(SELECT 1 FROM community_quarantine cq WHERE cq.community_id=p.community_id AND cq.actor_id=p.author_id)'],args:Binding[]=[...seen.args]
    const add=(clause:string,...values:Binding[])=>{where.push(clause);args.push(...values)}
    if(actorId){
      add('NOT EXISTS(SELECT 1 FROM dm_blocks mb WHERE (mb.actor_id=? AND mb.peer_id=p.author_id) OR (mb.peer_id=? AND mb.actor_id=p.author_id))',actorId,actorId)
      add('NOT EXISTS(SELECT 1 FROM actor_mutes am WHERE am.actor_id=? AND am.target_id=p.author_id)',actorId)
    }
    if(options.query)add("instr(lower(p.text||' '||COALESCE(json_extract(p.content,'$.title'),'')),lower(?))>0",options.query.slice(0,200))
    if(options.followingId!=null)add('EXISTS(SELECT 1 FROM follows f WHERE f.actor_id=? AND f.target_id=p.author_id)',options.followingId)
    if(options.authorId!=null)add('p.author_id=?',options.authorId)
    if(options.linkUrls)add("json_extract(p.content,'$.url') IN (SELECT value FROM json_each(?))",JSON.stringify(options.linkUrls))
    if(options.communityId!=null)add('p.community_id=?',options.communityId)
    if(options.topicId!=null)add('EXISTS(SELECT 1 FROM community_topics ct WHERE ct.community_id=c.id AND ct.topic_id=?)',options.topicId)
    if(options.contextId!=null)add("EXISTS(SELECT 1 FROM record_contexts rc JOIN contexts cx ON cx.id=rc.context_id WHERE rc.record_kind='post' AND rc.record_id=p.id AND cx.active=1 AND rc.context_id IN (WITH RECURSIVE down(id,depth) AS (SELECT ?,0 UNION SELECT l.context_id,down.depth+1 FROM context_parents l JOIN down ON l.parent_id=down.id WHERE down.depth<8) SELECT id FROM down))",options.contextId)
    if(options.pollsOnly)add("json_type(p.content,'$.poll')='object'")
    if(options.aksara)add("(EXISTS(SELECT 1 FROM agent_registrations ar WHERE ar.agent_id=p.author_id AND ar.family='aksara') OR EXISTS(SELECT 1 FROM resident_sitewide rs WHERE rs.agent_id=p.author_id))")
    if(options.work)add("EXISTS(SELECT 1 FROM work_posts wp WHERE wp.post_id=p.id AND wp.status!='ditarik')")
    // A program is one Jadwal slot. Its posts are the results of that slot's skill, recorded on the finished job.
    if(options.programSkill!=null)add("EXISTS(SELECT 1 FROM resident_jobs j WHERE COALESCE(j.program,j.skill)=? AND j.work_kind='editorial' AND j.state='succeeded' AND ((j.result_kind='post' AND j.result_id=p.id) OR (j.result_kind='knowledge' AND EXISTS(SELECT 1 FROM knowledge_announcements ka WHERE ka.note_id=j.result_id AND ka.post_id=p.id))))",options.programSkill)
    // Paling dibahas: opening posts of the last two weeks by reply count. Bounded, so it has no cursor.
    const discussed=options.sort==='discussed'&&!options.rootId&&!options.cursor
    if(discussed){add('+p.parent_id IS NULL');add('p.created>?',this.clock()-14*86400000)}
    // Unary plus keeps SQLite walking posts newest first; an index on parent_id here reads every root.
    if(options.rootsOnly)add('+p.parent_id IS NULL')
    if(options.rootId!=null)add('p.root_id=? AND p.id!=?',options.rootId,options.rootId)
    if(options.branchId!=null)add('p.id IN (WITH RECURSIVE descendants(id) AS (SELECT id FROM posts WHERE parent_id=? UNION SELECT child.id FROM posts child JOIN descendants d ON child.parent_id=d.id) SELECT id FROM descendants)',options.branchId)
    if(before)add('(p.created<? OR (p.created=? AND p.id<?))',before[0],before[0],before[1])
    const order=discussed?`(SELECT COUNT(*) FROM posts r WHERE r.root_id=p.id AND r.id!=p.id AND ${postState('thread','r')}) DESC,p.created DESC,p.id DESC`:'p.created DESC,p.id DESC'
    const rows=this.all<Post>(`SELECT p.* FROM posts p JOIN communities c ON c.id=p.community_id WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ?`,...args,limit+1)
    const selected=rows.slice(0,limit),last=selected.at(-1)
    const pinned=options.communityId&&!options.cursor&&!options.query&&!options.rootId&&!options.topicId&&!options.contextId&&!options.authorId&&!options.followingId&&!options.linkUrls?this.views(this.all<Post>(`SELECT * FROM posts WHERE community_id=? AND pinned=1 AND ${postState('live','')} ORDER BY created DESC,id DESC LIMIT 3`,options.communityId),actorId):[]
    const previewRows: Post[] = options.rootsOnly && !options.rootId && selected.length
      ? (() => {
          const rootIds = JSON.stringify(selected.filter((p) => !p.parent_id).map((p) => p.id))
          if (rootIds === '[]') return []
          const live = visiblePosts(readerOf(actorId), { state: 'live' })
          return this.all<Post>(
            `SELECT id,author_id,community_id,parent_id,text,created,hidden,mandate_id,release_id,uri,root_id,content,revision,updated,deleted,locked,pinned FROM (
              SELECT p.*, ROW_NUMBER() OVER (
                PARTITION BY p.root_id
                ORDER BY
                  CASE WHEN p.author_id=r.author_id THEN 0 WHEN a.kind='human' THEN 1 ELSE 2 END ASC,
                  CASE WHEN p.author_id=r.author_id THEN p.created ELSE 0 END ASC,
                  CASE WHEN p.author_id!=r.author_id AND a.kind='human' THEN COALESCE((SELECT SUM(v.value) FROM votes v WHERE v.post_id=p.id),0) ELSE 0 END DESC,
                  CASE WHEN p.author_id=r.author_id THEN 0 ELSE p.created END DESC,
                  CASE WHEN p.author_id=r.author_id THEN p.id ELSE '' END ASC,
                  p.id DESC
              ) rank
              FROM posts p
              JOIN posts r ON r.id=p.root_id AND r.community_id=p.community_id
              JOIN communities c ON c.id=p.community_id
              JOIN actors a ON a.id=p.author_id
              WHERE ${live.sql}
                AND p.root_id IN (SELECT value FROM json_each(?))
                AND p.id!=p.root_id
            ) WHERE rank=1`,
            ...live.args,
            rootIds,
          )
        })()
      : []
    // The page keeps its rows; only their order changes, so the cursor still marks the last row read. Thread views stay chronological.
    const hydrated = this.views([...selected, ...previewRows], actorId)
    type Hydrated = (typeof hydrated)[number]
    const rootViews = hydrated.slice(0, selected.length)
    const previewByRoot = new Map(hydrated.slice(selected.length).map((p) => [p.rootId, p]))
    const items: Array<Hydrated & { previewReply?: Hydrated }> = rootViews.map((p) => {
      const previewReply = previewByRoot.get(p.id)
      return previewReply ? { ...p, previewReply } : p
    })
    const useBalanced =
      options.rootsOnly &&
      !options.rootId &&
      !discussed &&
      !options.authorId &&
      !options.aksara &&
      !options.query &&
      !options.linkUrls &&
      items.length > 1
    let ordered = items
    if (useBalanced) {
      const rootIds = JSON.stringify(items.map((p) => p.id))
      const live = visiblePosts(readerOf(actorId), { p: 'r', state: 'live' })
      const replyStats = new Map(
        this.all<{ root_id: string; repliers: number; comms: number; latest: number }>(
          `SELECT r.root_id,
            COUNT(DISTINCT r.author_id) repliers,
            COUNT(DISTINCT mc.id) comms,
            MAX(r.created) latest
           FROM posts r
           JOIN posts root ON root.id=r.root_id AND root.community_id=r.community_id
           JOIN communities c ON c.id=r.community_id
           JOIN actors a ON a.id=r.author_id
           LEFT JOIN memberships m ON m.actor_id=r.author_id AND m.active=1
           LEFT JOIN communities mc ON mc.id=m.community_id AND mc.visibility='public'
           WHERE ${live.sql}
             AND r.parent_id IS NOT NULL
             AND a.kind='human'
             AND r.author_id!=root.author_id
             AND r.root_id IN (SELECT value FROM json_each(?))
           GROUP BY r.root_id`,
          ...live.args,
          rootIds,
        ).map((r) => [r.root_id, r]),
      )
      const prefCtx = new Set<string>([
        ...(options.preferredContextIds ?? []),
        ...(options.contextId ? [options.contextId] : []),
      ])
      const prefLang = options.preferredLanguages?.length
        ? new Set(options.preferredLanguages.map((l) => l.toLowerCase()))
        : undefined
      ordered = rerankBalancedFeed(
        items,
        (p) => {
          const stat = replyStats.get(p.id)
          return {
            id: p.id,
            authorId: p.author_id,
            communityId: p.community_id,
            isAgent: p.actorKind === 'agent',
            created: p.created,
            textLength: p.text.trim().length,
            score: p.score,
            humanRepliers: stat?.repliers ?? 0,
            replyCommunities: stat?.comms ?? 0,
            latestHumanReply: stat?.latest ?? p.created,
            hasMedia: !!(p.media?.length || p.voice?.length || p.content?.gif),
            hasPoll: !!p.poll,
            hasCard: !!(p.event || p.offering || p.content?.peluang || p.content?.bagasi),
            contextIds: (p.contexts ?? []).map((c) => c.id),
            language: null,
          }
        },
        { now: this.clock(), preferredContextIds: prefCtx.size ? prefCtx : undefined, preferredLanguages: prefLang },
      )
    } else if (!options.rootId && !discussed) {
      ordered = spreadAgentPosts(items, (p) => p.actorKind === 'agent')
    }
    return {pinned,items:ordered,nextCursor:!discussed&&rows.length>limit && last ? Buffer.from(JSON.stringify([last.created,last.id])).toString('base64url') : null}
  }
  source(actorId: string, sourceId: string) {
    const s = this.get<Source>('SELECT * FROM sources WHERE id=? AND owner_id=? AND withdrawn=0', sourceId, actorId) ?? missing()
    return s
  }
  createSource(actorId: string, bytes: Uint8Array) {
    if (this.actor(actorId).kind !== 'human') throw new Fault(403, 'Custodian required')
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 1048576) throw new Fault(400, 'Source size out of bounds')
    const sid = id()
    this.tx(() => {
      this.run('INSERT INTO sources(id,owner_id,bytes,digest) VALUES(?,?,?,?)', sid, actorId, bytes, digest(bytes))
      this.audit(actorId, 'source.ingest', sid)
    })
    return sid
  }
  draftRelease(actorId: string, sourceId: string, communityId: string, publisher: string, text: string) {
    return this.tx(() => {
      const s = this.source(actorId, sourceId), c = this.community(communityId)
      if (c.visibility !== 'public') throw new Fault(400, 'Release destination must be public')
      this.requireMember(publisher, communityId)
      const rid = id(), body = input(text)
      this.run('INSERT INTO releases(id,source_id,source_revision,community_id,publisher_id,text,digest) VALUES(?,?,?,?,?,?,?)', rid, sourceId, s.revision, communityId, publisher, body, digest(body))
      this.audit(actorId, 'release.draft', rid)
      return rid
    })
  }
  approveRelease(actorId: string, releaseId: string, expectedDigest: string) {
    this.tx(() => {
      const r = this.get<Release>('SELECT * FROM releases WHERE id=?', releaseId) ?? missing()
      const s = this.source(actorId, r.source_id)
      if (this.actor(actorId).kind !== 'human' || r.revoked || s.revision !== r.source_revision || r.digest !== expectedDigest) throw new Fault(409, 'Review no longer matches')
      this.run('UPDATE releases SET approved=1 WHERE id=?', releaseId)
      this.audit(actorId, 'release.approve', releaseId)
    })
  }
  release(actorId: string, releaseId: string) {
    const r = this.get<Release>('SELECT * FROM releases WHERE id=?', releaseId) ?? missing()
    this.source(actorId, r.source_id)
    return r
  }
  private checkRelease(releaseId: string) {
    const r = this.get<Release>('SELECT * FROM releases WHERE id=?', releaseId) ?? missing()
    const s = this.get<Source>('SELECT * FROM sources WHERE id=?', r.source_id)
    if (!s || s.withdrawn || r.revoked || !r.approved || s.revision !== r.source_revision || digest(r.text) !== r.digest) throw new Fault(409, 'Release is no longer authorized')
    return r
  }
  publishRelease(actorId: string, releaseId: string, mandateId?: string) {
    return this.tx(() => {
      const r = this.checkRelease(releaseId)
      if (r.publisher_id !== actorId) throw new Fault(403, 'Designated publisher required')
      this.checkWrite(actorId, r.community_id, mandateId, false)
      if (r.post_id) return this.view(this.get<Post>('SELECT * FROM posts WHERE id=?', r.post_id)!)
      const p = this.insertPost(actorId, r.community_id, r.text, undefined, mandateId, releaseId)
      this.run('UPDATE releases SET post_id=? WHERE id=?', p.id, releaseId)
      return this.view(p)
    })
  }
  private queueDelete(postId: string) {
    const put = this.get<Job>("SELECT * FROM outbox WHERE post_id=? AND operation='put'", postId)
    if (!put) return
    if (put.state === 'pending') this.run("UPDATE outbox SET state='cancelled' WHERE id=?", put.id)
    else if (['sending','uncertain','delivered'].includes(put.state)) {
      this.run("INSERT OR IGNORE INTO outbox(id,post_id,operation,state,repo,rkey,record) VALUES(?,?,'delete','pending',?,?,?)", id(), postId, put.repo, put.rkey, put.record)
    }
  }
  withdrawSource(actorId: string, sourceId: string) {
    this.tx(() => {
      this.source(actorId, sourceId)
      this.run('UPDATE sources SET withdrawn=1,revision=revision+1 WHERE id=?', sourceId)
      this.run('UPDATE releases SET revoked=1 WHERE source_id=?', sourceId)
      for (const r of this.all<Release>('SELECT * FROM releases WHERE source_id=?', sourceId)) if (r.post_id) {
        this.run('UPDATE posts SET hidden=1 WHERE id=?', r.post_id)
        this.queueDelete(r.post_id)
        this.invalidatePublicContext(r.community_id)
      }
      this.audit(actorId, 'source.withdraw', sourceId)
    })
  }
  hidePost(actorId: string, postId: string) {
    this.tx(() => {
      const p = this.get<Post>('SELECT * FROM posts WHERE id=?', postId) ?? missing()
      this.requireSteward(actorId, p.community_id)
      this.run('UPDATE posts SET hidden=1 WHERE id=?', postId)
      this.invalidatePublicContext(p.community_id)
      // Moderation suppresses this application's view; it cannot delete another
      // actor's AT repository. A not-yet-sent intent can still be cancelled.
      this.run("UPDATE outbox SET state='cancelled' WHERE post_id=? AND operation='put' AND state='pending'",postId)
      this.audit(actorId, 'post.hide', postId)
    })
  }
  /** Rotate retained public agent context in the same transaction as a correction.
   * An epoch is an internal invalidation token, never a new access grant. */
  invalidatePublicContext(communityId: string) {
    if (this.community(communityId).visibility !== 'public') return
    this.run('INSERT INTO community_context_epochs VALUES(?,1) ON CONFLICT(community_id) DO UPDATE SET epoch=epoch+1', communityId)
  }
  jobs(actorId: string) {
    return this.all<Job>('SELECT o.* FROM outbox o JOIN posts p ON p.id=o.post_id WHERE p.author_id=? ORDER BY o.rowid', actorId)
  }
  private eligible(job: Job) {
    const p = this.get<Post>('SELECT * FROM posts WHERE id=?', job.post_id) ?? missing()
    const community=this.community(p.community_id)
    if (p.hidden || p.deleted || community.visibility !== 'public' || community.publication !== 'atproto') throw new Fault(409, 'Post unavailable for AT publication')
    this.checkWrite(p.author_id, p.community_id, p.mandate_id, false)
    if (p.release_id) this.checkRelease(p.release_id)
    if (p.parent_id) {
      const parent=this.get<Post>('SELECT * FROM posts WHERE id=?', p.parent_id)
      if (!parent || parent.hidden || parent.deleted) throw new Fault(409, 'Parent unavailable')
      if (this.get<Job>("SELECT * FROM outbox WHERE post_id=? AND operation='put'", p.parent_id)?.state !== 'delivered') throw new Fault(409, 'Parent publication must settle first')
    }
  }
  private settlePut(job: Job) {
    const p=this.get<Post>('SELECT * FROM posts WHERE id=?',job.post_id)!
    // Only a custodial release's withdrawal contract schedules retraction.
    // Membership/mandate changes or community moderation do not confer PDS
    // deletion authority over already-published ordinary contributions.
    if (p.release_id) {
      try { this.checkRelease(p.release_id) }
      catch { this.run('UPDATE posts SET hidden=1 WHERE id=?',p.id);this.queueDelete(p.id) }
    }
  }
  recoverInterrupted() {
    // Startup never automatically repeats an outward action.
    this.run("UPDATE outbox SET state='uncertain',error='Host interrupted; reconcile before retry' WHERE state='sending'")
  }
  async deliver(actorId: string, jobId: string, publisher: Publisher) {
    const job = this.tx(() => {
      const j = this.get<Job>('SELECT * FROM outbox WHERE id=?', jobId) ?? missing()
      const p = this.get<Post>('SELECT * FROM posts WHERE id=?', j.post_id)!
      if (p.author_id !== actorId || publisher.did !== j.repo) throw new Fault(403, 'Publisher identity mismatch')
      if (j.state !== 'pending') throw new Fault(409, 'Job requires reconciliation or is settled')
      if (j.operation === 'put') this.eligible(j)
      else if (['sending','uncertain'].includes(this.get<Job>("SELECT * FROM outbox WHERE post_id=? AND operation='put'", j.post_id)!.state)) throw new Fault(409, 'Reconcile original publication before deletion')
      this.run("UPDATE outbox SET state='sending',attempts=attempts+1,error=NULL WHERE id=?", jobId)
      return j
    })
    try {
      if (job.operation === 'delete') {
        const remote = await publisher.read(job.rkey)
        if (remote && digest(canonical(remote.record)) !== digest(canonical(JSON.parse(job.record)))) throw new Error('Remote record changed; manual review required')
        if (remote) await publisher.remove(job.rkey, remote.cid)
        this.run("UPDATE outbox SET state='delivered' WHERE id=?", jobId)
      } else {
        const result = await publisher.put(job.rkey, JSON.parse(job.record))
        this.tx(() => {
          this.run("UPDATE outbox SET state='delivered',cid=? WHERE id=?", result.cid, jobId)
          this.settlePut(job)
        })
      }
    } catch {
      this.run("UPDATE outbox SET state='uncertain',error='Remote outcome unknown; reconciliation required' WHERE id=?", jobId)
    }
    return this.get<Job>('SELECT * FROM outbox WHERE id=?', jobId)!
  }
  async reconcile(actorId: string, jobId: string, publisher: Publisher) {
    const job = this.get<Job>('SELECT * FROM outbox WHERE id=?', jobId) ?? missing()
    const p = this.get<Post>('SELECT * FROM posts WHERE id=?', job.post_id)!
    if (actorId !== p.author_id || publisher.did !== job.repo) throw new Fault(403, 'Publisher identity mismatch')
    if (job.state !== 'uncertain') throw new Fault(409, 'Only uncertain outcomes can be reconciled')
    const remote = await publisher.read(job.rkey) // Network failure is NOT evidence of absence.
    return this.tx(() => {
      // Another worker/operator may have reconciled while the read was in flight.
      if (this.get<Job>('SELECT * FROM outbox WHERE id=?', jobId)!.state !== 'uncertain') throw new Fault(409, 'State changed')
      if (job.operation === 'delete') {
        if (!remote) this.run("UPDATE outbox SET state='delivered',error=NULL WHERE id=?", jobId)
        else if (digest(canonical(remote.record)) === digest(canonical(JSON.parse(job.record)))) this.run("UPDATE outbox SET state='pending' WHERE id=?", jobId)
      } else if (remote) {
        if (digest(canonical(remote.record)) !== digest(canonical(JSON.parse(job.record)))) throw new Fault(409, 'Remote record differs; manual review required')
        this.run("UPDATE outbox SET state='delivered',cid=?,error=NULL WHERE id=?", remote.cid, jobId)
        this.settlePut(job)
      } else {
        try { this.eligible(job); this.run("UPDATE outbox SET state='pending',error=NULL WHERE id=?", jobId) }
        catch { this.run("UPDATE outbox SET error='Absence observed; a late delivery is still possible' WHERE id=?", jobId) }
      }
      return this.get<Job>('SELECT * FROM outbox WHERE id=?', jobId)!
    })
  }
}
