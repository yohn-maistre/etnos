/**
 * Worker-safe canonical registry of composable domain-free ontology profiles.
 * Mirrors packages/ontology/profiles/*.yaml so runtimes like Cloudflare Workers
 * never need filesystem reads at runtime.
 */
import type { BioIoSchemaSpec, OntologyProfile, ProfileId } from './types.ts'

export const PROFILE_IDS = [
  'generic',
  'bioregion',
  'lineage',
  'lexicon',
  'institution',
  'discovery',
] as const satisfies readonly ProfileId[]

export const BIOIO_SCHEMAS: Record<string, BioIoSchemaSpec> = {
  'dev.abstraksi.wetware.spikeTrace': {
    id: 'dev.abstraksi.wetware.spikeTrace',
    version: '1.0.0',
    title: 'BioIO Wetware Spike Trace Envelope',
    description:
      'Portable, licence-governed electrophysiology or bio-signal spike trace witness envelope.',
    requiredFields: [
      'schema',
      'subjectSlug',
      'witnessId',
      'sampleRateHz',
      'channelCount',
      'durationMs',
      'spikeTimestampsMs',
      'units',
      'licence',
    ],
    optionalFields: [
      'calibrationNote',
      'electrodeGeometry',
      'ambientTempC',
      'authorityDid',
    ],
  },
  'dev.abstraksi.wetware.assayEnvelope': {
    id: 'dev.abstraksi.wetware.assayEnvelope',
    version: '1.0.0',
    title: 'BioIO Wetware Assay Envelope',
    description:
      'Reproducible bench, environmental, or cellular assay measurement envelope linked to a witness and protocol URI.',
    requiredFields: [
      'schema',
      'subjectSlug',
      'witnessId',
      'assayKind',
      'protocolUri',
      'measurements',
      'licence',
    ],
    optionalFields: [
      'substrate',
      'ambientTempC',
      'controls',
      'authorityDid',
      'notes',
    ],
  },
}

