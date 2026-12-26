<script lang="ts">
  import PlaceScopeSwitch from '../features/maps/PlaceScopeSwitch.svelte'
  import ThreadEnd from '../features/posts/ThreadEnd.svelte'
  import { avatarTone } from '../lib/avatar-tone'
  import { type Snippet } from 'svelte'
  import * as Sidebar from '$lib/components/ui/sidebar/index.js'
  import * as Avatar from '$lib/components/ui/avatar/index.js'
  import { Button } from '$lib/components/ui/button/index.js'
  import {
    Home,
    Compass,
    Bell,
    MessagesSquare,
    Users,
    Bookmark,
    Search,
    Settings2,
    Plus,
    Sun,
    Moon,
    Menu,
    LogIn,
    X,
    Sparkle,
    LayoutDashboard,
    ArrowLeft,
    RefreshCw,
    Info,
    Flag,
    LogOut,
    Volume2,
    VolumeX,
    User,
    ChevronsUpDown,
  } from '@lucide/svelte'
  import { appearance } from '../lib/appearance.svelte'
  import {
    notificationPreferences,
    playCue,
    setActivitySound,
    setMessagesSound,
  } from '../lib/notifications.svelte'
  import { initials, type Auth, type Community, type Membership } from '../lib/api'
  import { m } from '../paraglide/messages.js'
  import LanguageChoice from './LanguageChoice.svelte'
  let {
    children,
    rail,
    path,
    heading,
    auth,
    communities: _communities = [],
    memberships: _memberships = [],
    stewards = false,
    unread = 0,
    onBack,
    onCompose,
    onSearch,
    onRefresh,
    onLogout,
    feedMode,
    onFeedChange,
  }: {
    children: Snippet
    rail: Snippet
    path: string
    heading: string
    auth: Auth
    communities?: Community[]
    memberships?: Membership[]
    /** The reader looks after at least one community: the Dasbor is their home for it. */
    stewards?: boolean
    unread?: number
    onBack: () => void
    onCompose: () => void
    onSearch: (q: string) => void
    onRefresh: () => void
    onLogout?: () => void
    feedMode: 'new' | 'mine' | 'following'
    onFeedChange: (mode: 'new' | 'mine' | 'following') => void
  } = $props()
  const sidebar = Sidebar.useSidebar()
  const backable = $derived(
    /^\/(square|people|news|communities|wiki|contexts|groups|work|silsilah|hari)\/[^/]+/.test(path) ||
      [
        '/wiki',
        '/silsilah',
        '/peta-kata',
        '/lini-masa',
        '/aksara',
        '/jadwal',
        '/tentang',
        '/privasi',
        '/offers',
        '/news',
      ].includes(path),
  )
  const hideThreadEnd = $derived(
    ['/messages', '/cetak', '/wiki/lihat', '/wiki/peta', '/dashboard', '/studio', '/login', '/recover-messages', '/mulai', '/antrean', '/komunitas/baru', '/lembaga/baru'].some(
      (prefix) => path === prefix || path.startsWith(prefix + '/'),
    ),
  )
  const focusedCanvas = $derived(
    path === '/mulai' ||
      path.startsWith('/antrean/') ||
      path === '/komunitas/baru' ||
      path === '/lembaga/baru',
  )
  let contextScroll = $state<HTMLDivElement | null>(null)
  let profileMenuOpen = $state(false)
  let profileMenuWrap = $state<HTMLDivElement | null>(null)
  let reportOpen = $state(false)
  let reportUsed = $state(false)

  $effect(() => {
    void path
    if (contextScroll) contextScroll.scrollTop = 0
    profileMenuOpen = false
  })
  $effect(() => {
    if (!profileMenuOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (profileMenuWrap && e.target instanceof Node && !profileMenuWrap.contains(e.target)) profileMenuOpen = false
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') profileMenuOpen = false
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  })

  type NavItem = { href: string; label: string; icon: typeof Home; tone?: 'plum' }
  const primary = $derived<NavItem[]>([
    { href: '/', label: m.shell_nav_home(), icon: Home },
    { href: '/explore', label: m.shell_nav_explore(), icon: Compass },
    { href: '/communities', label: m.shell_nav_communities(), icon: Users },
  ])
  const personal = $derived<NavItem[]>(
    auth.actor
      ? [
          { href: '/messages', label: m.shell_nav_messages(), icon: MessagesSquare },
          { href: '/notifications', label: m.shell_nav_activity(), icon: Bell },
          { href: '/saved', label: m.shell_nav_saved(), icon: Bookmark },
          ...(auth.steward || stewards
            ? [{ href: '/dashboard', label: m.shell_nav_dashboard(), icon: LayoutDashboard }]
            : []),
        ]
      : [],
  )
  // Quiet links above the main button, the same for visitors and members (owner, 11 December 2026).
  const secondary = $derived<NavItem[]>([
    { href: '/aksara', label: m.shell_nav_librarian(), icon: Sparkle, tone: 'plum' },
    { href: '/preferences', label: m.shell_nav_settings(), icon: Settings2 },
    { href: '/tentang', label: m.shell_nav_about(), icon: Info },
  ])
  function active(href: string) {
    return href === '/'
      ? path === '/'
      : href === '/communities'
        ? path.startsWith('/communities') || path.startsWith('/groups')
        : href === '/explore'
          ? path.startsWith('/explore') ||
            path.startsWith('/contexts') ||
            path.startsWith('/topics') ||
            path.startsWith('/wiki') ||
            path === '/peta-kata' ||
            path.startsWith('/silsilah')
          : href === '/aksara'
            ? path.startsWith('/aksara') || path.startsWith('/jadwal')
            : path.startsWith(href)
  }
  $effect(() => {
    void path
    sidebar.setOpenMobile(false)
  })
  function compose() {
    sidebar.setOpenMobile(false)
    onCompose()
  }
  function closeProfileMenu() {
    profileMenuOpen = false
    sidebar.setOpenMobile(false)
  }
  function openReport() {
    closeProfileMenu()
    reportUsed = true
    reportOpen = true
  }
  function triggerLogout() {
    closeProfileMenu()
    onLogout?.()
  }
</script>

{#snippet navItem(item: NavItem)}<Sidebar.MenuItem>
    <Sidebar.MenuButton isActive={active(item.href)} onclick={() => sidebar.setOpenMobile(false)} class="nav-link">
      {#snippet child({ props })}<a
          {...props}
          href={item.href}
          aria-label={item.href === '/notifications' && unread ? m.shell_unread({ label: item.label, count: unread }) : item.label}
          title={item.label}
          aria-current={active(item.href) ? 'page' : undefined}
        >
          {#if item.tone}
            <span class={'nav-icon-badge tone-' + item.tone} aria-hidden="true">
              <item.icon size={14} strokeWidth={active(item.href) ? 2.3 : 2.1} />
            </span>
          {:else}
            <item.icon size={19} strokeWidth={active(item.href) ? 2.3 : 2.1} />
          {/if}
          <span class="nav-link-label">{item.label}</span>
          {#if item.href === '/notifications' && unread}<span class="utility-unread notification-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>{/if}
        </a>{/snippet}
    </Sidebar.MenuButton>
  </Sidebar.MenuItem>{/snippet}

{#if focusedCanvas}
  <div id="commons-main">{@render children()}</div>
{:else}
<a class="cx-skip" href="#commons-main">{m.shell_skip_nav()}</a>
<Sidebar.Root class="etnos-sidebar">
  <Sidebar.Header class="sidebar-head-bar">
    <div class="cx-between sidebar-brand-row">
      <a href="/" class="cx-brand" aria-label="etnos" onclick={() => sidebar.setOpenMobile(false)}>
        <span class="brand-full">etnos<span class="brand-dot">.</span></span>
        <span class="brand-compact brand-square-dot" aria-hidden="true"></span>
        <span class="sr-only">etnos</span>
      </a>
      <div class="sidebar-head-actions">
        <div class="sidebar-place-desktop">
          <PlaceScopeSwitch mode="place" onChange={onRefresh} />
        </div>
        <Button
          variant="ghost"
          size="icon"
          class="md:hidden"
          aria-label={m.shell_close_menu()}
          onclick={() => sidebar.setOpenMobile(false)}
        >
          <X size={19} />
        </Button>
      </div>
    </div>
  </Sidebar.Header>
  <Sidebar.Content class="sidebar-body-flow">
    <Sidebar.Group class="sidebar-primary-group">
      <Sidebar.Menu>
        {#each primary as item (item.href)}{@render navItem(item)}{/each}
      </Sidebar.Menu>
    </Sidebar.Group>
    {#if personal.length}
      <Sidebar.Group class="sidebar-personal-group">
        <span class="sidebar-section-label">{m.shell_section_personal()}</span>
        <Sidebar.Menu>
          {#each personal as item (item.href)}{@render navItem(item)}{/each}
        </Sidebar.Menu>
      </Sidebar.Group>
    {/if}
  </Sidebar.Content>
  <Sidebar.Footer class="sidebar-foot-anchor">
    <span class="sidebar-section-label sidebar-quiet-label" aria-hidden="true">{m.shell_more_links()}</span>
    <nav class="sidebar-quiet-links" aria-label={m.shell_more_links()}>
      {#each secondary as item (item.href)}<a
          href={item.href}
          class:active={active(item.href)}
          class:plum={item.tone === 'plum'}
          aria-current={active(item.href) ? 'page' : undefined}
          title={item.label}
          onclick={() => sidebar.setOpenMobile(false)}><item.icon size={14} aria-hidden="true" /><span>{item.label}</span></a
        >{/each}
    </nav>
    {#if auth.actor}
      <div class="sidebar-compose-wrap">
        <Button class="w-full sidebar-compose" aria-label={m.shell_post()} title={m.shell_post()} onclick={compose}>
          <Plus size={18} />
          <span>{m.shell_post()}</span>
        </Button>
      </div>
      <div class="sidebar-profile-wrap" bind:this={profileMenuWrap}>
        {#if profileMenuOpen}
          <div class="sidebar-profile-menu" role="dialog" aria-label={m.shell_account_menu({ name: auth.actor.name })}>
            <a class="su-item" href={'/people/' + auth.actor.id} onclick={closeProfileMenu}>
              <User size={15} aria-hidden="true" /><span>{m.shell_my_profile()}</span>
            </a>
            <div class="su-sep" aria-hidden="true"></div>
            <div class="su-block">
              <span class="su-label">{m.shell_appearance()}</span>
              <div class="su-theme-group" role="group" aria-label={m.shell_appearance()}>
                <button
                  type="button"
                  aria-pressed={appearance.themeMode === 'light'}
                  onclick={() => (appearance.themeMode = 'light')}
                >
                  <Sun size={14} aria-hidden="true" />{m.appearance_light()}
                </button>
                <button
                  type="button"
                  aria-pressed={appearance.themeMode === 'dark'}
                  onclick={() => (appearance.themeMode = 'dark')}
                >
                  <Moon size={14} aria-hidden="true" />{m.appearance_dark()}
                </button>
                <button
                  type="button"
                  aria-pressed={appearance.themeMode === 'clock'}
                  onclick={() => (appearance.themeMode = 'clock')}
                >
                  {m.appearance_auto()}
                </button>
              </div>
            </div>
            <div class="su-block">
              <span class="su-label">{m.shell_sound()}</span>
              <button
                type="button"
                class="su-toggle-row"
                role="switch"
                aria-checked={notificationPreferences.activitySound}
                onclick={() => {
                  const next = !notificationPreferences.activitySound
                  setActivitySound(next)
                  if (next) playCue('activity')
                }}
              >
                <span>{#if notificationPreferences.activitySound}<Volume2 size={15} aria-hidden="true" />{:else}<VolumeX size={15} aria-hidden="true" />{/if}{m.shell_sound_activity()}</span>
                <span class="su-pill" class:on={notificationPreferences.activitySound}>{notificationPreferences.activitySound ? m.notif_sound_on() : m.notif_sound_off()}</span>
              </button>
              <button
                type="button"
                class="su-toggle-row"
                role="switch"
                aria-checked={notificationPreferences.messagesSound}
                onclick={() => {
                  const next = !notificationPreferences.messagesSound
                  setMessagesSound(next)
                  if (next) playCue('message')
                }}
              >
                <span>{#if notificationPreferences.messagesSound}<Volume2 size={15} aria-hidden="true" />{:else}<VolumeX size={15} aria-hidden="true" />{/if}{m.shell_sound_messages()}</span>
                <span class="su-pill" class:on={notificationPreferences.messagesSound}>{notificationPreferences.messagesSound ? m.notif_sound_on() : m.notif_sound_off()}</span>
              </button>
            </div>
            <div class="su-sep" aria-hidden="true"></div>
            <a class="su-item" href="/preferences" onclick={closeProfileMenu}>
              <Settings2 size={15} aria-hidden="true" /><span>{m.shell_nav_settings()}</span>
            </a>
            <button type="button" class="su-item" onclick={openReport}>
              <Flag size={15} aria-hidden="true" /><span>{m.shell_report_problem()}</span>
            </button>
            {#if onLogout}
              <div class="su-sep" aria-hidden="true"></div>
              <button type="button" class="su-item su-danger" onclick={triggerLogout}>
                <LogOut size={15} aria-hidden="true" /><span>{m.shell_logout()}</span>
              </button>
            {/if}
          </div>
        {/if}
        <button
          type="button"
          class="account-link account-trigger"
          aria-label={m.shell_account_menu({ name: auth.actor.name })}
          aria-expanded={profileMenuOpen}
          aria-haspopup="dialog"
          title={m.shell_account_menu({ name: auth.actor.name })}
          onclick={() => (profileMenuOpen = !profileMenuOpen)}
        >
          <Avatar.Root>
            <Avatar.Fallback class="avatar-tinted" style={avatarTone(auth.actor.id)}>{initials(auth.actor.name)}</Avatar.Fallback>
          </Avatar.Root>
          <span class="account-meta">
            <strong>{auth.actor.name}</strong>
            <small>{m.shell_account_connected()}</small>
          </span>
          <ChevronsUpDown size={15} class="account-cue" aria-hidden="true" />
        </button>
      </div>
    {:else}
      <Button
        href="/login"
        variant="default"
        class="sidebar-login"
        aria-label={m.shell_login()}
        title={m.shell_login()}
        onclick={() => sidebar.setOpenMobile(false)}
      >
        <LogIn size={18} strokeWidth={2.2} class="sidebar-login-icon" aria-hidden="true" />
        <span class="sidebar-login-label">{m.shell_login()}</span>
      </Button>
      <LanguageChoice variant="menu" onchoose={() => sidebar.setOpenMobile(false)} />
    {/if}
    <nav class="preview-label" aria-label={m.shell_nav_about()}>
      <span aria-hidden="true"></span><a href="/tentang" onclick={() => sidebar.setOpenMobile(false)}>{m.shell_private_alpha()}</a>·<a href="/privasi" onclick={() => sidebar.setOpenMobile(false)}>{m.shell_privacy()}</a>
    </nav>
  </Sidebar.Footer>
</Sidebar.Root>
<Sidebar.Inset class="platform-inset">
  <header
    class="cx-topbar"
    class:home-topbar={path === '/'}
    class:directory-topbar={['/communities', '/groups', '/contexts', '/topics'].includes(
      path,
    )}
    class:sidebar-collapsed={sidebar.state === 'collapsed'}
    class:thread-topbar={backable}
  >
    {#if backable}<Button
        onclick={onBack}
        variant="ghost"
        size="icon"
        class="thread-back"
        aria-label={m.shell_back()}
      >
        <ArrowLeft size={22} />
      </Button>
    {/if}
    <!-- The sidebar stays put on desktop; phones open it from the dock's Menu. -->
    <div class="surface-heading" class:explore-title={path === '/explore'}>
      {#if path === '/'}<PlaceScopeSwitch mode="feed" onChange={onRefresh} feed={feedMode} {onFeedChange} />{:else if ['/explore', '/communities', '/groups', '/contexts', '/topics'].includes(path)}<h1
        >
          {heading}
        </h1>{:else}<span>{heading}</span>{/if}
    </div>
    <a
      href="/"
      class="cx-mobile-brand"
      class:explore-brand={path === '/explore'}
    >
      etnos
      <span>.</span>
    </a>
    <div class="topbar-place-compact">
      <PlaceScopeSwitch mode="place" onChange={onRefresh} />
    </div>
    <Button
      variant="ghost"
      class="cx-global-search search-launcher"
      aria-label={m.shell_open_search()}
      onclick={() => onSearch('')}
    >
      <Search size={18} />
      <span>{m.shell_search_etnos()}</span>
      <kbd>⌘ K</kbd>
    </Button>
    {#if path === '/'}<Button
        variant="ghost"
        size="icon"
        class="header-refresh"
        aria-label={m.shell_reload()}
        onclick={onRefresh}
      >
        <RefreshCw size={18} />
      </Button>{/if}
    {#if auth.actor}<Button
      href="/notifications"
      variant="ghost"
      size="icon"
      class="activity-bell"
      aria-label={unread ? m.shell_unread({ label: m.shell_nav_activity(), count: unread }) : m.shell_nav_activity()}
    >
      <Bell size={18} />{#if unread}<span class="notification-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>{/if}
    </Button>{/if}
    <Button
      variant="ghost"
      size="icon"
      class="theme-toggle"
      title={appearance.themeMode === 'clock'
        ? m.shell_theme_auto_hint()
        : m.shell_theme_change()}
      aria-label={appearance.theme === 'dark' ? m.shell_theme_light() : m.shell_theme_dark()}
      onclick={() =>
        (appearance.themeMode = appearance.theme === 'dark' ? 'light' : 'dark')}
    >
      {#if appearance.theme === 'dark'}<Sun size={18} />{:else}<Moon
          size={18}
        />{/if}
    </Button>
  </header>
  <div
    class="cx-content-grid"
    data-surface={path.startsWith('/square/')
      ? 'thread'
      : path === '/'
        ? 'feed'
        : 'page'}
  >
    <main id="commons-main" class="cx-main" data-route={path} tabindex="-1">
      {@render children()}
      {#if !hideThreadEnd}<ThreadEnd />{/if}
    </main>
    <aside
      class="cx-context"
      aria-label={m.shell_related()}
      hidden={[
        'preferences',
        'messages',
        'agents',
        'studio',
        'login',
        'recover-messages',
      ].includes(path.split('/')[1])}
    >
      <!-- svelte-ignore a11y_no_noninteractive_tabindex (A named overflow region needs keyboard scrolling; focus can leave normally.) -->
      <div class="context-scroll" bind:this={contextScroll} tabindex="0" role="region" aria-label={m.shell_related_scroll()}>{@render rail()}</div>
    </aside>
  </div>
</Sidebar.Inset>
<div class="mobile-dock-vignette" aria-hidden="true" hidden={path.startsWith('/square/')}></div>
<nav
  class="cx-mobile-dock"
  class:thread-dock={path.startsWith('/square/')}
  class:visitor-dock={!auth.actor}
  aria-label={m.shell_phone_nav()}
>
  <Button
    href="/"
    variant="ghost"
    size="icon"
    aria-label={m.shell_nav_home()}
    aria-current={active('/') ? 'page' : undefined}
  >
    <Home size={21} />
    <span aria-hidden="true">{m.shell_nav_home()}</span>
  </Button>
  <Button href="/explore" variant="ghost" size="icon" aria-label={m.shell_nav_explore()} aria-current={active('/explore') ? 'page' : undefined}>
    <Compass size={21} />
    <span aria-hidden="true">{m.shell_nav_explore()}</span>
  </Button>
  <!-- Visitors get three places: Beranda, Jelajah, Menu. Masuk lives in the Menu and in the bar on Beranda;
       Posting and Aktivitas need an account. -->
  {#if auth.actor}<Button size="icon" aria-label={m.shell_new_post()} onclick={onCompose}>
    <Plus size={23} />
    <span aria-hidden="true">{m.shell_post()}</span>
  </Button>{/if}
  {#if auth.actor}<Button
    href="/notifications"
    variant="ghost"
    size="icon"
    aria-label={unread ? m.shell_unread({ label: m.shell_nav_activity(), count: unread }) : m.shell_nav_activity()}
    aria-current={active('/notifications') ? 'page' : undefined}
    class="mobile-activity"
  >
    <span class="mobile-activity-icon"><Bell size={21} />{#if unread}<span class="notification-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>{/if}</span>
    <span aria-hidden="true">{m.shell_nav_activity()}</span>
  </Button>{/if}
  <Button
    variant="ghost"
    size="icon"
    aria-label={m.shell_open_menu()}
    title={m.shell_menu()}
    onclick={() => sidebar.toggle()}
  >
    <Menu size={21} />
    <span aria-hidden="true">{m.shell_menu()}</span>
  </Button>
</nav>
{/if}
{#if reportUsed}
  {#await import('./ProblemReportDialog.svelte') then dlg}
    <dlg.default bind:open={reportOpen} {path} {auth} />
  {/await}
{/if}
