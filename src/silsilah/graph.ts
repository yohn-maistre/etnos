/** The claims graph and the pages built from it. Pure: it reads seeds and the contributed rows it is handed, and
 * never decides who may see what (src/silsilah/silsilah.ts does that before anything reaches here). */
import { BASES, RELATIONS, type Basis, type ClaimState, type Disambiguation, type Kinship, type Point, type Seed, type SeedClaim, type Source, type Thing, type ThingKind } from './model.ts'

export type SourceRef = { id: string; title: string; author: string; year: string; kind: string; url?: string; at: string; rights?: string }
export type Claim = SeedClaim & { sources: SourceRef[]; holder: string; state: ClaimState; contributed: boolean }
export type ThingRef = { slug: string; name: string; kind: ThingKind; wiki?: string }
export type Version = { text: string; sources: SourceRef[]; bases: Basis[]; holders: string[]; state: ClaimState; claims: string[]; qualifier?: string; note?: string; attested: string[] }
export type Fact = { field: string; versions: Version[] }
export type Link = { relation: string; direction: 'out' | 'in'; other: ThingRef; sources: SourceRef[]; bases: Basis[]; holders: string[]; qualifier?: string; note?: string; claims: string[]; attested: string[]; term?: string }
export type Placement = { group: ThingRef; sources: SourceRef[]; bases: Basis[]; claims: string[]; attested: string[] }
export type Mark = { name: string; url: string }
export type StoryView = { id: string; about: string[]; title: string; access: 'publik' | 'terbatas'; text?: string; sources: SourceRef[]; mark?: Mark; contributed: boolean }
export type Attestation = { id: string; group: { id: string; title: string }; subject: string; claims: string[]; note: string; created: number }
export type Contributed = { claims: Claim[]; withdrawn: { subject: string; object?: string }[]; stories: StoryView[]; attestations: Attestation[] }

export type Page = {
  slug: string
  kind: ThingKind
  name: string
  spellings: { form: string; sources: SourceRef[] }[]
  joined: boolean
  wiki?: string
  suku?: ThingRef
  placeKind?: string
  where?: string
  point?: Omit<Point, 'source'> & { source: SourceRef }
  facts: Fact[]
  placements: Placement[]
  /** More than one group is named for this marga. The versions stand side by side; none is chosen. */
  disputed: boolean
  relations: Link[]
  /** On a group page, `also` names the other groups that other sources place the member in. */
  members: { thing: ThingRef; sources: SourceRef[]; claims: string[]; also: ThingRef[] }[]
  groups: { slug: string; name: string; sources: SourceRef[]; origin: Version[]; members: number; list: (ThingRef & { also: ThingRef[] })[] }[]
  stories: StoryView[]
  attestations: Attestation[]
  lookalikes: { slug: string; name: string }[]
  withdrawn: number
  sources: SourceRef[]
  kinship?: Kinship
}
export type Step = { from: ThingRef; to: ThingRef; relation: string; direction: 'out' | 'in'; sources: SourceRef[]; bases: Basis[]; claims: string[]; qualifier?: string }
export type Route = { steps: Step[] }

const uniq = <T>(xs: T[]) => [...new Set(xs)]
const bySource = (a: SourceRef, b: SourceRef) => a.id.localeCompare(b.id)

export class Graph {
  readonly things = new Map<string, Thing>()
  readonly sources = new Map<string, Source>()
  readonly claims: Claim[] = []
  readonly seeds: Seed[]
  readonly stories: StoryView[]
  private attestations: Attestation[]
  private withdrawn: { subject: string; object?: string }[]
  private disambiguations: Disambiguation[] = []
  private out = new Map<string, Claim[]>()
  private into = new Map<string, Claim[]>()