const PROFILES: Record<ProfileId, OntologyProfile> = {
  generic: {
    id: 'generic',
    version: '1.0.0',
    title: 'Generic Community Knowledge Profile',
    description:
      'Universal domain-free primitives for subjects, witnesses, plural assertions, relations, governed metrics, and modular card actions.',
    subjectKinds: [
      'place',
      'organism',
      'group',
      'institution',
      'person',
      'artifact',
      'language',
      'concept',
      'practice',
      'event',
      'season',
      'story',
      'page',
    ],
    predicates: [
      'part_of',
      'located_in',
      'related_to',
      'same_as',
      'contrasts_with',
      'stewarded_by',
      'cited_by',
    ],
    metricKeys: ['assertion_count', 'witness_count', 'voice_diversity'],
    externalIdSchemes: ['wikidata', 'doi', 'orcid', 'url'],
    cardActions: ['verify', 'cite', 'dispute', 'discuss'],
    policies: {
      readerFirstEligibility: true,
      preservePluralVoices: true,
      requireWitnessForAssertion: true,
    },
  },
  bioregion: {
    id: 'bioregion',
    version: '1.0.0',
    title: 'Bioregion and Ecology Profile',
    description:
      'Spatial, ecological, watershed, seasonal, and biodiversity descriptors composable over the generic profile.',
    extends: ['generic'],
    subjectKinds: ['watershed', 'landform', 'habitat', 'taxon', 'season'],
    predicates: [
      'inhabits',
      'upstream_of',
      'downstream_of',
      'borders',
      'appears_in_season',
      'observed_at',
    ],
    metricKeys: [
      'elevation_m',
      'rainfall_mm',
      'canopy_pct',
      'population_count',
      'observation_count',
    ],
    externalIdSchemes: ['gbif', 'inaturalist', 'geonames', 'osm'],
    cardActions: ['record_observation', 'mark_season'],
    policies: {
      stripExifLocationByDefault: true,
      coarsenSensitiveSpeciesLocation: true,
    },
  },
  lineage: {
    id: 'lineage',
    version: '1.0.0',
    title: 'Multi-Version Lineage Profile',
    description:
      'Neutral, source-attributed kinship, clan, ancestor, and settlement lineage graph with zero identity verdicts.',
    extends: ['generic'],
    subjectKinds: ['kin_group', 'clan', 'ancestor', 'homeland_point'],
    predicates: [
      'member_of_group',
      'ancestor_of',
      'child_of',
      'spouse_of',
      'founded_settlement',
      'attested_by',
    ],
    metricKeys: ['version_count', 'attestation_count', 'member_clan_count'],
    externalIdSchemes: ['local_contexts', 'authority_did'],
    cardActions: ['add_cited_version', 'attest_as_institution', 'trace_path'],
    policies: {
      neutralMultiVersion: true,
      noIdentityVerdict: true,
      restrictedStoriesStayInAudience: true,
    },
  },
  lexicon: {
    id: 'lexicon',
    version: '1.0.0',
    title: 'Community Lexicon Profile',
    description:
      'Living community dictionaries, headwords, senses, dialect variants, pronunciation audio, and concept slots.',
    extends: ['generic'],
    subjectKinds: [
      'lexeme',
      'sense',
      'concept_slot',
      'dialect_variant',
      'recording',
    ],
    predicates: [
      'lexicalizes',
      'variant_of',
      'spoken_in',
      'spoken_by',
      'recorded_by',
    ],
    metricKeys: ['verified_headwords', 'speaker_attestations', 'audio_clips'],
    externalIdSchemes: ['glottolog', 'iso639_3', 'concepticon', 'cldf'],
    cardActions: ['pronounce', 'verify_gloss', 'propose_variant'],
    policies: {
      respectNonCommercialLicences: true,
      humanOnlyVerification: true,
    },
  },
  institution: {
    id: 'institution',
    version: '1.0.0',
    title: 'Civic Institution Profile',
    description:
      'Community organizations, stewarded workspaces, public publication sites, offerings, and bounded mandates.',
    extends: ['generic'],
    subjectKinds: [
      'organization',
      'workspace',
      'publication_site',
      'offering',
      'mandate',
    ],
    predicates: ['stewards', 'publishes', 'hosts_room', 'collaborates_with'],
    metricKeys: ['active_stewards', 'published_entries', 'open_requests'],
    externalIdSchemes: ['ror', 'atproto_did', 'domain'],
    cardActions: ['claim_stewardship', 'publish_derivative', 'issue_mandate'],
    policies: {
      authorityDidScoped: true,
      explicitDerivativePublication: true,
    },
  },
  discovery: {
    id: 'discovery',
    version: '1.0.0',
    title: 'Scientific Discovery and BioIO Profile',
    description:
      'Open research hypotheses, dossier deltas, knowledge gaps, and frugal wetware BioIO spike-trace and assay envelopes.',
    extends: ['generic'],
    subjectKinds: ['hypothesis', 'dataset', 'assay', 'specimen', 'dossier_delta'],
    predicates: [
      'supports_hypothesis',
      'contradicts_hypothesis',
      'replicates',
      'measured_by',
      'leaves_open_gap',
    ],
    metricKeys: [
      'sample_size',
      'confidence_interval',
      'firing_rate_hz',
      'assay_reading',
    ],
    externalIdSchemes: ['openalex', 'doi', 'ror', 'pubmed', 'protocols_io'],
    cardActions: ['record_bio_reading', 'log_dossier_delta', 'flag_gap'],
    schemas: BIOIO_SCHEMAS,
    policies: {
      reproducibleEnvelopes: true,
      preserveNegativeResults: true,
    },
  },
}

function uniq(items: readonly string[]): string[] {
  return [...new Set(items)]
}

export function getProfile(id: string): OntologyProfile | undefined {
  return PROFILES[id as ProfileId]
}

export function listProfiles(): OntologyProfile[] {
  return PROFILE_IDS.map((id) => PROFILES[id])
}

/** Composes one or more profiles (resolving extends transitively) in deterministic order. */
export function composeProfiles(ids: readonly string[]): OntologyProfile {
  const ordered: OntologyProfile[] = []
  const seen = new Set<string>()
  const visit = (id: string) => {
    if (seen.has(id)) return
    const profile = getProfile(id)
    if (!profile) throw new Error(`Unknown ontology profile: ${id}`)
    seen.add(id)
    for (const parent of profile.extends ?? []) visit(parent)
    ordered.push(profile)
  }
  for (const id of ids.length ? ids : ['generic']) visit(id)

  const schemas: Record<string, BioIoSchemaSpec> = {}
  const policies: Record<string, boolean | string> = {}
  for (const p of ordered) {
    if (p.schemas) Object.assign(schemas, p.schemas)
    if (p.policies) Object.assign(policies, p.policies)
  }

  return {
    id: ordered.map((p) => p.id).join('+'),
    version: '1.0.0',
    title: ordered.map((p) => p.title).join(' + '),
    description: ordered.map((p) => p.description).join(' '),
    extends: ordered.map((p) => String(p.id)),
    subjectKinds: uniq(ordered.flatMap((p) => p.subjectKinds)),
    predicates: uniq(ordered.flatMap((p) => p.predicates)),
    metricKeys: uniq(ordered.flatMap((p) => p.metricKeys)),
    externalIdSchemes: uniq(ordered.flatMap((p) => p.externalIdSchemes)),
    cardActions: uniq(ordered.flatMap((p) => p.cardActions)),
    ...(Object.keys(schemas).length ? { schemas } : {}),
    policies,
  }
}
