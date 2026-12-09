/** Strict allowlist validation and tracking-parameter stripping for external GIF links.
 * Shared between the node and the browser GIF picker; keep free of browser-only APIs. */

const GIPHY_MEDIA_HOST = /^media\d*\.giphy\.com$/
const ALLOWED_EXTRA_HOSTS = new Set(['i.giphy.com', 'media.tenor.com', 'c.tenor.com'])
const ALLOWED_EXT = /\.(gif|webp)$/i

export function isGiphyMediaHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return GIPHY_MEDIA_HOST.test(host) || host === 'i.giphy.com'
}

export function isAllowedGifHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return isGiphyMediaHost(host) || ALLOWED_EXTRA_HOSTS.has(host)
}

/** Validate an HTTPS GIF/WebP URL against the strict host allowlist and strip all query/hash tracking parameters. */
export function cleanGifUrl(raw: unknown, giphyOnly = false): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u0020]/.test(trimmed)) return null
  const rawPath = trimmed.split(/[?#]/)[0] ?? ''
  if (/(^|\/)\.\.(\/|$)/.test(rawPath)) return null
  let u: URL
  try {
    u = new URL(trimmed)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
  const host = u.hostname.toLowerCase()
  if (giphyOnly ? !isGiphyMediaHost(host) : !isAllowedGifHost(host)) return null
  if (!ALLOWED_EXT.test(u.pathname) || u.pathname.includes('..')) return null
  u.search = ''
  u.hash = ''
  return u.href
}

export function isAllowedGifUrl(raw: unknown): boolean {
  return cleanGifUrl(raw, false) !== null
}

export function isGiphyMediaUrl(raw: unknown): boolean {
  return cleanGifUrl(raw, true) !== null
}
