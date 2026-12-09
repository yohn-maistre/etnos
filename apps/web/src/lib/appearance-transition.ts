import { accentSeed, baseRoles, NIGHT_OCHRE } from './appearance-bases.ts'
import { contrast } from './appearance-color.ts'

export const THEME_SHIFT_MS = 30000
const channels = (s: string) =>
  [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16))
export function mixColor(a: string, b: string, t: number) {
  const end = channels(b)
  return (
    '#' +
    channels(a)
      .map((n, i) =>
        Math.round(n + (end[i] - n) * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
const surfaceKeys = [
  '--page-ground',
  '--reading-surface',
  '--background',
  '--card',
  '--popover',
  '--secondary',
  '--muted',
  '--sidebar',
] as const
/** Intermediate palettes, with AAA body contrast (>= 7.0) and AA secondary/accent contrast (>= 4.5) guarded at every step. */
export function themeFrame(
  base: string,
  fromDark: boolean,
  progress: number,
  accent: string,
) {
  const t = Math.max(0, Math.min(1, progress))
  const d = fromDark ? 1 - t : t
  let roles: Record<string, string>
  let rawBrand: string
  let rawDestructive: string
  let rawSuccess: string

  if (base === 'graphite') {
    const day = baseRoles('graphite', false)
    const plum = baseRoles('catatan', true)
    const night = baseRoles('graphite', true)
    const dayAccent = accentSeed(accent, base, false)
    const nightAccent = accentSeed(accent, base, true)
    if (d <= 0.5) {
      const u = d * 2
      roles = Object.fromEntries(
        Object.keys(day).map((key) => [
          key,
          mixColor(day[key as keyof typeof day], plum[key as keyof typeof plum], u),
        ]),
      )
      rawBrand = mixColor(dayAccent, NIGHT_OCHRE, u)
      rawDestructive = mixColor('#b4283e', '#ff9b9e', u)
      rawSuccess = mixColor('#336c4d', '#a3cfb1', u)
    } else {
      const u = (d - 0.5) * 2
      roles = Object.fromEntries(
        Object.keys(plum).map((key) => [
          key,
          mixColor(plum[key as keyof typeof plum], night[key as keyof typeof night], u),
        ]),
      )
      rawBrand = mixColor(NIGHT_OCHRE, nightAccent, u)
      rawDestructive = '#ff9b9e'
      rawSuccess = '#a3cfb1'
    }
  } else {
    const from = baseRoles(base, fromDark),
      to = baseRoles(base, !fromDark)
    roles = Object.fromEntries(
      Object.keys(from).map((key) => [
        key,
        mixColor(from[key as keyof typeof from], to[key as keyof typeof to], t),
      ]),
    )
    rawBrand = mixColor(accentSeed(accent, base, fromDark), accentSeed(accent, base, !fromDark), t)
    rawDestructive = mixColor(fromDark ? '#ff9b9e' : '#b4283e', fromDark ? '#b4283e' : '#ff9b9e', t)
    rawSuccess = mixColor(fromDark ? '#a3cfb1' : '#336c4d', fromDark ? '#336c4d' : '#a3cfb1', t)
  }

  const anchor = roles['--reading-surface']
  const safeInk =
    contrast('#000000', anchor) >= contrast('#ffffff', anchor)
      ? '#000000'
      : '#ffffff'
  // Keep every surface outside the mid-luminance dead zone so body text always clears 7.0:1 (AAA).
  const surfaceBackstop =
    safeInk === '#000000' ? '#ffffff' : base === 'graphite' ? '#1c0b14' : '#000000'
  for (const key of surfaceKeys) {
    const original = roles[key]
    for (
      let step = 0;
      contrast(safeInk, roles[key]) < 7.05 && step <= 100;
      step++
    )
      roles[key] = mixColor(original, surfaceBackstop, step / 100)
  }
  const readable = (candidate: string, min: number) =>
    surfaceKeys.every((key) => contrast(candidate, roles[key]) >= min)
  const liftColor = (seed: string, min: number) => {
    if (readable(seed, min)) return seed
    for (let step = 1; step <= 100; step++) {
      const candidate = mixColor(seed, safeInk, step / 100)
      if (readable(candidate, min)) return candidate
    }
    return safeInk
  }
  roles['--foreground'] = liftColor(roles['--foreground'], 7.0)
  roles['--muted-foreground'] = liftColor(roles['--muted-foreground'], 4.5)
  roles['--brand'] = liftColor(rawBrand, 4.5)
  roles['--brand-foreground'] =
    contrast(roles['--brand'], '#ffffff') >=
    contrast(roles['--brand'], '#000000')
      ? '#ffffff'
      : '#000000'
  roles['--brand-soft'] = roles['--secondary']
  roles['--destructive'] = liftColor(rawDestructive, 4.5)
  roles['--cx-success'] = liftColor(rawSuccess, 4.5)
  return roles
}
