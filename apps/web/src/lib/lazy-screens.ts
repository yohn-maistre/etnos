// Screens and panels that the signed-out home does not show are loaded the first time they are needed, so a
// visitor downloads only the shell and the feed (docs/performance.md). Each loader is the import the template
// awaits; `preloadLink` starts the same import when a link is pointed at, touched or focused, so the chunk is
// usually in the cache by the time the link is followed.
export const screens = {
  explore: () => import('../features/explore/DiscoveryPage.svelte'),
  directory: () => import('../features/community/CommunityDirectory.svelte'),
  community: () => import('../features/community/CommunityPage.svelte'),
  profile: () => import('../features/accounts/ProfilePage.svelte'),
  preferences: () => import('../features/accounts/PreferencesPage.svelte'),
  search: () => import('../features/posts/SearchPage.svelte'),
  searchDialog: () => import('../features/posts/SearchDialog.svelte'),
  thread: () => import('../features/posts/ThreadRoute.svelte'),
  composer: () => import('../features/posts/PostComposer.svelte'),
  activity: () => import('../features/accounts/ActivityPage.svelte'),
  appearance: () => import('../features/accounts/AppearancePanel.svelte'),
  push: () => import('../features/accounts/PushPreference.svelte'),
  vault: () => import('../features/accounts/messaging/VaultTransfer.svelte'),
  welcome: () => import('../features/accounts/WelcomeDialog.svelte'),
  profileCover: () => import('../features/accounts/ProfileCover.svelte'),
  features: () => import('../features/community/FeaturePages.svelte'),
  spacesLab: () => import('../features/community/SpacesLab.svelte'),
  report: () => import('../features/community/ReportDialog.svelte'),
  places: () => import('../features/community/CommunityPlaces.svelte'),
  kios: () => import('../features/community/KiosBlock.svelte'),
  labels: () => import('../features/community/CommunityLabels.svelte'),
  kindPicker: () => import('../features/community/CommunityKindPicker.svelte'),
  settings: () => import('../features/community/CommunitySettings.svelte'),
  founding: () => import('../features/community/FoundingRoom.svelte'),
  joinFounding: () => import('../features/community/JoinFounding.svelte'),
  seasons: () => import('../features/events/CommunitySeasons.svelte'),
  entry: () => import('../features/knowledge/EntryPage.svelte'),
  entryRail: () => import('../features/knowledge/EntryRail.svelte'),
  wikiContents: () => import('../features/knowledge/wiki/WikiContents.svelte'),
  wikiSources: () => import('../features/knowledge/wiki/WikiSourceNotes.svelte'),
  wikiFront: () => import('../features/knowledge/EnsiklopediaFront.svelte'),
  newsIndex: () => import('../features/news/NewsIndex.svelte'),
  newsPage: () => import('../features/news/NewsPage.svelte'),
  dashboard: () => import('../features/ops/DashboardPage.svelte'),
  messaging: () => import('../features/accounts/messaging/MessagingPage.svelte'),
  about: () => import('../features/about/AboutPage.svelte'),
  jadwal: () => import('../features/aksara/JadwalPage.svelte'),
  choice: () => import('../components/Choice.svelte'),
  tandai: () => import('../features/posts/TandaiPrompt.svelte'),
  jejakHari: () => import('../features/knowledge/JejakHariTiles.svelte'),
  chronicleDay: () => import('../features/knowledge/ChronicleDayPage.svelte'),
  inlineComposer: () => import('../features/posts/InlineComposer.svelte'),
  pustaka: () => import('../features/knowledge/PustakaPanel.svelte'),
  workspace: () => import('../features/community/LembagaWorkspace.svelte'),
  serverData: () => import('../features/accounts/ServerDataPanel.svelte'),
  situsEditor: () => import('../features/situs/SitusEditor.svelte'),
  newCommunity: () => import('../features/community/NewCommunityPage.svelte'),
  newLembaga: () => import('../features/community/NewLembagaPage.svelte'),
}

type Loader = (typeof screens)[keyof typeof screens]

/** The screens a path opens, as far as the address alone tells (App.svelte decides the rest). */
export function screensFor(pathname: string): Loader[] {
  const [first = '', second = '', third = ''] = pathname.split('/').filter(Boolean)
  switch (first) {
    case 'komunitas':
      return second === 'baru' ? [screens.newCommunity] : []
    case 'lembaga':
      return second === 'baru' ? [screens.newLembaga] : []
    case 'explore':
      return second ? [screens.features] : [screens.explore]
    case 'communities':
      return second ? [screens.community, screens.places, screens.report] : [screens.directory]
    case 'groups':
      if (second && third === 'kerja') return [screens.workspace]
      if (second && third === 'situs') return [screens.situsEditor]
      return second ? [screens.features, screens.kios] : [screens.directory]
    case 'work':
    case 'contexts':
      return [screens.features]
    case 'square':
      return [screens.thread]
    case 'find':
      return [screens.search]
    case 'notifications':
      return [screens.activity]
    case 'preferences':
      return [screens.preferences, screens.appearance, screens.vault, screens.serverData]
    case 'people':
      return [screens.profile, screens.profileCover, screens.kios]
    case 'wiki':
      if (!second) return [screens.wikiFront]
      if (second === 'jenis' || second === 'peta' || second === 'lihat' || second === 'data' || second === 'notes' || second === 'peta-kata') return []
      return third ? [] : [screens.entry, screens.entryRail]
    case 'hari':
      return second ? [screens.chronicleDay] : []
    case 'news':
      return [second ? screens.newsPage : screens.newsIndex]
    case 'dashboard':
      return [screens.dashboard]
    case 'messages':
      return [screens.messaging]
    case 'tentang':
      return [screens.about]
    case 'jadwal':
    case 'aksara':
      return [screens.jadwal]
    default:
      return []
  }
}

const started = new Set<string>()
/** Start loading the screens behind a same-origin link. Each path is asked for once; a failure is left to the
 * route itself, which imports again when it opens. Skipped when the person asked the browser to save data. */
export function preloadLink(target: EventTarget | null) {
  const link = target instanceof Element ? target.closest('a[href]') : null
  if (!(link instanceof HTMLAnchorElement) || link.origin !== location.origin || link.target === '_blank') return
  if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return
  const path = link.pathname
  if (started.has(path)) return
  started.add(path)
  for (const load of screensFor(path)) void load().catch(() => {})
}
