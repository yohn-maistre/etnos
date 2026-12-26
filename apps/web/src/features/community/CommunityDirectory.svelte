<script lang="ts">
  import '../../styles/screens/community.css'
  import {avatarTone} from '../../lib/avatar-tone'
  import {
    Users,
    Building2,
    ArrowUpRight,
    Plus,
    Search,
    Globe,
    LockKeyhole,
    MapPin,
    Hash,
    Languages,
    Landmark,
    ArrowLeft,
  } from '@lucide/svelte'
  import { contextTree, facetNames, type ContextNode, type ContextBranch } from './context-tree'
  import { jenisSections, jenisOf, jenisTitle } from './lembaga-jenis.ts'
  import {
    request,
    initials,
    type Auth,
    type Community,
    type Membership,
  } from '../../lib/api'
  import Choice from '../../components/Choice.svelte'
  import { m } from '../../paraglide/messages.js'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import { tabScroll } from '../../lib/tab-scroll'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Input } from '$lib/components/ui/input/index.js'
  type View = 'rooms' | 'organizations' | 'places' | 'topics' | 'joined'
  type Place = ContextNode
  type Group = {
    id: string
    title: string
    description: string
    kind: string
    spaces?: Community[]
    contexts?: Place[]
  }
  let {
    auth,
    communities,
    memberships,
    view = 'rooms',
    onCreate: _onCreate,
    navigate,
  }: {
    auth: Auth
    communities: Community[]
    memberships: Membership[]
    view?: View
    onCreate: () => void
    navigate: (url: string) => void
  } = $props()
  let query = $state(''),
    organization = $state(''),
    placeKind = $state(''),
    groups = $state<Group[]>([]),
    places = $state<Place[]>([]),
    error = $state(''),
    pending = $state(true)
  const kindNames: Record<string, string> = {
    region: m.dir_kind_region(),
    place: m.dir_kind_place(),
    language: m.dir_kind_language(),
    topic: m.dir_kind_topic(),
  }
  $effect(() => {
    const actor = auth.actor?.id,
      abort = new AbortController()
    groups = []
    places = []
    error = ''
    pending = true
    Promise.all([
      request<Group[]>('/v1/groups', undefined, abort.signal),
      request<Place[]>('/v1/contexts', undefined, abort.signal),
    ])
      .then(([gs, ps]) => {
        if (!abort.signal.aborted && actor === auth.actor?.id) {
          groups = gs
          places = ps
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted) error = e.message
      })
      .finally(() => {
        if (!abort.signal.aborted) pending = false
      })
    return () => abort.abort()
  })
  // Links such as /contexts#bahasa land on their section once the list has loaded.
  $effect(() => {
    if (pending || !places.length || !location.hash) return
    requestAnimationFrame(() => document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView({ block: 'start' }))
  })
  const match = (title: string, description = '') =>
    (title + ' ' + description)
      .toLocaleLowerCase()
      .includes(query.toLocaleLowerCase())
  const rooms = $derived(
    communities.filter(
      (c) =>
        (view !== 'joined' ||
          memberships.some((m) => m.community_id === c.id)) &&
        match(c.title, c.description) &&
        (!organization ||
          groups
            .find((g) => g.id === organization)
            ?.spaces?.some((s) => s.id === c.id)),
    ),
  )
  const selectedGroups = $derived(
    groups.filter(
      (g) =>
        (!organization || g.id === organization) &&
        g.spaces?.some((s) => rooms.some((c) => c.id === s.id)),
    ),
  )
  const ungrouped = $derived(
    rooms.filter(
      (c) => !groups.some((g) => g.spaces?.some((s) => s.id === c.id)),
    ),
  )
  const organizationsList = $derived(
    groups.filter((g) => match(g.title, g.description)),
  )
  const jenisList = $derived(jenisSections(organizationsList))
  const placesList = $derived(
    places.filter(
      (p) =>
        (view !== 'topics' || p.kind === 'topic') &&
        (!placeKind || p.kind === placeKind) &&
        match(p.title, p.description + ' ' + (p.aliases ?? []).filter((a) => !a.includes(':')).join(' ')),
    ),
  )
  // Without a search or kind filter the directory reads as a map: regions with
  // their regencies, provinces, languages, then topics and kinds of institution.
  const browsing = $derived(!query.trim() && !placeKind)
  const tree = $derived(contextTree(places))
  const topicBasis = m.dir_topic_basis()
  const otherPlaces = $derived(tree.other.filter((o) => o.kind !== 'topic')),
    otherTopics = $derived(tree.other.filter((o) => o.kind === 'topic'))
  let languageQuery = $state(''),
    allLanguages = $state(false)
  const languageMatches = $derived(
    tree.languages.filter((l) =>
      (l.title + ' ' + l.description)
        .toLocaleLowerCase()
        .includes(languageQuery.trim().toLocaleLowerCase()),
    ),
  )
  const shownLanguages = $derived(
    allLanguages || languageQuery.trim() ? languageMatches : languageMatches.slice(0, 40),
  )
  function create() {
    if (!auth.actor) {
      navigate('/login')
      return
    }
    if (view === 'organizations') navigate('/lembaga/baru')
    else if (view === 'topics') navigate('/contexts?create=true&kind=topic')
    else if (view === 'places') navigate('/contexts?create=true')
    else navigate('/komunitas/baru')
  }
