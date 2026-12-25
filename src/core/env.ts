/**
 * Deployment settings are named ETNOS_*. The project was first called Strata, and a deployment set up then still
 * has its vars and secrets under STRATA_* names, so each ETNOS_ name falls back to the STRATA_ name of the same
 * setting. An ETNOS_ value, when set, wins. Bindings and other names pass through unchanged.
 */
export type EtnosEnv<T> = { [K in keyof T as K extends `STRATA_${infer R}` ? `ETNOS_${R}` : K]: T[K] }

const OLD = 'STRATA_', NEW = 'ETNOS_'

/** A copy of env with every STRATA_X also readable as ETNOS_X. */
export function etnosEnv<T extends object>(env: T): EtnosEnv<T> {
  const source = env as Record<string, unknown>, out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(source)) {
    if (!key.startsWith(OLD)) out[key] = value
    else if (source[NEW + key.slice(OLD.length)] === undefined) out[NEW + key.slice(OLD.length)] = value
  }
  return out as EtnosEnv<T>
}

/** Parse one or more comma-separated operator DIDs, trimmed, deduplicated, and preserving order. */
export function stewardDids(raw?: string): string[] {
  if (!raw) return []
  return [...new Set(raw.split(',').map((s) => s.trim()).filter(Boolean))]
}

export const DEFAULT_TIMEZONE = 'Asia/Jayapura'

export type EtnosMode = 'home' | 'node'

/** Validate an IANA timezone name using Intl.DateTimeFormat, falling back to Asia/Jayapura. */
export function etnosTimezone(env?: Record<string, unknown> | string | null): string {
  let raw: unknown
  if (typeof env === 'string') {
    raw = env
  } else if (env && typeof env === 'object') {
    raw = env.ETNOS_TIMEZONE ?? env.STRATA_TIMEZONE
  }
  if (typeof raw !== 'string') return DEFAULT_TIMEZONE
  const trimmed = raw.trim()
  if (!trimmed) return DEFAULT_TIMEZONE
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed })
    return trimmed
  } catch {
    return DEFAULT_TIMEZONE
  }
}

/** Format an epoch millisecond timestamp as YYYY-MM-DD in the given IANA timezone. */
export function dayInTimezone(ms: number, timeZone = DEFAULT_TIMEZONE): string {
  const tz = etnosTimezone(timeZone)
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(ms)
  const map: Record<string, string> = {}
  for (const p of parts) map[p.type] = p.value
  return `${map.year}-${map.month}-${map.day}`
}

function zonedOffsetMs(ms: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(ms)
  const map: Record<string, number> = {}
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = Number(p.value)
  }
  const asUtc = Date.UTC(map.year, map.month - 1, map.day, map.hour === 24 ? 0 : map.hour, map.minute, map.second)
  return asUtc - ms
}

function localMidnightUtcMs(year: number, month: number, day: number, timeZone: string): number {
  const guess = Date.UTC(year, month - 1, day, 0, 0, 0)
  const first = guess - zonedOffsetMs(guess, timeZone)
  return guess - zonedOffsetMs(first, timeZone)
}

/** Compute exact UTC millisecond bounds [startMs, endMs) for one YYYY-MM-DD calendar day in any IANA timezone. */
export function dayRangeUtcMs(day: string, timeZone = DEFAULT_TIMEZONE): { startMs: number; endMs: number } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    throw new RangeError('Format tanggal harus YYYY-MM-DD')
  }
  const [y, mo, d] = day.split('-').map(Number)
  const utcMidnight = Date.UTC(y, mo - 1, d)
  if (!Number.isFinite(utcMidnight)) throw new RangeError('Tanggal tidak valid')
  const check = new Date(utcMidnight)
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    throw new RangeError('Tanggal tidak valid')
  }
  const tz = etnosTimezone(timeZone)
  const startMs = localMidnightUtcMs(y, mo, d, tz)
  const endMs = localMidnightUtcMs(y, mo, d + 1, tz)
  return { startMs, endMs }
}

/** Resolve runtime mode ('home' | 'node') from CLI flags (--mode=node) or ETNOS_MODE env var. */
export function etnosMode(env?: Record<string, unknown> | null, argv?: readonly string[]): EtnosMode {
  if (argv) {
    for (let i = 0; i < argv.length; i++) {
      const arg = argv[i]
      if (arg.startsWith('--mode=')) {
        const val = arg.slice('--mode='.length).trim().toLowerCase()
        if (val === 'node') return 'node'
        if (val === 'home') return 'home'
      } else if (arg === '--mode' && i + 1 < argv.length) {
        const val = argv[i + 1].trim().toLowerCase()
        if (val === 'node') return 'node'
        if (val === 'home') return 'home'
      }
    }
  }
  const raw = env ? (env.ETNOS_MODE ?? env.STRATA_MODE) : undefined
  if (typeof raw === 'string' && raw.trim().toLowerCase() === 'node') return 'node'
  return 'home'
}

/** Honest custody ring default for the running node mode: 1A on hosted ETNOS Home, 1B on self-hosted Node Aksara. */
export function custodyRingForMode(mode: EtnosMode): '1A' | '1B' {
  return mode === 'node' ? '1B' : '1A'
}
