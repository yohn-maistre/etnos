<script lang="ts">
  // The side rail of the shell on wide screens: Global Search, Jejak Hari, Kios, entry rail or wiki contents,
  // plural Kabar, active communities, and One Ensiklopedia door.
  import { ArrowUpRight, BookOpen, LockKeyhole, Search, Sprout } from '@lucide/svelte'
  import NewsSection from '../features/news/NewsSection.svelte'
  import { entryRail } from '../features/knowledge/entry-rail.svelte'
  import { isEntrySegment } from '../features/knowledge/entry-routes.ts'
  import { OBSERVATORY_NAME } from '../features/knowledge/observatory-name.ts'
  import { avatarTone } from '../lib/avatar-tone'
  import { screens } from '../lib/lazy-screens'
  import { initials, type Actor, type Auth, type Community, type Post, type WikiPage } from '../lib/api'
  import { m } from '../paraglide/messages.js'

  let {
    parts,
    auth,
    profile,
    community,
    communities,
    selectedPage,
    selectedPost,
    onStartOffering,
    onOpenSearch,
  }: {
    parts: string[]
    auth: Auth
    profile: Actor | null
    community: Community | undefined
    communities: Community[]
    selectedPage: WikiPage | null
    selectedPost: Post | null
    onStartOffering: () => void
    onOpenSearch: () => void
  } = $props()

  const chronicleScope = $derived<'node' | 'community' | 'group'>(
    parts[0] === 'communities' && community?.id
      ? 'community'
      : parts[0] === 'groups' && parts[1]
        ? 'group'
        : 'node',
  )
  const chronicleScopeId = $derived(
    chronicleScope === 'community'
      ? (community?.id ?? '')
      : chronicleScope === 'group'
        ? (parts[1] ?? '')
        : '',
  )
  const isEntryView = $derived(parts[0] === 'wiki' && isEntrySegment(parts[1]) && !!entryRail.entry)
</script>

<div class="rail-search-wrap">
  <button
    type="button"
    class="rail-search-btn"
    aria-label={m.rail_search_placeholder()}
    onclick={onOpenSearch}
  >
    <Search size={15} strokeWidth={2.1} aria-hidden="true" />
    <span>{m.rail_search_placeholder()}</span>
    <kbd aria-hidden="true">⌘K</kbd>
  </button>
</div>

{#if parts[0] === 'people' && profile}<div class="cx-context-block">{#await screens.kios() then panel}<panel.default owner={{ kind: 'actor', id: profile.id }} onCreate={auth.actor?.id === profile.id ? () => onStartOffering() : undefined} />{/await}</div>
{:else if parts[0] === 'groups' && parts[1]}<div class="cx-context-block">{#await screens.kios() then panel}<panel.default owner={{ kind: 'group', id: parts[1] }} />{/await}</div>{/if}
{#if isEntryView && entryRail.entry}{#await screens.entryRail() then panel}<panel.default entry={entryRail.entry} />{/await}
{:else if parts[0] === 'wiki' && selectedPage?.revision}{#await screens.wikiContents() then panel}<panel.default text={selectedPage.revision.text} pageId={selectedPage.id} />{/await}{#await screens.wikiSources() then panel}<panel.default citations={selectedPage.revision.citations} variant="rail" />{/await}
{:else if !['explore', 'news', 'communities', 'people', 'wiki', 'contexts', 'gabung', 'jadwal', 'aksara', 'peta-kata', 'silsilah', 'hari'].includes(parts[0])}<NewsSection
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
{#if !isEntryView && (chronicleScope === 'community' || chronicleScope === 'group')}
  {#await screens.jejakHari() then panel}
    <panel.default scope={chronicleScope} id={chronicleScopeId} />
  {/await}
{/if}
{#if !isEntryView}<div class="cx-context-block">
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
        <strong class="cx-community-title">{#if c.visibility !== 'public'}<LockKeyhole size={12} aria-hidden="true" />{/if}<span class="cx-community-name">{c.title}</span></strong>
        <small>{c.description?.trim() || (c.visibility === 'public' ? m.community_public() : m.community_members_only())}</small>
      </span>
    </a>{/each}{#if !communities.length}<p class="cx-hint">
      {m.rail_no_communities()}
    </p>{/if}
</div>{/if}
{#if !isEntryView && chronicleScope === 'node' && !['login', 'gabung', 'antrean'].includes(parts[0])}
  {#await screens.jejakHari() then panel}
    <panel.default scope={chronicleScope} id={chronicleScopeId} />
  {/await}
{/if}
<section class="rail-doors" aria-label={OBSERVATORY_NAME}>
  <div class="cx-section-head">
    <h2>{OBSERVATORY_NAME}</h2>
  </div>
  <nav class="rail-door-list" aria-label={OBSERVATORY_NAME}>
    <a href="/wiki" class="rail-door-link">
      <BookOpen size={15} strokeWidth={2.1} aria-hidden="true" />
      <span>{OBSERVATORY_NAME}</span>
      <ArrowUpRight size={14} aria-hidden="true" />
    </a>
    <a href="/wiki?tab=tumbuh" class="rail-door-link">
      <Sprout size={15} strokeWidth={2.1} aria-hidden="true" />
      <span>{m.rail_growing_link()}</span>
      <ArrowUpRight size={14} aria-hidden="true" />
    </a>
  </nav>
</section>
<div class="cx-rail-footer">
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
