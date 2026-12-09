import { m } from '../paraglide/messages.js'
import { accentRoles, contrast } from './appearance-color'
import { bases, baseRoles, accentSeed, DEFAULT_ACCENT, DEFAULT_BASE } from './appearance-bases'
import { fontPairs, loadFontPair } from './font-pairs'
import {
  scheduledTheme,
  solarDarkness,
  twilightProgress,
  type ThemeMode,
} from './appearance-schedule'
import { themeFrame, THEME_SHIFT_MS } from './appearance-transition'
import { readStored, writeStored } from './device-storage.ts'
/** Presentation only. No identity, membership or institution preferences live here. */
export const palettes = [
  { id: 'sky', name: m.accent_sky(), color: DEFAULT_ACCENT },
  { id: 'catatan', name: m.base_catatan(), color: '#6b2550' },
  { id: 'tinta-danau', name: m.accent_lake_ink(), color: '#1f4e8c' },
  { id: 'lumut', name: m.accent_moss(), color: '#3d6a3f' },
  { id: 'oker-tua', name: m.accent_dark_ochre(), color: '#9a6b1f' },
  { id: 'senja', name: m.accent_dusk(), color: '#5b4b8a' },
  { id: 'laut-dalam', name: m.accent_deep_sea(), color: '#1e6a72' },
  { id: 'abstraksi', name: 'Abstraksi', color: '#b8b2c1' },
  { id: 'aksara', name: 'Aksara', color: '#aa8bd5' },
  { id: 'clay', name: m.accent_clay(), color: '#b7775c' },
  { id: 'sage', name: m.accent_leaf(), color: '#7b9287' },
  { id: 'neutral', name: m.accent_neutral(), color: '#8b8b95' },
  { id: 'sea', name: m.accent_sea(), color: '#6c9bab' },
  { id: 'ochre', name: m.accent_ochre(), color: '#bc945e' },
  { id: 'rose', name: m.accent_rose(), color: '#b9848a' },
] as const
const APPEARANCE_VERSION = 4
export const appearance = $state({
  theme: 'dark' as 'dark' | 'light',
  themeMode: 'clock' as ThemeMode,
  accent: DEFAULT_ACCENT,
  base: DEFAULT_BASE,
  texture: 'grain',
  textureStrength: 'soft',
  fontPair: 'geist',
  externalMedia: true,
})
let lastAppearance: {
  theme: 'light' | 'dark'
  mode: ThemeMode
  base: string
  accent: string
} | null = null
let stopShift: (() => void) | undefined

function clockProgress(base: string) {
  return base === 'graphite' ? twilightProgress() : solarDarkness()
}