  constructor(seeds: Seed[], extra: Contributed = { claims: [], withdrawn: [], stories: [], attestations: [] }) {
    this.seeds = seeds
    for (const s of seeds) {
      for (const t of s.things) this.things.set(t.slug, t)
      for (const x of s.sources) this.sources.set(x.id, x)
      this.disambiguations.push(...s.disambiguation)
    }
    for (const s of seeds) for (const c of s.claims) this.add({ ...c, sources: c.cite.map((x) => this.ref(x.source, x.at)), holder: this.sources.get(c.cite[0]!.source)?.author ?? '', state: 'belum-diperiksa', contributed: false })
    for (const c of extra.claims) if (this.things.has(c.subject) && (!c.object || this.things.has(c.object))) this.add(c)
    this.stories = [
      ...seeds.flatMap((s) => s.stories.map((st): StoryView => ({ id: st.id, about: st.about, title: st.title, access: 'publik', text: st.summary, sources: st.cite.map((x) => this.ref(x.source, x.at)), contributed: false }))),
      ...extra.stories,
    ]
    this.attestations = extra.attestations
    this.withdrawn = extra.withdrawn
  }

  private add(c: Claim) {
    this.claims.push(c)
    this.out.set(c.subject, [...(this.out.get(c.subject) ?? []), c])
    if (c.object) this.into.set(c.object, [...(this.into.get(c.object) ?? []), c])
  }
  ref(id: string, at: string): SourceRef {
    const s = this.sources.get(id)
    if (!s) return { id, title: id, author: '', year: '', kind: '', at }
    return { id, title: s.title, author: s.author, year: s.year, kind: s.kind, ...(s.url ? { url: s.url } : {}), at, rights: s.rights }
  }
  thingRef(slug: string): ThingRef {
    const t = this.things.get(slug)!
    return { slug: t.slug, name: t.name, kind: t.kind, ...(t.wiki ? { wiki: t.wiki } : {}) }
  }
  private attestedBy(claimIds: string[]) {
    return uniq(this.attestations.filter((a) => a.claims.some((id) => claimIds.includes(id))).map((a) => a.group.title)).sort()
  }
  /** Claims grouped into versions: the same statement from several sources is one version with several sources. */
  private versions(claims: Claim[], text: (c: Claim) => string): Version[] {
    const out = new Map<string, Claim[]>()
    for (const c of claims) { const k = text(c) + '\u0000' + (c.qualifier ?? ''); out.set(k, [...(out.get(k) ?? []), c]) }
    return [...out.values()].map((cs) => ({
      text: text(cs[0]!), sources: cs.flatMap((c) => c.sources).sort(bySource), bases: uniq(cs.map((c) => c.basis)), holders: uniq(cs.map((c) => c.holder)).filter(Boolean),
      state: cs[0]!.state, claims: cs.map((c) => c.id), ...(cs[0]!.qualifier ? { qualifier: cs[0]!.qualifier } : {}), ...(cs.find((c) => c.note)?.note ? { note: cs.find((c) => c.note)!.note } : {}),
      attested: this.attestedBy(cs.map((c) => c.id)),
    }))
  }
  private links(slug: string): Link[] {
    const groups = new Map<string, { relation: string; direction: 'out' | 'in'; other: string; cs: Claim[] }>()
    const push = (c: Claim, direction: 'out' | 'in', other: string) => {
      const r = RELATIONS[c.relation]
      if (!r || r.value || r.restricted) return
      const dir = r.symmetric ? 'out' : direction
      const k = [c.relation, dir, other, c.qualifier ?? ''].join('\u0000')
      const g = groups.get(k) ?? { relation: c.relation, direction: dir, other, cs: [] }
      g.cs.push(c)
      groups.set(k, g)
    }
    for (const c of this.out.get(slug) ?? []) if (c.object) push(c, 'out', c.object)
    for (const c of this.into.get(slug) ?? []) push(c, 'in', c.subject)
    return [...groups.values()].map((g) => ({
      relation: g.relation, direction: g.direction, other: this.thingRef(g.other), sources: g.cs.flatMap((c) => c.sources).sort(bySource), bases: uniq(g.cs.map((c) => c.basis)),
      holders: uniq(g.cs.map((c) => c.holder)).filter(Boolean), ...(g.cs[0]!.qualifier ? { qualifier: g.cs[0]!.qualifier } : {}), ...(g.cs.find((c) => c.note) ? { note: g.cs.find((c) => c.note)!.note } : {}),
      claims: g.cs.map((c) => c.id), attested: this.attestedBy(g.cs.map((c) => c.id)), ...(RELATIONS[g.relation]!.term ? { term: RELATIONS[g.relation]!.term } : {}),
    }))
  }

  /** The groups that any source places a thing in. */
  private groupsOf(slug: string) { return uniq((this.out.get(slug) ?? []).filter((c) => c.relation === 'anggota-kelompok' && c.object).map((c) => c.object!)) }

