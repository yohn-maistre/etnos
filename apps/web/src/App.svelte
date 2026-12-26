<script lang="ts">
  // The shell: routing, the data that several screens share (session, communities, memberships, the feed), the
  // sign-in dialog and the history of the address bar. Pages live under features/ and load when first shown
  // (lib/lazy-screens.ts); the dialogs are in features/posts/AppDialogs.svelte.
  import { onMount, tick } from 'svelte'
  import { SvelteURLSearchParams } from 'svelte/reactivity'
  import { Button } from '$lib/components/ui/button/index.js'
  import NotificationHost from './components/NotificationHost.svelte'
  import RouteProgress from './components/RouteProgress.svelte'
  import ContentSkeleton from './components/ContentSkeleton.svelte'
  import PageError from './components/PageError.svelte'
  import PlatformShell from './components/PlatformShell.svelte'
  import ShellRail from './components/ShellRail.svelte'
  import HomeFeed from './features/posts/HomeFeed.svelte'
  import SignupWelcome from './features/community/SignupWelcome.svelte'
  import AppDialogs, { type DialogKind, type DialogPreset } from './features/posts/AppDialogs.svelte'
  import { tandai } from './features/posts/tentang.svelte.ts'
  import { setHomeFilter, homeFilterParams } from './features/posts/home-filter.svelte'
  import { placeScope } from './features/maps/place-scope.svelte'
  import { disablePush, renewPush } from './features/accounts/push'
  import { startLogin, loginError, type LoginMode } from './features/accounts/login'
  import { hasSeenWelcome, rememberWelcome, safeBrowsePath, hasBootedThisSession, rememberBoot } from './features/accounts/welcome'
  import { contextRedirect, entryTab, isEntrySegment, isPageId } from './features/knowledge/entry-routes.ts'
  import { clearWikiDrafts } from './features/knowledge/wiki/wiki-drafts'
  import { kamus as kamusWords, setKamusViewer } from './features/kamus/kamus-posts.svelte.ts'
  import { clearOfflineSession, flushOutbox, setOfflineActor } from './lib/offline-store.ts'
  import { notifyError, dismissNotifications, playCue, notificationPreferences } from './lib/notifications.svelte'
  import { pulse } from './lib/network.svelte'
  import { bootReady } from './lib/boot-ready.svelte'
  import { screens, preloadLink } from './lib/lazy-screens'
  import { DASBOR, commonsPath, directoryTarget, foundingLink, interceptLink, linkedTab, pageHeading } from './lib/app-routes'
  import { mutate, work } from './lib/busy.svelte'
  import { applyAppearance, restoreAppearance, startAppearanceClock } from './lib/appearance.svelte'
  import { startExploreBootstrap } from './features/explore/explore-data'
  import { m } from './paraglide/messages.js'
  import {
    request,
    setCsrf,
    ApiError,
    writeCount,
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
    type ExploreBootstrap,
  } from './lib/api'
  // The search dialog loads the first time it opens, then stays mounted so it can close gently.
  let searchUsed = $state(false)
  $effect(() => {
    if (searchDialogOpen) searchUsed = true
  })
  /** The node's copy of this device's push subscription is renewed once per visit. */
  let pushRenewed = false,
    firstRunShown = false
  let searchQuery = $state(''),
    searchDialogOpen = $state(false),
    profileTab = $state('posts'),
    profile = $state<Actor | null>(null),
    forceLocalFeed = $state(false)
  const hasTitipSuara = (q: string) => new URLSearchParams(q).get('titip-suara') === '1'
  const initialSharedVoice = hasTitipSuara(location.search)
  let pendingSharedVoice = $state(initialSharedVoice)
  let authSettled = $state(false)
  const firstWelcome = location.pathname === '/' && !hasSeenWelcome() && !initialSharedVoice
  const initialBoot = location.pathname === '/' && !initialSharedVoice && (firstWelcome || !hasBootedThisSession())
  const bootActive = typeof document !== 'undefined' && document.documentElement.dataset.boot === 'on'
  let welcomeMounted = $state(false)
  let welcomeFailed = $state(false)
  let bootCleared = $state(!bootActive)
  // Preload WelcomeDialog when first-visit welcome or /login needs it.
  if (firstWelcome || location.pathname === '/login') {
    void screens.welcome().catch(() => { welcomeFailed = true })
  }
  let bootExitTimer: ReturnType<typeof setTimeout> | undefined
  let authDialogOpen = $state(location.pathname === '/login' || firstWelcome),
    authDialogMode = $state<'welcome' | 'login' | 'signup'>(firstWelcome ? 'welcome' : new URLSearchParams(location.search).get('mode') === 'signup' ? 'signup' : 'login'),
    authSearch = $state(location.pathname === '/login' ? location.search : ''),
    authDialogError = $state(''),
    welcomeIntro = $state(firstWelcome),
    authDialogLeaving = $state(false)
  let bootOverlayDismissed = !bootActive
  let bootTimedOut = $state(false)
  if (bootActive && typeof window !== 'undefined') {
    const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
    const startedAt = (window as { __etnosBootAt?: number }).__etnosBootAt ?? Date.now()
    const ceilingMs = reduced ? 0 : Math.max(0, 2200 - (Date.now() - startedAt))
    if (ceilingMs === 0) bootTimedOut = true
    else setTimeout(() => { bootTimedOut = true }, ceilingMs)
  }
  function dismissBootOverlay(handoffToWelcome: boolean) {
    if (bootOverlayDismissed) return
    bootOverlayDismissed = true
    const el = document.getElementById('etnos-boot')
    const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
    const startedAt = (window as { __etnosBootAt?: number }).__etnosBootAt ?? Date.now()
    const minDrawMs = reduced ? 0 : initialBoot ? 580 : 120
    const waitMs = Math.max(0, minDrawMs - (Date.now() - startedAt))
    const lift = () => {
      bootCleared = true
      if (!el) {
        document.documentElement.dataset.boot = 'skip'
        return
      }
      el.classList.add('ready')
      const hide = () => {
        el.classList.add('leaving')
        bootExitTimer = setTimeout(() => {
          document.documentElement.dataset.boot = 'skip'
          el.remove()
        }, reduced ? 0 : handoffToWelcome ? 140 : 220)
      }
      if (reduced || typeof requestAnimationFrame === 'undefined') {
        hide()
      } else {
        requestAnimationFrame(() => requestAnimationFrame(hide))
      }
    }
    if (waitMs > 0) bootExitTimer = setTimeout(lift, waitMs)
    else lift()
  }
  $effect(() => {
    if (bootOverlayDismissed) return
    if (!bootTimedOut) {
      if (loading) return
      if (!bootReady.fonts) return
      if (path === '/') {
        if (!bootReady.sky) return
        if (auth.actor && !bootReady.composer) return
        if (typeof window !== 'undefined' && window.innerWidth >= 1040) {
          if (!bootReady.news || !bootReady.jejak) return
        }
      }
    }
    const needsWelcome = authDialogOpen && authDialogMode === 'welcome' && !auth.actor
    if (needsWelcome && !welcomeMounted && !welcomeFailed && !bootTimedOut) return
    if (authDialogOpen && authDialogMode === 'welcome' && auth.actor) {
      authDialogOpen = false
    }
    dismissBootOverlay(needsWelcome && welcomeMounted)
  })
  // An old place, language or topic address opens the same entry under /wiki (the internal note "one-page-system" §3).
  {
    const moved = contextRedirect(location.pathname, location.search)
    if (moved) window.history.replaceState(window.history.state, '', moved + location.hash)
  }
  let path = $state(['/board', '/login', '/work'].includes(location.pathname) ? '/' : directoryTarget(location.pathname, location.search) ? '/explore' : commonsPath(location.pathname)),
    search = $state(location.pathname === '/login' ? '' : location.search),
    loading = $state(true),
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
    publishingConsent = $state(false)
  let modal = $state<DialogKind | null>(null)
  let dialogs = $state<ReturnType<typeof AppDialogs>>()
  let unread = $state(0)
  let prevUnreadActor = ''
  let prevUnreadCount: number | null = null
  $effect(() => {
    const actorId = auth.actor?.id ?? ''
    if (!actorId) {
      prevUnreadActor = ''
      prevUnreadCount = null
      return
    }
    if (prevUnreadActor === actorId && prevUnreadCount !== null && unread > prevUnreadCount) {
      playCue('activity')
    }
    prevUnreadActor = actorId
    prevUnreadCount = unread
  })
  // Incoming-DM cue on window focus or tab return, with cooldown and error backoff (no background interval).
  let prevDmActor = ''
  let prevDmVersions: Map<string, number> | null = null
  let nextDmCheckAt = 0
  let dmErrorStreak = 0
  $effect(() => {
    const actorId = auth.actor?.id ?? ''
    const onMessages = path.startsWith('/messages')
    const soundOn = notificationPreferences.messagesSound
    if (!actorId) {
      prevDmActor = ''
      prevDmVersions = null
      nextDmCheckAt = 0
      dmErrorStreak = 0
      return
    }
    if (prevDmActor !== actorId) {
      prevDmActor = actorId
      prevDmVersions = null
      nextDmCheckAt = 0
      dmErrorStreak = 0
    }
    if (!soundOn || onMessages) return
    let abort: AbortController | null = null
    let inFlight = false
    const check = async () => {
      if (inFlight || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return
      const now = Date.now()
      if (now < nextDmCheckAt) return
      inFlight = true
      abort = new AbortController()
      try {
        const list = await request<{ id: string; state: string; version: number; readVersion: number; incoming: boolean }[]>(
          '/v1/dm/threads',
          undefined,
          abort.signal,
          true,
        )
        if (abort.signal.aborted || auth.actor?.id !== actorId) return
        dmErrorStreak = 0
        nextDmCheckAt = Date.now() + 60_000
        if (prevDmVersions === null) {
          prevDmVersions = new Map(list.map((t) => [t.id, t.version]))
          return
        }
        let incoming = false
        for (const t of list) {
          const prev = prevDmVersions.get(t.id)
          if (prev === undefined && t.state === 'pending' && t.incoming) incoming = true
          else if (prev !== undefined && t.version > prev && t.version > t.readVersion) incoming = true
          prevDmVersions.set(t.id, t.version)
        }
        if (incoming) playCue('message')
      } catch {
        dmErrorStreak = Math.min(dmErrorStreak + 1, 4)
        nextDmCheckAt = Date.now() + 60_000 * 2 ** dmErrorStreak
      } finally {
        inFlight = false
      }
    }
    const onWake = () => {
      if (document.visibilityState === 'visible') void check()
    }
    window.addEventListener('focus', onWake)
    document.addEventListener('visibilitychange', onWake)
    return () => {
      window.removeEventListener('focus', onWake)
      document.removeEventListener('visibilitychange', onWake)
      abort?.abort()
    }
  })
  let generation = 0
  const parts = $derived(path.split('/').filter(Boolean)),
    community = $derived(communities.find((c) => c.id === parts[1])),
    isMember = (id: string) => memberships.some((m) => m.community_id === id)
  const heading = $derived(pageHeading(path, community?.title))
  // Kamus in posts: the reader's own settings (Mode belajar) follow who is signed in.
  $effect(() => setKamusViewer(auth.actor?.id ?? ''))
  $effect(() => setOfflineActor(auth.actor?.id ?? null))
  function fail(value: unknown) {
    notifyError(value)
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
    // Opened from outside: step one level up in the hierarchy.
    else if (path.startsWith('/silsilah/')) navigate('/silsilah')
    else if (path === '/silsilah' || path === '/wiki/silsilah') navigate('/wiki')
    else if (path.startsWith('/wiki/data/')) navigate('/wiki/data')
    else if (path.startsWith('/wiki/')) navigate('/wiki')
    else if (path === '/wiki') navigate('/explore')
    else navigate('/')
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
    if (work.busy) return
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
      let exploreBoot: ExploreBootstrap | null = null
      if (shared && showsFeed && !(path === '/' && feedTab === 'following')) {
        try {
          boot = await request<Bootstrap>('/v1/bootstrap?' + filters)
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 404)) throw e
        }
        if (mine !== generation) return
      } else if (shared && path === '/explore') {
        try {
          exploreBoot = await startExploreBootstrap(true)
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 404)) throw e
        }
        if (mine !== generation) return
      }
      const shellBoot = boot
        ? { me: boot.me, communities: boot.communities, wiki: boot.wiki, capabilities: boot.capabilities, memberships: boot.memberships, following: boot.following, unread: boot.unread }
        : exploreBoot?.shell
          ? { ...exploreBoot.shell, communities: exploreBoot.communities }
          : null
      const identity = shellBoot?.me ?? (await request<Auth>('/auth/me'))
      if (mine !== generation) return
      // A session that ended or changed since the last screen refreshes the shared lists too.
      if (sharedCache && sharedCache.actor !== (identity.actor?.id ?? '')) shared = true
      auth = identity
      authSettled = true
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
        : shellBoot && !showsFeed
          ? [shellBoot.communities, { items: [] as Post[], pinned: [] as Post[], nextCursor: null }, shellBoot.wiki, shellBoot.memberships, shellBoot.capabilities, shellBoot.following]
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
        : shellBoot
          ? shellBoot.unread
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
          authSettled = true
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
  function stripTitipSuara() {
    const u = new URL(location.href)
    if (!u.searchParams.has('titip-suara')) return
    u.searchParams.delete('titip-suara')
    const nextSearch = u.searchParams.size ? '?' + u.searchParams.toString() : ''
    window.history.replaceState(window.history.state, '', u.pathname + nextSearch + u.hash)
    search = nextSearch
  }
  $effect(() => {
    if (hasTitipSuara(search)) pendingSharedVoice = true
  })
  $effect(() => {
    if (!pendingSharedVoice || !authSettled || loading) return
    if (auth.actor) {
      if (!dialogs) return
      pendingSharedVoice = false
      authDialogOpen = false
      stripTitipSuara()
      open('compose')
    } else {
      pendingSharedVoice = false
      stripTitipSuara()
      void import('./features/posts/voice').then((v) => v.clearSharedVoice()).catch(() => {})
      navigate('/login')
    }
  })
  function startOffering(id=''){
    const eligible=communities.filter(c=>c.publication==='local'&&memberships.some(m=>m.community_id===c.id))
    const room=id?eligible.find(c=>c.id===id):eligible.find(c=>c.visibility==='public')??eligible[0]
    if(!room){fail(m.app_offer_needs_room());return}
    open('compose',room.id,{kind:'offering'})
  }
  function open(kind: DialogKind, id = '', preset: DialogPreset = {}) {
    dialogs?.open(kind, id, preset)
  }
  async function login(mode: LoginMode = 'login', invitation = '', provider?: 'host' | 'bluesky', ageConfirmed = false) {
    authDialogError = ''
    await mutate(async () => {
      try {
        await startLogin({ mode, invitation, provider, ageConfirmed, handle, publishing: publishingConsent, authSearch })
      } catch (e) {
        authDialogError = loginError(mode, e)
        throw e
      }
    })
  }
  async function logout() {
    if (auth.actor) clearWikiDrafts(auth.actor.id)
    void clearOfflineSession()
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
    if (!nextCursor || work.busy) return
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
    const onOnline = () => {
      const actorId = auth.actor?.id ?? null
      if (actorId) void flushOutbox(actorId, (p, b) => request(p, b, undefined, true))
    }
    window.addEventListener('online', onOnline)
    void load()
    return () => {
      window.removeEventListener('online', onOnline)
      dismissNotifications()
      clearTimeout(bootExitTimer)
      stopClock()
    }
  })