</script>

<section class="community-directory" aria-label={m.dir_label()}>
  <div class="directory-controls">
    <!-- Places, languages and topics are labels you look at: they live under Jelajah, not beside rooms you join. -->
    {#if view === 'places' || view === 'topics'}<a class="directory-up" href="/explore"><ArrowLeft size={16} />{m.shell_nav_explore()}</a>{:else}<nav class="directory-tabs" aria-label={m.dir_tabs()} use:tabScroll>
      {#each [['rooms', m.shell_nav_communities(), '/communities'], ['organizations', m.page_organisations(), '/groups']] as [id, label, url]}
        <button
          aria-current={view === id || (view === 'joined' && id === 'rooms')
            ? 'page'
            : undefined}
          onclick={() => navigate(url)}
        >
          {label}
        </button>
      {/each}
    </nav>{/if}
    {#if !['places', 'topics'].includes(view) || auth.steward}<Button
        variant="outline"
        aria-label={view === 'organizations'
          ? m.dir_create_org()
          : view === 'topics'
            ? m.dir_create_topic()
            : view === 'places'
              ? m.dir_create_place()
              : m.dir_create_community()}
        onclick={create}
      >
        <Plus size={16} />{m.dir_create()}
      </Button>{/if}
  </div>
  <div class="directory-filters">
    <div class="directory-input-row">
      <label class="directory-search">
        <Search size={18} /><Input
          aria-label={m.dir_search()}
          placeholder={view === 'organizations'
            ? m.dir_search_orgs()
            : view === 'topics'
              ? m.dir_search_topics()
              : view === 'places'
                ? m.dir_search_places()
                : m.dir_search_communities()}
          bind:value={query}
        />
      </label>
      {#if auth.actor && (view === 'rooms' || view === 'joined')}<Button
          variant={view === 'joined' ? 'secondary' : 'outline'}
          aria-pressed={view === 'joined'}
          onclick={() =>
            navigate(
              view === 'joined' ? '/communities' : '/communities?view=joined',
            )}
        >
          {m.dir_joined()}
        </Button>{/if}
    </div>
    {#if (view === 'rooms' || view === 'joined') && groups.length}<Choice
        aria-label={m.dir_org_filter()}
        bind:value={organization}
        items={[
          { value: '', label: m.dir_all_orgs() },
          ...groups.map((g) => ({ value: g.id, label: g.title })),
        ]}
      />{/if}
    {#if view === 'places'}<Choice
        aria-label={m.dir_kind_filter()}
        bind:value={placeKind}
        items={[
          { value: '', label: m.dir_all_kinds() },
          ...Object.entries(kindNames)
            .map(([value, label]) => ({
              value,
              label,
            })),
        ]}
      />{/if}
  </div>
  {#if pending && (view === 'organizations' || view === 'places' || view === 'topics')}<ContentSkeleton
      rows={2}
    />{/if}
  {#if error}<p role="alert" class="search-state">{error}</p>{/if}
  {#if view === 'organizations'}
    <!-- Lembaga by jenis: one section per jenis that has a lembaga, in a fixed order. A search lists them flat. -->
    {#if query.trim()}
      {#each organizationsList as group (group.id)}{@render lembagaRow(group)}{/each}
    {:else}
      {#if jenisList.length > 1}<nav class="context-map-jump lembaga-jump" aria-label={m.dir_org_kinds()}>
          {#each jenisList as j (j.slug)}<a href={'#jenis-' + j.slug}>{j.title || m.scope_kind_all()}</a>{/each}
        </nav>{/if}
      {#each jenisList as section (section.slug)}<section id={'jenis-' + section.slug} class="directory-section lembaga-section" aria-label={section.title || m.dir_org_fallback()}>
          {#if section.title}<h2>{section.title} <span>{section.items.length}</span></h2>{/if}
          {#each section.items as group (group.id)}{@render lembagaRow(group)}{/each}
        </section>{/each}
    {/if}
    {#if !organizationsList.length && !pending && !error}<p
        class="search-state"
      >
        {m.dir_no_orgs()}
      </p>{/if}
  {:else if (view === 'places' || view === 'topics') && browsing && places.length}
    <div class="context-map">
      {#if view === 'places' && (tree.regions.length || tree.provinces.length || tree.languages.length)}<nav
          class="context-map-jump"
          aria-label={m.dir_sections()}
        >
          {#if tree.regions.length}<a href="#wilayah-adat">{m.dir_regions()}</a>{/if}
          {#if tree.provinces.length}<a href="#provinsi">{m.dir_provinces()}</a>{/if}
          {#if tree.languages.length}<a href="#bahasa">{m.dir_languages()}</a>{/if}
          {#if tree.topics.length}<a href="#topik">{m.dir_topics()}</a>{/if}
        </nav>{/if}
      {#if view === 'places' && tree.regions.length}<section
          id="wilayah-adat"
          class="context-map-section"
          aria-labelledby="wilayah-adat-heading"
        >
          <h2 id="wilayah-adat-heading">{m.dir_regions()}</h2>
          <p class="context-map-note">
            {m.dir_regions_note()}
          </p>
          {#each tree.regions as branch (branch.node.id)}{@render branchBlock(branch, true)}{/each}
        </section>{/if}
      {#if view === 'places' && tree.provinces.length}<section
          id="provinsi"
          class="context-map-section"
          aria-labelledby="provinsi-heading"
        >
          <h2 id="provinsi-heading">{m.dir_provinces()}</h2>
          {#each tree.provinces as branch (branch.node.id)}{@render branchBlock(branch, false)}{/each}
        </section>{/if}
      {#if view === 'places' && otherPlaces.length}<section
          class="context-map-section"
          aria-labelledby="tempat-lain-heading"
        >
          <h2 id="tempat-lain-heading">
            {tree.regions.length || tree.provinces.length ? m.dir_other_places() : m.dir_places_regions()}
          </h2>
          {#each otherPlaces as place (place.id)}{@render contextRow(place)}{/each}
        </section>{/if}
      {#if view === 'places' && tree.languages.length}<section
          id="bahasa"
          class="context-map-section"
          aria-labelledby="bahasa-heading"
        >
          <h2 id="bahasa-heading">
            {m.dir_languages()} <span>{tree.languages.length}</span>
          </h2>
          <label class="context-map-filter">
            <Languages size={17} /><Input
              type="search"
              aria-label={m.dir_search_languages()}
              placeholder={m.dir_search_languages_placeholder({ count: tree.languages.length })}
              bind:value={languageQuery}
              autocomplete="off"
            />
          </label>
          <div class="context-chips">
            {#each shownLanguages as l (l.id)}<a href={'/wiki/' + l.slug}>{l.title}</a>{/each}
          </div>
          {#if !languageMatches.length}<p class="context-map-note">
              {m.dir_no_languages()}
            </p>{:else if shownLanguages.length < languageMatches.length}<Button
              variant="outline"
              class="context-map-more"
              onclick={() => (allLanguages = true)}
            >
              {m.dir_all_languages({ count: languageMatches.length })}
            </Button>{/if}
        </section>{/if}
      {#if tree.topics.length || tree.lensBranches.length || otherTopics.length}<section
          id="topik"
          class="context-map-section"
          aria-labelledby="topik-heading"
        >
          <h2 id="topik-heading">{m.dir_topics()} <span>{tree.topics.length}</span></h2>
          <p class="context-map-note">{topicBasis}</p>
          <div class="context-chips">
            {#each [...tree.topics.map((b) => b.node), ...otherTopics] as t (t.id)}<a href={'/wiki/' + t.slug}><Hash size={14} />{t.title}</a>{/each}
          </div>
          {#each tree.lensBranches as branch (branch.node.id)}{@render branchBlock(branch, false)}{/each}
        </section>{/if}
    </div>
  {:else if view === 'places' || view === 'topics'}
    {#each placesList as place (place.id)}{@render contextRow(place)}{/each}
    {#if !placesList.length && !pending && !error}<div
        class="search-state directory-empty"
      >
        <MapPin size={24} />
        <p>
          {view === 'topics'
            ? query
              ? m.dir_no_topics_match()
              : m.dir_no_topics()
            : query
              ? m.dir_no_places_match()
              : m.dir_no_places()}
        </p>
        <a href="/communities">{m.dir_explore_communities()}</a>
      </div>{/if}
  {:else}
    {#each selectedGroups as group}<section class="directory-section">
        <h2>
          <Building2 size={16} />
          <a href={'/groups/' + group.id}>{group.title}</a>
        </h2>
        {#each rooms.filter( (c) => group.spaces?.some((s) => s.id === c.id) ) as room}{@render roomRow(
            room,
          )}{/each}
      </section>{/each}
    {#if ungrouped.length}<section class="directory-section">
        {#if selectedGroups.length}<h2>
            {m.dir_other_communities()}
          </h2>{/if}{#each ungrouped as room}{@render roomRow(room)}{/each}
      </section>{/if}
    {#if !rooms.length && !pending}<div class="search-state directory-empty">
        <Users size={25} />
        <p>
          {view === 'joined'
            ? m.dir_joined_empty()
            : m.dir_no_communities()}
        </p>
      </div>{/if}
  {/if}
</section>
{#snippet lembagaRow(group: Group)}
  <a href={'/groups/' + group.id} class="directory-row">
    <span class="directory-avatar avatar-tinted" style={avatarTone(group.id)}><Building2 size={22} /></span>
    <div>
      <strong>{group.title}</strong>
      <p>{group.description}</p>
      <small>
        {jenisTitle(jenisOf(group), m.dir_org_fallback())}{#if group.spaces?.length}{' · '}{m.dir_community_count({ count: group.spaces.length })}{/if}
      </small>
    </div>
    <ArrowUpRight size={17} />
  </a>
{/snippet}
{#snippet roomRow(room: Community)}
  <a href={'/communities/' + room.id} class="directory-row">
    <span class="directory-avatar avatar-tinted" style={avatarTone(room.id)}>{initials(room.title)}</span>
    <div>
      <strong>{room.title}</strong>
      <p>{room.description}</p>
      <small>
        {#if room.visibility === 'public'}<Globe
            size={12}
          />{m.community_public()}{:else}<LockKeyhole size={12} />{m.community_members_only()}{/if}{#if memberships.some((x) => x.community_id === room.id)}
          · {m.community_role_member()}{/if}
      </small>
    </div>
    <ArrowUpRight size={17} />
  </a>
{/snippet}
{#snippet contextRow(place: Place)}
  <a href={'/wiki/' + place.slug} class="directory-row">
    <span class="directory-avatar avatar-tinted" style={avatarTone(place.id)}>
      {#if place.kind === 'topic'}<Hash size={22} />{:else if place.kind === 'language'}<Languages
          size={22}
        />{:else}<MapPin size={22} />{/if}
    </span>
    <div>
      <strong>{place.title}</strong>
      {#if place.description}<p>{place.description}</p>{/if}
      {#if view !== 'topics'}<small>
          {facetNames[place.facet ?? ''] ?? kindNames[place.kind] ?? place.kind}
        </small>{/if}
    </div>
    <ArrowUpRight size={17} />
  </a>
{/snippet}
{#snippet branchBlock(branch: ContextBranch, open: boolean)}
  <details class="context-branch" {open}>
    <summary>
      <span class="context-branch-title">
        {#if branch.node.kind === 'topic'}<Landmark size={17} />{:else}<MapPin size={17} />{/if}
        <strong>{branch.node.title}</strong>
      </span>
      <small>{branch.children.length}</small>
    </summary>
    <div class="context-chips">
      <a class="context-chip-parent" href={'/wiki/' + branch.node.slug}>{m.dir_open({ name: branch.node.title })}<ArrowUpRight size={14} /></a>
      {#each branch.children as c (c.id)}<a href={'/wiki/' + c.slug}>{c.title}</a>{/each}
    </div>
  </details>
{/snippet}

<style>
  .lembaga-section > h2 { padding-top: 24px; font-size: 16px; font-weight: 750; letter-spacing: -0.012em; color: var(--foreground); }
  .lembaga-section > h2 span { font-weight: 450; font-size: 13.5px; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
  .lembaga-section { scroll-margin-top: 72px; }
  .lembaga-jump { padding-inline: 24px; scroll-padding-inline: 24px; }
  @media (max-width: 767px) { .lembaga-jump { padding-inline: 16px; scroll-padding-inline: 16px; } }
</style>