  page(slug: string): Page | null {
    const t = this.things.get(slug)
    if (!t) return null
    const own = this.out.get(slug) ?? []
    const valueFields = uniq(own.filter((c) => RELATIONS[c.relation]?.value).map((c) => c.relation))
    const facts = valueFields.map((field) => ({ field, versions: this.versions(own.filter((c) => c.relation === field && c.value), (c) => c.value!) }))
    const links = this.links(slug)
    const placements = links.filter((l) => l.relation === 'anggota-kelompok' && l.direction === 'out').map((l) => ({ group: l.other, sources: l.sources, bases: l.bases, claims: l.claims, attested: l.attested }))
    const members = links.filter((l) => (l.relation === 'anggota-kelompok' || l.relation === 'bagian-suku') && l.direction === 'in').map((l) => ({ thing: l.other, sources: l.sources, claims: l.claims, also: t.kind === 'kelompok' ? this.groupsOf(l.other.slug).filter((x) => x !== slug).map((x) => this.thingRef(x)) : [] }))
    const relations = links.filter((l) => !(l.relation === 'anggota-kelompok' && l.direction === 'out') && !((l.relation === 'anggota-kelompok' || l.relation === 'bagian-suku') && l.direction === 'in'))
    const groups = t.kind === 'suku' ? members.filter((m) => m.thing.kind === 'kelompok').map((m) => {
      const g = this.out.get(m.thing.slug) ?? []
      const list = uniq((this.into.get(m.thing.slug) ?? []).filter((c) => c.relation === 'anggota-kelompok').map((c) => c.subject))
        .map((x) => ({ ...this.thingRef(x), also: this.groupsOf(x).filter((y) => y !== m.thing.slug).map((y) => this.thingRef(y)) }))
        .sort((a, b) => a.name.localeCompare(b.name, 'id'))
      return { slug: m.thing.slug, name: m.thing.name, sources: m.sources, origin: this.versions(g.filter((c) => c.relation === 'asal-kelompok' && c.value), (c) => c.value!), members: list.length, list }
    }) : []
    const stories = this.stories.filter((s) => s.about.includes(slug))
    const attestations = this.attestations.filter((a) => a.subject === slug)
    const spellings = (t.spellings ?? [{ form: t.name, sources: [] }]).map((s) => ({ form: s.form, sources: s.sources.map((id) => this.ref(id, '')) }))
    const cited = new Map<string, SourceRef>()
    for (const r of [...facts.flatMap((f) => f.versions.flatMap((v) => v.sources)), ...links.flatMap((l) => l.sources), ...stories.flatMap((s) => s.sources), ...spellings.flatMap((s) => s.sources)]) if (!cited.has(r.id)) cited.set(r.id, { ...r, at: '' })
    const suku = t.suku && this.things.has(t.suku) ? this.thingRef(t.suku) : undefined
    return {
      slug: t.slug, kind: t.kind, name: t.name, spellings, joined: !!t.joined, ...(t.wiki ? { wiki: t.wiki } : {}), ...(suku ? { suku } : {}),
      ...(t.placeKind ? { placeKind: t.placeKind } : {}), ...(t.where ? { where: t.where } : {}),
      ...(t.point ? { point: { lat: t.point.lat, lon: t.point.lon, at: t.point.at, ...(t.point.note ? { note: t.point.note } : {}), source: this.ref(t.point.source, t.point.at) } } : {}),
      facts, placements, disputed: uniq(placements.map((p) => p.group.slug)).length > 1, relations, members, groups, stories, attestations,
      lookalikes: this.disambiguations.filter((d) => d.things.includes(slug)).map((d) => ({ slug: d.slug, name: d.name })),
      withdrawn: this.withdrawn.filter((w) => w.subject === slug || w.object === slug).length,
      sources: [...cited.values()].sort(bySource),
      ...(t.kind === 'suku' ? { kinship: this.seeds.find((s) => s.suku === slug)?.kinship } : {}),
    }
  }

