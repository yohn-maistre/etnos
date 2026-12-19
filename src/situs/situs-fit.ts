/**
 * Zero-inline-style whole-word headline fitter for Situs pages.
 * Uses precomputed glyph advance widths (situs-font-metrics.json) to split a title into 1 to 3 whole-word
 * lines and emits CSS classes from an 80-step geometric ladder (4% apart, rounded up so text never overflows).
 */
import metricsJson from './situs-font-metrics.json' with { type: 'json' }
import type { DisplayFontKey } from './situs-theme.ts'

const METRICS = metricsJson as Record<string, Record<string, number>>

export const EM_STEPS = 80
export const EM_BASE = 1.2
export const EM_RATIO = 1.04

export const CAP_STEPS = [96, 116, 128, 150, 200, 230, 420] as const
export type CapStep = (typeof CAP_STEPS)[number]
export const FILL_STEPS = [90, 92, 100] as const
export type FillStep = (typeof FILL_STEPS)[number]

/** Geometric ladder CSS classes (zero inline styles required on Situs HTML). */
export const EM_LADDER_CSS = [
  ...Array.from({ length: EM_STEPS }, (_, i) => `.em-${i}{--em:${(EM_BASE * Math.pow(EM_RATIO, i)).toFixed(3)}}`),
  ...CAP_STEPS.map((c) => `.cap-${c}{--cap:${c}px}`),
  ...FILL_STEPS.map((f) => `.fill-${f}{--fill:${(f / 100).toFixed(2)}}`),
].join('')

/** Returns the smallest ladder index whose --em value is >= targetEm (rounds up to prevent overflow). */
export function emClassFor(targetEm: number): string {
  const safe = Math.max(EM_BASE, targetEm)
  const rawIdx = Math.ceil(Math.log(safe / EM_BASE) / Math.log(EM_RATIO))
  const idx = Math.max(0, Math.min(EM_STEPS - 1, rawIdx))
  return `em-${idx}`
}

export function emOf(face: DisplayFontKey | 'geist', text: string, track = 0): number {
  const table = METRICS[face] ?? METRICS.schibsted
  let total = 0
  for (const ch of text) total += (table[ch] ?? 0.55) + track
  return Math.max(0.5, total)
}

export type FitOptions = {
  track?: number
  upper?: boolean
  maxLines?: number
  cap?: CapStep
  fill?: FillStep
  minPhone?: number
}

export type FitResult = {
  lines: string[]
  em: number
  className: string
}

function splitWords(words: string[], parts: number): string[][] {
  if (parts <= 1 || words.length <= 1) return [[words.join(' ')]]
  const out: string[][] = []
  for (let i = 1; i <= words.length - parts + 1; i++) {
    const head = words.slice(0, i).join(' ')
    for (const rest of splitWords(words.slice(i), parts - 1)) {
      out.push([head, ...rest])
    }
  }
  return out
}

/**
 * Chooses whole-word line breaks (never breaking inside a word) maximizing display size on a 350px phone
 * measure while keeping the count within maxLines. Single huge words are still kept intact on one line.
 */
export function fitName(name: string, face: DisplayFontKey, opts: FitOptions = {}): FitResult {
  const { track = 0, upper = false, maxLines = 3, cap = 200, fill = 100, minPhone = 34 } = opts
  const clean = name.trim().replace(/\s+/g, ' ') || 'Lembaga'
  const words = (upper ? clean.toUpperCase() : clean).split(' ')
  const limit = Math.max(1, Math.min(maxLines, words.length))
  // Guard combinatorial blowup on extraordinarily long names by greedily wrapping when > 7 words.
  let candidates: string[][]
  if (words.length > 7) {
    const per = Math.ceil(words.length / limit)
    const greedy: string[] = []
    for (let i = 0; i < words.length; i += per) greedy.push(words.slice(i, i + per).join(' '))
    candidates = [greedy]
  } else {
    candidates = []
    for (let k = 1; k <= limit; k++) candidates.push(...splitWords(words, k))
  }
  let best: { lines: string[]; em: number; score: number } | null = null
  const fillFrac = fill / 100
  for (const lines of candidates) {
    const em = Math.max(...lines.map((l) => emOf(face, l, track))) * 1.03
    const phone = (350 / em) * fillFrac
    const score = Math.min(phone, cap) - (lines.length - 1) * 6 - (phone < minPhone ? 100 : 0)
    if (!best || score > best.score) best = { lines, em, score }
  }
  const picked = best ?? { lines: [upper ? clean.toUpperCase() : clean], em: emOf(face, clean, track) * 1.03 }
  return {
    lines: picked.lines,
    em: picked.em,
    className: `${emClassFor(picked.em)} cap-${cap} fill-${fill}`,
  }
}
