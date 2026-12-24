/**
 * Deterministic Sentinel gate for Aksara outputs, subagent fan-out, staged
 * nightly dreaming, and Hermes-style group-chat restraint (`PASS`).
 *
 * Non-LLM code enforces custody boundaries, licence rules, quote folding,
 * zero em dashes, and bounded subagent depth below cognition.
 */
import { paidSafe } from '../knowledge/licence.ts'
import { HARNESS_LIMITS } from './harness-port.ts'

export type SentinelQuoteCheck = {
  quote: string
  sourceText: string
}

export type SentinelInput = {
  visibility: string
  text: string
  citations?: readonly string[]
  forbiddenCommunityIds?: readonly string[]
  paidOutput?: boolean
  licences?: readonly (string | null | undefined)[]
  quotes?: readonly SentinelQuoteCheck[]
  depth?: number
  parallelCount?: number
}

export type SentinelResult = {
  ok: boolean
  reasons: string[]
}

function foldForMatch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Verifies that `quote` appears as an exact contiguous normalized substring of `sourceText`. */
export function verifyQuoteFold(quote: string, sourceText: string): boolean {
  const q = foldForMatch(quote)
  const s = foldForMatch(sourceText)
  if (!q || !s) return false
  return s.includes(q)
}

/** Pure deterministic check run before committing drafts, staged chronicles, or subagent outputs. */
export function evaluateSentinel(input: SentinelInput): SentinelResult {
  const reasons: string[] = []

  if (input.visibility !== 'public') {
    reasons.push('private-trust-domain')
  }

  if (/[—–]/.test(input.text)) {
    reasons.push('contains-long-dash')
  }

  const hay = [input.text, ...(input.citations ?? [])].join('\n').toLowerCase()
  for (const forbidden of input.forbiddenCommunityIds ?? []) {
    const id = forbidden.trim().toLowerCase()
    if (id && hay.includes(id)) {
      reasons.push(`forbidden-community-ref:${id}`)
      break
    }
  }

  if (/\bhidden-private\b/i.test(input.text)) {
    reasons.push('private-visibility-marker')
  }

  if (input.paidOutput === true) {
    for (const lic of input.licences ?? []) {
      if (!paidSafe(lic)) {
        reasons.push('non-commercial-or-unlicensed-row')
        break
      }
    }
  }

  for (const check of input.quotes ?? []) {
    if (!verifyQuoteFold(check.quote, check.sourceText)) {
      reasons.push('quote-fold-mismatch')
      break
    }
  }

  if (typeof input.depth === 'number' && input.depth > HARNESS_LIMITS.maxDepth) {
    reasons.push('subagent-depth-exceeded')
  }

  if (typeof input.parallelCount === 'number' && input.parallelCount > HARNESS_LIMITS.maxParallel) {
    reasons.push('subagent-parallel-exceeded')
  }

  return { ok: reasons.length === 0, reasons }
}

export type PassInput = {
  recentAuthors: readonly string[]
  agentId: string
  hasDirectMention: boolean
  lastHumanBurstCount: number
}

export type PassDecision = {
  pass: boolean
  reason: string
}

/** Hermes-style group-chat restraint: stay silent when speaking would crowd humans. */
export function shouldPassGroupChat(input: PassInput): PassDecision {
  if (input.hasDirectMention) {
    return { pass: false, reason: 'direct-mention' }
  }
  const latest = input.recentAuthors[0]
  if (latest && latest === input.agentId) {
    return { pass: true, reason: 'adjacent-agent' }
  }
  const recentWindow = input.recentAuthors.slice(0, 5)
  const agentCount = recentWindow.filter((a) => a === input.agentId).length
  if (agentCount >= 1) {
    return { pass: true, reason: 'cadence-cap' }
  }
  if (input.lastHumanBurstCount >= 3) {
    return { pass: true, reason: 'human-burst' }
  }
  return { pass: false, reason: 'clear' }
}