  disambiguation(slug: string) {
    const d = this.disambiguations.find((x) => x.slug === slug)
    if (!d) return null
    return { slug: d.slug, name: d.name, note: d.note, things: d.things.filter((s) => this.things.has(s)).map((s) => ({ ...this.thingRef(s), placeKind: this.things.get(s)!.placeKind, spellings: (this.things.get(s)!.spellings ?? []).map((x) => ({ form: x.form, sources: x.sources.map((id) => this.ref(id, '')) })) })) }
  }

  /** Every claim scoped to one suku: claims naming the suku itself or any member thing whose suku is `slug`. */
  sukuClaims(slug: string): Claim[] {
    const inSuku = (t: string | undefined) => !!t && (t === slug || this.things.get(t)?.suku === slug)
    return this.claims.filter((c) => inSuku(c.subject) || inSuku(c.object))
  }

  /** Every thing of a kind, by name, with how many claims belong to it.
   * For a suku, counts all claims scoped to that suku and its member things (F7). */
  list(kind?: ThingKind) {
    return [...this.things.values()]
      .filter((t) => !kind || t.kind === kind)
      .map((t) => ({
        ...this.thingRef(t.slug),
        suku: t.suku,
        claims: t.kind === 'suku' ? this.sukuClaims(t.slug).length : (this.out.get(t.slug)?.length ?? 0) + (this.into.get(t.slug)?.length ?? 0),
        groups: uniq((this.out.get(t.slug) ?? []).filter((c) => c.relation === 'anggota-kelompok').map((c) => c.object!)),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'))
  }

  /** "How are these two connected": simple paths over typed claims, at most `depth` steps and `limit` routes,
   * shortest first. Each step names its relation, basis and sources. There is no score. */
  paths(from: string, to: string, o: { basis?: Basis; depth?: number; limit?: number } = {}): Route[] {
    if (from === to || !this.things.has(from) || !this.things.has(to)) return []
    const depth = Math.min(4, o.depth ?? 4), limit = Math.min(5, o.limit ?? 5)
    if (o.basis && !BASES.includes(o.basis)) return []
    const usable = (c: Claim) => !!c.object && !!RELATIONS[c.relation]?.path && (!o.basis || c.basis === o.basis)
    const edges = (slug: string) => {
      const m = new Map<string, Step>()
      const add = (c: Claim, direction: 'out' | 'in', other: string) => {
        const k = c.relation + '\u0000' + direction + '\u0000' + other + '\u0000' + (c.qualifier ?? '')
        const step = m.get(k) ?? { from: this.thingRef(slug), to: this.thingRef(other), relation: c.relation, direction: RELATIONS[c.relation]!.symmetric ? 'out' : direction, sources: [], bases: [], claims: [], ...(c.qualifier ? { qualifier: c.qualifier } : {}) }
        step.sources = [...step.sources, ...c.sources].sort(bySource)
        step.bases = uniq([...step.bases, c.basis])
        step.claims = [...step.claims, c.id]
        m.set(k, step)
      }
      for (const c of this.out.get(slug) ?? []) if (usable(c)) add(c, 'out', c.object!)
      for (const c of this.into.get(slug) ?? []) if (usable(c)) add(c, 'in', c.subject)
      return [...m.values()]
    }
    // Breadth first, so shorter routes come out first; a route never passes a thing twice or through a suku.
    const routes: Route[] = []
    let frontier: { at: string; steps: Step[]; seen: Set<string> }[] = [{ at: from, steps: [], seen: new Set([from]) }]
    for (let d = 1; d <= depth && routes.length < limit; d++) {
      const next: typeof frontier = []
      for (const f of frontier) {
        for (const e of edges(f.at).sort((a, b) => a.to.name.localeCompare(b.to.name, 'id') || a.relation.localeCompare(b.relation))) {
          if (f.seen.has(e.to.slug) || e.to.kind === 'suku') continue
          const steps = [...f.steps, e]
          if (e.to.slug === to) { if (!routes.some((r) => sameRoute(r.steps, steps))) routes.push({ steps }) }
          else if (d < depth && next.length < 20000) next.push({ at: e.to.slug, steps, seen: new Set([...f.seen, e.to.slug]) })
        }
        if (routes.length >= limit) break
      }
      frontier = next
    }
    return routes.slice(0, limit)
  }
}

const sameRoute = (a: Step[], b: Step[]) => a.length === b.length && a.every((s, i) => s.to.slug === b[i]!.to.slug && s.relation === b[i]!.relation)
