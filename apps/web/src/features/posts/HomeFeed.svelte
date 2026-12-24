<script lang="ts">
  // Beranda (/), Tersimpan (/saved) and the search results (/find): welcome strip, inline composer and feed.
  import { Bookmark, MessageCircle, X } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import SkyStrip from '../../components/SkyStrip.svelte'
  import FeedRefresh from './FeedRefresh.svelte'
  import PostCard from './PostCard.svelte'
  import { homeFilter } from './home-filter.svelte'
  import { screens } from '../../lib/lazy-screens'
  import { notifyError } from '../../lib/notifications.svelte'
  import { work } from '../../lib/busy.svelte'
  import { type Auth, type Community, type Membership, type Post } from '../../lib/api'
  import { m } from '../../paraglide/messages.js'

  let {
    path,
    auth,
    communities,
    memberships,
    posts,
    saved = $bindable(),
    feedTab,
    nextCursor,
    loading,
    refreshEnabled,
    showWelcomeStrip = false,
    onDismissWelcome,
    onCompose,
    onExpandCompose,
    onLoad,
    onMore,
  }: {
    path: string
    auth: Auth
    communities: Community[]
    memberships: Membership[]
    posts: Post[]
    saved: Post[]
    feedTab: 'new' | 'mine' | 'following'
    nextCursor: string | null
    loading: boolean
    refreshEnabled: boolean
    showWelcomeStrip?: boolean
    onDismissWelcome?: () => void
    onCompose: () => void
    onExpandCompose?: (preset: {
      communityId: string
      text: string
      kind?: string
      place?: { id: string; title: string } | null
    }) => void
    onLoad: () => Promise<void>
    onMore: () => void
  } = $props()
  const isMember = (id: string) => memberships.some((row) => row.community_id === id)
  const displayPosts = $derived(
    path === '/saved'
      ? saved
      : feedTab === 'mine'
        ? posts.filter((p) => isMember(p.community_id))
        : posts,
  )
</script>

<FeedRefresh
  enabled={path === '/' && refreshEnabled}
  busy={loading}
  onRefresh={onLoad}
>
  {#if path === '/saved'}<div class="cx-page-head">
      <h1>{m.home_saved()}</h1>
      <Bookmark size={18} />
    </div>{:else if path === '/find'}<div class="cx-page-head">
      <h1>{m.home_search_results()}</h1>
    </div>{:else}<h1 class="sr-only">{m.shell_nav_home()}</h1>
    <SkyStrip />
    {#if !auth.actor}
      {#if showWelcomeStrip}
        <section class="home-welcome-strip" aria-label="etnos">
          <div class="home-welcome-copy">
            <strong class="home-welcome-wordmark">etnos<span class="brand-dot">.</span></strong>
            <p>{m.welcome_strip_tagline()}</p>
          </div>
          <div class="home-welcome-actions">
            <Button href="/login?mode=signup" variant="default" size="sm" class="home-welcome-join">
              {m.welcome_strip_join()}
            </Button>
            <Button href="/login" variant="outline" size="sm">
              {m.shell_login()}
            </Button>
            <button
              type="button"
              class="home-welcome-close"
              aria-label={m.welcome_strip_dismiss()}
              onclick={() => onDismissWelcome?.()}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </section>
      {:else}
        <div class="cx-composer-bar visitor-bar">
          <span class="cx-avatar sage" style="background:var(--brand-soft);color:var(--brand)" aria-hidden="true">+</span>
          <a class="cx-composer-prompt" href="/login">{m.home_visitor_short()}</a>
          <Button href="/login" class="cx-button primary" variant="default">{m.shell_login()}</Button>
        </div>
      {/if}
    {:else}
      {#await screens.inlineComposer() then panel}
        <panel.default
          actor={auth.actor}
          {communities}
          {memberships}
          onExpand={(preset) => (onExpandCompose ? onExpandCompose(preset) : onCompose())}
          onPosted={onLoad}
        />
      {/await}
    {/if}{/if}
  {#if loading && !displayPosts.length}<ContentSkeleton />{/if}
  {#each displayPosts as p, idx (p.id)}
    {@const room = communities.find((c) => c.id === p.community_id)}
    {#if path !== '/saved' && p.previewReply}
      <div class="feed-thread-pair">
        <div class="feed-thread-root">
          <PostCard
            post={p}
            community={room}
            loggedIn={!!auth.actor}
            canVote={isMember(p.community_id)}
            onError={notifyError}
          />
        </div>
        <div class="feed-thread-child">
          <PostCard
            post={p.previewReply}
            community={room}
            loggedIn={!!auth.actor}
            canVote={isMember(p.community_id)}
            reply
            authorBadge={p.previewReply.author.id === p.author.id}
            onError={notifyError}
          />
        </div>
        {#if p.replies > 1}
          <a class="feed-thread-more" href={'/square/' + p.id}>
            {m.home_see_conversation({ count: p.replies })}
          </a>
        {/if}
      </div>
    {:else}
      <PostCard
        post={p}
        community={room}
        loggedIn={!!auth.actor}
        canVote={isMember(p.community_id)}
        onError={notifyError}
        onSaved={() => {
          if (path === '/saved') saved = saved.filter((x) => x.bookmarked)
        }}
      />
    {/if}
    {#if path === '/' && idx === 2 && auth.actor && memberships.length}
      {#await import('./InlineKnowledgeCard.svelte') then card}
        <card.default {communities} {memberships} />
      {/await}
    {/if}
  {/each}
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
        disabled={work.busy}
        onclick={onMore}
        type="button"
        variant="outline"
      >
        {m.common_more_posts()}
      </Button>
    </div>{/if}
</FeedRefresh>
