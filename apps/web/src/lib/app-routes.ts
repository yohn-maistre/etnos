// Addresses of the shell (App.svelte): old addresses that moved, the tab a link opens, the page title, and the link
// clicks that the app handles itself. No component state lives here.
import { m } from '../paraglide/messages.js'
import { OBSERVATORY_NAME } from '../features/knowledge/observatory-name.ts'

// The old place and topic directories now live as sections of Jelajah.
export function directoryTarget(p:string,q:string){return p==='/topics'?'topik':p==='/contexts'&&!q.includes('create=true')?'tempat':''}
// Studio became the Dasbor (the internal note "dasbor"); its old addresses open the matching section.
const STUDIO:Record<string,string>={'/studio':'/dashboard','/studio/undangan':'/dashboard/undangan','/studio/laporan':'/dashboard/moderasi','/studio/pengaturan':'/dashboard/sistem'}
export const DASBOR=['angka','undangan','moderasi','aksara','konten','sistem']
export function commonsPath(value:string){return STUDIO[value]??(value==='/knowledge'?'/wiki':value.startsWith('/knowledge/')?'/wiki/notes/'+value.slice('/knowledge/'.length):value)}

// A link such as /communities/<id>?tab=kamus (from a language's Kamus) opens that tab of the community.
export function linkedTab(pathname: string, query: string) {
  if (!pathname.startsWith('/communities/')) return null
  const t = new URLSearchParams(query).get('tab')
  return t && ['discussion', 'events', 'wiki', 'kamus', 'media', 'voices', 'offers', 'about', 'kelola'].includes(t) ? t : null
}

/** The title of the page at a path, for the header and the document title. */
export function pageHeading(path: string, communityTitle: string | undefined): string {
  const parts = path.split('/').filter(Boolean)
  return (
    parts[0] === 'dashboard'
      ? m.page_dashboard()
      : parts[0] === 'offers'
        ? m.page_offers()
      : parts[0] === 'knowledge'
        ? m.page_shared_notes()
        : parts[0] === 'agents'
      ? m.page_agents()
      : parts[0] === 'tentang'
        ? m.shell_nav_about()
      : parts[0] === 'gabung'
        ? m.page_invitation()
      : parts[0] === 'antrean'
        ? m.ic_title()
      : parts[0] === 'privasi'
        ? m.shell_privacy()
      : parts[0] === 'mulai'
        ? m.page_start()
      : path === '/komunitas/baru'
        ? m.create_comm_page_title()
      : path === '/lembaga/baru'
        ? m.create_lemb_page_title()
      : parts[0] === 'lini-masa'
        ? m.page_timeline()
      : parts[0] === 'voices'
        ? m.page_voices()
        : parts[0] === 'jadwal' || parts[0] === 'aksara'
          ? 'Aksara'
        : parts[0] === 'peta-kata'
          ? m.page_word_map()
        : parts[0] === 'silsilah'
          ? m.page_silsilah()
        : parts[0] === 'hari'
          ? m.chronicle_title()
        : parts[0] === 'news'
          ? m.page_news()
          : path === '/'
            ? m.shell_nav_home()
            : parts[0] === 'explore'
              ? m.shell_nav_explore()
              : parts[0] === 'communities'
                ? (communityTitle ?? m.shell_nav_communities())
                : parts[0] === 'wiki'
                  ? parts[1] === 'data' ? m.page_data_catalogue() : parts[1] === 'silsilah' ? m.page_silsilah() : OBSERVATORY_NAME
                  : parts[0] === 'saved'
                    ? m.shell_nav_saved()
                    : parts[0] === 'preferences'
                      ? m.shell_nav_settings()
                      : parts[0] === 'login'
                        ? m.shell_login()
                        : parts[0] === 'find'
                          ? m.page_search()
                          : parts[0] === 'square'
                            ? m.page_conversation()
                            : parts[0] === 'people'
                              ? m.page_profile()
                              : parts[0] === 'messages'
                                ? m.shell_nav_messages()
                                : parts[0] === 'notifications'
                                  ? m.shell_nav_activity()
                                  : parts[0] === 'groups'
                                    ? m.page_organisations()
                                    : parts[0] === 'work'
                                      ? m.page_public_work()
                                      : path === '/topics' || path === '/contexts'
                                        ? m.page_places_topics()
                                        : 'etnos'
  )
}

/** /gabung serves two links: a community founding link (token in the fragment) and an ETNOS invitation (?kode=). */
export function foundingLink(search: string) {
  if (new URLSearchParams(search).has('kode')) return false
  if (location.hash.length > 1) return true
  try { return !!sessionStorage.getItem('etnos-founding-pending') } catch { return false }
}

/** The shell handles clicks on links to its own pages (AGENTS.md: a component that handles a click itself calls
 * preventDefault()). */
export function interceptLink(e: MouseEvent, navigate: (href: string) => void) {
  // A component that handled the click itself (for example the knowledge map opening a panel) wins.
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey)
    return
  const a = e.target instanceof Element ? e.target.closest('a') : null
  if (!a || a.target || a.hasAttribute('download')) return
  const u = new URL(a.href, location.href)
  if (
    u.origin !== location.origin ||
    u.pathname.startsWith('/auth/') ||
    u.pathname.startsWith('/oauth/') ||
    // A Situs is a server-rendered page of its own, not a route of this app.
    u.pathname.startsWith('/situs/')
  )
    return
  if (
    u.pathname === location.pathname &&
    u.search === location.search &&
    u.hash
  ) {
    // A link to a place on this page scrolls there and keeps the hash in the address. Left to the browser,
    // it fires popstate, which reloads the page and lands at the top.
    const target = document.getElementById(decodeURIComponent(u.hash.slice(1)))
    if (target && !e.defaultPrevented) {
      e.preventDefault()
      target.scrollIntoView()
      window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash)
    }
    return
  }
  e.preventDefault()
  navigate(u.pathname + u.search + u.hash)
}

