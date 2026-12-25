<script lang="ts">
  import '../../styles/screens/community.css'
  // The page of one community (/communities/:id): its header, the Kamus or Periksa notice and the tabs. The shell
  // (App.svelte) loads the community's posts with the feed and opens the dialogs.
  import { BookOpen, ChevronRight, Flag, Globe, LockKeyhole, MessageCircle, Plus, Printer, ShieldCheck } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import { Badge } from '$lib/components/ui/badge/index.js'
  import * as Card from '$lib/components/ui/card/index.js'
  import * as Tabs from '$lib/components/ui/tabs/index.js'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import LandscapePrint from '../../components/LandscapePrint.svelte'
  import PostCard from '../posts/PostCard.svelte'
  import { avatarTone } from '../../lib/avatar-tone'
  import { communityArtwork } from '../../lib/site-branding'
  import { screens } from '../../lib/lazy-screens'
  import { tabScroll } from '../../lib/tab-scroll'
  import { videoEmbed, directVideo } from '../../lib/video-links'
  import { notifyError } from '../../lib/notifications.svelte'
  import { mutate, work } from '../../lib/busy.svelte'
  import { request, initials, type Auth, type Community, type Membership, type Post, type WikiPage } from '../../lib/api'
  import { m } from '../../paraglide/messages.js'
  import { communityUi } from './community-ui.svelte.ts'
  import type { DialogKind, DialogPreset } from '../posts/AppDialogs.svelte'

  let {
    community,
    communities,
    auth,
    memberships,
    posts,
    wiki,
    nextCursor,
    loading,
    search = '',
    tab = $bindable(),
    onOpen,
    onStartOffering,
    onLoad,
    onMore,
  }: {
    community: Community | undefined
    communities: Community[]
    auth: Auth
    memberships: Membership[]
    posts: Post[]
    wiki: WikiPage[]
    nextCursor: string | null
    loading: boolean
    search?: string
    tab: string
    onOpen: (kind: DialogKind, id?: string, preset?: DialogPreset) => void
    onStartOffering: (id?: string) => void
    onLoad: (fresh?: boolean) => Promise<void>
    onMore: () => void
  } = $props()
  const isMember = (id: string) => memberships.some((m) => m.community_id === id)
  const isSteward = (id: string) => memberships.some((m) => m.community_id === id && ['owner', 'moderator'].includes(m.role))
  const currentMembership = $derived(community ? memberships.find((m) => m.community_id === community.id) : undefined)
  const publishedWiki = $derived(community ? wiki.filter((p) => p.community_id === community.id && !!p.revision_id && !p.draft) : [])
  const kamusQuery = $derived(new URLSearchParams(search).get('q') ?? '')
  // The report dialog loads the first time it opens, then stays mounted so it can close gently.
  let reportCommunity = $state(false),
    reportUsed = $state(false)
  $effect(() => {
    if (reportCommunity) reportUsed = true
  })
  $effect(() => {
    const id = community?.id
    if (!id || id in communityUi.kamusStarted) return
    communityUi.kamusStarted[id] = false
    request<{ settings: { language: string }; counts: Record<string, number> }>('/v1/communities/' + encodeURIComponent(id) + '/kamus?limit=0', undefined, undefined, true)
      .then((k) => { communityUi.kamusStarted[id] = !!k.settings.language })
      .catch(() => {})
  })
