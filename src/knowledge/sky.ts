/** Public weather summary for Tanah Papua places from Open-Meteo.
 * Coordinates come from fixed Tanah Papua place records only; no visitor IP,
 * browser location or caller headers ever cross this boundary. */
import placesData from '../catalogues/tanah-papua-places.json' with { type: 'json' }

export type SkyCondition = 'clear' | 'partly-cloudy' | 'cloudy' | 'mist' | 'rain' | 'storm'

export type SkyPlace = {
  key: string
  label: string
  latitude: number
  longitude: number
}

export type SkySummary =
  | {
      ok: true
      place: SkyPlace
      condition: SkyCondition
      tempC: number
      cloudCover: number
      isDay: boolean
      /** Rain in the last hour, millimetres. */
      precipMm: number
      /** Wind at 10 m, km/h, and the compass bearing it blows from. */
      windKmh: number
      windFromDeg: number
      fetchedAt: number
    }
  | {
      ok: false
      place: SkyPlace
    }

export const SKY_CACHE_TTL_MS = 1800 * 1000
const DEFAULT_TIMEOUT_MS = 3500

export const DEFAULT_SKY_PLACE: SkyPlace = {
  key: 'jayapura',
  label: 'Jayapura',
  latitude: -2.5337,
  longitude: 140.7181,
}

/** Fixed hub coordinates for the seven wilayah adat and Jayapura. */
const CURATED_PLACES: Record<string, SkyPlace> = {
  jayapura: DEFAULT_SKY_PLACE,
  'mamta-tabi': { key: 'mamta-tabi', label: 'Jayapura', latitude: -2.5337, longitude: 140.7181 },
  meepago: { key: 'meepago', label: 'Enarotali', latitude: -3.9277, longitude: 136.3652 },
  'la-pago': { key: 'la-pago', label: 'Wamena', latitude: -4.0977, longitude: 138.9481 },
  'ha-anim': { key: 'ha-anim', label: 'Merauke', latitude: -8.4932, longitude: 140.4018 },
  domberai: { key: 'domberai', label: 'Manokwari', latitude: -0.8615, longitude: 134.062 },
  bomberai: { key: 'bomberai', label: 'Fakfak', latitude: -2.9264, longitude: 132.2961 },
  saireri: { key: 'saireri', label: 'Biak', latitude: -1.1767, longitude: 136.082 },
}

type CataloguePlace = { slug: string; title: string; latitude: number; longitude: number }
const CATALOGUE_PLACES = (placesData as { places?: Record<string, CataloguePlace> }).places ?? {}

/** Resolve a Tanah Papua place slug to fixed coordinates, defaulting to Jayapura. */
export function resolveSkyPlace(slug?: string | null): SkyPlace {
  const key = typeof slug === 'string' ? slug.trim().toLowerCase() : ''
  if (!key || key === 'tanah-papua') return DEFAULT_SKY_PLACE
  const curated = CURATED_PLACES[key]
  if (curated) return curated
  const entry = CATALOGUE_PLACES[key]
  if (
    entry &&
    typeof entry.title === 'string' &&
    Number.isFinite(entry.latitude) &&
    Number.isFinite(entry.longitude)
  ) {
    return {
      key: entry.slug || key,
      label: entry.title,
      latitude: entry.latitude,
      longitude: entry.longitude,
    }
  }
  return DEFAULT_SKY_PLACE
}

/** Map Open-Meteo WMO weather_code and cloud_cover (0..100) to a compact sky condition. */
export function mapWmoCondition(weatherCode: number, cloudCover: number): SkyCondition {
  const code = Math.trunc(weatherCode)
  const cloud = Number.isFinite(cloudCover) ? cloudCover : 0
  if (code === 95 || code === 96 || code === 99) return 'storm'
  if (
    (code >= 51 && code <= 57) ||
    (code >= 61 && code <= 67) ||
    (code >= 80 && code <= 82)
  ) {
    return 'rain'
  }
  if (code === 45 || code === 48) return 'mist'
  if (code === 3) return 'cloudy'
  if (code === 1 || code === 2) return 'partly-cloudy'
  if (code === 0) {
    if (cloud >= 75) return 'cloudy'
    if (cloud >= 30) return 'partly-cloudy'
    return 'clear'
  }
  if (cloud >= 75) return 'cloudy'
  if (cloud >= 30) return 'partly-cloudy'
  return 'clear'
}

export function openMeteoUrl(place: SkyPlace): string {
  const lat = place.latitude.toFixed(4)
  const lon = place.longitude.toFixed(4)
  return `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=weather_code,temperature_2m,cloud_cover,is_day,precipitation,wind_speed_10m,wind_direction_10m&timezone=Asia%2FJayapura`
}

/** A finite number clamped to [min, max], or the fallback; Open-Meteo may omit optional fields. */
function finiteOr(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.round(Math.max(min, Math.min(max, value)) * 10) / 10
}

type CacheEntry = {
  value: Extract<SkySummary, { ok: true }>
  expiresAt: number
}

export type SkyOptions = {
  fetcher?: typeof fetch
  now?: () => number
  timeoutMs?: number
  ttlMs?: number
}

export class Sky {
  private fetcher: typeof fetch
  private now: () => number
  private timeoutMs: number
  private ttlMs: number
  private cache = new Map<string, CacheEntry>()

  constructor(options: SkyOptions = {}) {
    this.fetcher = options.fetcher ?? fetch
    this.now = options.now ?? (() => Date.now())
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.ttlMs = options.ttlMs ?? SKY_CACHE_TTL_MS
  }

  async read(slug?: string | null): Promise<SkySummary> {
    const place = resolveSkyPlace(slug)
    const now = this.now()
    const cached = this.cache.get(place.key)
    if (cached && cached.expiresAt > now) {
      return cached.value
    }
    try {
      const doFetch = this.fetcher
      const response = await doFetch(openMeteoUrl(place), {
        method: 'GET',
        headers: { accept: 'application/json' },
        redirect: 'manual',
        signal: AbortSignal.timeout(this.timeoutMs),
      })
      if (!response.ok) return { ok: false, place }
      const payload = (await response.json()) as {
        current?: {
          weather_code?: unknown
          temperature_2m?: unknown
          cloud_cover?: unknown
          is_day?: unknown
          precipitation?: unknown
          wind_speed_10m?: unknown
          wind_direction_10m?: unknown
        }
      }
      const cur = payload?.current
      if (
        !cur ||
        typeof cur.weather_code !== 'number' ||
        !Number.isFinite(cur.weather_code) ||
        typeof cur.temperature_2m !== 'number' ||
        !Number.isFinite(cur.temperature_2m) ||
        typeof cur.cloud_cover !== 'number' ||
        !Number.isFinite(cur.cloud_cover)
      ) {
        return { ok: false, place }
      }
      const cloudCover = Math.max(0, Math.min(100, Math.round(cur.cloud_cover)))
      const value: Extract<SkySummary, { ok: true }> = {
        ok: true,
        place,
        condition: mapWmoCondition(cur.weather_code, cloudCover),
        tempC: Math.round(cur.temperature_2m),
        cloudCover,
        isDay: cur.is_day === 1,
        precipMm: finiteOr(cur.precipitation, 0, 0, 200),
        windKmh: finiteOr(cur.wind_speed_10m, 0, 0, 300),
        windFromDeg: finiteOr(cur.wind_direction_10m, 0, 0, 360),
        fetchedAt: now,
      }
      this.cache.set(place.key, { value, expiresAt: now + this.ttlMs })
      return value
    } catch {
      return { ok: false, place }
    }
  }
}
