/** Silsilah on the node: the shipped seeds plus what people add, read with the reader's access checked now.
 *
 * - Anyone signed in adds a claim if it names a source. It sits beside the seed as "belum diperiksa".
 * - The proposer, or the node operator, withdraws it. Its text leaves every page; a line says a version was withdrawn.
 * - The stewards of a community add stories about a marga. A restricted story is read only by that community's
 *   active members; everyone else sees its Local Contexts mark. It never reaches a book, a takeout or a model.
 * - A lembaga adat signs the claims it holds, as a group, through its stewards. Several can sign for one marga,
 *   each shown by name, and a signature changes no other version. */
import { randomUUID } from 'node:crypto'
import { Fault, type EtnosCore } from '../core/core.ts'
import type { Groups } from '../community/groups.ts'
import meeSeed from './seed/mee.json' with { type: 'json' }
import { BASES, RELATIONS, cleanText, sourceInput, type Basis, type ClaimState, type Seed } from './model.ts'
import { Graph, type Attestation, type Claim, type Mark, type StoryView } from './graph.ts'

export const SEEDS: Seed[] = [meeSeed as unknown as Seed]
const SEED_GRAPH = new Graph(SEEDS)

type ClaimRow = { id: string; subject: string; relation: string; object: string | null; value: string | null; basis: Basis; source: string; holder: string; qualifier: string | null; note: string | null; state: ClaimState; proposer_id: string; created: number; withdrawn: number | null }
type StoryRow = { id: string; about: string; title: string; text: string; access: 'publik' | 'terbatas'; community_id: string; mark: string | null; source: string; author_id: string; created: number; withdrawn: number | null }
type AttestationRow = { id: string; group_id: string; subject: string; claims: string; note: string; signer_id: string; created: number; withdrawn: number | null }

/** A reader: undefined for a visitor and for anything that leaves ETNOS (books, takeout). */
export type Reader = string | undefined

export class Silsilah {
  private s: EtnosCore
  private groups: Groups
  private operator: (actorId: string) => boolean
  constructor(store: EtnosCore, groups: Groups, o: { operator?: (actorId: string) => boolean } = {}) {
    this.s = store
    this.groups = groups
    this.operator = o.operator ?? (() => false)
  }

  today() { return new Date(this.s.clock()).toISOString().slice(0, 10) }

  /** The graph as this reader may see it. Restricted stories reach it as text only for their audience. */
  graph(reader: Reader): Graph {
    const rows = this.s.all<ClaimRow>('SELECT * FROM silsilah_claims ORDER BY created,id')
    const claims: Claim[] = rows.filter((r) => !r.withdrawn).map((r) => {
      const src = JSON.parse(r.source) as { title: string; at: string; url?: string }
      return {
        id: r.id, subject: r.subject, relation: r.relation, ...(r.object ? { object: r.object } : {}), ...(r.value ? { value: r.value } : {}), basis: r.basis,
        cite: [{ source: 'kontribusi:' + r.id, at: src.at }], ...(r.qualifier ? { qualifier: r.qualifier } : {}), ...(r.note ? { note: r.note } : {}),
        sources: [{ id: 'kontribusi:' + r.id, title: src.title, author: r.holder, year: new Date(r.created).getUTCFullYear().toString(), kind: 'kontribusi', at: src.at, ...(src.url ? { url: src.url } : {}) }],
        holder: r.holder, state: r.state, contributed: true,
      }
    })
    const withdrawn = rows.filter((r) => r.withdrawn).map((r) => ({ subject: r.subject, ...(r.object ? { object: r.object } : {}) }))
    const stories: StoryView[] = this.s.all<StoryRow>('SELECT * FROM silsilah_stories WHERE withdrawn IS NULL ORDER BY created,id').map((r) => this.storyView(r, reader))
    const attestations: Attestation[] = this.s.all<AttestationRow>('SELECT * FROM silsilah_attestations WHERE withdrawn IS NULL ORDER BY created,id')
      .filter((r) => { try { return this.groups.group(r.group_id).visibility === 'public' } catch { return false } })
      .map((r) => ({ id: r.id, group: { id: r.group_id, title: this.groups.group(r.group_id).title }, subject: r.subject, claims: JSON.parse(r.claims) as string[], note: r.note, created: r.created }))
    return new Graph(SEEDS, { claims, withdrawn, stories, attestations })
  }

