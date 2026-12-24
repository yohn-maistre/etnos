/**
 * @abstraksi/ontology: 6 universal domain-free primitives (Subject, Witness,
 * Assertion, Relation, Metric, CardAction) plus profile, eligibility, topology,
 * and portable signed bundle types.
 *
 * Licensed under Apache-2.0.
 */

export type Visibility = 'public' | 'community' | 'private'

export const REASON_CODES = [
  'verified-local-speaker',
  'cited-primary-source',
  'regional-variant',
  'contradicts-source',
  'needs-elder-check',
  'privacy-or-sacred',
  'out-of-scope',
] as const

export type ReasonCode = typeof REASON_CODES[number]

export type ProfileId =
  | 'generic'
  | 'bioregion'
  | 'lineage'
  | 'lexicon'
  | 'institution'
  | 'discovery'

export type ExternalIdRef = {
  scheme: string
  externalId: string
  url?: string | null
  verified?: boolean
}

export type ConceptTag = {
  conceptId: string
  bank: 'universal' | 'local'
  label: string
  score: number
  probeReady?: boolean
  authorityDid?: string | null
}

/** 1. Subject: any identifiable thing a community talks about, maps, or documents. */
export type Subject = {
  slug: string
  kind: string
  title: string
  description: string
  aliases: string[]
  visibility: Visibility
  communityId: string | null
  authorityDid?: string | null
  withdrawn?: boolean
  licence?: string | null
  externalIds?: ExternalIdRef[]
  concepts?: ConceptTag[]
  sourceKind?: string
  updatedAt?: number
}

/** 2. Witness: a bounded source, recording, observation, post, or assay that backs claims. */
export type Witness = {
  id: string
  kind: string
  title: string
  url?: string | null
  publisher?: string
  voice?: string
  licence?: string | null
  visibility: Visibility
  communityId: string | null
  active: boolean
  withdrawn?: boolean
  excerpt?: string
}

/** 3. Assertion: a cited statement about a Subject, preserving plural voices and status. */
export type Assertion = {
  id: string
  subjectSlug: string
  predicate: string
  objectSlug?: string | null
  value?: string | null
  status: 'proposed' | 'accepted' | 'rejected' | 'split' | 'withdrawn'
  visibility: Visibility
  communityId: string | null
  witnessIds: string[]
  voices?: string[]
  authorityDid?: string | null
  licence?: string | null
  qualifiers?: Record<string, string>
  createdAt?: number
}

/** 4. Relation: a typed link between two Subjects backed by one or more Witnesses. */
export type Relation = {
  subjectSlug: string
  predicate: string
  objectSlug: string
  direction?: 'out' | 'in' | 'symmetric'
  visibility: Visibility
  communityId: string | null
  witnessIds: string[]
  licence?: string | null
}

/** 5. Metric: a governed quantitative or structured measurement attached to a Subject. */
export type Metric = {
  id: string
  subjectSlug: string
  metricKey: string
  valueNum: number | null
  valueText: string | null
  unit: string
  period: string
  witnessId: string | null
  authorityDid: string | null
  visibility: Visibility
  licence: string | null
  communityId: string | null
  createdAt: number
}

/** 6. CardAction: a modular pack-backed interaction card registered for a node or room. */
export type CardAction = {
  id: string
  packId: string
  cardType: string
  title: string
  description?: string
  schema: Record<string, unknown>
  defaultEnabled: boolean
  enabled: boolean
  visibility?: Visibility
  communityId?: string | null
}

export type BioIoSchemaSpec = {
  id: string
  version: string
  title: string
  description: string
  requiredFields: readonly string[]
  optionalFields: readonly string[]
}

export type OntologyProfile = {
  id: ProfileId | string
  version: string
  title: string
  description: string
  extends?: readonly string[]
  subjectKinds: readonly string[]
  predicates: readonly string[]
  metricKeys: readonly string[]
  externalIdSchemes: readonly string[]
  cardActions: readonly string[]
  schemas?: Record<string, BioIoSchemaSpec>
  policies?: Record<string, boolean | string>
}

export type OntologySnapshot = {
  version: 1
  origin: string
  generatedAt: number
  profiles: string[]
  subjects: Subject[]
  witnesses: Witness[]
  assertions: Assertion[]
  relations: Relation[]
  metrics: Metric[]
  cardActions?: CardAction[]
}

export type ReaderContext = {
  actorId?: string | null
  actorKind?: 'anonymous' | 'human' | 'agent'
  memberCommunityIds?: readonly string[]
  paidOutput?: boolean
  publicOnly?: boolean
}

export type EligibilityReason =
  | 'ok'
  | 'withdrawn'
  | 'inactive-witness'
  | 'private-scope'
  | 'agent-public-only'
  | 'non-commercial-excluded'
  | 'missing-licence'

export type EligibilityDecision = {
  allowed: boolean
  reason: EligibilityReason
}

export type TopologyPlace = {
  slug: string
  title: string
  facet: string
  parents: string[]
  route: string
}

export type TopologyLanguage = {
  slug: string
  title: string
  glottocode: string | null
  route: string
}

export type TopologyCommunity = {
  id: string
  title: string
  description: string
  route: string
  contexts: string[]
}

export type TopologyInstitution = {
  id: string
  title: string
  kind: string
  route: string
  situsRoute?: string | null
}

export type TopologyCardSummary = {
  id: string
  packId: string
  cardType: string
  title: string
  defaultEnabled: boolean
  enabled: boolean
}

export type TopologyInput = {
  origin: string
  generatedAt: number
  profiles: readonly string[]
  places: readonly TopologyPlace[]
  languages: readonly TopologyLanguage[]
  communities: readonly TopologyCommunity[]
  institutions: readonly TopologyInstitution[]
  capabilities: Record<string, unknown>
  cards: readonly TopologyCardSummary[]
}

export type TopologyManifest = {
  schema: 'etnos.ontology.topology/v1'
  origin: string
  generatedAt: number
  profiles: string[]
  places: TopologyPlace[]
  languages: TopologyLanguage[]
  communities: TopologyCommunity[]
  institutions: TopologyInstitution[]
  capabilities: Record<string, unknown>
  cards: TopologyCardSummary[]
  routes: {
    topology: string
    ossie: string
    skos: string
    subject: string
    bundle: string
    bundleVerify: string
    cards: string
  }
}

export type EtnosBundleCounts = {
  subjects: number
  witnesses: number
  assertions: number
  relations: number
  metrics: number
}

export type EtnosBundleManifest = {
  format: 'etnos-bundle'
  version: 1
  origin: string
  scope: 'public' | 'community'
  communityId: string | null
  paidSafe: boolean
  createdAt: number
  keyId: string
  profiles: string[]
  counts: EtnosBundleCounts
  digests: {
    profiles: string
    subjects: string
    witnesses: string
    assertions: string
    relations: string
    metrics: string
  }
}

export type EtnosBundlePayload = {
  profiles: OntologyProfile[]
  subjects: Subject[]
  witnesses: Witness[]
  assertions: Assertion[]
  relations: Relation[]
  metrics: Metric[]
}

export type EtnosBundle = {
  manifest: EtnosBundleManifest
  payload: EtnosBundlePayload
  signature: {
    algorithm: 'HMAC-SHA256'
    keyId: string
    value: string
  }
}
