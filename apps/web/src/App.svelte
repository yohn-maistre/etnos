<script lang="ts">
  import {avatarTone} from './lib/avatar-tone'
  import NotificationHost from './components/NotificationHost.svelte'
  import { tandai } from './features/posts/tentang.svelte.ts'
  import { notify, notifyError, dismissNotifications } from './lib/notifications.svelte'
  import { tabScroll } from './lib/tab-scroll'
  import { onMount, tick, untrack } from 'svelte'
  import { SvelteURLSearchParams } from 'svelte/reactivity'
  import {
    Bookmark,
    BookOpen,
    X,
    Plus,
    ArrowUpRight,
    Share2,
    Send,
    Globe,
    LockKeyhole,
    ShieldCheck,
    RefreshCw,
    LoaderCircle,
    MessageCircle,
    MessagesSquare,
    ChevronRight,
    LogOut,
    MapPin,
    Link,
    Flag,
  } from '@lucide/svelte'
  import { pulse } from './lib/network.svelte'
  import { screens, preloadLink } from './lib/lazy-screens'
  import RouteProgress from './components/RouteProgress.svelte'
  import ContentSkeleton from './components/ContentSkeleton.svelte'
  import FeedRefresh from './features/posts/FeedRefresh.svelte'
  import NewsSection from './features/news/NewsSection.svelte'
  import { placeScope } from './features/maps/place-scope.svelte'
  import { homeFilter, setHomeFilter, homeFilterParams } from './features/posts/home-filter.svelte'
  import type PostComposer from './features/posts/PostComposer.svelte'
  import SkyStrip from './components/SkyStrip.svelte'
  import PostCard from './features/posts/PostCard.svelte'
  import PlatformShell from './components/PlatformShell.svelte'
  import { disablePush, renewPush } from './features/accounts/push'
  /** The node's copy of this device's push subscription is renewed once per visit. */
  let reportProfile = $state(false),
    reportCommunity = $state(false)
  // The search and report dialogs load the first time they open, then stay mounted so they can close gently.
  let searchUsed = $state(false),
    reportUsed = $state(false)
  $effect(() => {
    if (searchDialogOpen) searchUsed = true
    if (reportProfile || reportCommunity) reportUsed = true
  })
  let pushRenewed = false,
    firstRunShown = false
  import type {LabelCtx} from './features/community/CommunityLabels.svelte'
  import LandscapePrint from './components/LandscapePrint.svelte'
  import ThreadEnd from './features/posts/ThreadEnd.svelte'
  import { communityArtwork } from './lib/site-branding'
  import { hasSeenWelcome, rememberWelcome, safeBrowsePath, hasBootedThisSession, rememberBoot } from './features/accounts/welcome'
  import { entryRail } from './features/knowledge/entry-rail.svelte'
  import { contextRedirect, entryTab, isEntrySegment, isPageId } from './features/knowledge/entry-routes.ts'
  import { OBSERVATORY_NAME } from './features/knowledge/observatory-name.ts'
  import { m } from './paraglide/messages.js'
  import { videoEmbed, directVideo } from './lib/video-links'
  import {
    applyAppearance,
    restoreAppearance,
    startAppearanceClock,
  } from './lib/appearance.svelte'
  import {
    readWikiDraft,
    saveWikiDraft,
    removeWikiDraft,
    clearWikiDrafts,
  } from './features/knowledge/wiki/wiki-drafts'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  import { Textarea } from '$lib/components/ui/textarea/index.js'
  import { Label } from '$lib/components/ui/label/index.js'
  import { rememberLink } from './features/community/founding-links'
  import { kamus as kamusWords, setKamusViewer } from './features/kamus/kamus-posts.svelte.ts'
  import * as Card from '$lib/components/ui/card/index.js'
  import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js'
  import * as Dialog from '$lib/components/ui/dialog/index.js'
  import * as Tabs from '$lib/components/ui/tabs/index.js'
  import { Badge } from '$lib/components/ui/badge/index.js'
  import {
    request,
    setCsrf,
    ApiError,
    initials,
    type Actor,
    type Community,
    type Post,
    type Membership,
    type WikiPage,
    type Proposal,
    type Auth,
    type Capabilities,
    type ActivityInbox,
    type Bootstrap,
    writeCount,
  } from './lib/api'
  let searchQuery = $state(''),
    searchDialogOpen = $state(false),
    profileTab = $state('posts'),
    composeUrl = $state(''),
    composeKind = $state(''),
    profile = $state<Actor | null>(null)
  // The old place and topic directories now live as sections of Jelajah.
  function directoryTarget(p:string,q:string){return p==='/topics'?'topik':p==='/contexts'&&!q.includes('create=true')?'tempat':''}
  // Studio became the Dasbor (the internal note "dasbor"); its old addresses open the matching section.
  const STUDIO:Record<string,string>={'/studio':'/dashboard','/studio/undangan':'/dashboard/undangan','/studio/laporan':'/dashboard/moderasi','/studio/pengaturan':'/dashboard/sistem'}
  const DASBOR=['angka','undangan','moderasi','aksara','konten','sistem']
  function commonsPath(value:string){return STUDIO[value]??(value==='/knowledge'?'/wiki':value.startsWith('/knowledge/')?'/wiki/notes/'+value.slice('/knowledge/'.length):value)}
  const firstWelcome = location.pathname === '/' && !hasSeenWelcome()
  const initialBoot = location.pathname === '/' && (firstWelcome || !hasBootedThisSession())
  // The welcome screen opens at the first paint; its code loads alongside the first requests.
  if (initialBoot || location.pathname === '/login') void screens.welcome().catch(() => {})
  let bootExitTimer: ReturnType<typeof setTimeout> | undefined
  let authDialogOpen = $state(location.pathname === '/login' || initialBoot),
    authDialogMode = $state<'welcome' | 'login' | 'signup'>(initialBoot ? 'welcome' : new URLSearchParams(location.search).get('mode') === 'signup' ? 'signup' : 'login'),
    authSearch = $state(location.pathname === '/login' ? location.search : ''),
    authDialogError = $state(''),
    welcomeIntro = $state(initialBoot),
    authDialogLeaving = $state(false)
  // An old place, language or topic address opens the same entry under /wiki (the internal note "one-page-system" §3).
  {
    const moved = contextRedirect(location.pathname, location.search)
    if (moved) window.history.replaceState(window.history.state, '', moved + location.hash)
  }
  let path = $state(['/board', '/login', '/work'].includes(location.pathname) ? '/' : directoryTarget(location.pathname, location.search) ? '/explore' : commonsPath(location.pathname)),
    search = $state(location.pathname === '/login' ? '' : location.search),
    loading = $state(true),
    busy = $state(false),
    error = $state(''),
    errorStatus = $state(0)
  let auth = $state<Auth>({ actor: null, csrf: null, steward: false }),
    cap = $state<Capabilities | null>(null)
  let communities = $state<Community[]>([]),
    posts = $state<Post[]>([]),
    memberships = $state<Membership[]>([]),
    wiki = $state<WikiPage[]>([]),
    saved = $state<Post[]>([]),
    nextCursor = $state<string | null>(null)
  let following = $state<Actor[]>([])
  let selectedPost = $state<Post | null>(null),
    replies = $state<Post[]>([]),
    repliesCursor = $state<string | null>(null),
    selectedPage = $state<WikiPage | null>(null),
    proposals = $state<Proposal[]>([]),
    history = $state<
      { id: string; created: number; perspective: string; language: string }[]
    >([])
  let tab = $state(linkedTab(location.pathname, location.search) ?? 'discussion'),
    feedTab = $state<'new' | 'mine' | 'following'>('new'),
    handle = $state(''),
    publishingConsent = $state(false),
    inviteHandle = $state('')
  let modal = $state<
    null | 'compose' | 'community' | 'wiki' | 'proposal' | 'manage' | 'join'
  >(null)
  let composerApi = $state<PostComposer | null>(null)
  let wikiRequestKey = $state('')
  // A story started from a place lands in that place once published.
  // The entry a new post starts out about (Percakapan): an entry's address, or a context id, which is an alias of one.
  let composePlace = $state<{ id: string; title: string } | null>(null)
  let communityAdmission = $state<'open' | 'approval'>('open')
  let communityKind = $state('')
  // The three optional creation fields (CommunityLabels.svelte): Tentang apa atau di mana, Bahasa yang dipakai, Dikelola oleh.
  let communityAbout = $state<LabelCtx[]>([]),
    communityLanguages = $state<LabelCtx[]>([]),
    communityGroup = $state(''),
    labelsTick = $state(0)
  let composeState = $state({ dirty: false, busy: false, canSubmit: false }),
    discardDraft = $state(false)
  function closeModal() {
    if (modal === 'wiki' || modal === 'proposal') {
      if (busy) return
      if (wikiDirty) {
        discardDraft = true
        return
      }
    }
    if (modal === 'compose') {
      if (composeState.busy) return
      if (composeState.dirty) {
        discardDraft = true
        return
      }
    }
    modal = null
  }
  let text = $state(''),
    title = $state(''),
    description = $state(''),
    visibility = $state<Community['visibility'] | ''>(''),
    communityId = $state(''),
    citations = $state(''),
    language = $state('id'),
    perspective = $state(''),
    modalError = $state('')
  let wikiDraftPage = $state(''),
    wikiDraftOwner = $state(''),
    wikiBase = $state<string | null>(null),
    wikiBaseline = $state(''),
    wikiDraftStatus = $state(''),
    wikiRestored = $state(false)
  const wikiSignature = $derived(
    JSON.stringify({
      text,
      title,
      citations,
      language,
      perspective,
      communityId,
    }),
  )
  const wikiDirty = $derived(
    (modal === 'wiki' || modal === 'proposal') &&
      wikiSignature !== wikiBaseline,
  )
  const wikiConflict = $derived(
    modal === 'proposal' && wikiBase !== selectedPage?.revision_id,
  )
  $effect(() => {
    if (
      (modal === 'wiki' || modal === 'proposal') &&
      wikiDirty &&
      wikiDraftOwner &&
      wikiDraftOwner === auth.actor?.id
    ) {
      const draft = {
        page: wikiDraftPage,
        community: communityId,
        base: wikiBase,
        text,
        title,
        citations,
        language,
        perspective,
        requestKey: wikiRequestKey,
        saved: Date.now(),
      }
      wikiDraftStatus = saveWikiDraft(wikiDraftOwner, draft)
        ? m.app_draft_saved()
        : m.app_draft_unsaved()
    }
  })
  let previousDraftActor: string | undefined
  $effect(() => {
    const current = auth.actor?.id
    if (previousDraftActor && previousDraftActor !== current) {
      clearWikiDrafts(previousDraftActor)
      untrack(() => {
        if (modal === 'wiki' || modal === 'proposal') modal = null
      })
    }
    previousDraftActor = current
  })
  function forgetWikiDraft() {
    if (wikiDraftOwner && wikiDraftPage)
      removeWikiDraft(wikiDraftOwner, wikiDraftPage)
  }
  let joinRequests = $state<
      { actor_id: string; message: string; state: string }[]
    >([]),
    reports = $state<
      { id: string; post_id: string; reason: string; state: string }[]
    >([])
  let moderation = $state<{
    posts: {
      id: string
      text: string
      hidden: number
      locked: number
      pinned: number
    }[]
    events: {
      post_id: string
      action: string
      reason: string
      created: number
    }[]
  }>({ posts: [], events: [] })
  let unread = $state(0)
  let generation = 0
  const parts = $derived(path.split('/').filter(Boolean)),
    community = $derived(communities.find((c) => c.id === parts[1])),
    isMember = (id: string) => memberships.some((m) => m.community_id === id)
  const isSteward = (id: string) =>
    memberships.some(
      (m) => m.community_id === id && ['owner', 'moderator'].includes(m.role),
    )
  // The Kamus tab shows where a community has started a dictionary, and always for its stewards.
  let kamusStarted = $state<Record<string, boolean>>({}),
    periksaTick = $state(0)
  $effect(() => {
    const id = community?.id
    if (!id || id in kamusStarted) return
    kamusStarted[id] = false
    request<{ settings: { language: string }; counts: Record<string, number> }>('/v1/communities/' + encodeURIComponent(id) + '/kamus?limit=0', undefined, undefined, true)
      .then((k) => { kamusStarted[id] = !!k.settings.language })
      .catch(() => {})
  })
  // Kamus in posts: the reader's own settings (Mode belajar) follow who is signed in.
  $effect(() => setKamusViewer(auth.actor?.id ?? ''))
  const currentMembership = $derived(
    community
      ? memberships.find((m) => m.community_id === community.id)
      : undefined,
  )
  const displayPosts = $derived(
    path === '/saved'
      ? saved
      : feedTab === 'mine'
        ? posts.filter((p) => isMember(p.community_id))
        : posts,
  )
  const heading = $derived(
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
      : parts[0] === 'privasi'
        ? m.shell_privacy()
      : parts[0] === 'mulai'
        ? m.page_start()
      : parts[0] === 'lini-masa'
        ? m.page_timeline()
      : parts[0] === 'voices'
        ? m.page_voices()
        : parts[0] === 'jadwal' || parts[0] === 'aksara'
          ? 'Aksara'
        : parts[0] === 'peta-kata'
          ? m.page_word_map()
        : parts[0] === 'news'
          ? m.page_news()
          : path === '/'
            ? m.shell_nav_home()
            : parts[0] === 'explore'
              ? m.shell_nav_explore()
              : parts[0] === 'communities'
                ? (community?.title ?? m.shell_nav_communities())
                : parts[0] === 'wiki'
                  ? parts[1] === 'data' ? m.page_data_catalogue() : OBSERVATORY_NAME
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
                                        : 'ETNOS',
  )
  /** /gabung serves two links: a community founding link (token in the fragment) and an ETNOS invitation (?kode=). */
  function foundingLink() {
    if (new URLSearchParams(search).has('kode')) return false
    if (location.hash.length > 1) return true
    try { return !!sessionStorage.getItem('etnos-founding-pending') } catch { return false }
  }
  function fail(value: unknown) {
    notifyError(value)
  }
  // A link such as /communities/<id>?tab=kamus (from a language's Kamus) opens that tab of the community.
  function linkedTab(pathname: string, query: string) {
    if (!pathname.startsWith('/communities/')) return null
    const t = new URLSearchParams(query).get('tab')
    return t && ['discussion', 'events', 'wiki', 'kamus', 'media', 'voices', 'offers', 'about', 'kelola'].includes(t) ? t : null
  }
  function saveScroll() {
    window.history.replaceState(
      {
        ...window.history.state,
        etnosScroll: window.scrollY,
        etnosTab: tab,
        etnosProfileTab: profileTab,
        etnosFeed: feedTab,
      },
      '',
    )
  }
  function goBack() {
    saveScroll()
    if (window.history.state?.etnosDepth > 0) window.history.back()
    // Opened from outside: go one level up. The Ensiklopedia is a section of Jelajah.
    else navigate(path === '/wiki' ? '/explore' : path.startsWith('/wiki/') ? '/wiki' : '/')
  }
  function navigate(href: string) {
    const u = new URL(href, location.origin)
    u.pathname = commonsPath(u.pathname)
    const section = directoryTarget(u.pathname, u.search)
    if (section) {
      u.pathname = '/explore'
      u.search = ''
      u.hash = section
    }
    if (u.pathname === '/board') u.pathname = '/'
    const moved = contextRedirect(u.pathname, u.search)
    if (moved) {
      const m = new URL(moved, location.origin)
      u.pathname = m.pathname
      u.search = m.search
    }
    // Work between organisations is a filter on Beranda, not a page of its own.
    if (u.pathname === '/work') {
      setHomeFilter({ kind: 'kerja' })
      u.pathname = '/'
    }
    if (
      u.pathname === '/login' &&
      path !== '/login' &&
      !u.searchParams.has('returnTo')
    )
      u.searchParams.set('returnTo', path + search)
    if (u.pathname === '/login') {
      saveScroll()
      window.history.pushState({ ...window.history.state, etnosAuthDialog: true }, '', u)
      authSearch = u.search
      authDialogError = ''
      authDialogLeaving = false
      authDialogMode = u.searchParams.get('mode') === 'signup' ? 'signup' : 'login'
      welcomeIntro = false
      authDialogOpen = true
      return
    }
    authDialogOpen = false
    saveScroll()
    // A link to the page already open refreshes it in place; it never adds a
    // history entry, so Back still leaves the page in one step.
    if (u.pathname + u.search === location.pathname + location.search) {
      if (u.hash) {
        document.getElementById(decodeURIComponent(u.hash.slice(1)))?.scrollIntoView()
        window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash)
      } else void load()
      return
    }
    // A link back to the page just left (an "up" link such as "Kembali ke Mee Pago") steps back
    // instead of adding an entry, so the header's back button never returns to the page left.
    const here = location.pathname + location.search
    if (window.history.state?.etnosDepth > 0 && window.history.state?.etnosPrev === u.pathname + u.search && !u.hash) {
      window.history.back()
      return
    }
    window.history.pushState(
      {
        etnosDepth: (window.history.state?.etnosDepth ?? 0) + 1,
        etnosScroll: 0,
        etnosPrev: here,
      },
      '',
      u,
    )
    path = u.pathname
    search = u.search
    tab = linkedTab(u.pathname, u.search) ?? 'discussion'
    profileTab = 'posts'
    pulse()
    void load()
    document.getElementById('commons-main')?.focus({ preventScroll: true })
    window.scrollTo({ top: 0, behavior: 'instant' })
  }
  function closeAuth() {
    if (busy) return
    rememberWelcome()
    clearTimeout(bootExitTimer)
    authDialogLeaving = false
    authDialogOpen = false
    if (location.pathname !== '/login') return
    if (window.history.state?.etnosAuthDialog) window.history.back()
    else {
      const target = safeBrowsePath(new URLSearchParams(authSearch).get('returnTo'))
      window.history.replaceState({ ...window.history.state, etnosAuthDialog: false }, '', target)
      void restoreEntry()
    }
  }
  async function restoreEntry() {
    pulse()
    const entry = location.href,
      top = window.history.state?.etnosScroll ?? 0
    if (location.pathname === '/work') setHomeFilter({ kind: 'kerja' })
    if (location.pathname === '/board' || location.pathname === '/work')
      window.history.replaceState(
        window.history.state,
        '',
        '/' + location.search,
      )
    const moved = contextRedirect(location.pathname, location.search)
    if (moved) window.history.replaceState(window.history.state, '', moved + location.hash)
    const canonicalPath=commonsPath(location.pathname)
    if(canonicalPath!==location.pathname)window.history.replaceState(window.history.state,'',canonicalPath+location.search)
    path = canonicalPath
    search = location.search
    tab = window.history.state?.etnosTab ?? linkedTab(canonicalPath, location.search) ?? 'discussion'
    profileTab = window.history.state?.etnosProfileTab ?? 'posts'
    feedTab = window.history.state?.etnosFeed ?? 'new'
    await load()
    await tick()
    let pages = 0
    while (
      location.href === entry &&
      nextCursor &&
      top > document.documentElement.scrollHeight - innerHeight &&
      pages++ < 5
    ) {
      await more()
      await tick()
    }
    if (location.href === entry)
      requestAnimationFrame(() => window.scrollTo({ top, behavior: 'instant' }))
  }
  function intercept(e: MouseEvent) {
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
  let sharedCache: { at: number; writes: number; actor: string } | null = null
  async function load(fresh = false) {
    const mine = ++generation
    loading = true
    error = ''
    errorStatus = 0
    try {
      // Lists that rarely change are reused for a minute across screens and
      // refreshed after any write. Thread and wiki pages do not show the feed.
      let shared =
        fresh || !sharedCache || sharedCache.writes !== writeCount() || sharedCache.actor !== (auth.actor?.id ?? '') || Date.now() - sharedCache.at > 60_000
      const showsFeed =
        path === '/' || path === '/find' || (['communities', 'people'].includes(parts[0]) && !!parts[1])
      const filters = new SvelteURLSearchParams({ roots: 'true', limit: '30' })
      if (parts[0] === 'communities' && parts[1])
        filters.set('community', parts[1])
      if (path === '/' && placeScope.slug) filters.set('context', placeScope.slug)
      if (path === '/') homeFilterParams(filters)
      if (parts[0] === 'people' && parts[1]) {
        filters.set('author', parts[1])
        filters.set('roots', 'false')
      }
      if (parts[0] === 'find')
        filters.set('q', new SvelteURLSearchParams(search).get('q') ?? '')
      // A screen that needs the shared lists and the feed reads them in one request (src/core/bootstrap.ts). A node
      // without that route answers 404, and the separate requests below run as before.
      let boot: Bootstrap | null = null
      if (shared && showsFeed && !(path === '/' && feedTab === 'following')) {
        try {
          boot = await request<Bootstrap>('/v1/bootstrap?' + filters)
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 404)) throw e
        }
        if (mine !== generation) return
      }
      const identity = boot?.me ?? (await request<Auth>('/auth/me'))
      if (mine !== generation) return
      // A session that ended or changed since the last screen refreshes the shared lists too.
      if (sharedCache && sharedCache.actor !== (identity.actor?.id ?? '')) shared = true
      auth = identity
      if (authDialogOpen && authDialogMode === 'welcome') {
        rememberWelcome()
      }
      setCsrf(identity.csrf)
      // The first-run screen, once per account (src/community/first-run.ts). Skipping it is one tap.
      if (identity.firstRun && path !== '/mulai' && !firstRunShown) {
        firstRunShown = true
        navigate('/mulai')
        return
      }
      if (identity.actor && !pushRenewed) {
        pushRenewed = true
        void renewPush().catch(() => {})
      }
      profile = null
      if (path === '/' && feedTab === 'following' && identity.actor)
        filters.set('following', 'true')
      const [cs, feed, pages, roles, features, followed] = boot
        ? [boot.communities, boot.feed, boot.wiki, boot.memberships, boot.capabilities, boot.following]
        : await Promise.all([
            shared ? request<Community[]>('/v1/communities') : Promise.resolve(communities),
            !showsFeed
              ? Promise.resolve({
                  items: [] as Post[],
                  pinned: [] as Post[],
                  nextCursor: null,
                })
              : request<{
                  items: Post[]
                  pinned?: Post[]
                  nextCursor: string | null
                }>('/v1/feed/page?' + filters),
            shared ? request<WikiPage[]>('/v1/wiki') : Promise.resolve(wiki),
            !shared
              ? Promise.resolve(memberships)
              : identity.actor
                ? request<Membership[]>('/v1/memberships')
                : Promise.resolve([]),
            shared ? request<Capabilities>('/v1/capabilities') : Promise.resolve(cap!),
            !shared
              ? Promise.resolve(following)
              : identity.actor
                ? request<Actor[]>('/v1/following')
                : Promise.resolve([]),
          ])
      if (mine !== generation) return
      if (shared) sharedCache = { at: Date.now(), writes: writeCount(), actor: identity.actor?.id ?? '' }
      communities = cs
      posts = [
        ...(feed.pinned ?? []),
        ...feed.items.filter(
          (p) => !feed.pinned?.some((pin) => pin.id === p.id),
        ),
      ]
      wiki = pages
      memberships = roles
      cap = features
      following = followed
      nextCursor = feed.nextCursor
      unread = !identity.actor
        ? 0
        : boot
          ? boot.unread
          : shared
            ? (await request<ActivityInbox>('/v1/notifications')).unread
            : unread
      if (mine !== generation) return
      selectedPost = null
      replies = []
      selectedPage = null
      proposals = []
      history = []
      if (parts[0] === 'people' && parts[1]) {
        const actor = await request<Actor>('/v1/actors/' + parts[1])
        if (mine === generation) profile = actor
      }
      if (path === '/saved' && identity.actor) {
        const rows = await request<Post[]>('/v1/bookmarks')
        if (mine === generation) saved = rows
      } else saved = []
      if (parts[0] === 'square' && parts[1]) {
        const p = await request<Post>('/v1/posts/' + parts[1])
        const thread = await request<{
          items: Post[]
          nextCursor: string | null
        }>('/v1/posts/' + p.id + '/replies')
        if (mine !== generation) return
        selectedPost = p
        replies = thread.items
        repliesCursor = thread.nextCursor
      }
      // Entry pages load their own data (EntryPage.svelte); a page's history and review open in the article reader.
      if (parts[0] === 'wiki' && isPageId(parts[1]) && !parts[2] && search.includes('view=riwayat')) {
        const p = await request<WikiPage>('/v1/wiki/' + parts[1])
        const h = await request<typeof history>('/v1/wiki/' + p.id + '/history')
        if (mine !== generation) return
        selectedPage = p
        history = h
        if (
          identity.actor &&
          roles.some((m) => m.community_id === p.community_id)
        ) {
          const drafts = await request<Proposal[]>(
            '/v1/wiki/' + p.id + '/proposals',
          )
          if (mine === generation) proposals = drafts
        }
      }
    } catch (e) {
      if (mine === generation) {
        error = e instanceof Error ? e.message : m.app_load_failed()
        errorStatus = e instanceof ApiError ? e.status : 0
        if (e instanceof ApiError && e.status === 401) {
          auth = { actor: null, csrf: null, steward: false }
          setCsrf(null)
          communities = []
          posts = []
          memberships = []
          saved = []
        }
      }
    } finally {
      if (mine === generation) {
        loading = false
        if (authDialogOpen && authDialogMode === 'welcome' && (auth.actor || !firstWelcome)) {
          authDialogLeaving = true
          bootExitTimer = setTimeout(() => {
            authDialogOpen = false
            authDialogLeaving = false
          }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220)
        }
      }
    }
  }
  async function mutate(action: () => Promise<void>) {
    if (busy) return
    busy = true
    try {
      await action()
    } catch (e) {
      fail(e)
    } finally {
      busy = false
    }
  }
  function startOffering(id=''){
    const eligible=communities.filter(c=>c.publication==='local'&&memberships.some(m=>m.community_id===c.id))
    const room=id?eligible.find(c=>c.id===id):eligible.find(c=>c.visibility==='public')??eligible[0]
    if(!room){fail(m.app_offer_needs_room());return}
    open('compose',room.id);composeKind='offering'
  }
  function open(kind: typeof modal, id = '') {
    if (!auth.actor) {
      navigate('/login')
      return
    }
    composeState = { dirty: false, busy: false, canSubmit: false }
    composeUrl = ''
    composeKind = ''
    composePlace = null
    communityAdmission = 'open'
    communityKind = ''
    communityAbout = []
    communityLanguages = []
    communityGroup = ''
    dismissNotifications()
    modal = kind
    wikiRequestKey = crypto.randomUUID()
    const contextual=kind==='compose'?(parts[0]==='communities'?community?.id:parts[0]==='square'?selectedPost?.community_id:undefined):undefined
    communityId = id || (contextual&&isMember(contextual)?contextual:'') || memberships[0]?.community_id || communities[0]?.id || ''
    text = ''
    title = ''
    description = ''
    citations = ''
    perspective = auth.actor?.name ?? ''
    modalError = ''
    visibility = ''
    if (kind === 'wiki' || kind === 'proposal') {
      wikiDraftOwner = auth.actor.id
      wikiDraftPage = kind === 'proposal' ? selectedPage!.id : 'new'
      wikiBase =
        kind === 'proposal' ? (selectedPage?.revision_id ?? null) : null
      if (kind === 'proposal') {
        communityId = selectedPage!.community_id
        text = selectedPage?.revision?.text ?? ''
        language = selectedPage?.revision?.language ?? 'id'
        citations = selectedPage?.revision?.citations.join('\n') ?? ''
      }
      wikiBaseline = JSON.stringify({
        text,
        title,
        citations,
        language,
        perspective,
        communityId,
      })
      wikiRestored = false
      wikiDraftStatus = ''
      const draft = readWikiDraft(wikiDraftOwner, wikiDraftPage)
      if (
        draft &&
        communities.some(
          (c) =>
            c.id === draft.community &&
            c.visibility === 'public' &&
            isMember(c.id),
        )
      ) {
        communityId = draft.community
        wikiBase = draft.base
        text = draft.text
        title = draft.title
        citations = draft.citations
        language = draft.language
        perspective = draft.perspective
        wikiRequestKey = draft.requestKey
        wikiRestored = true
      }
    }
    if (kind === 'manage') void manage(id)
  }
  async function manage(id: string) {
    try {
      ;[joinRequests, reports, moderation] = await Promise.all([
        request<typeof joinRequests>(`/v1/communities/${id}/requests`),
        request<typeof reports>(`/v1/communities/${id}/reports`),
        request<typeof moderation>(`/v1/communities/${id}/moderation`),
      ])
    } catch (e) {
      modalError =
        e instanceof Error ? e.message : m.app_queue_failed()
    }
  }
  async function submit() {
    if (busy) return
    busy = true
    modalError = ''
    try {
      if (modal === 'compose') {
        const p = await request<Post>('/v1/posts', { communityId, text })
        modal = null
        navigate('/square/' + p.id)
      } else if (modal === 'community') {
        if (!visibility) return
        // A new community waits for a second person before anyone else can see it (founding.ts). Its labels, its
        // languages and its lembaga go in the same request; a hidden community takes no labels.
        const kind = communityKind && visibility !== 'hidden-private' ? await request<{ id: string }>('/v1/contexts/' + communityKind).catch(() => null) : null
        const listed = visibility !== 'hidden-private'
        const c = await request<Community & { token: string }>('/v1/communities', {
          title,
          description,
          visibility,
          admission: visibility === 'public' ? communityAdmission : 'invite',
          forming: true,
          about: listed ? [...new Set([...communityAbout.map((x) => x.id), ...(kind ? [kind.id] : [])])].slice(0, 10) : [],
          languages: listed ? communityLanguages.map((x) => x.id) : [],
          groupId: communityGroup || null,
        })
        rememberLink(c.id, c.token)
        modal = null
        navigate('/communities/' + c.id)
      } else if (modal === 'join') {
        await request(`/v1/communities/${communityId}/requests`, {
          message: text,
        })
        modal = null
        notify(m.app_join_requested())
      } else if (modal === 'wiki') {
        const p = await request<WikiPage>(
          `/v1/communities/${communityId}/wiki`,
          {
            title,
            requestKey: wikiRequestKey,
            draft: {
              text,
              citations: citations
                .split('\n')
                .map((x) => x.trim())
                .filter(Boolean),
              language,
              perspective:
                perspective || auth.actor?.name || m.app_community_contribution(),
            },
          },
        )
        forgetWikiDraft()
        modal = null
        navigate('/wiki/' + p.id)
      } else if (modal === 'proposal' && selectedPage) {
        if (wikiConflict)
          throw Error(
            m.app_revision_changed(),
          )
        await request(`/v1/wiki/${selectedPage.id}/proposals`, {
          baseRevision: wikiBase,
          text,
          citations: citations
            .split('\n')
            .map((x) => x.trim())
            .filter(Boolean),
          language,
          perspective,
        })
        forgetWikiDraft()
        modal = null
        await load()
        notify(m.app_proposal_sent())
      }
    } catch (e) {
      modalError =
        e instanceof Error
          ? e.message
          : m.app_status_unknown()
    } finally {
      busy = false
    }
  }
  async function login(mode: 'login' | 'signup' = 'login', invitation = '', provider?: 'host' | 'bluesky', ageConfirmed = false) {
    authDialogError = ''
    await mutate(async () => {
      try {
      const result = await request<{ authorizationUrl: string }>(
        '/auth/start',
        {
          mode,
          ...(mode === 'signup'
            ? { invitation, ageConfirmed, ...(provider === 'host' ? { provider: 'host' } : {}) }
            : { handle: handle.trim(), publishing: publishingConsent }),
          returnTo:
            new SvelteURLSearchParams(authSearch).get('returnTo') ||
            (mode === 'signup' ? '/mulai' : '/'),
        },
      )
      location.assign(result.authorizationUrl)
      } catch (e) {
        const status = (e as { status?: number })?.status
        authDialogError =
          mode === 'login' && status === 403
            ? m.app_login_not_registered()
            : mode === 'login' && status === 400
              ? m.app_login_handle_missing()
              : e instanceof Error ? e.message : m.app_login_failed()
        throw e
      }
    })
  }
  async function logout() {
    if (auth.actor) clearWikiDrafts(auth.actor.id)
    await mutate(async () => {
      generation++
      posts = []
      saved = []
      communities = []
      memberships = []
      selectedPage = null
      proposals = []
      replies = []
      selectedPost = null
      // This device stops hearing about the account that signs out.
      await disablePush().catch(() => {})
      await request('/auth/logout', {})
      auth = { actor: null, csrf: null, steward: false }
      dismissNotifications()
      setCsrf(null)
      navigate('/')
    })
  }
  async function more() {
    if (!nextCursor || busy) return
    await mutate(async () => {
      const q = new SvelteURLSearchParams({
        roots: 'true',
        limit: '30',
        cursor: nextCursor!,
      })
      if (community) q.set('community', community.id)
      if (parts[0] === 'people' && parts[1]) {
        q.set('author', parts[1])
        q.set('roots', 'false')
      }
      if (path === '/' && feedTab === 'following') q.set('following', 'true')
      if (path === '/' && placeScope.slug) q.set('context', placeScope.slug)
      if (path === '/') homeFilterParams(q)
      const page = await request<{ items: Post[]; nextCursor: string | null }>(
        '/v1/feed/page?' + q,
      )
      posts = [
        ...posts,
        ...page.items.filter(
          (p) => !posts.some((existing) => existing.id === p.id),
        ),
      ]
      nextCursor = page.nextCursor
    })
  }
  async function reviewRevision(revisionId: string, accept: boolean) {
    await mutate(async () => {
      await request(`/v1/wiki-revisions/${revisionId}/review`, { accept })
      await load()
      notify(accept ? m.app_marked_reviewed() : m.app_change_reverted())
    })
  }
  async function decide(p: Proposal, accept: boolean) {
    await mutate(async () => {
      await request(`/v1/wiki-proposals/${p.id}/decide`, {
        digest: p.digest,
        accept,
      })
      await load()
      notify(accept ? m.app_revision_accepted() : m.app_proposal_declined())
    })
  }
  $effect(() => {
    applyAppearance()
  })
  onMount(() => {
    if (initialBoot) rememberBoot()
    try {
      localStorage.removeItem('etnos-home-layout')
      localStorage.removeItem('etnos-feed-board')
    } catch {
      /* Optional old layout storage. */
    }
    if (location.pathname === '/work') setHomeFilter({ kind: 'kerja' })
    if (location.pathname === '/board' || location.pathname === '/work')
      window.history.replaceState(
        window.history.state,
        '',
        '/' + location.search,
      )
    const section=directoryTarget(location.pathname,location.search)
    if(section){window.history.replaceState(window.history.state,'','/explore#'+section);search=''}
    else if(commonsPath(location.pathname)!==location.pathname)window.history.replaceState(window.history.state,'',commonsPath(location.pathname)+location.search)
    restoreAppearance()
    const stopClock = startAppearanceClock()
    window.history.scrollRestoration = 'manual'
    window.history.replaceState({ etnosDepth: 0, ...window.history.state }, '')
    void load()
    return () => {
      dismissNotifications()
      clearTimeout(bootExitTimer)
      stopClock()
    }
  })