export function applyAppearance() {
  if (!/^#[0-9a-f]{6}$/i.test(appearance.accent)) appearance.accent = DEFAULT_ACCENT
  if (!bases.some((b) => b.id === appearance.base)) appearance.base = DEFAULT_BASE
  const root = document.documentElement
  const previous = lastAppearance
  // Automatic mode follows the sun: inside twilight the palette is a calm blend
  // (including static snapshots under prefers-reduced-motion, without RAF flashing).
  const twilight = appearance.themeMode === 'clock' ? clockProgress(appearance.base) : null
  const blending = twilight !== null && twilight > 0.001 && twilight < 0.999
  const blendedFrame = blending
    ? themeFrame(appearance.base, false, twilight, appearance.accent)
    : null
  appearance.theme = blendedFrame
    ? contrast('#ffffff', blendedFrame['--reading-surface']) >
      contrast('#000000', blendedFrame['--reading-surface'])
      ? 'dark'
      : 'light'
    : scheduledTheme(appearance.themeMode)
  const dark = appearance.theme === 'dark'
  const shift =
    !blending &&
    previous &&
    previous.theme !== appearance.theme &&
    previous.mode === 'clock' &&
    appearance.themeMode === 'clock' &&
    previous.base === appearance.base &&
    previous.accent === appearance.accent &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  lastAppearance = {
    theme: appearance.theme,
    mode: appearance.themeMode,
    base: appearance.base,
    accent: appearance.accent,
  }
  stopShift?.()
  const finishTheme = () => {
    root.classList.toggle('dark', dark)
    root.dataset.commonsTheme = appearance.theme
    root.style.colorScheme = appearance.theme
    delete root.dataset.themeShifting
    for (const name of ['--destructive', '--cx-success'])
      root.style.removeProperty(name)
  }
  if (!shift) finishTheme()
  root.dataset.themeMode = appearance.themeMode
  if (!['none', 'grain', 'dither'].includes(appearance.texture))
    appearance.texture = 'grain'
  root.dataset.texture = appearance.texture
  if (!['soft', 'full'].includes(appearance.textureStrength))
    appearance.textureStrength = 'soft'
  root.dataset.textureStrength = appearance.textureStrength
  const pair =
    fontPairs.find((p) => p.id === appearance.fontPair) ?? fontPairs[0]
  appearance.fontPair = pair.id
  root.dataset.fontPair = pair.id
  root.style.setProperty('--font-sans', `'${pair.sans}', sans-serif`)
  root.style.setProperty('--font-editorial', `'${pair.serif}', Georgia, serif`)
  void loadFontPair(pair.id).catch(() => {
    /* Readable fallback on offline font loads. */
  })
  root.dataset.base = appearance.base
  const ramp = baseRoles(appearance.base, dark)
  for (const [name, value] of Object.entries(ramp))
    root.style.setProperty(name, value)
  const roles = accentRoles(accentSeed(appearance.accent, appearance.base, dark), dark, {
    background: ramp['--background'],
    raised: ramp['--secondary'],
  })
  root.style.setProperty('--brand', roles.ink)
  root.style.setProperty('--brand-foreground', roles.foreground)
  root.style.setProperty('--brand-soft', roles.soft)
  if (blendedFrame && twilight !== null) {
    root.dataset.twilight = twilight.toFixed(3)
    for (const [name, value] of Object.entries(blendedFrame))
      root.style.setProperty(name, value)
  } else delete root.dataset.twilight
  if (shift) {
    root.dataset.themeShifting = 'true'
    const start = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / THEME_SHIFT_MS)
      const eased = progress * progress * (3 - 2 * progress)
      for (const [name, value] of Object.entries(
        themeFrame(
          appearance.base,
          previous.theme === 'dark',
          eased,
          appearance.accent,
        ),
      ))
        root.style.setProperty(name, value)
      if (progress < 1) frame = requestAnimationFrame(tick)
      else {
        finishTheme()
        for (const [name, value] of Object.entries(
          baseRoles(appearance.base, dark),
        ))
          root.style.setProperty(name, value)
        root.style.setProperty('--brand', roles.ink)
        root.style.setProperty('--brand-foreground', roles.foreground)
        root.style.setProperty('--brand-soft', roles.soft)
        media.removeEventListener('change', reduce)
        stopShift = undefined
      }
    }
    tick(start)
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const reduce = () => {
      if (media.matches) {
        stopShift?.()
        finishTheme()
        applyAppearance()
      }
    }
    media.addEventListener('change', reduce, { once: true })
    stopShift = () => {
      cancelAnimationFrame(frame)
      media.removeEventListener('change', reduce)
      delete root.dataset.themeShifting
      stopShift = undefined
    }
  }
  try {
    writeStored('ui.appearance', JSON.stringify({ ...appearance, version: APPEARANCE_VERSION }))
  } catch {
    /* Optional presentation storage. */
  }
}
export function restoreAppearance() {
  try {
    const saved = JSON.parse(
      readStored('ui.appearance') ?? 'null',
    )
    const theme = saved?.theme ?? readStored('ui.theme')
    if (theme === 'light' || theme === 'dark') appearance.theme = theme
    if (['clock', 'light', 'dark'].includes(saved?.themeMode))
      appearance.themeMode = saved.themeMode
    else if (theme === 'light' || theme === 'dark') appearance.themeMode = theme
    // Version 4 makes Grafit the default base and dark-sky blue the default accent, with Catatan plum as the
    // automatic dawn/dusk waypoint; earlier saves move cleanly once.
    const current = saved?.version === APPEARANCE_VERSION
    if (current && /^#[0-9a-f]{6}$/i.test(saved?.accent)) appearance.accent = saved.accent
    if (current && bases.some((b) => b.id === saved?.base)) appearance.base = saved.base
    if (typeof saved?.externalMedia === 'boolean')
      appearance.externalMedia = saved.externalMedia
    if (fontPairs.some((p) => p.id === saved?.fontPair))
      appearance.fontPair = saved.fontPair
    if (['soft', 'full'].includes(saved?.textureStrength))
      appearance.textureStrength = saved.textureStrength
    if (['none', 'grain', 'dither'].includes(saved?.texture))
      appearance.texture = saved.texture
  } catch {
    /* Optional presentation storage. */
  }
  applyAppearance()
}
export function startAppearanceClock() {
  const sync = () => {
    if (document.hidden || appearance.themeMode !== 'clock') return
    const d = clockProgress(appearance.base)
    // Inside twilight, or just leaving it, re-blend; otherwise only flip.
    if ((d > 0.001 && d < 0.999) || document.documentElement.dataset.twilight)
      applyAppearance()
    else appearance.theme = scheduledTheme('clock')
  }
  const timer = setInterval(sync, 20000)
  document.addEventListener('visibilitychange', sync)
  window.addEventListener('pageshow', sync)
  return () => {
    stopShift?.()
    clearInterval(timer)
    document.removeEventListener('visibilitychange', sync)
    window.removeEventListener('pageshow', sync)
  }
}
