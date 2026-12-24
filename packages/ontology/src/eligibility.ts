/**
 * Reader-first eligibility checks and licence gates.
 *
 * Eligibility runs BEFORE ranking, formatting, serialization, or export:
 * - Withdrawn items and inactive witnesses never pass.
 * - Community/private items pass only for active human members of that community.
 * - Agents and publicOnly readers only ever receive public items.
 * - Paid outputs exclude CC BY-NC rows and rows without an explicit licence.
 */
import type {
  EligibilityDecision,
  ReaderContext,
  Visibility,
  Witness,
} from './types.ts'

export type EligibilityTarget = {
  visibility: Visibility
  communityId?: string | null
  withdrawn?: boolean
  status?: string
  active?: boolean
  licence?: string | null
  witnessIds?: readonly string[]
  witnessId?: string | null
}

/** True for any NonCommercial licence spelling (CC BY-NC, CC BY-NC-SA, NC, etc.). */
export function isNonCommercialLicence(licence: string | null | undefined): boolean {
  const normalized = String(licence ?? '').toLowerCase()
  return /\bby-nc\b|\bby-nc-(sa|nd)\b|noncommercial|non-commercial|\bnc\b/.test(normalized)
}

/** True only when a licence is explicitly present and not NonCommercial. */
export function isPaidSafeLicence(licence: string | null | undefined): boolean {
  const trimmed = String(licence ?? '').trim()
  return trimmed.length > 0 && !isNonCommercialLicence(trimmed)
}

/** Filters any array of licensed items to those permitted in paid outputs. */
export function filterPaidSafe<T extends { licence?: string | null }>(items: readonly T[]): T[] {
  return items.filter((item) => isPaidSafeLicence(item.licence))
}

/**
 * Evaluates whether `reader` may receive `item` right now.
 * Optional `witnessIndex` verifies that referenced witnesses are active and eligible.
 */
export function checkAnswerable(
  reader: ReaderContext,
  item: EligibilityTarget,
  witnessIndex?: ReadonlyMap<string, Witness>,
): EligibilityDecision {
  if (item.withdrawn === true || item.status === 'withdrawn') {
    return { allowed: false, reason: 'withdrawn' }
  }

  if (item.active === false) {
    return { allowed: false, reason: 'inactive-witness' }
  }

  if (item.visibility !== 'public') {
    if (reader.publicOnly === true) {
      return { allowed: false, reason: 'private-scope' }
    }
    if (reader.actorKind === 'agent') {
      return { allowed: false, reason: 'agent-public-only' }
    }
    if (reader.actorKind !== 'human' || !reader.actorId) {
      return { allowed: false, reason: 'private-scope' }
    }
    const members = reader.memberCommunityIds ?? []
    if (!item.communityId || !members.includes(item.communityId)) {
      return { allowed: false, reason: 'private-scope' }
    }
  }

  if (reader.paidOutput === true) {
    const rawLicence = String(item.licence ?? '').trim()
    if (!rawLicence) {
      return { allowed: false, reason: 'missing-licence' }
    }
    if (isNonCommercialLicence(rawLicence)) {
      return { allowed: false, reason: 'non-commercial-excluded' }
    }
  }

  if (witnessIndex) {
    if (item.witnessId) {
      const w = witnessIndex.get(item.witnessId)
      if (!w) return { allowed: false, reason: 'inactive-witness' }
      const wd = checkAnswerable(reader, w)
      if (!wd.allowed) return wd
    }
    if (Array.isArray(item.witnessIds) && item.witnessIds.length > 0) {
      const hasLiveWitness = item.witnessIds.some((wid) => {
        const w = witnessIndex.get(wid)
        return !!w && checkAnswerable(reader, w).allowed
      })
      if (!hasLiveWitness) {
        return { allowed: false, reason: 'inactive-witness' }
      }
    }
  }

  return { allowed: true, reason: 'ok' }
}

/** Filters items strictly through `checkAnswerable` before ranking or export. */
export function filterAnswerable<T extends EligibilityTarget>(
  reader: ReaderContext,
  items: readonly T[],
  witnessIndex?: ReadonlyMap<string, Witness>,
): T[] {
  return items.filter((item) => checkAnswerable(reader, item, witnessIndex).allowed)
}