</script>

<svelte:head><title>{heading} · ETNOS</title></svelte:head>
<svelte:window
  onkeydown={(e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !e.defaultPrevented && !(e.target instanceof Element && e.target.closest('input,textarea,[contenteditable="true"],.document-editor'))) {
      e.preventDefault()
      searchDialogOpen = !searchDialogOpen
    }
  }}
  onclick={intercept}
  onmouseover={(e) => preloadLink(e.target)}
  ontouchstart={(e) => preloadLink(e.target)}
  onfocusin={(e) => preloadLink(e.target)}
  onpopstate={() => {
    if (modal === 'wiki' || modal === 'proposal') modal = null
    if (location.pathname === '/login') {
      authSearch = location.search
      authDialogMode = new URLSearchParams(authSearch).get('mode') === 'signup' ? 'signup' : 'login'
      welcomeIntro = false
      authDialogOpen = true
    } else {
      authDialogOpen = false
      void restoreEntry()
    }
  }}
  onbeforeunload={(event) => {
    if (wikiDirty || ((modal === 'wiki' || modal === 'proposal') && busy) || (modal === 'compose' && (composeState.dirty || composeState.busy)))
      event.preventDefault()
  }}
/>
<RouteProgress />
<PlatformShell
  {path}
  {heading}
  {auth}
  stewards={memberships.some((m) => ['owner', 'moderator'].includes(m.role))}
  {unread}
  onBack={goBack}
  onCompose={() => open('compose')}
  onRefresh={() => load(true)}
  feedMode={feedTab}
  onFeedChange={(mode) => {
    if (mode === 'following' && !auth.actor) {
      navigate('/login')
      return
    }
    feedTab = mode
    void load()
  }}
  onSearch={(q) => {
    searchQuery = q
    searchDialogOpen = true
  }}