</script>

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
          disabled={work.busy}
          onclick={() =>
            mutate(async () => {
              await request(`/v1/communities/${community.id}/join`, {})
              await onLoad()
            })}
          type="button"
          variant="default"
        >
          {m.community_join()}
        </Button>{:else if community.admission === 'approval'}<Button
          class="cx-button small"
          onclick={() => onOpen('join', community.id)}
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
    {#if community.forming_until != null && currentMembership}{#await screens.founding() then panel}<panel.default {community} onChanged={() => onLoad(true)} />{/await}{/if}
    {#await screens.places() then panel}<panel.default communityId={community.id} steward={isSteward(community.id)} hidden={community.visibility === 'hidden-private'} tick={communityUi.labelsTick} onEdit={() => onOpen('manage', community!.id)} />{/await}
    <div class="etnos-caption">
      {#if community.forming_until != null}<LockKeyhole size={13} />{m.community_not_open()}{:else if community.visibility === 'public'}<Globe
          size={13}
        />{m.community_public()}{:else}<LockKeyhole size={13} />{m.community_members_only()}{/if}
      {#if community.visibility !== 'public'}
        {@const ring = community.custodyRing ?? '1A'}
        <Badge
          variant="secondary"
          title={ring === '1B' ? m.ring_1b_title() : ring === '0' ? m.ring_0_title() : m.ring_1a_title()}
        >
          {ring === '1B' ? m.ring_1b_short() : ring === '0' ? m.ring_0_short() : m.ring_1a_short()}
        </Badge>
      {/if}
      <span>·</span>
      {community.publication === 'atproto'
        ? m.community_at_publishing()
        : m.community_on_etnos()}
    </div>
    <div class="cx-actions" style="margin-top:18px">
      {#if currentMembership}<Button
          class="cx-button primary small"
          onclick={() => onOpen('compose', community.id)}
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
  {#await import('../knowledge/CatatanStrip.svelte') then strip}<strip.default communityId={community.id} />{/await}
  <!-- With a Kamus, KamusTop carries the Periksa claims too, so the page shows one notice (P2 review). -->
  {#if auth.actor && isMember(community.id) && communityUi.kamusStarted[community.id] && tab === 'discussion'}{#key community.id + ':' + communityUi.periksaTick}{#await import('../kamus/KamusTop.svelte') then module}<module.default communityId={community.id}/>{/await}{/key}
  {:else if auth.actor && isMember(community.id)}{#key communityUi.periksaTick}{#await import('../knowledge/PeriksaDeck.svelte') then module}<module.default communityId={community.id}/>{/await}{/key}{/if}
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
        </Tabs.Trigger><Tabs.Trigger value="pustaka">{m.pustaka_tab()}</Tabs.Trigger>{#if communityUi.kamusStarted[community.id] || (auth.steward && community.visibility === 'hidden-private')}<Tabs.Trigger value="kamus">Kamus</Tabs.Trigger>{/if}<Tabs.Trigger value="media">
          Media
        </Tabs.Trigger><Tabs.Trigger value="voices">
          {m.community_tab_voices()}
        </Tabs.Trigger><Tabs.Trigger value="offers">{m.community_tab_offers()}</Tabs.Trigger><Tabs.Trigger value="about">{m.community_tab_about()}</Tabs.Trigger>{#if isSteward(community.id) || auth.steward}<Tabs.Trigger value="kelola">{m.community_manage()}</Tabs.Trigger>{/if}
      </Tabs.List>
    </div>
    <Tabs.Content value={tab}>
      {#if tab==='kelola' && (isSteward(community.id) || auth.steward)}{#await import('./CommunityKelola.svelte')}<ContentSkeleton />{:then module}<module.default {community} steward={isSteward(community.id)} onSettings={() => onOpen('manage', community!.id)} />{/await}{:else if tab==='pustaka'}{#await screens.pustaka()}<ContentSkeleton />{:then panel}<panel.default scope="community" id={community.id} {communities} />{/await}{:else if tab==='events'}{#await import('../events/CommunityEvents.svelte') then module}<module.default communityId={community.id} member={isMember(community.id)} onCreate={() => onOpen('compose', community!.id, { kind: 'event' })}/>{/await}{:else if tab==='kamus'}{#await import('../kamus/KamusTab.svelte') then module}<module.default communityId={community.id} title={community.title} steward={isSteward(community.id)} operator={auth.steward} member={isMember(community.id)} visibility={community.visibility} publication={community.publication} initialQuery={kamusQuery} onChanged={() => { communityUi.kamusStarted[community.id] = true; communityUi.periksaTick++ }}/>{/await}{:else if tab==='offers'}{#await import('./OfferingCatalog.svelte') then module}<module.default {auth} {communities} {memberships} communityId={community.id} compact onCreate={()=>onStartOffering(community.id)}/>{/await}{:else if tab === 'voices'}{#await import('../explore/EngagementPage.svelte') then module}<module.default
            {auth}
            communityId={community.id}
            onAsk={() => onOpen('compose', community.id, { kind: 'poll' })}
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
            {#await import('./AtSpaceCard.svelte') then module}
              <module.default communityId={community.id} />
            {/await}
          {/if}
        </Card.Root>{:else if tab === 'wiki'}<Card.Root class="etnos-card">
          {#each wiki.filter((p) => p.community_id === community.id) as p}<a
              href={'/wiki/' + p.id}
              class="cx-list-row"
            >
              <BookOpen size={18} />{p.title}<ChevronRight size={15} />
            </a>{/each}{#if community.visibility === 'public' && (isSteward(community.id) || publishedWiki.length > 0)}<div class="cx-actions">
              {#if isSteward(community.id)}<Button
                class="cx-button small"
                onclick={() => onOpen('wiki', community.id)}
                type="button"
                variant="outline"
              >
                <Plus size={14} />{m.community_new_page()}
              </Button>{/if}
              {#if publishedWiki.length > 0}<Button
                size="sm"
                variant="outline"
                href={'/cetak/cerita/' + encodeURIComponent(community.id)}
              >
                <Printer size={14} aria-hidden="true" />{m.community_print_stories()}
              </Button>{/if}
            </div>{/if}
        </Card.Root>{#await import('../knowledge/KurasiPanel.svelte') then module}<module.default communityId={community.id} visibility={community.visibility} actorId={auth.actor?.id ?? ''} member={isMember(community.id)} steward={isSteward(community.id)} onProposed={() => communityUi.periksaTick++} />{/await}{:else}{#if tab === 'media'}{#await import('../knowledge/viewer/CapturePanel.svelte') then module}<module.default communityId={community.id} visibility={community.visibility} member={isMember(community.id)} />{/await}{/if}{#each posts.filter((p) => tab !== 'media' || p.media?.length || p.voice?.length || videoEmbed(p.content?.url ?? '') || directVideo(p.content?.url ?? '')) as p}<PostCard
            post={p}
            {community}
            loggedIn={!!auth.actor}
            canVote={!!currentMembership}
            onError={notifyError}
          />{/each}{#if nextCursor}<div class="profile-more">
            <Button variant="outline" disabled={work.busy} onclick={onMore}>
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
            {#if tab !== 'media' && currentMembership}<Button class="cx-button primary small" onclick={() => onOpen('compose', community!.id)} type="button">{m.community_write()}</Button>{:else if tab !== 'media' && auth.actor && community.admission === 'open'}<Button class="cx-button primary small" disabled={work.busy} onclick={() => mutate(async () => { await request(`/v1/communities/${community!.id}/join`, {}); await onLoad() })} type="button">{m.community_join_now()}</Button>{/if}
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