  private member(reader: Reader, communityId: string) {
    return !!reader && !!this.s.get('SELECT 1 FROM memberships WHERE actor_id=? AND community_id=? AND active=1', reader, communityId)
  }
  /** A story as this reader may see it: a restricted one keeps only its mark (and no title) outside its audience. */
  private storyView(r: StoryRow, reader: Reader): StoryView {
    const src = JSON.parse(r.source) as { title: string; at: string; url?: string }
    const mark = r.mark ? (JSON.parse(r.mark) as Mark) : undefined
    const sources = [{ id: 'cerita:' + r.id, title: src.title, author: this.s.actor(r.author_id).name, year: new Date(r.created).getUTCFullYear().toString(), kind: 'kontribusi', at: src.at, ...(src.url ? { url: src.url } : {}) }]
    if (r.access === 'publik' && this.s.community(r.community_id).visibility === 'public') return { id: r.id, about: [r.about], title: r.title, access: 'publik', text: r.text, sources, contributed: true }
    if (r.access === 'publik' || !this.member(reader, r.community_id)) return { id: r.id, about: [r.about], title: '', access: 'terbatas', ...(mark ? { mark } : {}), sources: [], contributed: true }
    return { id: r.id, about: [r.about], title: r.title, access: 'terbatas', text: r.text, ...(mark ? { mark } : {}), sources, contributed: true }
  }

  page(reader: Reader, slug: string) {
    const g = this.graph(reader)
    const page = g.page(slug)
    if (!page) throw new Fault(404, 'Not found')
    return page
  }
  name(slug: string) {
    const d = this.graph(undefined).disambiguation(slug)
    if (!d) throw new Fault(404, 'Not found')
    return d
  }
  index() {
    const g = this.graph(undefined)
    const margaList = g.list('marga')
    return {
      suku: g.list('suku').map((s) => ({
        ...s,
        claims: g.sukuClaims(s.slug).length,
        about: SEEDS.find((x) => x.suku === s.slug)?.about ?? '',
        marga: margaList.filter((m) => m.suku === s.slug).length,
        sources: SEEDS.find((x) => x.suku === s.slug)?.sources.length ?? 0,
      })),
      marga: margaList.map(({ slug, name, kind, suku, claims, groups }) => ({ slug, name, kind, suku, claims, groups })),
      kelompok: g.list('kelompok').map(({ slug, name, kind, suku }) => ({ slug, name, kind, suku })),
      claims: g.claims.length,
    }
  }
  paths(slug1: string, slug2: string, basis: string | null) {
    const g = this.graph(undefined)
    if (!g.things.has(slug1) || !g.things.has(slug2)) throw new Fault(404, 'Not found')
    if (basis && !BASES.includes(basis as Basis)) throw new Fault(400, 'Unknown basis')
    return { from: g.thingRef(slug1), to: g.thingRef(slug2), basis: basis ?? null, routes: g.paths(slug1, slug2, basis ? { basis: basis as Basis } : {}) }
  }

  private human(actorId: string) { if (this.s.actor(actorId).kind !== 'human') throw new Fault(403, 'Silsilah is written by people') }
  private thing(slug: unknown, label: string) {
    if (typeof slug !== 'string' || !SEED_GRAPH.things.has(slug)) throw new Fault(400, label + ' is not in Silsilah')
    return slug
  }

  addClaim(actorId: string, b: Record<string, unknown>) {
    this.human(actorId)
    const subject = this.thing(b.subject, 'Subject')
    const relation = typeof b.relation === 'string' && RELATIONS[b.relation] && !RELATIONS[b.relation]!.restricted ? b.relation : null
    if (!relation) throw new Fault(400, 'Unknown relation')
    const r = RELATIONS[relation]!
    const object = r.value ? null : this.thing(b.object, 'Object')
    const value = r.value ? cleanText(b.value, 600, 'Value') : null
    if (object === subject) throw new Fault(400, 'A claim links two different things')
    if (typeof b.basis !== 'string' || !BASES.includes(b.basis as Basis)) throw new Fault(400, 'Choose a basis')
    const source = sourceInput(b.source)
    const holder = cleanText(b.holder, 120, 'Holder', false) || this.s.actor(actorId).name
    const qualifier = cleanText(b.qualifier, 200, 'Qualifier', false) || null, note = cleanText(b.note, 600, 'Note', false) || null
    const id = randomUUID()
    this.s.tx(() => {
      this.s.run('INSERT INTO silsilah_claims(id,subject,relation,object,value,basis,source,holder,qualifier,note,state,proposer_id,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', id, subject, relation, object, value, b.basis as string, JSON.stringify(source), holder, qualifier, note, 'belum-diperiksa', actorId, this.s.clock())
      this.s.audit(actorId, 'silsilah.claim', id)
    })
    return { id, state: 'belum-diperiksa' as const }
  }
  /** The text of a withdrawn claim leaves the row; the row stays so pages can say a version was withdrawn. */
  withdrawClaim(actorId: string, id: string) {
    const r = this.s.get<ClaimRow>('SELECT * FROM silsilah_claims WHERE id=?', id)
    if (!r || r.withdrawn) throw new Fault(404, 'Not found')
    if (r.proposer_id !== actorId && !this.operator(actorId)) throw new Fault(403, 'Only whoever added a claim withdraws it')
    this.s.tx(() => {
      this.s.run("UPDATE silsilah_claims SET withdrawn=?,value=NULL,note=NULL,qualifier=NULL,holder='',source='{\"title\":\"\",\"at\":\"\"}' WHERE id=?", this.s.clock(), id)
      this.s.audit(actorId, 'silsilah.claim.withdraw', id)
    })
    return { ok: true }
  }