</script>

<svelte:head><title>{heading} · etnos</title></svelte:head>
<svelte:window
  onkeydown={(e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !e.defaultPrevented && !(e.target instanceof Element && e.target.closest('input,textarea,[contenteditable="true"],.document-editor'))) {
      e.preventDefault()
      searchDialogOpen = !searchDialogOpen
    }
  }}
  onclick={(e) => interceptLink(e, navigate)}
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
    if (dialogs?.blocksUnload())
      event.preventDefault()
  }}
/>
<RouteProgress />
<PlatformShell
  {path}
  {heading}
  {auth}
  {communities}
  {memberships}
  stewards={memberships.some((m) => ['owner', 'moderator'].includes(m.role))}
  {unread}
  onBack={goBack}
  onCompose={() => open('compose')}
  onRefresh={() => load(true)}
  onLogout={logout}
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
  {#if loading && !posts.length && !selectedPost && path !== '/' && path !== '/saved' && path !== '/find' && !['messages', 'notifications', 'groups', 'work', 'contexts', 'topics', 'explore', 'news', 'login', 'wiki', 'jadwal', 'aksara', 'peta-kata', 'cetak', 'silsilah', 'hari', 'mulai', 'antrean', 'komunitas', 'lembaga'].includes(parts[0])}<ContentSkeleton
    />
  {:else if path === '/recover-messages'}{#await screens.vault() then panel}<panel.default recovery />{/await}
  {:else if error}<PageError {error} missing={errorStatus === 404} wiki={parts[0] === 'wiki'} onSearch={() => (searchDialogOpen = true)} onRetry={() => load(true)} />
  {:else if parts[0] === 'hari' && parts[1] && !parts[2]}{#await screens.chronicleDay()}<ContentSkeleton />{:then screen}<screen.default day={decodeURIComponent(parts[1])} {search} />{/await}
  {:else if path === '/jadwal' || path === '/aksara'}{#await import('./features/aksara/JadwalPage.svelte') then module}<module.default />{/await}
  {:else if path === '/peta-kata' || path === '/wiki/peta-kata'}{#await import('./features/kamus/PetaKataPage.svelte') then module}<module.default />{/await}
  {:else if parts[0] === 'news' && parts[1]}{#await import('./features/news/NewsPage.svelte')}<ContentSkeleton
      />{:then { default: NewsPage }}<NewsPage id={parts[1]} {auth} {communities} {memberships} onError={fail} onShare={(url) => open('compose', '', { url })} />{/await}
  {:else if path === '/voices'}{#await import('./features/explore/EngagementPage.svelte') then module}<module.default {auth} onAsk={() => open('compose', '', { kind: 'poll' })} />{/await}
  {:else if path === '/privasi'}{#await import('./features/about/PrivacyPage.svelte') then module}<module.default />{/await}
  {:else if parts[0] === 'antrean' && parts[1] && !parts[2]}{#await import('./features/accounts/InviteClaimPage.svelte') then module}<module.default claim={parts[1]} />{/await}
  {:else if path === '/tentang'}{#await import('./features/about/AboutPage.svelte') then module}<module.default />{/await}
  {:else if path === '/lini-masa' || path === '/wiki/lini-masa'}{#await import('./features/knowledge/Timeline.svelte') then module}<module.default />{/await}
  {:else if path === '/news'}{#await import('./features/news/NewsIndex.svelte') then module}<module.default {search} {navigate} />{/await}
  {:else if parts[0] === 'cetak' && parts[1] && parts[2] && !parts[3]}{#await import('./features/cetak/CetakPage.svelte')}<ContentSkeleton />{:then module}<module.default kind={parts[1]} id={decodeURIComponent(parts[2])} {navigate} />{/await}
  {:else if parts[0] === 'silsilah' || (parts[0] === 'wiki' && parts[1] === 'silsilah')}{#await import('./features/silsilah/SilsilahRouter.svelte')}<ContentSkeleton />{:then module}<module.default parts={parts[0] === 'wiki' ? parts.slice(1) : parts} {search} {auth} {navigate} />{/await}
  {:else if path === '/labs/spaces'}{#await screens.spacesLab()}<ContentSkeleton />{:then screen}<screen.default />{/await}
  {:else if parts[0] === 'wiki' && parts[1] === 'peta' && !parts[2]}
    {#await import('./features/knowledge/KnowledgeMapPage.svelte')}<ContentSkeleton />{:then module}<module.default />{/await}
  {:else if parts[0] === 'wiki' && parts[1] === 'lihat' && !parts[3]}
    {#await import('./features/knowledge/viewer/Viewer.svelte')}<ContentSkeleton />{:then module}<module.default id={parts[2] ? decodeURIComponent(parts[2]) : ''} list={new SvelteURLSearchParams(search).get('daftar') ?? ''} grid={!parts[2] || new SvelteURLSearchParams(search).get('semua') === '1'} />{/await}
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
  {:else if path === '/komunitas/baru'}
    {#await screens.newCommunity()}<ContentSkeleton />{:then module}<module.default {auth} {navigate} onCreated={() => void load(true)} />{/await}
  {:else if path === '/lembaga/baru'}
    {#await screens.newLembaga()}<ContentSkeleton />{:then module}<module.default {auth} {navigate} />{/await}
  {:else if path === '/agents'}
    {#await import('./features/agents/AgentConnections.svelte') then module}<module.default {auth} />{/await}
  {:else if path === '/preferences'}
    {#await screens.preferences()}<ContentSkeleton />{:then screen}<screen.default {auth} {memberships} onLogout={logout} />{/await}
  {:else if parts[0] === 'messages'}
    {#await import('./features/accounts/messaging/MessagingPage.svelte') then module}<module.default {auth} {path} {search} {navigate} />{/await}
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
    {#await screens.activity()}<ContentSkeleton />{:then screen}<screen.default {auth} {navigate} onError={fail} onUnread={(n) => (unread = n)} />{/await}
  {:else if path === '/groups' && !search.includes('create=true')}
    {#await screens.directory()}<ContentSkeleton />{:then screen}<screen.default {auth} {communities} {memberships} view="organizations" onCreate={() => open('community')} {navigate} />{/await}
  {:else if parts[0] === 'groups' && parts[1] && parts[2] === 'kerja'}
    {#await screens.workspace()}<ContentSkeleton />{:then module}<module.default groupId={parts[1]} {auth} {communities} />{/await}
  {:else if parts[0] === 'groups' && parts[1] && parts[2] === 'situs'}
    {#await screens.situsEditor()}<ContentSkeleton />{:then module}<module.default groupId={parts[1]} {auth} />{/await}
  {:else if ['groups', 'work', 'contexts', 'explore'].includes(parts[0])}
    {#await screens.features()}<ContentSkeleton />{:then screen}<screen.default {path} {auth} onError={fail} {navigate} />{/await}
  {:else if parts[0] === 'wiki' && parts[1] === 'jenis'}
    {#await import('./features/knowledge/KindPage.svelte')}<ContentSkeleton />{:then module}<module.default kind={parts[2] ?? 'semua'} {search} />{/await}
  {:else if parts[0] === 'wiki' && isEntrySegment(parts[1]) && !parts[2] && !(isPageId(parts[1]) && search.includes('view=riwayat'))}
    {#await screens.entry()}<ContentSkeleton />{:then screen}<screen.default slug={decodeURIComponent(parts[1])} initialTab={entryTab(search)} {auth} {communities} canVote={isMember} onError={fail} onCompose={(place) => open('compose', '', { place: place ?? null })} />{/await}
  {:else if parts[0] === 'wiki' && !parts[1]}
    {#await import('./features/knowledge/EnsiklopediaFront.svelte')}<ContentSkeleton />{:then module}<module.default {auth} {memberships} {communities} />{/await}
  {:else if parts[0] === 'wiki'}
    {#if loading}<ContentSkeleton
      />{:else if !selectedPage}{#await import('./features/knowledge/EnsiklopediaFront.svelte')}<ContentSkeleton />{:then module}<module.default {auth} {memberships} {communities} />{/await}{:else}{#await import('./features/knowledge/wiki/WikiPageRoute.svelte')}<ContentSkeleton/>{:then module}<module.default page={selectedPage} pages={wiki} {proposals} {history} {communities} {memberships} {auth} onPropose={() => open('proposal')} onShare={(url) => open('compose', '', { url })} onLoad={load} />{/await}{/if}
  {:else if parts[0] === 'communities' && parts[1]}
    {#await screens.community()}<ContentSkeleton />{:then screen}<screen.default
      {community}
      {communities}
      {auth}
      {memberships}
      {posts}
      {wiki}
      {nextCursor}
      {loading}
      {search}
      bind:tab
      onOpen={open}
      onStartOffering={startOffering}
      onLoad={load}
      onMore={more}
    />{/await}
  {:else if path === '/communities'}
    {#if auth.actor && new SvelteURLSearchParams(search).get('welcome') === '1'}<SignupWelcome name={auth.actor.name} {navigate} />{/if}
    {#await screens.directory()}<ContentSkeleton />{:then screen}<screen.default {auth} {communities} {memberships} view={new URLSearchParams(search).get('view') === 'joined' ? 'joined' : 'rooms'} onCreate={() => open('community')} {navigate} />{/await}
  {:else if parts[0] === 'square'}
    {#await screens.thread()}<ContentSkeleton />{:then screen}<screen.default post={selectedPost} {replies} cursor={repliesCursor} {auth} {communities} {memberships} {search} {loading} onLoad={load} onOpen={open} />{/await}
  {:else if parts[0] === 'gabung' && !foundingLink(search)}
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
    {#await screens.profile()}<ContentSkeleton />{:then screen}<screen.default
      bind:profile
      bind:following
      bind:profileTab
      {auth}
      {communities}
      {memberships}
      {posts}
      {nextCursor}
      {loading}
      onStartOffering={() => startOffering()}
      onMore={more}
    />{/await}
  {:else if path === '/' && cap?.nodeMode === 'node' && !forceLocalFeed}
    {#await screens.workspace()}<ContentSkeleton />{:then module}<module.default nodeMode={true} {auth} {communities} onSwitchToFeed={() => (forceLocalFeed = true)} />{/await}
  {:else if path === '/' || path === '/saved' || path === '/find'}
    <HomeFeed
      {path}
      {auth}
      {communities}
      {memberships}
      {posts}
      bind:saved
      {feedTab}
      {nextCursor}
      {loading}
      refreshEnabled={modal === null && !searchDialogOpen && !authDialogOpen}
      onCompose={() => open('compose')}
      onExpandCompose={(preset) =>
        open('compose', preset.communityId, {
          text: preset.text,
          ...(preset.kind ? { kind: preset.kind } : {}),
          ...(preset.place ? { place: preset.place } : {}),
        })}
      onLoad={load}
      onMore={more}
    />
  {:else}<div class="etnos-nodata">
      <h2>{m.page_unavailable()}</h2>
      <Button href="/" class="cx-button" variant="outline">{m.shell_nav_home()}</Button>
    </div>{/if}
  {#snippet rail()}
    <ShellRail {parts} {auth} {profile} {community} {communities} {selectedPage} {selectedPost} onStartOffering={() => startOffering()} />
  {/snippet}
</PlatformShell>
<NotificationHost />
{#if tandai.items.length}{#await screens.tandai() then panel}<panel.default />{/await}{/if}
{#if kamusWords.card}{#await import('./features/kamus/KamusCard.svelte') then module}<module.default />{/await}{/if}
{#if authDialogOpen}
  {#await screens.welcome() then panel}<panel.default exiting={authDialogLeaving} ready={(authDialogMode !== 'welcome' || (!loading && bootCleared)) && !authDialogLeaving} animateWordmark={!bootActive} onmounted={() => (welcomeMounted = true)} mode={authDialogMode} intro={welcomeIntro} bind:handle bind:publishing={publishingConsent} livePublishing={!!cap?.publication.liveAT} busy={work.busy} failed={new URLSearchParams(authSearch).has('error')} submitError={authDialogError} onsubmit={login} onclose={closeAuth}/>{/await}
{/if}
<AppDialogs
  bind:this={dialogs}
  bind:modal
  bind:communities
  {auth}
  {memberships}
  {selectedPage}
  contextCommunity={parts[0] === 'communities' ? community?.id : parts[0] === 'square' ? selectedPost?.community_id : undefined}
  {navigate}
  onLoad={load}
/>

{#if searchUsed}{#await screens.searchDialog() then panel}<panel.default
  bind:open={searchDialogOpen}
  bind:query={searchQuery}
  {navigate}
/>{/await}{/if}
