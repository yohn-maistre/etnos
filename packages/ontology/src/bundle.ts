/**
 * Portable signed `.etnos` bundle packer, verifier, and unpacker.
 * Uses standard WebCrypto (SHA-256 digests per section + HMAC-SHA256 manifest
 * signature) so it runs identically in Node 24 and Cloudflare Workers.
 */
import type {
  Assertion,
  EtnosBundle,
  EtnosBundleCounts,
  EtnosBundleManifest,
  EtnosBundlePayload,
  Metric,
  OntologyProfile,
  Relation,
  Subject,
  Witness,
} from './types.ts'

const encoder = new TextEncoder()

/** Deterministic canonical JSON stringification with recursively sorted keys. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalJson(item)).join(',') + ']'
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
  return (
    '{' +
    entries
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`)
      .join(',') +
    '}'
  )
}

function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, '0')
  }
  return out
}

function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(input))
  return bytesToHex(new Uint8Array(digest))
}

export async function hmacSha256Hex(secret: string, data: string): Promise<string> {
  if (!secret) throw new Error('Signing secret is required')
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(data))
  return bytesToHex(new Uint8Array(sig))
}

export type PackEtnosBundleInput = {
  origin: string
  scope: 'public' | 'community'
  communityId: string | null
  paidSafe: boolean
  createdAt: number
  keyId: string
  secret: string
  profiles: readonly OntologyProfile[]
  subjects: readonly Subject[]
  witnesses: readonly Witness[]
  assertions: readonly Assertion[]
  relations: readonly Relation[]
  metrics: readonly Metric[]
}

export async function packEtnosBundle(input: PackEtnosBundleInput): Promise<EtnosBundle> {
  const payload: EtnosBundlePayload = {
    profiles: [...input.profiles].sort((a, b) => String(a.id).localeCompare(String(b.id))),
    subjects: [...input.subjects].sort((a, b) => a.slug.localeCompare(b.slug)),
    witnesses: [...input.witnesses].sort((a, b) => a.id.localeCompare(b.id)),
    assertions: [...input.assertions].sort((a, b) => a.id.localeCompare(b.id)),
    relations: [...input.relations].sort(
      (a, b) =>
        a.subjectSlug.localeCompare(b.subjectSlug) ||
        a.predicate.localeCompare(b.predicate) ||
        a.objectSlug.localeCompare(b.objectSlug),
    ),
    metrics: [...input.metrics].sort((a, b) => a.id.localeCompare(b.id)),
  }

  const digests = {
    profiles: await sha256Hex(canonicalJson(payload.profiles)),
    subjects: await sha256Hex(canonicalJson(payload.subjects)),
    witnesses: await sha256Hex(canonicalJson(payload.witnesses)),
    assertions: await sha256Hex(canonicalJson(payload.assertions)),
    relations: await sha256Hex(canonicalJson(payload.relations)),
    metrics: await sha256Hex(canonicalJson(payload.metrics)),
  }

  const counts: EtnosBundleCounts = {
    subjects: payload.subjects.length,
    witnesses: payload.witnesses.length,
    assertions: payload.assertions.length,
    relations: payload.relations.length,
    metrics: payload.metrics.length,
  }

  const manifest: EtnosBundleManifest = {
    format: 'etnos-bundle',
    version: 1,
    origin: input.origin.replace(/\/+$/, ''),
    scope: input.scope,
    communityId: input.communityId,
    paidSafe: input.paidSafe,
    createdAt: input.createdAt,
    keyId: input.keyId,
    profiles: payload.profiles.map((p) => String(p.id)),
    counts,
    digests,
  }

  const value = await hmacSha256Hex(input.secret, canonicalJson(manifest))

  return {
    manifest,
    payload,
    signature: {
      algorithm: 'HMAC-SHA256',
      keyId: input.keyId,
      value,
    },
  }
}

export type VerifyBundleResult =
  | { valid: true; manifest: EtnosBundleManifest; counts: EtnosBundleCounts }
  | { valid: false; reason: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export async function verifyEtnosBundle(
  candidate: unknown,
  secret: string,
): Promise<VerifyBundleResult> {
  if (!secret) return { valid: false, reason: 'Signing secret is missing' }
  if (!isRecord(candidate)) return { valid: false, reason: 'Bundle must be a JSON object' }

  const { manifest, payload, signature } = candidate
  if (!isRecord(manifest) || !isRecord(payload) || !isRecord(signature)) {
    return { valid: false, reason: 'Bundle is missing manifest, payload, or signature' }
  }
  if (manifest.format !== 'etnos-bundle' || manifest.version !== 1) {
    return { valid: false, reason: 'Unsupported bundle format or version' }
  }
  if (
    signature.algorithm !== 'HMAC-SHA256' ||
    typeof signature.value !== 'string' ||
    !/^[0-9a-f]{64}$/.test(signature.value)
  ) {
    return { valid: false, reason: 'Invalid bundle signature format' }
  }
  if (typeof signature.keyId !== 'string' || signature.keyId !== manifest.keyId) {
    return { valid: false, reason: 'Signature keyId does not match manifest' }
  }

  const expectedSig = await hmacSha256Hex(secret, canonicalJson(manifest))
  if (!timingSafeEqualString(expectedSig, signature.value)) {
    return { valid: false, reason: 'Bundle signature verification failed' }
  }

  const digests = manifest.digests
  const counts = manifest.counts
  if (!isRecord(digests) || !isRecord(counts)) {
    return { valid: false, reason: 'Bundle manifest missing digests or counts' }
  }

  const sections = [
    'profiles',
    'subjects',
    'witnesses',
    'assertions',
    'relations',
    'metrics',
  ] as const

  for (const section of sections) {
    const list = payload[section]
    if (!Array.isArray(list)) {
      return { valid: false, reason: `Bundle payload section "${section}" must be an array` }
    }
    const expectedDigest = digests[section]
    if (typeof expectedDigest !== 'string' || !/^[0-9a-f]{64}$/.test(expectedDigest)) {
      return { valid: false, reason: `Invalid digest for section "${section}"` }
    }
    const actualDigest = await sha256Hex(canonicalJson(list))
    if (!timingSafeEqualString(actualDigest, expectedDigest)) {
      return { valid: false, reason: `Tampered payload detected in section "${section}"` }
    }
    if (section !== 'profiles' && counts[section] !== list.length) {
      return { valid: false, reason: `Count mismatch in section "${section}"` }
    }
  }

  return {
    valid: true,
    manifest: manifest as unknown as EtnosBundleManifest,
    counts: counts as unknown as EtnosBundleCounts,
  }
}

export async function unpackEtnosBundle(
  candidate: unknown,
  secret: string,
): Promise<{ manifest: EtnosBundleManifest; payload: EtnosBundlePayload }> {
  const checked = await verifyEtnosBundle(candidate, secret)
  if (!checked.valid) {
    throw new Error(checked.reason)
  }
  const bundle = candidate as EtnosBundle
  return {
    manifest: checked.manifest,
    payload: bundle.payload,
  }
}
