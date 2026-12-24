/**
 * Standalone AksaraHarness and MemoryPort seams.
 *
 * Keeps ETNOS node domain logic decoupled from the underlying agent runtime so
 * Aksara can run on Pi Durable today, be extracted as a standalone open harness
 * later, or migrate to another actor runtime without rewriting community rules.
 */
import type { ResidentInput, ResidentOutput, ResidentWork } from './resident-contract.ts'
import type { ResidentProvider } from './resident.ts'

export const SUBAGENT_KINDS = [
  'literature',
  'taxon_geo',
  'source_scout',
  'quote_verifier',
  'ontology_topology',
] as const

export type SubagentKind = (typeof SUBAGENT_KINDS)[number]

export type SubagentRequest = {
  kind: SubagentKind
  task: string
  depth: number
  subjectSlug?: string
}

export type SubagentWitnessResult = {
  witnessId: string
  kind: SubagentKind
  title: string
  url?: string
  quotes: string[]
  summary: string
  voice: string
  licence: string | null
  confidence: number
}

export const HARNESS_LIMITS = {
  maxDepth: 2,
  maxParallel: 4,
  maxSubagentsPerJob: 4,
} as const

export interface AksaraHarnessAdapter {
  readonly id: string
  readonly label: string
  readonly supportsSubagents: boolean
  readonly researchTools?: boolean
  draft(input: ResidentInput, signal: AbortSignal): Promise<ResidentOutput>
  runSubagent?(
    req: SubagentRequest,
    work: ResidentWork,
    signal: AbortSignal,
  ): Promise<SubagentWitnessResult>
}

export function wrapResidentProviderAsHarness(
  provider: ResidentProvider,
  id = 'pi-durable',
): AksaraHarnessAdapter {
  return {
    id,
    label: provider.label,
    supportsSubagents: id === 'pi-durable' || provider.researchTools === true,
    researchTools: provider.researchTools,
    draft: (input, signal) => provider.draft(input, signal),
  }
}

export type ObservationKind = 'observation' | 'reflection'

export type ObservationRecord = {
  id: string
  communityId: string
  threadRootId: string | null
  day: string
  kind: ObservationKind
  summary: string
  citations: string[]
  visibility: 'public'
  created: number
}

export type ObservationInput = {
  communityId: string
  threadRootId?: string | null
  day?: string
  kind?: ObservationKind
  summary: string
  citations?: string[]
}

export type PeerCard = {
  actorId: string
  optIn: boolean
  topics: string[]
  languages: string[]
  places: string[]
  note: string
  updated: number
}

export type PeerCardPatch = {
  optIn?: boolean
  topics?: string[]
  languages?: string[]
  places?: string[]
  note?: string
}

export type LembagaMentalModel = {
  groupId: string
  summary: string
  openQuestions: string[]
  priorities: string[]
  citations: string[]
  model: string
  updated: number
}

export interface MemoryPort {
  recordObservation(input: ObservationInput): ObservationRecord
  listObservations(communityId: string, limit?: number): ObservationRecord[]
  getPeerCard(actorId: string, viewerActorId?: string): PeerCard | null
  upsertPeerCard(actorId: string, patch: PeerCardPatch): PeerCard
  getLembagaMentalModel(groupId: string): LembagaMentalModel | null
  saveLembagaMentalModel(model: LembagaMentalModel): LembagaMentalModel
}
