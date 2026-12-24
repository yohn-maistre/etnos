/**
 * OntologyService: bridges ETNOS storage (`km_entities`, `contexts`, `wiki`,
 * `silsilah`, `kamus`, `km_external_ids`, `km_metrics`, `ont_concepts`,
 * `ont_item_concepts`) through `@abstraksi/ontology`'s reader-first eligibility
 * checks, Civic SWM topology, standards exporters, and signed `.etnos` bundles.
 */
import { randomBytes, randomUUID } from 'node:crypto'
import { EtnosCore, Fault, type Community } from '../core/core.ts'
import { capabilities } from '../core/capabilities.ts'
import { Groups } from '../community/groups.ts'
import { Wiki } from './wiki.ts'
import { KnowledgeModel } from './knowledge-model.ts'
import { paidSafe as isLicencePaidSafe } from './licence.ts'
import { Silsilah } from '../silsilah/silsilah.ts'
import { Kamus } from '../kamus/kamus.ts'
import { CardRegistry } from '../posts/card-registry.ts'
import {
  PROFILE_IDS,
  buildTopologyManifest,
  checkAnswerable,
  exportOssieYaml,
  exportSkosTurtle,
  exportSubjectJsonLd,
  listProfiles,
  packEtnosBundle,
  verifyEtnosBundle,
  type Assertion,
  type ConceptTag,
  type EtnosBundle,
  type ExternalIdRef,
  type Metric,
  type OntologySnapshot,
  type ReaderContext,
  type Relation,
  type Subject,
  type TopologyManifest,
  type Visibility,
  type Witness,
} from '../../packages/ontology/src/index.ts'

export const UCE_PROBE_THRESHOLD = 20

const BUNDLE_SECRET_META_KEY = 'ontology.bundle.hmac.secret'
const BUNDLE_KEY_ID = 'etnos-bundle-hmac-1'

type ExternalIdRow = {
  subject_slug: string
  scheme: string
  external_id: string
  url: string | null
  verified: number
  created: number
}

type MetricRow = {
  id: string
  subject_slug: string
  metric_key: string
  value_num: number | null
  value_text: string | null
  unit: string
  period: string
  witness_id: string | null
  authority_did: string | null
  visibility: string
  licence: string | null
  community_id: string | null
  created: number
}

type ConceptRow = {
  concept_id: string
  bank: 'universal' | 'local'
  label: string
  description: string
  authority_did: string | null
  verified_count: number
  probe_ready: number
  created: number
  updated: number
}

type ItemConceptRow = {
  entity_kind: string
  entity_id: string
  concept_id: string
  score: number
  bank: 'universal' | 'local'
  visibility: string
  community_id: string | null
  label: string
  authority_did: string | null
  probe_ready: number
}

type WikiAcceptedRow = {
  id: string
  community_id: string
  title: string
  revision_id: string
  text: string
  citations: string
  language: string
  perspective: string
  created: number
}

type KamusEntryRow = {
  id: string
  community_id: string
  lemma: string
  norm: string
  gloss: string
  pos: string
  context: string
  source: string
  licence: string
  state: string
  sensitive: number
  updated: number
}

export type ResolvedSubjectView = {
  subject: Subject
  assertions: Assertion[]
  witnesses: Witness[]
  relations: Relation[]
  metrics: Metric[]
  externalIds: ExternalIdRef[]
  concepts: ConceptTag[]
  voices: Record<string, number>
  bridges: string[]
}

export type OntologyServiceDeps = {
  store: EtnosCore
  groups: Groups
  wiki: Wiki
  model: KnowledgeModel
  silsilah: Silsilah
  kamus?: Kamus
  cards: CardRegistry
  bundleSecret?: string
  profiles?: readonly string[]
}