  addStory(actorId: string, b: Record<string, unknown>) {
    this.human(actorId)
    const about = this.thing(b.about, 'Subject')
    if (typeof b.communityId !== 'string') throw new Fault(400, 'Choose the community that keeps this story')
    const c = this.s.community(b.communityId)
    if (!this.s.canRead(actorId, c)) throw new Fault(404, 'Not found')
    const access = b.access === 'terbatas' ? 'terbatas' : b.access === 'publik' ? 'publik' : null
    if (!access) throw new Fault(400, 'Choose publik or terbatas')
    // Stewards of the keeping community decide who may read a story (the internal Silsilah plan, §6).
    this.s.requireSteward(actorId, c.id)
    if (access === 'publik' && c.visibility !== 'public') throw new Fault(400, 'A story kept in a private community is restricted')
    let mark: Mark | null = null
    if (b.mark !== undefined && b.mark !== null) {
      const m = b.mark as Record<string, unknown>
      const url = cleanText(m.url, 300, 'Label link')
      if (!/^https:\/\/(www\.)?(localcontexts\.org|localcontextshub\.org)\//.test(url)) throw new Fault(400, 'A Local Contexts Label or Notice links to localcontexts.org or the Local Contexts Hub')
      mark = { name: cleanText(m.name, 80, 'Label'), url }
    }
    const id = randomUUID()
    this.s.tx(() => {
      this.s.run('INSERT INTO silsilah_stories(id,about,title,text,access,community_id,mark,source,author_id,created) VALUES(?,?,?,?,?,?,?,?,?,?)', id, about, cleanText(b.title, 140, 'Title'), cleanText(b.text, 20000, 'Story'), access, c.id, mark ? JSON.stringify(mark) : null, JSON.stringify(sourceInput(b.source)), actorId, this.s.clock())
      this.s.audit(actorId, 'silsilah.story', id)
    })
    return { id, access }
  }
  withdrawStory(actorId: string, id: string) {
    const r = this.s.get<StoryRow>('SELECT * FROM silsilah_stories WHERE id=?', id)
    if (!r || r.withdrawn) throw new Fault(404, 'Not found')
    if (r.author_id !== actorId) this.s.requireSteward(actorId, r.community_id)
    this.s.tx(() => {
      this.s.run("UPDATE silsilah_stories SET withdrawn=?,text='',title='' WHERE id=?", this.s.clock(), id)
      this.s.audit(actorId, 'silsilah.story.withdraw', id)
    })
    return { ok: true }
  }

  attest(actorId: string, b: Record<string, unknown>) {
    this.human(actorId)
    if (typeof b.groupId !== 'string') throw new Fault(400, 'Choose the lembaga')
    const group = this.groups.group(b.groupId)
    if (!this.groups.allows(actorId, group.id, 'manage')) throw new Fault(403, 'Only stewards of this lembaga sign for it')
    if (group.visibility !== 'public') throw new Fault(400, 'A signature is public, so the lembaga must be public')
    const subject = this.thing(b.subject, 'Subject')
    const g = this.graph(actorId)
    const known = new Set(g.claims.map((c) => c.id))
    const claims = Array.isArray(b.claims) ? b.claims.filter((x): x is string => typeof x === 'string') : []
    if (!claims.length || claims.length > 50 || claims.some((c) => !known.has(c))) throw new Fault(400, 'Name the claims this lembaga holds')
    const id = randomUUID()
    this.s.tx(() => {
      this.s.run('INSERT INTO silsilah_attestations(id,group_id,subject,claims,note,signer_id,created) VALUES(?,?,?,?,?,?,?)', id, group.id, subject, JSON.stringify([...new Set(claims)]), cleanText(b.note, 600, 'Note', false), actorId, this.s.clock())
      this.s.audit(actorId, 'silsilah.attest', id)
    })
    return { id }
  }
}