>
  {#if loading && !posts.length && !selectedPost && path !== '/' && path !== '/saved' && path !== '/find' && !['messages', 'notifications', 'groups', 'work', 'contexts', 'topics', 'explore', 'news', 'login', 'wiki', 'jadwal', 'aksara', 'peta-kata'].includes(parts[0])}<ContentSkeleton
    />
  {:else if path === '/recover-messages'}{#await screens.vault() then panel}<panel.default recovery />{/await}
  {:else if error && errorStatus === 404}<div class="page-missing" role="alert">
      <h1>{parts[0] === 'wiki' ? m.missing_title_in({ section: OBSERVATORY_NAME }) : m.missing_title()}</h1>
      <p>{m.missing_text()}</p>
      <div class="page-missing-actions">
        <Button href={parts[0] === 'wiki' ? '/wiki' : '/'} variant="outline">{parts[0] === 'wiki' ? m.missing_back_to({ section: OBSERVATORY_NAME }) : m.common_to_home()}</Button>
        <Button variant="ghost" onclick={() => (searchDialogOpen = true)}>{m.missing_search()}</Button>
      </div>
    </div>
  {:else if error}<div class="etnos-card">
      <p class="etnos-alert" role="alert">{error}</p>
      <Button
        class="cx-button small"
        style="margin-top:14px"
        onclick={() => load(true)}
        type="button"
        variant="outline"
      >
        <RefreshCw size={14} />{m.common_retry()}
      </Button>
    </div>
  {:else if path === '/jadwal' || path === '/aksara'}{#await import('./features/aksara/JadwalPage.svelte') then module}<module.default />{/await}
  {:else if path === '/peta-kata' || path === '/wiki/peta-kata'}{#await import('./features/kamus/PetaKataPage.svelte') then module}<module.default />{/await}
  {:else if parts[0] === 'news' && parts[1]}{#await import('./features/news/NewsPage.svelte')}<ContentSkeleton
      />{:then { default: NewsPage }}<NewsPage
        id={parts[1]}
        {auth}
        {communities}
        {memberships}
        onError={fail}
        onShare={(url) => {
          open('compose')
          composeUrl = url
        }}
      />{/await}
  {:else if path === '/voices'}{#await import('./features/explore/EngagementPage.svelte') then module}<module.default
        {auth}
        onAsk={() => {
          open('compose')
          composeKind = 'poll'
        }}
      />{/await}
  {:else if path === '/privasi'}{#await import('./features/about/PrivacyPage.svelte') then module}<module.default />{/await}
  {:else if path === '/tentang'}{#await import('./features/about/AboutPage.svelte') then module}<module.default />{/await}
  {:else if path === '/lini-masa'}{#await import('./features/knowledge/Timeline.svelte') then module}<module.default />{/await}
  {:else if path === '/news'}{#await import('./features/news/NewsIndex.svelte') then module}<module.default
        {search}
        {navigate}
      />{/await}
  {:else if path === '/labs/spaces'}{#await screens.spacesLab()}<ContentSkeleton />{:then screen}<screen.default />{/await}
  {:else if parts[0] === 'wiki' && parts[1] === 'peta' && !parts[2]}
    {#await import('./features/knowledge/KnowledgeMapPage.svelte')}<ContentSkeleton />{:then module}<module.default />{/await}
  {:else if parts[0] === 'wiki' && parts[1] === 'lihat' && parts[2] && !parts[3]}
    {#await import('./features/knowledge/viewer/Viewer.svelte')}<ContentSkeleton />{:then module}<module.default id={decodeURIComponent(parts[2])} list={new SvelteURLSearchParams(search).get('daftar') ?? ''} grid={new SvelteURLSearchParams(search).get('semua') === '1'} />{/await}
  {:else if parts[0] === 'wiki' && parts[1] === 'data' && !parts[3]}
    {#if parts[2]}{#await import('./features/knowledge/DatasetPage.svelte')}<ContentSkeleton />{:then module}<module.default id={parts[2]} />{/await}
    {:else}{#await import('./features/knowledge/DatasetCatalogue.svelte')}<ContentSkeleton />{:then module}<module.default />{/await}{/if}
  {:else if parts[0] === 'knowledge' || (parts[0] === 'wiki' && parts[1] === 'notes')}
    {#await import('./features/knowledge/KnowledgePage.svelte') then module}<module.default {auth} {path} {navigate}/>{/await}
  {:else if path === '/offers'}
    {#await import('./features/community/OfferingCatalog.svelte') then module}<module.default {auth} {communities} {memberships} onCreate={()=>startOffering()}/>{/await}
  {:else if parts[0] === 'dashboard' && (!parts[1] || DASBOR.includes(parts[1])) && !parts[2]}
    {#await import('./features/ops/DashboardPage.svelte')}<ContentSkeleton />{:then module}<module.default {auth} section={(parts[1] ?? 'ringkasan') as import('./features/ops/dasbor').DasborSection} />{/await}
  {:else if path === '/mulai'}
    {#await import('./features/community/FirstRun.svelte')}<ContentSkeleton />{:then module}<module.default {auth} {navigate} onDone={() => (auth = { ...auth, firstRun: false })} />{/await}
  {:else if path === '/agents'}
    {#await import('./features/agents/AgentConnections.svelte') then module}<module.default
        {auth}
      />{/await}
  {:else if path === '/preferences'}
    <div class="cx-page-head"><h1>{m.shell_nav_settings()}</h1></div>
    <Card.Root class="etnos-card etnos-preferences">
      {#if auth.actor}{#await screens.push() then panel}<panel.default />{/await}{/if}
      {#await screens.appearance() then panel}<panel.default />{/await}
      {#if auth.steward || memberships.some((m) => ['owner', 'moderator'].includes(m.role))}<a class="cx-list-row" href="/dashboard">Dasbor <ChevronRight size={16}/></a>{/if}
      {#await screens.vault() then panel}<panel.default actorId={auth.actor?.id} />{/await}
      <a class="cx-list-row" href="/tentang">
        {m.settings_about()} <ChevronRight size={16} />
      </a>
      <a class="cx-list-row" href="/labs/spaces">
        {m.settings_spaces_lab()} <ChevronRight size={16} />
      </a>
      {#if auth.actor}<div>
          <strong>{auth.actor.name}</strong>
          <p class="cx-hint" style="overflow-wrap:anywhere">
            {auth.actor.did}
          </p>
        </div>
        <p class="cx-hint">
          {m.settings_account_note()}
        </p>
        <Button
          class="cx-button"
          disabled={busy}
          onclick={logout}
          type="button"
          variant="outline"
        >
          <LogOut size={16} />{m.settings_logout()}
        </Button>
        {#if auth.steward}<form
            class="cx-form"
            onsubmit={(e) => {
              e.preventDefault()
              mutate(async () => {
                await request('/auth/invite', { handle: inviteHandle })
                inviteHandle = ''
                notify(m.settings_invited())
              })
            }}
          >
            <Label>
              {m.settings_invite_label()}
              <Input
                bind:value={inviteHandle}
                placeholder={m.settings_invite_placeholder()}
                required
              />
            </Label>
            <Button
              class="cx-button small"
              disabled={busy}
              type="submit"
              variant="outline"
            >
              {m.settings_invite_button()}
            </Button>
          </form>{/if}{:else}<Button
          href="/login"
          class="cx-button primary"
          variant="default"
        >
          {m.shell_login()}
        </Button>{/if}
    </Card.Root>
  {:else if parts[0] === 'messages'}
    {#await import('./features/accounts/messaging/MessagingPage.svelte') then module}<module.default
        {auth}
        {path}
        {search}
        {navigate}
      />{/await}
  {:else if path === '/explore'}
    {#await screens.explore()}<ContentSkeleton />{:then screen}<screen.default {auth} />{/await}
  {:else if path === '/find'}
    {#await screens.search()}<ContentSkeleton />{:then screen}<screen.default
      onSearch={(q) => {
        searchQuery = q
        searchDialogOpen = true
      }}
      query={new SvelteURLSearchParams(search).get('q') ?? ''}
    />{/await}
  {:else if path === '/notifications'}
    {#await screens.activity()}<ContentSkeleton />{:then screen}<screen.default
      {auth}
      {navigate}
      onError={fail}
      onUnread={(n) => (unread = n)}
    />{/await}
  {:else if path === '/groups' && !search.includes('create=true')}
    {#await screens.directory()}<ContentSkeleton />{:then screen}<screen.default
      {auth}
      {communities}
      {memberships}
      view="organizations"
      onCreate={() => open('community')}
      {navigate}
    />{/await}
  {:else if parts[0] === 'groups' && parts[1] && parts[2] === 'situs'}
    {#await import('./features/situs/SitusEditor.svelte')}<ContentSkeleton />{:then module}<module.default groupId={parts[1]} {auth} />{/await}
  {:else if ['groups', 'work', 'contexts', 'explore'].includes(parts[0])}
    {#await screens.features()}<ContentSkeleton />{:then screen}<screen.default
      {path}
      {auth}
      onError={fail}
      {navigate}
    />{/await}
  {:else if parts[0] === 'wiki' && parts[1] === 'jenis'}
    {#await import('./features/knowledge/KindPage.svelte')}<ContentSkeleton />{:then module}<module.default kind={parts[2] ?? 'semua'} {search} />{/await}
  {:else if parts[0] === 'wiki' && isEntrySegment(parts[1]) && !parts[2] && !(isPageId(parts[1]) && search.includes('view=riwayat'))}
    {#await screens.entry()}<ContentSkeleton />{:then screen}<screen.default
      slug={decodeURIComponent(parts[1])}
      initialTab={entryTab(search)}
      {auth}
      {communities}
      canVote={isMember}
      onError={fail}
      onCompose={(place) => {
        open('compose')
        composePlace = place ?? null
      }}
    />{/await}
  {:else if parts[0] === 'wiki' && !parts[1]}
    {#await import('./features/knowledge/EnsiklopediaFront.svelte')}<ContentSkeleton />{:then module}<module.default {auth} {memberships} {communities} />{/await}
  {:else if parts[0] === 'wiki'}
    {#if loading}<ContentSkeleton
      />{:else if !selectedPage}{#await import('./features/knowledge/EnsiklopediaFront.svelte')}<ContentSkeleton />{:then module}<module.default {auth} {memberships} {communities} />{/await}{:else}{#await import('./features/knowledge/wiki/WikiExperience.svelte')}<ContentSkeleton/>{:then module}<module.default
          page={selectedPage}
          pages={wiki}
          {proposals}
          {history}
          {communities}
          {memberships}
          {auth}
          {busy}
          onPropose={() => {
            open('proposal')
          }}
          onDecide={decide}
          onReview={reviewRevision}
          onShare={(url) => {
            open('compose')
            composeUrl = url
          }}
        />{/await}{/if}
  {:else if parts[0] === 'communities' && parts[1]}
    {#if community}<div class="cx-detail-head community-profile">
        {#if community.visibility === 'public' && communityArtwork(community.id)}<div class="community-cover" aria-hidden="true"><LandscapePrint artwork={communityArtwork(community.id)!} decorative/></div>{/if}
        <div class="cx-between">
          <span class="cx-avatar sage avatar-tinted" style={avatarTone(community.id)}>{initials(community.title)}</span>
          {#if currentMembership}<Badge variant="secondary">
              {currentMembership.role === 'member'
                ? m.community_role_member()
                : currentMembership.role === 'owner'
                  ? m.community_role_owner()
                  : m.community_role_moderator()}
            </Badge>{:else if community.admission === 'open'}<Button
              class="cx-button primary small"
              disabled={busy}
              onclick={() =>
                mutate(async () => {
                  await request(`/v1/communities/${community.id}/join`, {})
                  await load()
                })}
              type="button"
              variant="default"
            >
              {m.community_join()}
            </Button>{:else if community.admission === 'approval'}<Button
              class="cx-button small"
              onclick={() => open('join', community.id)}
              type="button"
              variant="outline"
            >
              {m.community_request_join()}
            </Button>{:else}<Badge variant="secondary">
              {m.community_invite_only()}
            </Badge>{/if}
        </div>
        <h1>{community.title}</h1>
        <p>{community.description}</p>
        {#if auth.actor}<div class="community-report"><Button variant="link" size="sm" class="text-muted-foreground px-0 h-8 font-normal" onclick={() => (reportCommunity = true)}><Flag size={14} />{m.community_report()}</Button></div>
          {#if reportCommunity || reportUsed}{#await screens.report() then panel}<panel.default bind:open={reportCommunity} kind="community" target={community.id} />{/await}{/if}{/if}
        {#if community.forming_until != null && currentMembership}{#await screens.founding() then panel}<panel.default {community} onChanged={() => load(true)} />{/await}{/if}
        {#await screens.places() then panel}<panel.default communityId={community.id} steward={isSteward(community.id)} hidden={community.visibility === 'hidden-private'} tick={labelsTick} onEdit={() => open('manage', community!.id)} />{/await}
        <div class="etnos-caption">
          {#if community.forming_until != null}<LockKeyhole size={13} />{m.community_not_open()}{:else if community.visibility === 'public'}<Globe
              size={13}
            />{m.community_public()}{:else}<LockKeyhole size={13} />{m.community_members_only()}{/if}
          <span>·</span>
          {community.publication === 'atproto'
            ? m.community_at_publishing()
            : m.community_on_etnos()}
        </div>
        <div class="cx-actions" style="margin-top:18px">
          {#if currentMembership}<Button
              class="cx-button primary small"
              onclick={() => open('compose', community.id)}
              type="button"
              variant="default"
            >
              <Plus size={14} />{m.community_post()}
            </Button>{/if}{#if isSteward(community.id)}<Button
              class="cx-button small"
              onclick={() => (tab = 'kelola')}
              type="button"
              variant="outline"
            >
              <ShieldCheck size={14} />{m.community_manage()}
            </Button>{/if}
        </div>
      </div>
      <!-- With a Kamus, KamusTop carries the Periksa claims too, so the page shows one notice (P2 review). -->
      {#if auth.actor && isMember(community.id) && kamusStarted[community.id] && tab === 'discussion'}{#key community.id + ':' + periksaTick}{#await import('./features/kamus/KamusTop.svelte') then module}<module.default communityId={community.id}/>{/await}{/key}
      {:else if auth.actor && isMember(community.id)}{#key periksaTick}{#await import('./features/knowledge/PeriksaDeck.svelte') then module}<module.default communityId={community.id}/>{/await}{/key}{/if}
      <Tabs.Root bind:value={tab}>
        <div class="section-tab-scroll" use:tabScroll>
          <Tabs.List
            variant="line"
            class="page-tabs"
            aria-label={m.community_tabs()}
          >
            <Tabs.Trigger value="discussion">{m.community_tab_discussion()}</Tabs.Trigger><Tabs.Trigger value="events">{m.community_tab_events()}</Tabs.Trigger><Tabs.Trigger
              value="wiki"
            >
              Wiki
            </Tabs.Trigger>{#if kamusStarted[community.id] || (auth.steward && community.visibility === 'hidden-private')}<Tabs.Trigger value="kamus">Kamus</Tabs.Trigger>{/if}<Tabs.Trigger value="media">
              Media
            </Tabs.Trigger><Tabs.Trigger value="voices">
              {m.community_tab_voices()}
            </Tabs.Trigger><Tabs.Trigger value="offers">{m.community_tab_offers()}</Tabs.Trigger><Tabs.Trigger value="about">{m.community_tab_about()}</Tabs.Trigger>{#if isSteward(community.id) || auth.steward}<Tabs.Trigger value="kelola">{m.community_manage()}</Tabs.Trigger>{/if}
          </Tabs.List>
        </div>
        <Tabs.Content value={tab}>
          {#if tab==='kelola' && (isSteward(community.id) || auth.steward)}{#await import('./features/community/CommunityKelola.svelte')}<ContentSkeleton />{:then module}<module.default {community} steward={isSteward(community.id)} onSettings={() => open('manage', community!.id)} />{/await}{:else if tab==='events'}{#await import('./features/events/CommunityEvents.svelte') then module}<module.default communityId={community.id} member={isMember(community.id)} onCreate={() => { open('compose', community!.id); composeKind = 'event' }}/>{/await}{:else if tab==='kamus'}{#await import('./features/kamus/KamusTab.svelte') then module}<module.default communityId={community.id} title={community.title} steward={isSteward(community.id)} operator={auth.steward} member={isMember(community.id)} visibility={community.visibility} onChanged={() => { kamusStarted[community.id] = true; periksaTick++ }}/>{/await}{:else if tab==='offers'}{#await import('./features/community/OfferingCatalog.svelte') then module}<module.default {auth} {communities} {memberships} communityId={community.id} compact onCreate={()=>startOffering(community.id)}/>{/await}{:else if tab === 'voices'}{#await import('./features/explore/EngagementPage.svelte') then module}<module.default
                {auth}
                communityId={community.id}
                onAsk={() => {
                  open('compose', community.id)
                  composeKind = 'poll'
                }}
              />{/await}{:else if tab === 'about'}<Card.Root
              class="etnos-card"
            >
              <p class="etnos-body">{community.description}</p>
              <p class="cx-hint">
                {community.visibility === 'public'
                  ? m.community_about_public()
                  : m.community_about_private()}
                {community.admission === 'approval'
                  ? m.community_about_approval()
                  : community.admission === 'invite'
                    ? m.community_about_invite()
                    : m.community_about_open()}
              </p>
              {#if community.visibility !== 'public' && currentMembership}
                {#await import('./features/community/AtSpaceCard.svelte') then module}
                  <module.default communityId={community.id} />
                {/await}
              {/if}
            </Card.Root>{:else if tab === 'wiki'}<Card.Root class="etnos-card">
              {#each wiki.filter((p) => p.community_id === community.id) as p}<a
                  href={'/wiki/' + p.id}
                  class="cx-list-row"
                >
                  <BookOpen size={18} />{p.title}<ChevronRight size={15} />
                </a>{/each}{#if isSteward(community.id) && community.visibility === 'public'}<Button
                  class="cx-button small"
                  onclick={() => open('wiki', community.id)}
                  type="button"
                  variant="outline"
                >
                  <Plus size={14} />{m.community_new_page()}
                </Button>{/if}
            </Card.Root>{:else}{#each posts.filter((p) => tab !== 'media' || p.media?.length || p.voice?.length || videoEmbed(p.content?.url ?? '') || directVideo(p.content?.url ?? '')) as p}<PostCard
                post={p}
                {community}
                loggedIn={!!auth.actor}
                canVote={!!currentMembership}
                onError={fail}
              />{/each}{#if nextCursor}<div class="profile-more">
                <Button variant="outline" disabled={busy} onclick={more}>
                  {m.common_more_posts()}
                </Button>
              </div>{/if}{#if !posts.filter((p) => tab !== 'media' || p.media?.length || p.voice?.length || videoEmbed(p.content?.url ?? '') || directVideo(p.content?.url ?? '')).length && !loading}<div
                class="etnos-nodata"
              >
                <MessageCircle size={26} />
                <h2>
                  {tab === 'media'
                    ? m.community_empty_media()
                    : m.community_empty()}
                </h2>
                <p>
                  {tab === 'media'
                    ? m.community_empty_media_hint()
                    : currentMembership
                      ? m.community_empty_member_hint()
                      : m.community_empty_visitor_hint()}
                </p>
                {#if tab !== 'media' && currentMembership}<Button class="cx-button primary small" onclick={() => open('compose', community!.id)} type="button">{m.community_write()}</Button>{:else if tab !== 'media' && auth.actor && community.admission === 'open'}<Button class="cx-button primary small" disabled={busy} onclick={() => mutate(async () => { await request(`/v1/communities/${community!.id}/join`, {}); await load() })} type="button">{m.community_join_now()}</Button>{/if}
              </div>{/if}{/if}
        </Tabs.Content>
      </Tabs.Root>
    {:else if !loading}<div class="etnos-nodata">
        <LockKeyhole size={26} />
        <h2>{m.community_unavailable()}</h2>
        <p>{m.community_unavailable_hint()}</p>
        <Button href="/communities" class="cx-button" variant="outline">
          {m.shell_nav_communities()}
        </Button>
      </div>{/if}
  {:else if path === '/communities'}
    {#if auth.actor && new SvelteURLSearchParams(search).get('welcome') === '1'}
      <div class="signup-welcome" role="status">
        <div>
          <strong>{m.communities_welcome({ name: auth.actor.name })}</strong>
          <p>{m.communities_welcome_hint()}</p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={m.welcome_close()}
          onclick={() => navigate('/communities')}
        >
          <X size={16} />
        </Button>
      </div>
    {/if}
    {#await screens.directory()}<ContentSkeleton />{:then screen}<screen.default
      {auth}
      {communities}
      {memberships}
      view={new URLSearchParams(search).get('view') === 'joined'
        ? 'joined'
        : 'rooms'}
      onCreate={() => open('community')}
      {navigate}
    />{/await}
  {:else if parts[0] === 'square'}
    {#if selectedPost}{#await screens.thread()}<ContentSkeleton />{:then screen}<screen.default
        post={selectedPost}
        {replies}
        cursor={repliesCursor}
        community={communities.find((c) => c.id === selectedPost!.community_id)}
        actor={auth.actor}
        member={isMember(selectedPost.community_id)}
        onError={fail}
        onRefresh={load}
        reviewRequested={new URLSearchParams(search).get('review') === 'wiki'}
        onWikiDraft={selectedPost &&
        isSteward(selectedPost.community_id) &&
        communities.some(
          (c) =>
            c.id === selectedPost!.community_id && c.visibility === 'public',
        )
          ? () => {
              open('wiki', selectedPost!.community_id)
              title =
                selectedPost!.content?.title || selectedPost!.text.slice(0, 80)
              text = selectedPost!.text
              citations = location.origin + '/square/' + selectedPost!.id
            }
          : undefined}
      />{/await}{:else if !loading}<div class="etnos-nodata">
        <h2>{m.thread_unavailable()}</h2>
      </div>{/if}
  {:else if parts[0] === 'gabung' && !foundingLink()}
    {#await import('./features/accounts/JoinInvite.svelte')}<ContentSkeleton />{:then module}<module.default actor={auth.actor ?? null} />{/await}
  {:else if parts[0] === 'gabung'}
    {#await screens.joinFounding()}<ContentSkeleton />{:then screen}<screen.default
      actor={auth.actor ?? null}
      onSignIn={() => navigate('/login')}
      onJoined={async (id) => {
        await load(true)
        navigate('/communities/' + id)
      }}
    />{/await}
  {:else if parts[0] === 'people'}
    {@const actor = profile}{#if actor}{@const profilePosts = posts.filter(
        (p) =>
          p.author.id === actor.id &&
          (profileTab === 'replies'
            ? !!p.parent_id
            : profileTab === 'media'
              ? !!(
                  p.media?.length ||
                  videoEmbed(p.content?.url ?? '') ||
                  directVideo(p.content?.url ?? '')
                )
              : !p.parent_id),
      )}
      <section class="profile-header">
        <div class="profile-cover" aria-hidden="true">{#await screens.profileCover() then panel}<panel.default/>{/await}</div>
        <div class="profile-content">
          <div class="profile-topline">
            <span class="cx-avatar sage profile-avatar avatar-tinted" style={avatarTone(actor.id)}>
              {initials(actor.name)}
            </span>
            <div class="profile-actions">
              <Button
                variant="ghost"
                size="icon"
                aria-label={m.profile_copy_link()}
                title={m.profile_copy_link()}
                onclick={async () => {
                  try {
                    await navigator.clipboard.writeText(
                      location.origin + '/people/' + actor.id,
                    )
                    notify(m.profile_link_copied())
                  } catch {
                    notifyError(m.common_copy_failed())
                  }
                }}
              >
                <Share2 size={18} />
              </Button>
              {#if auth.actor && auth.actor.id !== actor.id}<Button variant="ghost" size="icon" aria-label={m.profile_report()} title={m.profile_report()} onclick={() => (reportProfile = true)}><Flag size={18} /></Button>
                {#if reportProfile || reportUsed}{#await screens.report() then panel}<panel.default bind:open={reportProfile} kind="profile" target={actor.id} />{/await}{/if}{/if}
              {#if auth.actor?.id === actor.id && actor.kind === 'human'}{#await import('./features/accounts/ProfileEdit.svelte') then module}<module.default
                    {actor}
                    onSaved={(fields) => {
                      if (profile) profile = { ...profile, ...fields }
                    }}
                  />{/await}{/if}
              {#if auth.actor && auth.actor.id !== actor.id}<Button
                  variant={following.some((a) => a.id === actor.id)
                    ? 'outline'
                    : 'default'}
                  disabled={busy}
                  onclick={() =>
                    mutate(async () => {
                      const follow = !following.some((a) => a.id === actor.id)
                      await request('/v1/actors/' + actor.id + '/follow', {
                        following: follow,
                      })
                      following = follow
                        ? [...following, actor]
                        : following.filter((a) => a.id !== actor.id)
                    })}
                >
                  {following.some((a) => a.id === actor.id)
                    ? m.profile_following()
                    : m.profile_follow()}
                </Button>{/if}
              {#if auth.actor && auth.actor.id !== actor.id && actor.kind === 'human'}<Button
                  href={'/messages?to=' + actor.id}
                  variant="outline"
                  aria-label={m.profile_message()}
                >
                  <MessagesSquare size={17} />
                </Button>{/if}
            </div>
          </div>
          <div class="profile-intro">
            <h1>
              {actor.name.endsWith('.bsky.social')
                ? actor.name.slice(0, -12)
                : actor.name}
            </h1>
            <p class="profile-handle">
              {actor.name.includes('.')
                ? '@' + actor.name
                : actor.kind === 'agent'
                  ? actor.agent?.role === 'guest'
                    ? m.profile_guest_ai()
                    : 'AI'
                  : m.profile_member()}
            </p>
          </div>
          {#if actor.bio}<p class="profile-bio">{actor.bio}</p>{:else if auth.actor?.id === actor.id && actor.kind === 'human'}<p class="profile-bio-hint">{m.profile_bio_hint()}</p>{/if}
          {#if actor.website || actor.location}<div
              class="profile-public-fields"
            >
              {#if actor.location}<span>
                  <MapPin size={15} />{actor.location}
                </span>{/if}
              {#if actor.website}<a
                  href={actor.website}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Link size={15} />{new URL(actor.website).hostname}
                </a>{/if}
            </div>{/if}
          <details class="profile-identity">
            <summary>{m.profile_at_identity()}</summary>
            <p class="cx-hint">{actor.did}</p>
          </details>
          {#if actor.agent}<p class="agent-attribution">
              {actor.agent.family === 'aksara'
                ? 'Aksara'
                : m.profile_guest_agent()}{#if actor.agent.operator}
                · {m.profile_run_by()} <a href={'/people/' + actor.agent.operator.id}>
                  {actor.agent.operator.name}
                </a>{/if}{#if actor.agent.group}
                · <a href={'/groups/' + actor.agent.group.id}>
                  {actor.agent.group.title}
                </a>{/if}{#if actor.agent.suspended}
                · {m.profile_paused()}{/if}
            </p>{/if}
        </div>
      </section>
      {#await screens.kios() then panel}<panel.default owner={{ kind: 'actor', id: actor.id }} inline onCreate={auth.actor?.id === actor.id ? () => startOffering() : undefined} />{/await}
      <div class="section-tab-scroll" use:tabScroll>
        <div class="profile-tabs" role="group" aria-label={m.profile_tabs()}>
          {#each [['posts', m.profile_tab_posts()], ['replies', m.profile_tab_replies()], ['media', m.profile_tab_media()], ['offerings', m.community_tab_offers()]] as [value, label]}<button
              aria-pressed={profileTab === value}
              onclick={() => (profileTab = value)}
            >
              {label}
            </button>{/each}
        </div>
      </div>
      {#if profileTab==='offerings'}{#await import('./features/community/OfferingCatalog.svelte') then module}<module.default {auth} {communities} {memberships} authorId={actor.id} compact onCreate={auth.actor?.id===actor.id?()=>startOffering():undefined}/>{/await}{:else}
      {#each profilePosts as p}<PostCard
          post={p}
          community={communities.find((c) => c.id === p.community_id)}
          loggedIn={!!auth.actor}
          canVote={isMember(p.community_id)}
          onError={fail}
        />{/each}
      {#if nextCursor}<div class="profile-more">
          <Button variant="outline" disabled={busy} onclick={more}>
            {m.common_more_posts()}
          </Button>
        </div>{/if}
      {#if !profilePosts.length && !loading}<p class="search-state">
          {m.profile_empty()}
        </p>{/if}
      {/if}<ThreadEnd/>
    {:else if !loading}<div class="etnos-nodata">
        <h2>{m.profile_unavailable()}</h2>
        <p>{m.profile_unavailable_hint()}</p>
      </div>{/if}
  {:else if path === '/' || path === '/saved' || path === '/find'}
    <FeedRefresh
      enabled={path === '/' && modal === null && !searchDialogOpen && !authDialogOpen}
      busy={loading}
      onRefresh={load}
    >
      {#if path === '/saved'}<div class="cx-page-head">
          <h1>{m.home_saved()}</h1>
          <Bookmark size={18} />
        </div>{:else if path === '/find'}<div class="cx-page-head">
          <h1>{m.home_search_results()}</h1>
        </div>{:else}<h1 class="sr-only">{m.shell_nav_home()}</h1>
        <SkyStrip />
        <!-- Visitors see the same bar, but it leads to Masuk; writing needs an account. -->
        {#if !auth.actor}<div class="cx-composer-bar visitor-bar">
          <span class="cx-avatar sage" style="background:var(--brand-soft);color:var(--brand)" aria-hidden="true">+</span>
          <Button href="/login" variant="outline">{m.home_visitor_bar()}</Button>
        </div>{:else}<div class="cx-composer-bar">
          <span class="cx-avatar sage avatar-tinted" style={avatarTone(auth.actor.id)}>
            {initials(auth.actor.name)}
          </span>
          <Button
            onclick={() => open('compose')}
            type="button"
            variant="outline"
          >
            {m.home_compose_prompt()}
          </Button>
          <Button
            class="cx-button primary"
            onclick={() => open('compose')}
            type="button"
            variant="default"
          >
            {m.shell_post()}
          </Button>
        </div>{/if}{/if}
      {#if loading && !displayPosts.length}<ContentSkeleton />{/if}
      {#each displayPosts as p}<PostCard
          post={p}
          community={communities.find((c) => c.id === p.community_id)}
          loggedIn={!!auth.actor}
          canVote={isMember(p.community_id)}
          onError={fail}
          onSaved={() => {
            if (path === '/saved') saved = saved.filter((x) => x.bookmarked)
          }}
        />{/each}
      {#if !displayPosts.length && !loading}<div class="etnos-nodata">
          <div class="etnos-empty-graphic">
            {#if path === '/saved'}<Bookmark size={27} />{:else}<MessageCircle
                size={27}
              />{/if}
          </div>
          <h2>
            {path === '/saved'
              ? m.home_empty_saved()
              : path === '/find'
                ? m.home_empty_results()
                : feedTab === 'following'
                  ? m.home_empty_following()
                  : homeFilter.kind === 'kerja'
                    ? m.home_empty_work()
                    : homeFilter.kind === 'aksara'
                      ? m.home_empty_aksara()
                      : m.community_empty()}
          </h2>
          <p>
            {path === '/saved'
              ? m.home_empty_saved_hint()
              : feedTab === 'following'
                ? m.home_empty_following_hint()
                : homeFilter.kind === 'kerja'
                  ? m.home_empty_work_hint()
                  : homeFilter.kind === 'aksara'
                    ? m.home_empty_aksara_hint()
                    : m.home_empty_hint()}
          </p>
          <Button
            href={path === '/saved' && !auth.actor ? '/login' : '/communities'}
            class="cx-button"
            variant="outline"
          >
            {path === '/saved' && !auth.actor ? m.shell_login() : m.home_see_communities()}
          </Button>
        </div>{/if}
      {#if nextCursor && path === '/'}<div class="etnos-card">
          <Button
            class="cx-button"
            disabled={busy}
            onclick={more}
            type="button"
            variant="outline"
          >
            {m.common_more_posts()}
          </Button>
        </div>{/if}
      {#if !loading}<ThreadEnd/>{/if}
    </FeedRefresh>
  {:else}<div class="etnos-nodata">
      <h2>{m.page_unavailable()}</h2>
      <Button href="/" class="cx-button" variant="outline">{m.shell_nav_home()}</Button>
    </div>{/if}
  {#snippet rail()}
    {#if parts[0] === 'people' && profile}<div class="cx-context-block">{#await screens.kios() then panel}<panel.default owner={{ kind: 'actor', id: profile.id }} onCreate={auth.actor?.id === profile.id ? () => startOffering() : undefined} />{/await}</div>
    {:else if parts[0] === 'groups' && parts[1]}<div class="cx-context-block">{#await screens.kios() then panel}<panel.default owner={{ kind: 'group', id: parts[1] }} />{/await}</div>{/if}
    {#if parts[0] === 'wiki' && isEntrySegment(parts[1]) && entryRail.entry}{#await screens.entryRail() then panel}<panel.default entry={entryRail.entry} />{/await}
    {:else if parts[0] === 'wiki' && selectedPage?.revision}{#await screens.wikiContents() then panel}<panel.default text={selectedPage.revision.text} pageId={selectedPage.id} />{/await}{#await screens.wikiSources() then panel}<panel.default citations={selectedPage.revision.citations} variant="rail" />{/await}
    {:else if !['explore', 'news', 'communities', 'people', 'wiki', 'contexts', 'gabung', 'jadwal', 'aksara', 'peta-kata'].includes(parts[0])}<NewsSection
        compact
      />
    {/if}
    {#if selectedPost?.contexts?.length}<div class="cx-context-block">
        <h2>{m.rail_related()}</h2>
        {#each selectedPost.contexts as context}<a
            class="rail-context-link"
            href={'/wiki/' + context.slug}
          >
            {context.title}<ArrowUpRight size={14} />
          </a>{/each}
      </div>{/if}
    {#if community?.description && parts[0] === 'communities'}<div
        class="cx-context-block"
      >
        <h2>{m.rail_about({ name: community.title })}</h2>
        <p class="cx-hint">{community.description}</p>
      </div>{/if}
    {#if !(parts[0] === 'wiki' && isEntrySegment(parts[1]) && entryRail.entry)}<div class="cx-context-block">
      <div class="cx-section-head">
        <h2>{m.shell_nav_communities()}</h2>
        <a href="/communities" aria-label={m.rail_all_communities()}>
          <ArrowUpRight size={16} />
        </a>
      </div>
      {#each communities
        .filter((c) => c.id !== community?.id)
        .slice(0, 5) as c}<a
          href={'/communities/' + c.id}
          class="cx-community-mini"
        >
          <span class="cx-avatar sage small avatar-tinted" style={avatarTone(c.id)}>{initials(c.title)}</span>
          <span>
            <strong>{c.title}</strong>
            <small>
              {c.visibility === 'public' ? m.community_public() : m.community_members_only()}
            </small>
          </span>
        </a>{/each}{#if !communities.length}<p class="cx-hint">
          {m.rail_no_communities()}
        </p>{/if}
    </div>{/if}
    <a href="/wiki" class="rail-knowledge-link">
      <BookOpen size={18} />
      <span>{OBSERVATORY_NAME}</span>
      <ArrowUpRight size={14} />
    </a>
    <div class="cx-rail-footer">
      <a
        href="https://github.com/yohn-maistre/honai-metro"
        target="_blank"
        rel="noreferrer"
      >
        Honai
      </a>
      <a
        href="https://github.com/yohn-maistre/etnos"
        target="_blank"
        rel="noreferrer"
      >
        {m.rail_source_code()}
      </a>
      <a href="/third-party-notices.txt" target="_blank" rel="noreferrer">
        {m.rail_licences()}
      </a>
      <span>{m.rail_open_source()}</span>
    </div>
  {/snippet}
</PlatformShell>
<NotificationHost />
{#if tandai.items.length}{#await screens.tandai() then panel}<panel.default />{/await}{/if}
{#if kamusWords.card}{#await import('./features/kamus/KamusCard.svelte') then module}<module.default />{/await}{/if}
{#if authDialogOpen}
  {#await screens.welcome() then panel}<panel.default exiting={authDialogLeaving} ready={(authDialogMode !== 'welcome' || !loading) && !authDialogLeaving} mode={authDialogMode} intro={welcomeIntro} bind:handle bind:publishing={publishingConsent} livePublishing={!!cap?.publication.liveAT} {busy} failed={new URLSearchParams(authSearch).has('error')} submitError={authDialogError} onsubmit={login} onclose={closeAuth}/>{/await}
{/if}
<Dialog.Root
  open={modal !== null}
  onOpenChange={(value) => {
    if (!value) closeModal()
  }}
>
  <Dialog.Content
    class={'platform-dialog' + (modal === 'compose' ? ' compose-dialog' : '')}
    showCloseButton={modal !== 'compose'}
    springEntrance={modal === 'compose'}
    onEscapeKeydown={(event) => {
      if (modal === 'compose' || modal === 'wiki' || modal === 'proposal') {
        event.preventDefault()
        closeModal()
      }
    }}
    onInteractOutside={(event) => {
      if (modal === 'compose' || modal === 'wiki' || modal === 'proposal') {
        event.preventDefault()
        if (!discardDraft) closeModal()
      }
    }}
  >
    <Dialog.Header>
      {#if modal === 'compose'}<Button
          variant="ghost"
          size="icon"
          class="compose-cancel"
          aria-label={m.modal_close_composer()}
          disabled={composeState.busy}
          onclick={closeModal}
        >
          <X size={19} />
        </Button>
        <Button
          class="compose-submit"
          disabled={!composeState.canSubmit}
          onclick={() => composerApi?.send()}
        >
          {m.shell_post()}
        </Button>{/if}
      <Dialog.Title>
        {modal === 'compose'
          ? m.shell_new_post()
          : modal === 'community'
            ? m.modal_new_community()
            : modal === 'wiki'
              ? m.modal_wiki_page()
              : modal === 'proposal'
                ? m.modal_propose()
                : modal === 'join'
                  ? m.community_request_join()
                  : m.modal_manage()}
      </Dialog.Title><Dialog.Description class="sr-only">
        {m.modal_description()}
      </Dialog.Description>
    </Dialog.Header>
    {#if modal === 'manage'}<div class="etnos-stack" style="margin-top:20px">
        {#if communities.find((c) => c.id === communityId)}{#await screens.settings() then panel}<panel.default
            community={communities.find((c) => c.id === communityId)!}
            onSaved={(next) => (communities = communities.map((c) => (c.id === next.id ? { ...c, ...next } : c)))}
          />{/await}<section class="community-labels-settings" aria-label={m.modal_labels()}><h3 style="font-size:15px;margin:0 0 10px">{m.modal_labels()}</h3>{#await screens.labels() then panel}<panel.default {communityId} hidden={communities.find((c) => c.id === communityId)?.visibility === 'hidden-private'} onSaved={() => { labelsTick++; delete kamusStarted[communityId] }} />{/await}</section>{#await screens.seasons() then panel}<panel.default {communityId} />{/await}{/if}
        <h3 style="font-size:15px">{m.modal_join_requests()}</h3>
        {#each joinRequests.filter((r) => r.state === 'pending') as r}<article
            class="etnos-review"
          >
            <p>{r.message}</p>
            <div class="cx-actions">
              <Button
                class="cx-button small"
                disabled={busy}
                onclick={() =>
                  mutate(async () => {
                    await request(`/v1/communities/${communityId}/decide`, {
                      actorId: r.actor_id,
                      approve: true,
                    })
                    await manage(communityId)
                  })}
                type="button"
                variant="outline"
              >
                {m.modal_accept()}
              </Button>
              <Button
                class="cx-button small"
                disabled={busy}
                onclick={() =>
                  mutate(async () => {
                    await request(`/v1/communities/${communityId}/decide`, {
                      actorId: r.actor_id,
                      approve: false,
                    })
                    await manage(communityId)
                  })}
                type="button"
                variant="outline"
              >
                {m.modal_decline()}
              </Button>
            </div>
          </article>{/each}{#if !joinRequests.some((r) => r.state === 'pending')}<p
            class="cx-hint"
          >
            {m.modal_no_requests()}
          </p>{/if}
        <h3 style="font-size:15px">{m.modal_reports()}</h3>
        {#each reports.filter((r) => r.state === 'open') as r}<article
            class="etnos-review"
          >
            <a
              href={'/square/' + r.post_id}
              class="cx-text-link"
              onclick={() => (modal = null)}
            >
              {m.modal_see_post()}<ArrowUpRight size={13} />
            </a>
            <p>{r.reason}</p>
            <Button
              class="cx-button small"
              disabled={busy}
              onclick={() =>
                mutate(async () => {
                  await request(`/v1/reports/${r.id}/decide`, {
                    state: 'resolved',
                    decision: 'Ditinjau pengelola melalui ETNOS',
                  })
                  await manage(communityId)
                })}
              type="button"
              variant="outline"
            >
              {m.modal_mark_reviewed()}
            </Button>
          </article>{/each}{#if !reports.some((r) => r.state === 'open')}<p
            class="cx-hint"
          >
            {m.modal_no_reports()}
          </p>{/if}
      </div>
      <details class="form-details">
        <summary>{m.modal_moderation()}</summary>
        {#each moderation.posts as item}<div class="etnos-review">
            <a href={'/square/' + item.id}>
              {item.text.slice(0, 120) || m.shell_post()}
            </a>
            <small>
              {item.hidden ? m.modal_hidden() : ''}
              {item.locked ? m.modal_locked() : ''}
              {item.pinned ? m.modal_pinned() : ''}
            </small>
            {#if item.hidden}<Button
                variant="outline"
                size="sm"
                onclick={async () => {
                  try {
                    await request(`/v1/posts/${item.id}/moderate`, {
                      action: 'restore',
                      reason: 'Ditinjau melalui antrean moderator',
                    })
                    await manage(communityId)
                  } catch (e) {
                    modalError =
                      e instanceof Error ? e.message : m.common_not_saved()
                  }
                }}
              >
                {m.modal_restore()}
              </Button>{/if}
          </div>{/each}{#each moderation.events.slice(0, 20) as event}<p
            class="cx-hint"
          >
            {event.action} · {event.reason}
          </p>{/each}{#if !moderation.events.length}<p class="cx-hint">
            {m.modal_no_actions()}
          </p>{/if}
      </details>
    {:else if modal === 'compose' && auth.actor}{#await screens.composer() then panel}<panel.default
        bind:this={composerApi}
        onStateChange={(state) => (composeState = state)}
        actor={auth.actor}
        communities={communities.filter((c) => isMember(c.id))}
        initialCommunity={communityId}
        initialUrl={composeUrl}
        initialKind={composeKind}
        initialTentang={composePlace ? [{ slug: composePlace.id, title: composePlace.title, label: '' }] : []}
        onPosted={async (post) => {
          composeState = { dirty: false, busy: false, canSubmit: false }
          try {
            sessionStorage.setItem('etnos.asked.' + post.id, '1')
          } catch {
            /* Optional: only decides whether this tab follows an Aksara request. */
          }
          modal = null
          composePlace = null
          navigate('/square/' + post.id)
        }}
      />{/await}{:else}<form
        class="cx-form creation-form"
        style="margin-top:18px"
        onsubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        {#if modal === 'wiki'}<Label>
            {m.shell_nav_communities()}
            {#await screens.choice() then panel}<panel.default
              bind:value={communityId}
              required
              items={communities
                .filter((c) => isSteward(c.id) && c.visibility === 'public')
                .map((c) => ({ value: c.id, label: m.modal_public_suffix({ name: c.title }) }))}
            />{/await}
          </Label>{/if}
        {#if modal === 'community'}{#await screens.kindPicker() then panel}<panel.default
            bind:value={communityKind}
            onPick={(k) => {
              if (!k) return
              visibility = k.visibility
              if (k.admission !== 'invite') communityAdmission = k.admission
            }}
          />{/await}{/if}
        {#if modal === 'community' || modal === 'wiki'}<Label>
            {m.modal_name()}
            <Input bind:value={title} maxlength={160} required />
          </Label>{/if}
        {#if modal === 'community'}<Label>
            {m.modal_about_community()}
            <Textarea
              bind:value={description}
              maxlength={2000}
              rows={3}
              placeholder={m.modal_about_placeholder()}
              required
            ></Textarea>
          </Label>
          <Label>
            {m.modal_who_reads()}
            {#await screens.choice() then panel}<panel.default
              bind:value={visibility}
              required
              aria-label={m.modal_who_reads()}
              items={[
                {
                  value: 'public',
                  label: m.modal_reads_public(),
                },
                {
                  value: 'listed-private',
                  label: m.modal_reads_listed(),
                },
                { value: 'hidden-private', label: m.modal_reads_hidden() },
              ]}
            />{/await}
          </Label>
          {#if visibility === 'public'}<Label>
              {m.modal_who_joins()}
              {#await screens.choice() then panel}<panel.default
                bind:value={communityAdmission}
                aria-label={m.modal_who_joins()}
                items={[
                  { value: 'open', label: m.modal_joins_open() },
                  { value: 'approval', label: m.modal_joins_approval() },
                ]}
              />{/await}
            </Label>{/if}
          {#if visibility}<div class="audience-notice" role="status">
              <strong>
                {visibility === 'public'
                  ? m.modal_notice_public()
                  : visibility === 'listed-private'
                    ? m.modal_notice_listed()
                    : m.modal_notice_hidden()}
              </strong>
              <p>
                {visibility === 'public'
                  ? communityAdmission === 'open'
                    ? m.modal_notice_open()
                    : m.modal_notice_approval()
                  : m.modal_notice_invite()}
              </p>
            </div>{/if}
          {#await screens.labels() then panel}<panel.default hidden={visibility === 'hidden-private'} bind:about={communityAbout} bind:languages={communityLanguages} bind:groupId={communityGroup} />{/await}{/if}
        {#if modal === 'join'}<Label>
            {m.modal_join_message()}<Textarea
              bind:value={text}
              maxlength={500}
              placeholder={m.modal_join_placeholder()}
              required
              rows={5}
            />
          </Label>{/if}
        {#if modal === 'wiki' || modal === 'proposal'}
          <div class="wiki-draft-notice">
            <p>{m.wiki_draft_notice()}</p>
            {#if wikiRestored}<strong>
                {m.wiki_draft_restored()}
              </strong>{/if}
            {#if wikiDraftStatus}<small role="status">
                {wikiDraftStatus}
              </small>{/if}
            {#if wikiConflict}<p role="alert">
                {m.wiki_draft_conflict()}
              </p>
              <a
                href={'/wiki/' + selectedPage?.id}
                target="_blank"
                rel="noopener"
              >
                {m.wiki_open_latest()}
              </a>
              <Button
                type="button"
                variant="outline"
                onclick={() => (wikiBase = selectedPage?.revision_id ?? null)}
              >
                {m.wiki_use_latest()}
              </Button>{/if}
          </div>
          <div class="wiki-editor-field">
            <Label>
              {m.wiki_body()}
            </Label>{#await import('./features/posts/DocumentEditor.svelte') then module}<module.default
                bind:value={text}
                label={m.wiki_body_label()}
                max={50000}
                disabled={busy}
              />{/await}
          </div>
          <details class="wiki-draft-details" open>
            <summary>{m.wiki_sources_details()}</summary>
            <Label>
              {m.wiki_sources()}<Textarea
                bind:value={citations}
                placeholder={m.wiki_sources_placeholder()}
                rows={3}
              />
            </Label><Label>
              {m.wiki_language()}<Input bind:value={language} maxlength={40} required />
            </Label><Label>
              {m.wiki_attribution()}<Input
                bind:value={perspective}
                maxlength={300}
                required
              />
            </Label>
          </details>
          <p class="cx-hint">
            {m.wiki_draft_private()}
          </p>
        {/if}
        {#if modalError}<p class="cx-form-error" role="alert">
            {modalError}
          </p>{/if}
        <div class="creation-submit">
          <Button
            class="cx-button primary"
            disabled={busy ||
              wikiConflict ||
              (modal === 'community' && !visibility) ||
              ((modal === 'wiki' || modal === 'proposal') &&
                (!text.trim() || text.length > 50000)) ||
              (modal === 'wiki' && !communityId)}
            type="submit"
            variant="default"
          >
            {#if busy}<LoaderCircle size={15} />{/if}{modal === 'join'
              ? m.modal_send_request()
              : modal === 'proposal' || modal === 'wiki'
                ? m.modal_submit_review()
                : m.modal_create()}<Send size={14} />
          </Button>
        </div>
      </form>{/if}
  </Dialog.Content>
</Dialog.Root>

<AlertDialog.Root bind:open={discardDraft}>
  <AlertDialog.Content class="draft-confirm">
    <AlertDialog.Header>
      <AlertDialog.Title>{m.draft_discard_title()}</AlertDialog.Title><AlertDialog.Description
      >
        {modal === 'wiki' || modal === 'proposal'
          ? m.draft_discard_wiki()
          : m.draft_discard_post()}
      </AlertDialog.Description>
    </AlertDialog.Header><AlertDialog.Footer>
      <AlertDialog.Cancel>{m.draft_keep_writing()}</AlertDialog.Cancel><AlertDialog.Action
        onclick={() => {
          if (modal === 'wiki' || modal === 'proposal') forgetWikiDraft()
          composeState = { dirty: false, busy: false, canSubmit: false }
          modal = null
          discardDraft = false
        }}
      >
        {m.draft_discard()}
      </AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>

{#if searchUsed}{#await screens.searchDialog() then panel}<panel.default
  bind:open={searchDialogOpen}
  bind:query={searchQuery}
  {navigate}
/>{/await}{/if}
