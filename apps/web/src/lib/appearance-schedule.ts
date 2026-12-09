import { darkness, julianDate, sunAltAz } from './sky-math.ts'
import { sitePlace } from './site-place.ts'

export type ThemeMode = 'clock' | 'light' | 'dark'

/**
 * 0 by day to 1 by night, from the sun over this deployment's place (not the
 * reader's location: nothing is requested from the device). Blends across
 * civil twilight, roughly forty minutes near the equator.
 */
export function solarDarkness(now = new Date()) {
  return darkness(
    sunAltAz(julianDate(now.getTime()), sitePlace.latitude, sitePlace.longitude)
      .alt,
  )
}

/**
 * Wider ~2-hour dawn/dusk transition for Grafit automatic mode: 0 above +15 deg
 * (full day), 0.5 right at the horizon (0 deg, peak warm plum), 1 below -15 deg
 * (full night). Near the equator the sun crosses this 30 deg band in roughly two hours.
 */
export function twilightProgress(now = new Date()) {
  const alt = sunAltAz(
    julianDate(now.getTime()),
    sitePlace.latitude,
    sitePlace.longitude,
  ).alt
  const u = Math.max(0, Math.min(1, (15 - alt) / 30))
  return u * u * (3 - 2 * u)
}

export function scheduledTheme(
  mode: ThemeMode,
  now = new Date(),
): 'light' | 'dark' {
  if (mode !== 'clock') return mode
  return solarDarkness(now) >= 0.5 ? 'dark' : 'light'
}
