/**
 * Pure deterministic standards exporters:
 * - Apache Ossie YAML (`exportOssieYaml`)
 * - W3C SKOS / Turtle (`exportSkosTurtle`)
 * - W3C JSON-LD + PROV-O (`exportSubjectJsonLd`)
 * - Civic SWM `topology.json` (`buildTopologyManifest`)
 */
import { filterPaidSafe, isPaidSafeLicence } from './eligibility.ts'
import type {
  Assertion,
  ConceptTag,
  Metric,
  OntologySnapshot,
  Relation,
  Subject,
  TopologyInput,
  TopologyManifest,
  Witness,
} from './types.ts'

function yamlString(value: string): string {
  return JSON.stringify(value)
}

function turtleString(value: string): string {
  return (
    '"' +
    value
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\r/g, '\\r')
      .replace(/\n/g, '\\n') +
    '"'
  )
}

function safeUriSegment(value: string): string {
  return encodeURIComponent(value).replace(/%2F/gi, '/')
}

function subjectIri(origin: string, slug: string): string {
  return `${origin.replace(/\/+$/, '')}/v1/ontology/subject/${safeUriSegment(slug)}`
}

function witnessIri(origin: string, id: string): string {
  return `${origin.replace(/\/+$/, '')}/v1/ontology/witness/${safeUriSegment(id)}`
}

function filterSnapshot(
  snapshot: OntologySnapshot,
  paidSafe: boolean,
): OntologySnapshot {
  if (!paidSafe) return snapshot
  const witnesses = filterPaidSafe(snapshot.witnesses)
  const witnessIds = new Set(witnesses.map((w) => w.id))
  const subjects = snapshot.subjects.filter(
    (s) => !s.licence || isPaidSafeLicence(s.licence),
  )
  const subjectSlugs = new Set(subjects.map((s) => s.slug))
  const assertions = snapshot.assertions.filter((a) => {
    if (!subjectSlugs.has(a.subjectSlug)) return false
    if (a.licence && !isPaidSafeLicence(a.licence)) return false
    if (!a.licence && a.witnessIds.length === 0) return false
    if (a.witnessIds.length > 0 && !a.witnessIds.some((id) => witnessIds.has(id))) {
      return false
    }
    return true
  })
  const relations = snapshot.relations.filter((r) => {
    if (!subjectSlugs.has(r.subjectSlug)) return false
    if (r.licence && !isPaidSafeLicence(r.licence)) return false
    if (!r.licence && r.witnessIds.length === 0) return false
    if (r.witnessIds.length > 0 && !r.witnessIds.some((id) => witnessIds.has(id))) {
      return false
    }
    return true
  })
  const metrics = filterPaidSafe(snapshot.metrics).filter(
    (m) => subjectSlugs.has(m.subjectSlug) && (!m.witnessId || witnessIds.has(m.witnessId)),
  )
  return {
    ...snapshot,
    subjects,
    witnesses,
    assertions,
    relations,
    metrics,
  }
}

