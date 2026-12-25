/**
 * The `*.etnos.space` and custom-domain dispatcher (Wave B2/B3). Active when ETNOS_SITUS_SUBDOMAINS is "on".
 * Setup steps for wildcard subdomains and Cloudflare for SaaS custom hostnames live in docs/ops/situs-subdomains.md.
 *
 * For a request to <name>.etnos.space (or a registered custom domain):
 * - /.well-known/atproto-did is answered by the identity host on zone subdomains, because the same name is also an AT handle;
 * - www goes to the main address;
 * - a reserved name (the identity host's list, one list for both) or an invalid one is 404;
 * - / serves the lembaga's published Situs, or redirects to the lembaga page when it has none;
 * - the stylesheet, the Situs fonts and the two image paths a Situs uses are served so the page works there;
 * - everything else is 404.
 * It returns null for any host that is neither under the zone nor a registered custom domain, so the caller handles it as before.
 */
import { RESERVED_LABELS, labelForHost } from '../../packages/pds/src/host/handles.ts'
import { SITUS_STYLE_PATH } from './situs-render.ts'

export type DispatchPageOpts = { subpath?: '' | 'karya' | 'pustaka' | 'kontak'; lang?: 'id' | 'en' }

export type DispatchDeps = {
  enabled: boolean
  /** The domain whose first-level names are handles and Situs addresses, for example etnos.space. */
  zone: string
  /** The main ETNOS origin, for www and for the lembaga page fallback. */
  origin: string
  /** The identity host (a service binding), for /.well-known/atproto-did. Without it that path is 404. */
  identity?: (request: Request) => Promise<Response>
  /** The published Situs page for a name, or null when there is none. */
  page: (name: string, opts?: DispatchPageOpts) => Promise<Response | null>
  /** The lembaga id behind a name, when a lembaga holds it but has not published. */
  lembaga: (name: string) => Promise<string | null>
  css: () => Response
  /** A static file of the web app (the Situs fonts). */
  asset: (path: string) => Promise<Response>
  /** An anonymous read of a public image path (/v1/media/<id> or /v1/groups/<id>/logo). */
  image: (path: string) => Promise<Response>
  /** External custom domain lookup & page render (Cloudflare for SaaS, Wave B2). Returns null for unregistered hosts. */
  customHost?: {
    lookup: (host: string) => Promise<{ groupId: string; published: boolean } | null>
    page: (host: string, opts?: DispatchPageOpts) => Promise<Response | null>
  }
}

const text = (status: number, body: string, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers } })

function serveSitusAsset(path: string, deps: DispatchDeps): Promise<Response> | Response | null {
  if (path === SITUS_STYLE_PATH) return deps.css()
  if (/^\/fonts\/situs\/[a-z0-9-]+\.woff2$/.test(path)) return deps.asset(path)
  if (/^\/v1\/media\/[0-9a-f-]{36}$/.test(path) || /^\/v1\/groups\/[0-9A-Za-z-]{1,64}\/logo$/.test(path)) return deps.image(path)
  return null
}

function matchSubpage(pathname: string): '' | 'karya' | 'pustaka' | 'kontak' | null {
  if (pathname === '/' || pathname === '') return ''
  const clean = pathname.replace(/\/+$/, '')
  if (clean === '/karya') return 'karya'
  if (clean === '/pustaka') return 'pustaka'
  if (clean === '/kontak') return 'kontak'
  return null
}

/** The name a host stands for under the zone: a label, '' for the zone itself or another host, null for an invalid name. */
export function subdomainOf(host: string, zone: string): string | '' | null {
  const h = host.toLowerCase().replace(/:\d+$/, ''),
    z = zone.toLowerCase()
  if (h === z || !h.endsWith('.' + z)) return ''
  return labelForHost(h, z)
}

export async function dispatchSubdomain(request: Request, deps: DispatchDeps): Promise<Response | null> {
  if (!deps.enabled) return null
  const url = new URL(request.url),
    host = url.hostname.toLowerCase().replace(/:\d+$/, ''),
    zone = deps.zone.toLowerCase(),
    label = subdomainOf(host, zone),
    lang: 'id' | 'en' = url.searchParams.get('lang') === 'en' ? 'en' : 'id'
  if (label === '') {
    // External custom domain (Cloudflare for SaaS): serve only if registered to a public lembaga's Situs.
    if (host === zone || !deps.customHost) return null
    const info = await deps.customHost.lookup(host)
    if (!info) return null
    if (request.method !== 'GET' && request.method !== 'HEAD') return text(405, 'Method not allowed', { allow: 'GET, HEAD' })
    const asset = serveSitusAsset(url.pathname, deps)
    if (asset) return asset
    const subpath = matchSubpage(url.pathname)
    if (subpath === null) return text(404, 'Not found')
    const page = await deps.customHost.page(host, { subpath, lang })
    if (page) return page
    return new Response(null, { status: 302, headers: { location: deps.origin + '/groups/' + encodeURIComponent(info.groupId), 'cache-control': 'no-store' } })
  }
  if (label === null) return text(404, 'Not found')
  if (url.pathname === '/.well-known/atproto-did') return deps.identity ? deps.identity(request) : text(404, 'Not found')
  if (label === 'www') return new Response(null, { status: 301, headers: { location: deps.origin + url.pathname + url.search, 'cache-control': 'public, max-age=3600' } })
  if (RESERVED_LABELS.has(label)) return text(404, 'Not found')
  if (request.method !== 'GET' && request.method !== 'HEAD') return text(405, 'Method not allowed', { allow: 'GET, HEAD' })
  const asset = serveSitusAsset(url.pathname, deps)
  if (asset) return asset
  const subpath = matchSubpage(url.pathname)
  if (subpath === null) return text(404, 'Not found')
  const page = await deps.page(label, { subpath, lang })
  if (page) return page
  const lembaga = await deps.lembaga(label)
  if (lembaga) return new Response(null, { status: 302, headers: { location: deps.origin + '/groups/' + encodeURIComponent(lembaga), 'cache-control': 'no-store' } })
  return text(404, 'Not found')
}
