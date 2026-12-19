/** Anonymous public edge cache policy for Cloudflare Workers Free headroom.
 *
 * Hard privacy invariant:
 * - Only GET requests carrying NEITHER Cookie NOR Authorization headers may touch the cache.
 * - Only explicitly allowlisted public read-only endpoints (JSON, and public post images) are eligible.
 * - Responses that are non-200 or carry Set-Cookie are never stored.
 * - Authenticated callers ALWAYS bypass both cache lookup and cache write. */

export type CacheRule = {
  ttl: number
}

const PUBLIC_GET_PATTERNS: Array<{ match: (path: string) => boolean; ttl: number }> = [
  { match: (p) => p === '/v1/entri' || /^\/v1\/entri\/[-a-z0-9]{1,120}(\/polls)?$/.test(p), ttl: 90 },
  { match: (p) => p === '/v1/contexts' || p === '/v1/contexts/catalogue' || /^\/v1\/contexts\/[-a-z0-9]{1,120}$/.test(p), ttl: 120 },
  { match: (p) => p === '/v1/wiki/discover' || p === '/v1/wiki/growing' || p === '/v1/wiki/gaps' || p === '/v1/kios/rules', ttl: 60 },
  { match: (p) => p === '/v1/aksara/jadwal' || p === '/v1/aksara/desk', ttl: 60 },
  { match: (p) => p === '/v1/peta-kata' || p === '/v1/peta-kata/concepts' || /^\/v1\/peta-kata\/bahasa\/[a-z0-9]{8}(\/sumber)?$/.test(p) || p === '/v1/local-contexts', ttl: 90 },
  { match: (p) => p === '/v1/peta-kata/semantic', ttl: 120 },
  { match: (p) => p === '/v1/search/semantic' || /^\/v1\/posts\/[0-9a-f-]{36}\/related-public$/.test(p), ttl: 30 },
  { match: (p) => p === '/v1/feed/page', ttl: 30 },
  // The first-load bundle (src/core/bootstrap.ts) and the Kamus marks of the posts it lists: for a visitor they are
  // the same answer as the feed's, so they keep the feed's lifetime.
  { match: (p) => p === '/v1/bootstrap' || p === '/v1/kamus/annotate', ttl: 30 },
  { match: (p) => p === '/v1/bootstrap/explore', ttl: 60 },
  { match: (p) => p === '/v1/communities' || p === '/v1/wiki' || /^\/v1\/wiki\/[0-9a-f-]{36}$/.test(p), ttl: 60 },
  { match: (p) => p === '/v1/events', ttl: 60 },
  { match: (p) => p === '/v1/capabilities', ttl: 300 },
  // Public Tanah Papua sky weather summary (src/knowledge/sky.ts): fixed coordinates, cached 30 minutes at edge.
  { match: (p) => p === '/v1/sky', ttl: 1800 },
  // Cetak books (src/cetak/) are always built as a visitor reads them, so one copy serves every visitor.
  { match: (p) => /^\/v1\/cetak\/(kamus|cerita|marga|suku)\/[-a-z0-9]{1,120}$/.test(p), ttl: 60 },
  // Silsilah reads (src/silsilah/): a visitor sees a restricted story only as its mark; members bypass the cache.
  { match: (p) => /^\/v1\/silsilah(\/(hal|nama|data)\/[-a-z0-9]{1,120}|\/jalur)?$/.test(p), ttl: 60 },
  // Privacy-proxied GIF search (src/posts/gif.ts): public catalog queries cached 10 minutes at edge.
  { match: (p) => p === '/v1/media/gif', ttl: 600 },
  // An image a visitor may see belongs to a public post (Media.response checks the post as the visitor). Members read
  // with their cookie and pass by. Kept short so a post that is hidden stops showing its image here within a minute.
  { match: (p) => /^\/v1\/media\/[0-9a-f-]{36}$/.test(p), ttl: 60 },
  // Without a session cookie the answer is always {actor:null}: the same for every visitor.
  { match: (p) => p === '/auth/me', ttl: 300 },
]

/** The anonymous reads a visitor's first load makes, emptied in this location after a write passes through it, so a
 * new post, a hidden one or a changed community shows here at once. Other locations follow within the TTL above. */
export const FIRST_LOAD_KEYS = ['/v1/bootstrap?roots=true&limit=30', '/v1/bootstrap/explore', '/v1/bootstrap/explore?shell=1', '/v1/feed/page?roots=true&limit=30', '/v1/communities', '/v1/wiki']

/** Returns the cache TTL (seconds) if and only if the request is strictly anonymous and allowlisted. */
export function publicCacheTtl(request: Request): number | null {
  if (request.method !== 'GET') return null
  if (request.headers.has('cookie') || request.headers.has('authorization')) return null
  const url = new URL(request.url)
  for (const rule of PUBLIC_GET_PATTERNS) {
    if (rule.match(url.pathname)) return rule.ttl
  }
  return null
}

/** Canonical anonymous cache key (no caller headers). */
export function publicCacheKey(request: Request): Request {
  const url = new URL(request.url)
  return new Request(url.origin + url.pathname + url.search, { method: 'GET' })
}

export type CacheStore = {
  match(key: Request): Promise<Response | undefined>
  put(key: Request, response: Response): Promise<void>
  delete?(key: Request): Promise<boolean>
}

/** After a write that worked (any method but GET and HEAD on /v1), drop this location's copies of the first-load reads. */
export async function purgeAfterWrite(request: Request, response: Response, cache: CacheStore): Promise<void> {
  if (request.method === 'GET' || request.method === 'HEAD' || !response.ok || !cache.delete) return
  const origin = new URL(request.url).origin
  await Promise.all(FIRST_LOAD_KEYS.map((path) => cache.delete!(new Request(origin + path, { method: 'GET' })).catch(() => false)))
}

/** Serve an anonymous public API read via edge cache; authenticated or non-allowlisted requests pass straight through. */
export async function cachedPublicApi(
  request: Request,
  cache: CacheStore,
  upstream: (req: Request) => Promise<Response>,
): Promise<Response> {
  const ttl = publicCacheTtl(request)
  if (ttl === null) return upstream(request)

  const key = publicCacheKey(request)
  const hit = await cache.match(key)
  if (hit) {
    const h = new Headers(hit.headers)
    h.set('x-etnos-edge-cache', 'HIT')
    // Only the edge keeps a copy. A browser that stored it would show the anonymous projection after sign-in.
    h.set('cache-control', 'no-store')
    return new Response(hit.body, { status: hit.status, headers: h })
  }

  // Forward a clean anonymous request so no ambient caller headers ever affect the cached projection.
  const anonReq = new Request(key.url, { method: 'GET', headers: { accept: 'application/json' } })
  const res = await upstream(anonReq)
  if (res.status !== 200 || res.headers.has('set-cookie')) return res

  const bodyBytes = await res.arrayBuffer()
  const storeHeaders = new Headers(res.headers)
  storeHeaders.set('cache-control', `public, max-age=${ttl}, s-maxage=${ttl}`)
  storeHeaders.set('x-etnos-edge-cache', 'MISS')
  const toCache = new Response(bodyBytes, { status: 200, headers: storeHeaders })
  await cache.put(key, toCache.clone())
  const toClient = new Headers(storeHeaders)
  toClient.set('cache-control', 'no-store')
  return new Response(bodyBytes, { status: 200, headers: toClient })
}