/** Exports an ontology snapshot in deterministic Apache Ossie YAML format. */
export function exportOssieYaml(
  rawSnapshot: OntologySnapshot,
  options: { paidSafe?: boolean } = {},
): string {
  const snapshot = filterSnapshot(rawSnapshot, options.paidSafe === true)
  const lines: string[] = [
    'schema: apache-ossie/v1',
    `version: ${snapshot.version}`,
    `origin: ${yamlString(snapshot.origin)}`,
    `generatedAt: ${snapshot.generatedAt}`,
    `paidSafe: ${options.paidSafe === true ? 'true' : 'false'}`,
    'profiles:',
  ]

  for (const p of [...snapshot.profiles].sort()) {
    lines.push(`  - ${yamlString(p)}`)
  }

  const subjects = [...snapshot.subjects].sort((a, b) => a.slug.localeCompare(b.slug))
  lines.push(subjects.length ? 'subjects:' : 'subjects: []')
  for (const s of subjects) {
    lines.push(`  - slug: ${yamlString(s.slug)}`)
    lines.push(`    kind: ${yamlString(s.kind)}`)
    lines.push(`    title: ${yamlString(s.title)}`)
    if (s.description) lines.push(`    description: ${yamlString(s.description)}`)
    if (s.licence) lines.push(`    licence: ${yamlString(s.licence)}`)
    if (s.aliases.length) {
      lines.push('    aliases:')
      for (const alias of [...s.aliases].sort()) {
        lines.push(`      - ${yamlString(alias)}`)
      }
    }
    if (s.externalIds?.length) {
      lines.push('    externalIds:')
      for (const ext of [...s.externalIds].sort(
        (a, b) => a.scheme.localeCompare(b.scheme) || a.externalId.localeCompare(b.externalId),
      )) {
        lines.push(`      - scheme: ${yamlString(ext.scheme)}`)
        lines.push(`        externalId: ${yamlString(ext.externalId)}`)
        if (ext.url) lines.push(`        url: ${yamlString(ext.url)}`)
      }
    }
  }

  const witnesses = [...snapshot.witnesses].sort((a, b) => a.id.localeCompare(b.id))
  lines.push(witnesses.length ? 'witnesses:' : 'witnesses: []')
  for (const w of witnesses) {
    lines.push(`  - id: ${yamlString(w.id)}`)
    lines.push(`    kind: ${yamlString(w.kind)}`)
    lines.push(`    title: ${yamlString(w.title)}`)
    if (w.publisher) lines.push(`    publisher: ${yamlString(w.publisher)}`)
    if (w.voice) lines.push(`    voice: ${yamlString(w.voice)}`)
    if (w.licence) lines.push(`    licence: ${yamlString(w.licence)}`)
    if (w.url) lines.push(`    url: ${yamlString(w.url)}`)
  }

  const assertions = [...snapshot.assertions].sort((a, b) => a.id.localeCompare(b.id))
  lines.push(assertions.length ? 'assertions:' : 'assertions: []')
  for (const a of assertions) {
    lines.push(`  - id: ${yamlString(a.id)}`)
    lines.push(`    subject: ${yamlString(a.subjectSlug)}`)
    lines.push(`    predicate: ${yamlString(a.predicate)}`)
    if (a.objectSlug) lines.push(`    object: ${yamlString(a.objectSlug)}`)
    if (a.value !== undefined && a.value !== null) lines.push(`    value: ${yamlString(a.value)}`)
    lines.push(`    status: ${yamlString(a.status)}`)
    if (a.licence) lines.push(`    licence: ${yamlString(a.licence)}`)
    if (a.witnessIds.length) {
      lines.push('    witnessIds:')
      for (const wid of [...a.witnessIds].sort()) {
        lines.push(`      - ${yamlString(wid)}`)
      }
    }
  }

  const relations = [...snapshot.relations].sort(
    (a, b) =>
      a.subjectSlug.localeCompare(b.subjectSlug) ||
      a.predicate.localeCompare(b.predicate) ||
      a.objectSlug.localeCompare(b.objectSlug),
  )
  lines.push(relations.length ? 'relations:' : 'relations: []')
  for (const r of relations) {
    lines.push(`  - subject: ${yamlString(r.subjectSlug)}`)
    lines.push(`    predicate: ${yamlString(r.predicate)}`)
    lines.push(`    object: ${yamlString(r.objectSlug)}`)
    if (r.licence) lines.push(`    licence: ${yamlString(r.licence)}`)
  }

  const metrics = [...snapshot.metrics].sort((a, b) => a.id.localeCompare(b.id))
  lines.push(metrics.length ? 'metrics:' : 'metrics: []')
  for (const m of metrics) {
    lines.push(`  - id: ${yamlString(m.id)}`)
    lines.push(`    subject: ${yamlString(m.subjectSlug)}`)
    lines.push(`    metricKey: ${yamlString(m.metricKey)}`)
    if (m.valueNum !== null) lines.push(`    valueNum: ${m.valueNum}`)
    if (m.valueText !== null) lines.push(`    valueText: ${yamlString(m.valueText)}`)
    if (m.unit) lines.push(`    unit: ${yamlString(m.unit)}`)
    if (m.period) lines.push(`    period: ${yamlString(m.period)}`)
    if (m.licence) lines.push(`    licence: ${yamlString(m.licence)}`)
  }

  return lines.join('\n') + '\n'
}

