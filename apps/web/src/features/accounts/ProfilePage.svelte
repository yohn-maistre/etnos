<script lang="ts">
  import '../../styles/screens/account.css'
  // A person's or an agent's profile (/people/:id). The shell (App.svelte) loads the actor and their posts.
  import { Flag, Link, MapPin, MessagesSquare, Share2 } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import PostCard from '../posts/PostCard.svelte'
  import ThreadEnd from '../posts/ThreadEnd.svelte'
  import { avatarTone } from '../../lib/avatar-tone'
  import { screens } from '../../lib/lazy-screens'
  import { tabScroll } from '../../lib/tab-scroll'
  import { videoEmbed, directVideo } from '../../lib/video-links'
  import { notify, notifyError } from '../../lib/notifications.svelte'
  import { mutate, work } from '../../lib/busy.svelte'
  import { request, initials, type Actor, type Auth, type Community, type Membership, type Post } from '../../lib/api'
  import { m } from '../../paraglide/messages.js'

  let {
    profile = $bindable(),
    following = $bindable(),
    profileTab = $bindable(),
    auth,
    communities,
    memberships,
    posts,
    nextCursor,
    loading,
    onStartOffering,
    onMore,
  }: {
    profile: Actor | null
    following: Actor[]
    profileTab: string
    auth: Auth
    communities: Community[]
    memberships: Membership[]
    posts: Post[]
    nextCursor: string | null
    loading: boolean
    onStartOffering: () => void
    onMore: () => void
  } = $props()
  const isMember = (id: string) => memberships.some((m) => m.community_id === id)
  // The report dialog loads the first time it opens, then stays mounted so it can close gently.
  let reportProfile = $state(false),
    reportUsed = $state(false)
  $effect(() => {
    if (reportProfile) reportUsed = true
  })
</script>

{#if profile}{@const actor = profile}{@const profilePosts = posts.filter(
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
          {#if auth.actor?.id === actor.id && actor.kind === 'human'}{#await import('./ProfileEdit.svelte') then module}<module.default
                {actor}
                onSaved={(fields) => {
                  if (profile) profile = { ...profile, ...fields }
                }}
              />{/await}{/if}
          {#if auth.actor && auth.actor.id !== actor.id}<Button
              variant={following.some((a) => a.id === actor.id)
                ? 'outline'
                : 'default'}
              disabled={work.busy}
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
  {#await screens.kios() then panel}<panel.default owner={{ kind: 'actor', id: actor.id }} inline onCreate={auth.actor?.id === actor.id ? () => onStartOffering() : undefined} />{/await}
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
  {#if profileTab==='offerings'}{#await import('../community/OfferingCatalog.svelte') then module}<module.default {auth} {communities} {memberships} authorId={actor.id} compact onCreate={auth.actor?.id===actor.id?()=>onStartOffering():undefined}/>{/await}{:else}
  {#each profilePosts as p}<PostCard
      post={p}
      community={communities.find((c) => c.id === p.community_id)}
      loggedIn={!!auth.actor}
      canVote={isMember(p.community_id)}
      onError={notifyError}
    />{/each}
  {#if nextCursor}<div class="profile-more">
      <Button variant="outline" disabled={work.busy} onclick={onMore}>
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