function slugifyTitle(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function plainTextSnippet(value: string, max = 360): string {
  return value
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#*_`~>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

function normalizeVisibility(raw: string | null | undefined, communityVisibility: string | null): Visibility {
  if (communityVisibility && communityVisibility !== 'public') return 'community'
  if (raw === 'private') return 'private'
  if (raw === 'community') return 'community'
  return 'public'
}

export class OntologyService {
  private store: EtnosCore
  private groups: Groups
  private wiki: Wiki
  private model: KnowledgeModel
  private silsilah: Silsilah
  private cards: CardRegistry
  private explicitSecret?: string
  private activeProfiles: string[]

  constructor(deps: OntologyServiceDeps) {
    this.store = deps.store
    this.groups = deps.groups
    this.wiki = deps.wiki
    this.model = deps.model
    this.silsilah = deps.silsilah
    this.cards = deps.cards
    this.explicitSecret = deps.bundleSecret
    this.activeProfiles = [...(deps.profiles ?? PROFILE_IDS)]
  }

  /** Builds a ReaderContext checked against live memberships. Agents are strictly public-only. */
  readerContext(
    actorId?: string,
    opts: { publicOnly?: boolean; paidOutput?: boolean } = {},
  ): ReaderContext {
    if (opts.publicOnly || !actorId) {
      return {
        actorId: null,
        actorKind: 'anonymous',
        memberCommunityIds: [],
        paidOutput: opts.paidOutput === true,
        publicOnly: opts.publicOnly === true,
      }
    }
    const actor = this.store.actor(actorId)
    if (actor.kind === 'agent') {
      return {
        actorId: actor.id,
        actorKind: 'agent',
        memberCommunityIds: [],
        paidOutput: opts.paidOutput === true,
        publicOnly: true,
      }
    }
    const memberCommunityIds = this.store
      .all<{ community_id: string }>(
        'SELECT community_id FROM memberships WHERE actor_id=? AND active=1',
        actor.id,
      )
      .map((r) => r.community_id)
    return {
      actorId: actor.id,
      actorKind: 'human',
      memberCommunityIds,
      paidOutput: opts.paidOutput === true,
      publicOnly: false,
    }
  }

  private communityVisibility(communityId: string | null): string | null {
    if (!communityId) return null
    return (
      this.store.get<Pick<Community, 'visibility'>>(
        'SELECT visibility FROM communities WHERE id=?',
        communityId,
      )?.visibility ?? 'hidden-private'
    )
  }

  private witnessActive(witnessId: string | null, reader: ReaderContext): boolean {
    if (!witnessId) return true
    const w = this.store.get<{
      id: string
      state: string
      licence: string | null
      community_id: string | null
    }>('SELECT id,state,licence,community_id FROM km_witnesses WHERE id=? OR key=?', witnessId, witnessId)
    if (!w) return false
    const vis = normalizeVisibility('public', this.communityVisibility(w.community_id))
    return checkAnswerable(reader, {
      visibility: vis,
      communityId: w.community_id,
      active: w.state === 'active',
      withdrawn: w.state !== 'active',
      licence: w.licence,
    }).allowed
  }

  private getBundleSecret(): string {
    if (this.explicitSecret) return this.explicitSecret
    const existing = this.store.get<{ value: string }>(
      'SELECT value FROM changes_meta WHERE key=?',
      BUNDLE_SECRET_META_KEY,
    )
    if (existing?.value) return existing.value
    const created = randomBytes(32).toString('hex')
    this.store.run(
      'INSERT INTO changes_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING',
      BUNDLE_SECRET_META_KEY,
      created,
    )
    return (
      this.store.get<{ value: string }>(
        'SELECT value FROM changes_meta WHERE key=?',
        BUNDLE_SECRET_META_KEY,
      )?.value ?? created
    )
  }

  private externalIdsFor(slugs: readonly string[]): ExternalIdRef[] {
    if (!slugs.length) return []
    const uniqSlugs = [...new Set(slugs)]
    const placeholders = uniqSlugs.map(() => '?').join(',')
    const rows = this.store.all<ExternalIdRow>(
      `SELECT subject_slug,scheme,external_id,url,verified,created FROM km_external_ids WHERE subject_slug IN (${placeholders}) ORDER BY scheme,external_id`,
      ...uniqSlugs,
    )
    const dedup = new Map<string, ExternalIdRef>()
    for (const r of rows) {
      const k = `${r.scheme}\u0000${r.external_id}`
      if (!dedup.has(k)) {
        dedup.set(k, {
          scheme: r.scheme,
          externalId: r.external_id,
          url: r.url,
          verified: r.verified === 1,
        })
      }
    }
    return [...dedup.values()]
  }

  private metricsFor(slugs: readonly string[], reader: ReaderContext): Metric[] {
    if (!slugs.length) return []
    const uniqSlugs = [...new Set(slugs)]
    const placeholders = uniqSlugs.map(() => '?').join(',')
    const rows = this.store.all<MetricRow>(
      `SELECT * FROM km_metrics WHERE subject_slug IN (${placeholders}) ORDER BY created DESC, id`,
      ...uniqSlugs,
    )
    const out: Metric[] = []
    for (const r of rows) {
      const vis = normalizeVisibility(r.visibility, this.communityVisibility(r.community_id))
      if (!this.witnessActive(r.witness_id, reader)) continue
      const metric: Metric = {
        id: r.id,
        subjectSlug: r.subject_slug,
        metricKey: r.metric_key,
        valueNum: r.value_num,
        valueText: r.value_text,
        unit: r.unit,
        period: r.period,
        witnessId: r.witness_id,
        authorityDid: r.authority_did,
        visibility: vis,
        licence: r.licence,
        communityId: r.community_id,
        createdAt: r.created,
      }
      if (!checkAnswerable(reader, metric).allowed) continue
      if (reader.paidOutput && !isLicencePaidSafe(metric.licence)) continue
      out.push(metric)
    }
    return out
  }

  private conceptsFor(entityIds: readonly string[], reader: ReaderContext): ConceptTag[] {
    if (!entityIds.length) return []
    const uniqIds = [...new Set(entityIds)]
    const placeholders = uniqIds.map(() => '?').join(',')
    const rows = this.store.all<ItemConceptRow>(
      `SELECT ic.entity_kind,ic.entity_id,ic.concept_id,ic.score,ic.bank,ic.visibility,ic.community_id,c.label,c.authority_did,c.probe_ready
       FROM ont_item_concepts ic
       JOIN ont_concepts c ON c.concept_id=ic.concept_id
       WHERE ic.entity_id IN (${placeholders})
       ORDER BY ic.score DESC, ic.concept_id`,
      ...uniqIds,
    )
    const dedup = new Map<string, ConceptTag>()
    for (const r of rows) {
      const vis = normalizeVisibility(r.visibility, this.communityVisibility(r.community_id))
      const decision = checkAnswerable(reader, {
        visibility: vis,
        communityId: r.community_id,
        licence: 'CC0-1.0',
      })
      if (!decision.allowed) continue
      if (!dedup.has(r.concept_id)) {
        dedup.set(r.concept_id, {
          conceptId: r.concept_id,
          bank: r.bank,
          label: r.label,
          score: r.score,
          probeReady: r.probe_ready === 1,
          authorityDid: r.authority_did,
        })
      }
    }
    return [...dedup.values()]
  }

  /** Deterministic public Civic SWM `topology.json`. Never leaks private communities or metadata. */
  topology(): TopologyManifest {
    const allContexts = this.groups.contexts()
    const ctxIdToSlug = new Map(allContexts.map((c) => [c.id, c.slug]))

    const places = allContexts
      .filter((c) => c.kind === 'region' || c.kind === 'place')
      .map((c) => ({
        slug: c.slug,
        title: c.title,
        facet: c.facet ?? c.kind,
        parents: c.parents.map((pid) => ctxIdToSlug.get(pid) ?? pid).sort(),
        route: '/wiki/' + encodeURIComponent(c.slug),
      }))

    const languages = allContexts
      .filter((c) => c.kind === 'language')
      .map((c) => {
        const glotto = c.aliases.find((a) => a.startsWith('glottocode:'))?.slice(11) ?? null
        return {
          slug: c.slug,
          title: c.title,
          glottocode: glotto,
          route: '/wiki/' + encodeURIComponent(c.slug),
        }
      })

    const publicCommunities = this.store.all<{ id: string; title: string; description: string }>(
      "SELECT id,title,description FROM communities WHERE visibility='public' ORDER BY id",
    )
    const communityContextMap = new Map<string, string[]>()
    for (const row of this.store.all<{ community_id: string; slug: string }>(
      `SELECT cc.community_id,x.slug
       FROM community_contexts cc
       JOIN communities c ON c.id=cc.community_id
       JOIN contexts x ON x.id=cc.context_id
       WHERE c.visibility='public' AND x.active=1
       ORDER BY cc.community_id,x.slug`,
    )) {
      const list = communityContextMap.get(row.community_id) ?? []
      list.push(row.slug)
      communityContextMap.set(row.community_id, list)
    }

    const communities = publicCommunities.map((c) => ({
      id: c.id,
      title: c.title,
      description: c.description,
      route: '/communities/' + encodeURIComponent(c.id),
      contexts: [...new Set(communityContextMap.get(c.id) ?? [])].sort(),
    }))

    const publishedSitus = new Map<string, string>()
    for (const row of this.store.all<{ group_id: string; name: string }>(
      `SELECT s.group_id,s.name
       FROM situs s
       JOIN groups g ON g.id=s.group_id
       WHERE g.visibility='public' AND s.active=1 AND s.published IS NOT NULL`,
    )) {
      publishedSitus.set(row.group_id, '/situs/' + encodeURIComponent(row.name))
    }

    const institutions = this.store
      .all<{ id: string; title: string; kind: string }>(
        "SELECT id,title,kind FROM groups WHERE visibility='public' ORDER BY id",
      )
      .map((g) => ({
        id: g.id,
        title: g.title,
        kind: g.kind,
        route: '/groups/' + encodeURIComponent(g.id),
        situsRoute: publishedSitus.get(g.id) ?? null,
      }))

    return buildTopologyManifest({
      origin: this.store.base,
      generatedAt: this.store.clock(),
      profiles: this.activeProfiles,
      places,
      languages,
      communities,
      institutions,
      capabilities: {
        ...capabilities,
        ontology: {
          package: '@abstraksi/ontology',
          licence: 'Apache-2.0',
          profiles: [...this.activeProfiles],
          formats: ['topology.json', 'ossie.yaml', 'skos.ttl', 'json-ld', 'etnos-bundle'],
          paidSafeFilter: true,
        },
      },
      cards: this.cards.publicSummary(),
    })
  }

  /** Resolves a unified Subject across km_entities, contexts, wiki, silsilah, and kamus. */
  resolveSubject(
    actorId: string | undefined,
    rawSlug: string,
    opts: { publicOnly?: boolean; paidSafe?: boolean } = {},
  ): ResolvedSubjectView {
    const slug = rawSlug.trim()
    if (!slug || slug.length > 200) throw new Fault(400, 'Invalid subject slug')

    const reader = this.readerContext(actorId, {
      publicOnly: opts.publicOnly,
      paidOutput: opts.paidSafe,
    })
    const effectiveActor = reader.publicOnly ? undefined : reader.actorId ?? undefined
    const paidOnly = opts.paidSafe === true

    const bridges: string[] = []
    const witnessesById = new Map<string, Witness>()
    const assertions: Assertion[] = []
    const relations: Relation[] = []
    const voices: Record<string, number> = {}
    const aliasSet = new Set<string>()
    const candidateSlugs = new Set<string>([slug])

    let subject: Subject | null = null

    // 1. Bridge km_entities (KnowledgeModel)
    try {
      const entity = this.model.entity(effectiveActor, slug)
      const vis = normalizeVisibility('public', this.communityVisibility(entity.communityId))
      const candidate: Subject = {
        slug: entity.slug,
        kind: entity.class,
        title: entity.title,
        description: entity.description,
        aliases: entity.aliases,
        visibility: vis,
        communityId: entity.communityId,
        sourceKind: 'knowledge-model',
      }
      if (checkAnswerable(reader, { ...candidate, licence: 'CC-BY-4.0' }).allowed) {
        subject = candidate
        candidateSlugs.add(entity.slug)
        for (const a of entity.aliases) aliasSet.add(a)
        bridges.push('knowledge-model')

        const rawWitnesses = new Map<string, Witness>()
        for (const ex of [...entity.mentions, ...entity.statements.flatMap((st) => st.support)]) {
          const wVis = normalizeVisibility('public', this.communityVisibility(ex.witness.communityId))
          const w: Witness = {
            id: ex.witness.id,
            kind: ex.witness.kind,
            title: ex.witness.title,
            url: ex.witness.url,
            publisher: ex.witness.publisher,
            voice: ex.witness.voice,
            licence: ex.witness.licence,
            visibility: wVis,
            communityId: ex.witness.communityId,
            active: true,
            excerpt: ex.text,
          }
          if (!checkAnswerable(reader, w).allowed) continue
          if (paidOnly && !isLicencePaidSafe(w.licence)) continue
          rawWitnesses.set(w.id, w)
          witnessesById.set(w.id, w)
        }

        for (const st of entity.statements) {
          const eligibleWitnessIds = [...new Set(st.support.map((x) => x.witness.id))].filter((id) =>
            rawWitnesses.has(id),
          )
          if (!eligibleWitnessIds.length) continue
          const primaryLicence = rawWitnesses.get(eligibleWitnessIds[0]!)?.licence ?? null
          const assertion: Assertion = {
            id: st.id,
            subjectSlug: st.subject.slug,
            predicate: st.predicate,
            objectSlug: st.object?.slug ?? null,
            value: st.value,
            status: 'accepted',
            visibility: vis,
            communityId: entity.communityId,
            witnessIds: eligibleWitnessIds,
            voices: [...new Set(eligibleWitnessIds.map((id) => rawWitnesses.get(id)!.voice).filter((v): v is string => !!v))],
            licence: primaryLicence,
            qualifiers: st.qualifiers,
          }
          if (!checkAnswerable(reader, assertion, rawWitnesses).allowed) continue
          assertions.push(assertion)
          if (st.object) {
            relations.push({
              subjectSlug: st.subject.slug,
              predicate: st.predicate,
              objectSlug: st.object.slug,
              direction: st.subject.slug === entity.slug ? 'out' : 'in',
              visibility: vis,
              communityId: entity.communityId,
              witnessIds: eligibleWitnessIds,
              licence: primaryLicence,
            })
          }
        }

        for (const w of rawWitnesses.values()) {
          if (w.voice) voices[w.voice] = (voices[w.voice] ?? 0) + 1
        }
      }
    } catch {
      // Not present or not readable in km_entities
    }

    // 2. Bridge public contexts (places, regions, languages, topics)
    const ctx = this.store.get<{
      id: string
      slug: string
      title: string
      kind: string
      description: string
      aliases: string
    }>('SELECT id,slug,title,kind,description,aliases FROM contexts WHERE slug=? AND active=1', slug)
    if (ctx) {
      bridges.push('context')
      candidateSlugs.add(ctx.slug)
      const parsedAliases = JSON.parse(ctx.aliases) as string[]
      for (const a of parsedAliases) {
        if (!a.includes(':')) aliasSet.add(a)
      }
      if (!subject) {
        subject = {
          slug: ctx.slug,
          kind: ctx.kind,
          title: ctx.title,
          description: ctx.description,
          aliases: [...aliasSet],
          visibility: 'public',
          communityId: null,
          licence: 'CC-BY-4.0',
          sourceKind: 'context',
        }
      }
    }

    // 3. Bridge public accepted Wiki pages (never drafts or private communities)
    const wikiRows = this.store.all<WikiAcceptedRow>(
      `SELECT w.id,w.community_id,w.title,w.revision_id,r.text,r.citations,r.language,r.perspective,r.created
       FROM wiki_pages w
       JOIN communities c ON c.id=w.community_id
       JOIN wiki_revisions r ON r.id=w.revision_id AND r.page_id=w.id
       WHERE c.visibility='public' AND w.draft=0 AND w.revision_id IS NOT NULL`,
    )
    const matchedWiki = wikiRows.find(
      (w) =>
        w.id === slug ||
        w.title.toLowerCase() === slug.toLowerCase() ||
        slugifyTitle(w.title) === slug.toLowerCase(),
    )
    if (matchedWiki) {
      bridges.push('wiki')
      candidateSlugs.add(matchedWiki.id)
      candidateSlugs.add(slugifyTitle(matchedWiki.title))
      const citedUrls = JSON.parse(matchedWiki.citations) as string[]
      const wikiWitnessIds: string[] = []
      const wikiWitnessId = `wiki:${matchedWiki.revision_id}`
      const wikiWitness: Witness = {
        id: wikiWitnessId,
        kind: 'wiki-revision',
        title: matchedWiki.title,
        url: `${this.store.base}/wiki/${encodeURIComponent(matchedWiki.id)}`,
        publisher: 'ETNOS Ensiklopedia',
        voice: 'ensiklopedia',
        licence: 'CC-BY-SA-4.0',
        visibility: 'public',
        communityId: matchedWiki.community_id,
        active: true,
        excerpt: plainTextSnippet(matchedWiki.text),
      }
      if (checkAnswerable(reader, wikiWitness).allowed) {
        witnessesById.set(wikiWitness.id, wikiWitness)
        wikiWitnessIds.push(wikiWitness.id)
      }
      citedUrls.forEach((url, idx) => {
        const cid = `wiki-cite:${matchedWiki.revision_id}:${idx}`
        const cw: Witness = {
          id: cid,
          kind: 'citation',
          title: url,
          url,
          voice: 'sumber-publik',
          licence: 'CC-BY-4.0',
          visibility: 'public',
          communityId: matchedWiki.community_id,
          active: true,
        }
        if (checkAnswerable(reader, cw).allowed) {
          witnessesById.set(cw.id, cw)
          wikiWitnessIds.push(cw.id)
        }
      })
      if (!subject) {
        subject = {
          slug: slugifyTitle(matchedWiki.title) || matchedWiki.id,
          kind: 'page',
          title: matchedWiki.title,
          description: plainTextSnippet(matchedWiki.text, 240),
          aliases: [],
          visibility: 'public',
          communityId: matchedWiki.community_id,
          licence: 'CC-BY-SA-4.0',
          sourceKind: 'wiki',
          updatedAt: matchedWiki.created,
        }
      }
      if (wikiWitnessIds.length) {
        assertions.push({
          id: `wiki-rev:${matchedWiki.revision_id}`,
          subjectSlug: subject.slug,
          predicate: 'wiki_summary',
          objectSlug: null,
          value: plainTextSnippet(matchedWiki.text),
          status: 'accepted',
          visibility: 'public',
          communityId: matchedWiki.community_id,
          witnessIds: wikiWitnessIds,
          voices: ['ensiklopedia'],
          licence: 'CC-BY-SA-4.0',
          createdAt: matchedWiki.created,
        })
        voices.ensiklopedia = (voices.ensiklopedia ?? 0) + 1
      }
    }

    // 4. Bridge Silsilah (multi-version neutral lineage graph)
    const silsilahGraph = this.silsilah.graph(effectiveActor)
    let silsilahSlug: string | null = silsilahGraph.things.has(slug) ? slug : null
    if (!silsilahSlug) {
      for (const thing of silsilahGraph.things.values()) {
        if (thing.wiki === slug) {
          silsilahSlug = thing.slug
          break
        }
      }
    }
    if (silsilahSlug) {
      const page = silsilahGraph.page(silsilahSlug)
      if (page) {
        bridges.push('silsilah')
        candidateSlugs.add(page.slug)
        if (page.wiki) candidateSlugs.add(page.wiki)
        for (const sp of page.spellings) {
          if (sp.form !== page.name) aliasSet.add(sp.form)
        }
        if (!subject) {
          subject = {
            slug: page.slug,
            kind: page.kind,
            title: page.name,
            description: page.where ? `${page.name} (${page.where})` : page.name,
            aliases: [...aliasSet],
            visibility: 'public',
            communityId: null,
            licence: 'CC-BY-4.0',
            sourceKind: 'silsilah',
          }
        }
        const silsilahWitnesses = new Map<string, Witness>()
        for (const src of page.sources) {
          const wid = `silsilah:${src.id}`
          const w: Witness = {
            id: wid,
            kind: src.kind || 'source',
            title: src.title,
            url: src.url ?? null,
            publisher: src.author || undefined,
            voice: 'silsilah',
            licence: 'CC-BY-4.0',
            visibility: 'public',
            communityId: null,
            active: true,
          }
          if (checkAnswerable(reader, w).allowed) {
            silsilahWitnesses.set(src.id, w)
            witnessesById.set(w.id, w)
          }
        }
        for (const fact of page.facts) {
          for (const v of fact.versions) {
            const wids = [...new Set(v.sources.map((s) => silsilahWitnesses.get(s.id)?.id).filter((x): x is string => !!x))]
            if (!wids.length) continue
            assertions.push({
              id: `silsilah-fact:${v.claims[0] ?? `${page.slug}:${fact.field}`}`,
              subjectSlug: subject.slug,
              predicate: fact.field,
              objectSlug: null,
              value: v.text,
              status: v.state === 'diperiksa' ? 'accepted' : 'proposed',
              visibility: 'public',
              communityId: null,
              witnessIds: wids,
              voices: v.holders.length ? v.holders : ['silsilah'],
              licence: 'CC-BY-4.0',
            })
          }
        }
        for (const placement of page.placements) {
          const wids = [...new Set(placement.sources.map((s) => silsilahWitnesses.get(s.id)?.id).filter((x): x is string => !!x))]
          if (!wids.length) continue
          relations.push({
            subjectSlug: subject.slug,
            predicate: 'anggota-kelompok',
            objectSlug: placement.group.slug,
            direction: 'out',
            visibility: 'public',
            communityId: null,
            witnessIds: wids,
            licence: 'CC-BY-4.0',
          })
        }
        for (const rel of page.relations) {
          const wids = [...new Set(rel.sources.map((s) => silsilahWitnesses.get(s.id)?.id).filter((x): x is string => !!x))]
          if (!wids.length) continue
          relations.push({
            subjectSlug: subject.slug,
            predicate: rel.relation,
            objectSlug: rel.other.slug,
            direction: rel.direction,
            visibility: 'public',
            communityId: null,
            witnessIds: wids,
            licence: 'CC-BY-4.0',
          })
        }
        if (silsilahWitnesses.size > 0) {
          voices.silsilah = (voices.silsilah ?? 0) + silsilahWitnesses.size
        }
      }
    }

    // 5. Bridge Kamus entries (reader-first eligibility + paidSafe licence check)
    let kamusTargetCommunity: string | null = null
    let kamusNorm: string | null = null
    if (slug.startsWith('kamus:')) {
      const rest = slug.slice(6)
      const splitIdx = rest.indexOf(':')
      if (splitIdx > 0) {
        kamusTargetCommunity = rest.slice(0, splitIdx)
        kamusNorm = rest.slice(splitIdx + 1).toLowerCase()
      } else {
        kamusNorm = rest.toLowerCase()
      }
    } else if (!subject) {
      kamusNorm = slug.toLowerCase()
    }

    if (kamusNorm) {
      const rows = kamusTargetCommunity
        ? this.store.all<KamusEntryRow>(
            'SELECT id,community_id,lemma,norm,gloss,pos,context,source,licence,state,sensitive,updated FROM kamus_entries WHERE community_id=? AND norm=? ORDER BY updated DESC LIMIT 50',
            kamusTargetCommunity,
            kamusNorm,
          )
        : this.store.all<KamusEntryRow>(
            'SELECT id,community_id,lemma,norm,gloss,pos,context,source,licence,state,sensitive,updated FROM kamus_entries WHERE norm=? ORDER BY updated DESC LIMIT 50',
            kamusNorm,
          )

      const eligibleKamus: KamusEntryRow[] = []
      for (const row of rows) {
        if (row.state === 'rejected') continue
        const commVis = this.communityVisibility(row.community_id)
        const vis = row.sensitive === 1 ? 'community' : normalizeVisibility('public', commVis)
        const decision = checkAnswerable(reader, {
          visibility: vis,
          communityId: row.community_id,
          licence: row.licence || null,
        })
        if (!decision.allowed) continue
        if (paidOnly && !isLicencePaidSafe(row.licence)) continue
        eligibleKamus.push(row)
      }

      if (eligibleKamus.length) {
        bridges.push('kamus')
        const first = eligibleKamus[0]!
        const kamusSlug = slug.startsWith('kamus:') ? slug : `kamus:${first.norm}`
        candidateSlugs.add(kamusSlug)
        candidateSlugs.add(first.norm)
        if (!subject) {
          const commVis = this.communityVisibility(first.community_id)
          subject = {
            slug: kamusSlug,
            kind: 'lexeme',
            title: first.lemma,
            description: first.gloss,
            aliases: [...aliasSet],
            visibility: normalizeVisibility('public', commVis),
            communityId: first.community_id,
            licence: first.licence || null,
            sourceKind: 'kamus',
            updatedAt: first.updated,
          }
        }
        for (const row of eligibleKamus) {
          const commVis = this.communityVisibility(row.community_id)
          const vis = normalizeVisibility('public', commVis)
          const wid = `kamus-src:${row.id}`
          const w: Witness = {
            id: wid,
            kind: 'lexicon',
            title: row.source || 'Kamus komunitas',
            voice: row.source.startsWith('seed:') ? 'kamus-sumber' : 'penutur',
            licence: row.licence || null,
            visibility: vis,
            communityId: row.community_id,
            active: true,
          }
          witnessesById.set(w.id, w)
          assertions.push({
            id: `kamus:${row.id}`,
            subjectSlug: subject.slug,
            predicate: 'gloss',
            objectSlug: null,
            value: row.gloss,
            status: row.state === 'checked' ? 'accepted' : row.state === 'split' ? 'split' : 'proposed',
            visibility: vis,
            communityId: row.community_id,
            witnessIds: [wid],
            voices: [w.voice ?? 'penutur'],
            licence: row.licence || null,
            createdAt: row.updated,
          })
          const vKey = w.voice ?? 'penutur'
          voices[vKey] = (voices[vKey] ?? 0) + 1
        }
      }
    }

    if (!subject) {
      throw new Fault(404, 'Not found')
    }

    const slugList = [...candidateSlugs]
    const externalIds = this.externalIdsFor(slugList)
    const metrics = this.metricsFor(slugList, reader)
    const concepts = this.conceptsFor(slugList, reader)

    subject = {
      ...subject,
      aliases: [...new Set([...subject.aliases, ...aliasSet])].sort(),
      externalIds,
      concepts,
    }

    return {
      subject,
      assertions,
      witnesses: [...witnessesById.values()].sort((a, b) => a.id.localeCompare(b.id)),
      relations,
      metrics,
      externalIds,
      concepts,
      voices,
      bridges,
    }
  }

  /** Serializes a resolved Subject view into W3C JSON-LD + PROV-O. */
  subjectJsonLd(resolved: ResolvedSubjectView): Record<string, unknown> {
    return exportSubjectJsonLd(resolved.subject, {
      origin: this.store.base,
      assertions: resolved.assertions,
      witnesses: resolved.witnesses,
      metrics: resolved.metrics,
      relations: resolved.relations,
      voices: resolved.voices,
      concepts: resolved.concepts,
    })
  }

  /** Builds an eligibility-filtered OntologySnapshot for standards export or `.etnos` bundles. */
  snapshot(
    actorId: string | undefined,
    opts: { publicOnly?: boolean; paidSafe?: boolean; communityId?: string } = {},
  ): OntologySnapshot {
    const publicOnly = opts.publicOnly === true || !opts.communityId
    const paidOnly = opts.paidSafe === true
    const reader = this.readerContext(publicOnly ? undefined : actorId, {
      publicOnly,
      paidOutput: paidOnly,
    })

    if (opts.communityId) {
      if (!actorId) throw new Fault(401, 'Authentication required')
      this.store.requireSteward(actorId, opts.communityId)
    }

    const subjectsBySlug = new Map<string, Subject>()
    const witnessesById = new Map<string, Witness>()
    const assertionsById = new Map<string, Assertion>()
    const relations: Relation[] = []

    // 1. KnowledgeModel entities, witnesses, and assertions (live post checks already enforced)
    const g = this.model.graph(publicOnly ? undefined : actorId, {
      publicOnly,
      excerpts: true,
    })
    const entityRows = new Map(
      this.store
        .all<{
          slug: string
          description: string
          aliases: string
          community_id: string | null
          updated: number
        }>('SELECT slug,description,aliases,community_id,updated FROM km_entities')
        .map((r) => [r.slug, r]),
    )
    const witnessRows = new Map(
      this.store
        .all<{
          id: string
          key: string
          community_id: string | null
          state: string
        }>('SELECT id,key,community_id,state FROM km_witnesses')
        .map((r) => [r.key, r]),
    )

    for (const w of g.witnesses) {
      const dbRow = witnessRows.get(w.key)
      const commId = dbRow?.community_id ?? null
      if (opts.communityId && commId !== null && commId !== opts.communityId) continue
      const vis = normalizeVisibility('public', this.communityVisibility(commId))
      const witness: Witness = {
        id: dbRow?.id ?? w.key,
        kind: w.kind,
        title: w.title,
        url: w.url,
        publisher: w.publisher,
        voice: w.voice,
        licence: w.licence,
        visibility: vis,
        communityId: commId,
        active: dbRow ? dbRow.state === 'active' : true,
      }
      if (!checkAnswerable(reader, witness).allowed) continue
      if (paidOnly && !isLicencePaidSafe(witness.licence)) continue
      witnessesById.set(witness.id, witness)
    }

    const witnessKeyToId = new Map<string, string>()
    for (const [key, row] of witnessRows) {
      if (witnessesById.has(row.id)) witnessKeyToId.set(key, row.id)
    }

    for (const n of g.nodes) {
      const dbRow = entityRows.get(n.id)
      const commId = dbRow?.community_id ?? null
      if (opts.communityId && commId !== opts.communityId) continue
      const vis = normalizeVisibility('public', this.communityVisibility(commId))
      const subject: Subject = {
        slug: n.id,
        kind: n.class,
        title: n.title,
        description: dbRow?.description ?? '',
        aliases: dbRow ? (JSON.parse(dbRow.aliases) as string[]) : [],
        visibility: vis,
        communityId: commId,
        licence: 'CC-BY-4.0',
        externalIds: this.externalIdsFor([n.id]),
        concepts: this.conceptsFor([n.id], reader),
        sourceKind: 'knowledge-model',
        updatedAt: dbRow?.updated,
      }
      if (!checkAnswerable(reader, subject).allowed) continue
      subjectsBySlug.set(subject.slug, subject)
    }

    for (const st of g.statements) {
      if (!subjectsBySlug.has(st.source)) continue
      const wids = [
        ...new Set(
          st.support
            .map((s) => witnessKeyToId.get(s.witness) ?? (witnessesById.has(s.witness) ? s.witness : null))
            .filter((x): x is string => !!x),
        ),
      ]
      if (!wids.length) continue
      const primaryWitness = witnessesById.get(wids[0]!)!
      const sub = subjectsBySlug.get(st.source)!
      const assertion: Assertion = {
        id: st.id,
        subjectSlug: st.source,
        predicate: st.predicate,
        objectSlug: st.target,
        value: st.value,
        status: 'accepted',
        visibility: sub.visibility,
        communityId: sub.communityId,
        witnessIds: wids,
        voices: st.voices,
        licence: primaryWitness.licence ?? null,
      }
      if (!checkAnswerable(reader, assertion, witnessesById).allowed) continue
      if (paidOnly && !isLicencePaidSafe(assertion.licence)) continue
      assertionsById.set(assertion.id, assertion)
      if (st.target && subjectsBySlug.has(st.target)) {
        relations.push({
          subjectSlug: st.source,
          predicate: st.predicate,
          objectSlug: st.target,
          direction: 'out',
          visibility: sub.visibility,
          communityId: sub.communityId,
          witnessIds: wids,
          licence: primaryWitness.licence ?? null,
        })
      }
    }

    // 2. Public contexts (only for public snapshot, not narrowed community-only export)
    if (!opts.communityId) {
      for (const c of this.groups.contexts()) {
        if (subjectsBySlug.has(c.slug)) continue
        const subject: Subject = {
          slug: c.slug,
          kind: c.kind,
          title: c.title,
          description: c.description,
          aliases: c.aliases.filter((a) => !a.includes(':')),
          visibility: 'public',
          communityId: null,
          licence: 'CC-BY-4.0',
          externalIds: this.externalIdsFor([c.slug]),
          concepts: this.conceptsFor([c.slug], reader),
          sourceKind: 'context',
        }
        subjectsBySlug.set(subject.slug, subject)
      }
    }

    // 3. Public accepted Wiki pages (or community's public wiki pages)
    const wikiRows = opts.communityId
      ? this.store.all<WikiAcceptedRow>(
          `SELECT w.id,w.community_id,w.title,w.revision_id,r.text,r.citations,r.language,r.perspective,r.created
           FROM wiki_pages w
           JOIN communities c ON c.id=w.community_id
           JOIN wiki_revisions r ON r.id=w.revision_id AND r.page_id=w.id
           WHERE w.community_id=? AND c.visibility='public' AND w.draft=0 AND w.revision_id IS NOT NULL`,
          opts.communityId,
        )
      : this.store.all<WikiAcceptedRow>(
          `SELECT w.id,w.community_id,w.title,w.revision_id,r.text,r.citations,r.language,r.perspective,r.created
           FROM wiki_pages w
           JOIN communities c ON c.id=w.community_id
           JOIN wiki_revisions r ON r.id=w.revision_id AND r.page_id=w.id
           WHERE c.visibility='public' AND w.draft=0 AND w.revision_id IS NOT NULL`,
        )

    for (const w of wikiRows) {
      const wSlug = slugifyTitle(w.title) || w.id
      if (!subjectsBySlug.has(wSlug)) {
        subjectsBySlug.set(wSlug, {
          slug: wSlug,
          kind: 'page',
          title: w.title,
          description: plainTextSnippet(w.text, 240),
          aliases: [],
          visibility: 'public',
          communityId: w.community_id,
          licence: 'CC-BY-SA-4.0',
          externalIds: this.externalIdsFor([wSlug, w.id]),
          concepts: this.conceptsFor([wSlug, w.id], reader),
          sourceKind: 'wiki',
          updatedAt: w.created,
        })
      }
      const wid = `wiki:${w.revision_id}`
      witnessesById.set(wid, {
        id: wid,
        kind: 'wiki-revision',
        title: w.title,
        url: `${this.store.base}/wiki/${encodeURIComponent(w.id)}`,
        publisher: 'ETNOS Ensiklopedia',
        voice: 'ensiklopedia',
        licence: 'CC-BY-SA-4.0',
        visibility: 'public',
        communityId: w.community_id,
        active: true,
      })
      assertionsById.set(`wiki-rev:${w.revision_id}`, {
        id: `wiki-rev:${w.revision_id}`,
        subjectSlug: wSlug,
        predicate: 'wiki_summary',
        objectSlug: null,
        value: plainTextSnippet(w.text),
        status: 'accepted',
        visibility: 'public',
        communityId: w.community_id,
        witnessIds: [wid],
        voices: ['ensiklopedia'],
        licence: 'CC-BY-SA-4.0',
        createdAt: w.created,
      })
    }

    // 4. Kamus entries (filtered through reader-first eligibility & paidSafe)
    const kamusRows = opts.communityId
      ? this.store.all<KamusEntryRow>(
          `SELECT id,community_id,lemma,norm,gloss,pos,context,source,licence,state,sensitive,updated
           FROM kamus_entries WHERE community_id=? AND state<>'rejected' ORDER BY norm,id LIMIT 500`,
          opts.communityId,
        )
      : this.store.all<KamusEntryRow>(
          `SELECT k.id,k.community_id,k.lemma,k.norm,k.gloss,k.pos,k.context,k.source,k.licence,k.state,k.sensitive,k.updated
           FROM kamus_entries k
           JOIN communities c ON c.id=k.community_id
           WHERE c.visibility='public' AND k.state<>'rejected' AND k.sensitive=0
           ORDER BY k.norm,k.id LIMIT 500`,
        )

    for (const k of kamusRows) {
      const commVis = this.communityVisibility(k.community_id)
      const vis = k.sensitive === 1 ? 'community' : normalizeVisibility('public', commVis)
      const decision = checkAnswerable(reader, {
        visibility: vis,
        communityId: k.community_id,
        licence: k.licence || null,
      })
      if (!decision.allowed) continue
      if (paidOnly && !isLicencePaidSafe(k.licence)) continue
      const kSlug = `kamus:${k.community_id}:${k.norm}`
      if (!subjectsBySlug.has(kSlug)) {
        subjectsBySlug.set(kSlug, {
          slug: kSlug,
          kind: 'lexeme',
          title: k.lemma,
          description: k.gloss,
          aliases: [],
          visibility: vis,
          communityId: k.community_id,
          licence: k.licence || null,
          externalIds: this.externalIdsFor([kSlug, k.norm]),
          concepts: this.conceptsFor([kSlug, k.norm], reader),
          sourceKind: 'kamus',
          updatedAt: k.updated,
        })
      }
      const wid = `kamus-src:${k.id}`
      witnessesById.set(wid, {
        id: wid,
        kind: 'lexicon',
        title: k.source || 'Kamus komunitas',
        voice: k.source.startsWith('seed:') ? 'kamus-sumber' : 'penutur',
        licence: k.licence || null,
        visibility: vis,
        communityId: k.community_id,
        active: true,
      })
      assertionsById.set(`kamus:${k.id}`, {
        id: `kamus:${k.id}`,
        subjectSlug: kSlug,
        predicate: 'gloss',
        objectSlug: null,
        value: k.gloss,
        status: k.state === 'checked' ? 'accepted' : k.state === 'split' ? 'split' : 'proposed',
        visibility: vis,
        communityId: k.community_id,
        witnessIds: [wid],
        voices: [k.source.startsWith('seed:') ? 'kamus-sumber' : 'penutur'],
        licence: k.licence || null,
        createdAt: k.updated,
      })
    }

    // 5. Governed metrics (strictly filtered by visibility, community scope, active witness, and paidSafe)
    const metricRows = opts.communityId
      ? this.store.all<MetricRow>(
          'SELECT * FROM km_metrics WHERE community_id=? ORDER BY created DESC, id',
          opts.communityId,
        )
      : this.store.all<MetricRow>(
          "SELECT * FROM km_metrics WHERE visibility='public' ORDER BY created DESC, id",
        )

    const metrics: Metric[] = []
    for (const r of metricRows) {
      const vis = normalizeVisibility(r.visibility, this.communityVisibility(r.community_id))
      if (!this.witnessActive(r.witness_id, reader)) continue
      const metric: Metric = {
        id: r.id,
        subjectSlug: r.subject_slug,
        metricKey: r.metric_key,
        valueNum: r.value_num,
        valueText: r.value_text,
        unit: r.unit,
        period: r.period,
        witnessId: r.witness_id,
        authorityDid: r.authority_did,
        visibility: vis,
        licence: r.licence,
        communityId: r.community_id,
        createdAt: r.created,
      }
      if (!checkAnswerable(reader, metric).allowed) continue
      if (paidOnly && !isLicencePaidSafe(metric.licence)) continue
      metrics.push(metric)
    }

    return {
      version: 1,
      origin: this.store.base,
      generatedAt: this.store.clock(),
      profiles: [...this.activeProfiles],
      subjects: [...subjectsBySlug.values()],
      witnesses: [...witnessesById.values()],
      assertions: [...assertionsById.values()],
      relations,
      metrics,
    }
  }

  /** Public Apache Ossie YAML export (optional paidSafe NC exclusion). */
  ossieYaml(opts: { paidSafe?: boolean } = {}): string {
    const snap = this.snapshot(undefined, { publicOnly: true, paidSafe: opts.paidSafe })
    return exportOssieYaml(snap, { paidSafe: opts.paidSafe })
  }

  /** Public W3C SKOS / Turtle export (optional paidSafe NC exclusion). */
  skosTurtle(opts: { paidSafe?: boolean } = {}): string {
    const snap = this.snapshot(undefined, { publicOnly: true, paidSafe: opts.paidSafe })
    return exportSkosTurtle(snap, { paidSafe: opts.paidSafe })
  }

  /** Exports a signed portable `.etnos` bundle (public commons or stewarded community). */
  async exportBundle(
    actorId: string | undefined,
    opts: { communityId?: string; paidSafe?: boolean } = {},
  ): Promise<EtnosBundle> {
    const scopedCommunity = opts.communityId?.trim() || null
    if (scopedCommunity) {
      if (!actorId) throw new Fault(401, 'Authentication required')
      this.store.requireSteward(actorId, scopedCommunity)
    }
    const snap = this.snapshot(actorId, {
      publicOnly: !scopedCommunity,
      paidSafe: opts.paidSafe,
      communityId: scopedCommunity ?? undefined,
    })
    return packEtnosBundle({
      origin: this.store.base,
      scope: scopedCommunity ? 'community' : 'public',
      communityId: scopedCommunity,
      paidSafe: opts.paidSafe === true,
      createdAt: this.store.clock(),
      keyId: BUNDLE_KEY_ID,
      secret: this.getBundleSecret(),
      profiles: listProfiles(),
      subjects: snap.subjects,
      witnesses: snap.witnesses,
      assertions: snap.assertions,
      relations: snap.relations,
      metrics: snap.metrics,
    })
  }

  /** Verifies a signed `.etnos` bundle payload using this node's signing secret. */
  async verifyBundle(payload: unknown) {
    return verifyEtnosBundle(payload, this.getBundleSecret())
  }

  /** Public knowledge gaps and open mysteries (strictly public-only for HTTP & MCP). */
  publicGaps(limit = 20) {
    const cap = Math.max(1, Math.min(50, Math.floor(limit)))
    const wikiGaps = this.wiki.gaps()
    const publicGraph = this.model.graph(undefined, { publicOnly: true })
    const sparseSubjects = publicGraph.nodes
      .filter((n) => n.statements === 0 || Object.keys(n.voices).length <= 1)
      .sort((a, b) => a.statements - b.statements || a.id.localeCompare(b.id))
      .slice(0, cap)
      .map((n) => ({
        slug: n.id,
        kind: n.class,
        title: n.title,
        statements: n.statements,
        voiceCount: Object.keys(n.voices).length,
        route: '/wiki/' + encodeURIComponent(n.id),
      }))
    return {
      missingWikiContexts: wikiGaps.contexts.slice(0, cap),
      uncitedWikiPages: wikiGaps.uncited.slice(0, cap),
      sparseSubjects,
    }
  }

  // ---------- Governance & Staged Two-Bank UCE Helpers ----------

  /** Upserts a concept in `ont_concepts` (universal or local bank). */
  upsertConcept(input: {
    conceptId: string
    bank: 'universal' | 'local'
    label: string
    description?: string
    authorityDid?: string | null
  }) {
    const conceptId = input.conceptId.trim()
    const label = input.label.trim()
    if (!conceptId || !label) throw new Fault(400, 'Concept ID and label required')
    if (input.bank !== 'universal' && input.bank !== 'local') {
      throw new Fault(400, 'Bank must be universal or local')
    }
    const now = this.store.clock()
    this.store.run(
      `INSERT INTO ont_concepts(concept_id,bank,label,description,authority_did,verified_count,probe_ready,created,updated)
       VALUES(?,?,?,?,?,0,0,?,?)
       ON CONFLICT(concept_id) DO UPDATE SET
         label=excluded.label,
         description=excluded.description,
         authority_did=COALESCE(excluded.authority_did,ont_concepts.authority_did),
         updated=excluded.updated`,
      conceptId,
      input.bank,
      label,
      (input.description ?? '').trim(),
      input.authorityDid ?? null,
      now,
      now,
    )
    const row = this.store.get<ConceptRow>('SELECT * FROM ont_concepts WHERE concept_id=?', conceptId)!
    return {
      conceptId: row.concept_id,
      bank: row.bank,
      label: row.label,
      description: row.description,
      authorityDid: row.authority_did,
      verifiedCount: row.verified_count,
      probeReady: row.probe_ready === 1,
      threshold: UCE_PROBE_THRESHOLD,
    }
  }

  /**
   * Staged Two-Bank UCE gate: increments `verified_count` on a local concept and
   * flips `probe_ready` to `1` ONLY once `verified_count >= 20` (and back to `0`
   * if count drops below 20).
   */
  recordVerifiedLocalConcept(conceptId: string, delta = 1) {
    if (!Number.isInteger(delta)) throw new Fault(400, 'Delta must be an integer')
    return this.store.tx(() => {
      const existing = this.store.get<ConceptRow>(
        'SELECT * FROM ont_concepts WHERE concept_id=?',
        conceptId,
      )
      if (!existing) throw new Fault(404, 'Concept not found')
      const nextCount = Math.max(0, existing.verified_count + delta)
      const nextProbeReady =
        existing.bank === 'local' ? (nextCount >= UCE_PROBE_THRESHOLD ? 1 : 0) : existing.probe_ready
      this.store.run(
        'UPDATE ont_concepts SET verified_count=?,probe_ready=?,updated=? WHERE concept_id=?',
        nextCount,
        nextProbeReady,
        this.store.clock(),
        conceptId,
      )
      return {
        conceptId: existing.concept_id,
        bank: existing.bank,
        label: existing.label,
        authorityDid: existing.authority_did,
        verifiedCount: nextCount,
        probeReady: nextProbeReady === 1,
        threshold: UCE_PROBE_THRESHOLD,
      }
    })
  }

  /** Tags an entity/subject with a concept in `ont_item_concepts`. */
  tagItemConcept(input: {
    entityKind: string
    entityId: string
    conceptId: string
    score?: number
    bank: 'universal' | 'local'
    visibility?: Visibility
    communityId?: string | null
  }) {
    this.store.run(
      `INSERT INTO ont_item_concepts(entity_kind,entity_id,concept_id,score,bank,visibility,community_id,created)
       VALUES(?,?,?,?,?,?,?,?)
       ON CONFLICT(entity_kind,entity_id,concept_id) DO UPDATE SET
         score=excluded.score,
         visibility=excluded.visibility,
         community_id=excluded.community_id`,
      input.entityKind,
      input.entityId,
      input.conceptId,
      input.score ?? 1.0,
      input.bank,
      input.visibility ?? 'public',
      input.communityId ?? null,
      this.store.clock(),
    )
  }

  /** Links a bridged external identifier to a Subject in `km_external_ids`. */
  addExternalId(input: {
    subjectSlug: string
    scheme: string
    externalId: string
    url?: string | null
    verified?: boolean
  }) {
    this.store.run(
      `INSERT INTO km_external_ids(subject_slug,scheme,external_id,url,verified,created)
       VALUES(?,?,?,?,?,?)
       ON CONFLICT(subject_slug,scheme,external_id) DO UPDATE SET
         url=excluded.url,
         verified=excluded.verified`,
      input.subjectSlug,
      input.scheme,
      input.externalId,
      input.url ?? null,
      input.verified ? 1 : 0,
      this.store.clock(),
    )
  }

  /** Adds a governed metric to `km_metrics`. */
  addMetric(input: {
    id?: string
    subjectSlug: string
    metricKey: string
    valueNum?: number | null
    valueText?: string | null
    unit?: string
    period?: string
    witnessId?: string | null
    authorityDid?: string | null
    visibility?: Visibility
    licence?: string | null
    communityId?: string | null
  }) {
    const id = input.id ?? randomUUID()
    this.store.run(
      `INSERT INTO km_metrics(id,subject_slug,metric_key,value_num,value_text,unit,period,witness_id,authority_did,visibility,licence,community_id,created)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id,
      input.subjectSlug,
      input.metricKey,
      input.valueNum ?? null,
      input.valueText ?? null,
      input.unit ?? '',
      input.period ?? '',
      input.witnessId ?? null,
      input.authorityDid ?? null,
      input.visibility ?? 'public',
      input.licence ?? null,
      input.communityId ?? null,
      this.store.clock(),
    )
    return id
  }
}