/** Exports an ontology snapshot as deterministic W3C SKOS / Turtle (.ttl). */
export function exportSkosTurtle(
  rawSnapshot: OntologySnapshot,
  options: { paidSafe?: boolean } = {},
): string {
  const snapshot = filterSnapshot(rawSnapshot, options.paidSafe === true)
  const origin = snapshot.origin.replace(/\/+$/, '')
  const schemeIri = `${origin}/v1/ontology/scheme`
  const lines: string[] = [
    '@prefix skos: <http://www.w3.org/2004/02/skos/core#> .',
    '@prefix dct: <http://purl.org/dc/terms/> .',
    '@prefix prov: <http://www.w3.org/ns/prov#> .',
    '@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .',
    '@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .',
    `@prefix ont: <${origin}/v1/ontology/terms#> .`,
    '',
    `<${schemeIri}> a skos:ConceptScheme ;`,
    `  dct:title ${turtleString('Community Knowledge Concept Scheme')} ;`,
    `  dct:source <${origin}/> .`,
    '',
  ]

  const relationsBySubject = new Map<string, Relation[]>()
  for (const rel of snapshot.relations) {
    const list = relationsBySubject.get(rel.subjectSlug) ?? []
    list.push(rel)
    relationsBySubject.set(rel.subjectSlug, list)
  }

  const subjects = [...snapshot.subjects].sort((a, b) => a.slug.localeCompare(b.slug))
  const knownSlugs = new Set(subjects.map((s) => s.slug))

  for (const s of subjects) {
    const iri = subjectIri(origin, s.slug)
    const triples: string[] = [
      'a skos:Concept',
      `skos:inScheme <${schemeIri}>`,
      `skos:prefLabel ${turtleString(s.title)}`,
      `dct:type ${turtleString(s.kind)}`,
    ]
    if (s.description) {
      triples.push(`skos:definition ${turtleString(s.description)}`)
    }
    if (s.licence) {
      triples.push(`dct:license ${turtleString(s.licence)}`)
    }
    for (const alias of [...new Set(s.aliases)].sort()) {
      triples.push(`skos:altLabel ${turtleString(alias)}`)
    }
    for (const ext of [...(s.externalIds ?? [])].sort(
      (a, b) => a.scheme.localeCompare(b.scheme) || a.externalId.localeCompare(b.externalId),
    )) {
      if (ext.url && /^https?:\/\//.test(ext.url)) {
        triples.push(`skos:exactMatch <${ext.url}>`)
      } else {
        triples.push(`dct:identifier ${turtleString(`${ext.scheme}:${ext.externalId}`)}`)
      }
    }
    const rels = [...(relationsBySubject.get(s.slug) ?? [])].sort(
      (a, b) => a.predicate.localeCompare(b.predicate) || a.objectSlug.localeCompare(b.objectSlug),
    )
    for (const rel of rels) {
      if (!knownSlugs.has(rel.objectSlug)) continue
      const skosPred =
        rel.predicate === 'part_of' || rel.predicate === 'bagian-dari' || rel.predicate === 'located_in'
          ? 'skos:broader'
          : 'skos:related'
      triples.push(`${skosPred} <${subjectIri(origin, rel.objectSlug)}>`)
    }

    lines.push(`<${iri}>`)
    for (let i = 0; i < triples.length; i++) {
      const sep = i === triples.length - 1 ? ' .' : ' ;'
      lines.push(`  ${triples[i]}${sep}`)
    }
    lines.push('')
  }

  return lines.join('\n')
}

