/** Privacy-proxied GIF search via Giphy API.
 * Runs server-side with fixed headers so visitor IPs, cookies, and browser headers never reach Giphy.
 * Strips tracking parameters and validates every media URL against the strict Giphy CDN host allowlist. */
import { cleanGifUrl, isAllowedGifHost, isAllowedGifUrl, isGiphyMediaHost, isGiphyMediaUrl } from '../../apps/web/src/shared/gif-url.ts'

export { cleanGifUrl, isAllowedGifHost, isAllowedGifUrl, isGiphyMediaHost, isGiphyMediaUrl }

export type GifItem = {
  id: string
  title: string
  previewUrl: string
  url: string
  width: number
  height: number
}

export type GifSearchResult = {
  configured: boolean
  items: GifItem[]
}

export type GifCacheEntry = {
  value: GifSearchResult
  expiresAt: number
}

export type SearchGifsOptions = {
  key?: string
  fetcher?: typeof fetch
  now?: () => number
  timeoutMs?: number
  cache?: Map<string, GifCacheEntry>
}

export const GIF_CACHE_TTL_MS = 600 * 1000
const DEFAULT_TIMEOUT_MS = 4000
const MAX_CACHE_ENTRIES = 200
const defaultCache = new Map<string, GifCacheEntry>()

export function clearGifCache() {
  defaultCache.clear()
}

function normalizeQuery(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 80)
}

function parseDimension(raw: unknown, fallback: number): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN
  if (!Number.isFinite(n) || n <= 0 || n > 4096) return fallback
  return Math.round(n)
}

type GiphyImageVariant = {
  url?: unknown
  webp?: unknown
  width?: unknown
  height?: unknown
}

type GiphyRecord = {
  id?: unknown
  title?: unknown
  images?: {
    fixed_width_small?: GiphyImageVariant
    fixed_width?: GiphyImageVariant
    downsized_medium?: GiphyImageVariant
    downsized?: GiphyImageVariant
    original?: GiphyImageVariant
  }
}

function pickVariant(candidates: (GiphyImageVariant | undefined)[]): { url: string; width: number; height: number } | null {
  for (const variant of candidates) {
    if (!variant || typeof variant !== 'object') continue
    const clean = cleanGifUrl(variant.webp, true) ?? cleanGifUrl(variant.url, true)
    if (clean) {
      return {
        url: clean,
        width: parseDimension(variant.width, 200),
        height: parseDimension(variant.height, 200),
      }
    }
  }
  return null
}

function mapGiphyRecord(raw: unknown): GifItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as GiphyRecord
  const id = typeof r.id === 'string' ? r.id.trim().slice(0, 80) : ''
  if (!id || !r.images || typeof r.images !== 'object') return null
  const full = pickVariant([
    r.images.fixed_width,
    r.images.downsized_medium,
    r.images.downsized,
    r.images.original,
  ])
  if (!full) return null
  const preview = pickVariant([
    r.images.fixed_width_small,
    r.images.fixed_width,
    r.images.downsized_medium,
  ]) ?? full
  const title = typeof r.title === 'string' ? r.title.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 160) : ''
  return {
    id,
    title,
    previewUrl: preview.url,
    url: full.url,
    width: full.width,
    height: full.height,
  }
}

export async function searchGifs(query: string, opts: SearchGifsOptions = {}): Promise<GifSearchResult> {
  const key = typeof opts.key === 'string' ? opts.key.trim() : ''
  if (!key) return { configured: false, items: [] }

  const q = normalizeQuery(typeof query === 'string' ? query : '')
  const cacheKey = q.toLocaleLowerCase('en')
  const cache = opts.cache ?? defaultCache
  const now = (opts.now ?? (() => Date.now()))()
  const cached = cache.get(cacheKey)
  if (cached && cached.expiresAt > now) {
    return cached.value
  }

  const endpoint = q
    ? `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&limit=24&rating=g&lang=id`
    : `https://api.giphy.com/v1/gifs/trending?api_key=${encodeURIComponent(key)}&limit=24&rating=g`
  const fetcher = opts.fetcher ?? fetch
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS

  try {
    const response = await fetcher(endpoint, {
      method: 'GET',
      headers: { accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok) return { configured: true, items: [] }
    const payload = (await response.json()) as { data?: unknown }
    const list = Array.isArray(payload?.data) ? payload.data : []
    const items: GifItem[] = []
    for (const row of list) {
      const mapped = mapGiphyRecord(row)
      if (mapped) items.push(mapped)
      if (items.length >= 24) break
    }
    const value: GifSearchResult = { configured: true, items }
    if (cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value
      if (oldest !== undefined) cache.delete(oldest)
    }
    cache.set(cacheKey, { value, expiresAt: now + GIF_CACHE_TTL_MS })
    return value
  } catch {
    return { configured: true, items: [] }
  }
}