/** Exports a unified Subject view as W3C JSON-LD + PROV-O. */
export function exportSubjectJsonLd(
  subject: Subject,
  context: {
    origin: string
    assertions?: readonly Assertion[]
    witnesses?: readonly Witness[]
    metrics?: readonly Metric[]
    relations?: readonly Relation[]
    voices?: Record<string, number>
    concepts?: readonly ConceptTag[]
  },
): Record<string, unknown> {
  const origin = context.origin.replace(/\/+$/, '')
  const sameAs = (subject.externalIds ?? [])
    .map((e) => (e.url && /^https?:\/\//.test(e.url) ? e.url : `${e.scheme}:${e.externalId}`))
    .sort()
  const witnesses = [...(context.witnesses ?? [])].sort((a, b) => a.id.localeCompare(b.id))
  const assertions = [...(context.assertions ?? [])].sort((a, b) => a.id.localeCompare(b.id))
  const metrics = [...(context.metrics ?? [])].sort((a, b) => a.id.localeCompare(b.id))
  const relations = [...(context.relations ?? [])].sort(
    (a, b) =>
      a.predicate.localeCompare(b.predicate) || a.objectSlug.localeCompare(b.objectSlug),
  )
  const concepts = [...(context.concepts ?? subject.concepts ?? [])].sort((a, b) =>
    a.conceptId.localeCompare(b.conceptId),
  )

  return {
    '@context': {
      skos: 'http://www.w3.org/2004/02/skos/core#',
      dct: 'http://purl.org/dc/terms/',
      prov: 'http://www.w3.org/ns/prov#',
      owl: 'http://www.w3.org/2002/07/owl#',
      ont: `${origin}/v1/ontology/terms#`,
    },
    '@id': subjectIri(origin, subject.slug),
    '@type': ['skos:Concept', 'prov:Entity', `ont:${subject.kind}`],
    'ont:slug': subject.slug,
    'dct:type': subject.kind,
    'skos:prefLabel': subject.title,
    'skos:altLabel': [...new Set(subject.aliases)].sort(),
    'dct:description': subject.description,
    ...(subject.licence ? { 'dct:license': subject.licence } : {}),
    ...(sameAs.length ? { 'owl:sameAs': sameAs } : {}),
    'prov:wasDerivedFrom': witnesses.map((w) => ({
      '@id': w.url && /^https?:\/\//.test(w.url) ? w.url : witnessIri(origin, w.id),
      '@type': 'prov:Entity',
      'ont:witnessId': w.id,
      'dct:type': w.kind,
      'dct:title': w.title,
      ...(w.publisher ? { 'dct:publisher': w.publisher } : {}),
      ...(w.voice ? { 'ont:voice': w.voice } : {}),
      ...(w.licence ? { 'dct:license': w.licence } : {}),
    })),
    'ont:assertions': assertions.map((a) => ({
      id: a.id,
      predicate: a.predicate,
      object: a.objectSlug ? subjectIri(origin, a.objectSlug) : null,
      value: a.value ?? null,
      status: a.status,
      voices: a.voices ?? [],
      witnessIds: a.witnessIds,
      ...(a.authorityDid ? { authorityDid: a.authorityDid } : {}),
      ...(a.licence ? { licence: a.licence } : {}),
    })),
    'ont:relations': relations.map((r) => ({
      predicate: r.predicate,
      target: subjectIri(origin, r.objectSlug),
      targetSlug: r.objectSlug,
      direction: r.direction ?? 'out',
      witnessIds: r.witnessIds,
    })),
    'ont:metrics': metrics.map((m) => ({
      id: m.id,
      metricKey: m.metricKey,
      valueNum: m.valueNum,
      valueText: m.valueText,
      unit: m.unit,
      period: m.period,
      witnessId: m.witnessId,
      authorityDid: m.authorityDid,
      licence: m.licence,
    })),
    'ont:concepts': concepts,
    'ont:voices': context.voices ?? {},
  }
}

/** Builds a deterministic public Civic SWM `topology.json` structural manifest. */
export function buildTopologyManifest(input: TopologyInput): TopologyManifest {
  const origin = input.origin.replace(/\/+$/, '')
  return {
    schema: 'etnos.ontology.topology/v1',
    origin,
    generatedAt: input.generatedAt,
    profiles: [...new Set(input.profiles)].sort(),
    places: [...input.places]
      .map((p) => ({ ...p, parents: [...p.parents].sort() }))
      .sort((a, b) => a.slug.localeCompare(b.slug)),
    languages: [...input.languages].sort((a, b) => a.slug.localeCompare(b.slug)),
    communities: [...input.communities]
      .map((c) => ({ ...c, contexts: [...c.contexts].sort() }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    institutions: [...input.institutions].sort((a, b) => a.id.localeCompare(b.id)),
    capabilities: input.capabilities,
    cards: [...input.cards].sort((a, b) => a.id.localeCompare(b.id)),
    routes: {
      topology: '/v1/ontology/topology.json',
      ossie: '/v1/ontology/ossie.yaml',
      skos: '/v1/ontology/skos.ttl',
      subject: '/v1/ontology/subject/{slug}',
      bundle: '/v1/ontology/bundle',
      bundleVerify: '/v1/ontology/bundle/verify',
      cards: '/v1/cards/registry',
    },
  }
}
