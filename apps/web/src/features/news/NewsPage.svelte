<script lang="ts">
  import '../../styles/screens/news.css'
  import { m } from '../../paraglide/messages.js'
  import { SvelteURLSearchParams } from 'svelte/reactivity'
  import { ArrowUpRight, Share2, MessageCircle, MapPin, RefreshCw } from '@lucide/svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import PostCard from '../posts/PostCard.svelte'
  import LocatorMap from '../maps/LocatorMap.svelte'
  import NewsOutletTile from './NewsOutletTile.svelte'
  import {
    ApiError,
    request,
    type Post,
    type Auth,
    type Community,
    type Membership,
  } from '../../lib/api'
  import { newsDate, primaryNewsOutlet, type NewsStory } from './news.svelte'
  let {
    id,
    auth,
    communities,
    memberships,
    onError,
    onShare,
  }: {
    id: string
    auth: Auth
    communities: Community[]
    memberships: Membership[]
    onError: (s: string) => void
    onShare: (url: string) => void
  } = $props()
  let story = $state<NewsStory | null>(null),
    posts = $state<Post[]>([]),
    pending = $state(true),
    error = $state(''),
    retry = $state(0),
    cursor = $state<string | null>(null),
    moreBusy = $state(false),
    failedImage = $state('')
  const links = $derived(
    story
      ? [
          ...new Set([
            story.url,
            location.origin + '/news/' + story.id,
            ...story.sources.slice(0, 14).map((s) => s.url),
          ]),
        ]
      : [],
  )
  function feedURL(next = '') {
    const q = new SvelteURLSearchParams({
      roots: 'true',
      links: JSON.stringify(links),
    })
    if (next) q.set('cursor', next)
    return '/v1/feed/page?' + q
  }
  $effect(() => {
    const key = id,
      actor = auth.actor?.id,
      controller = new AbortController()
    void retry
    story = null
    posts = []
    error = ''
    pending = true
    cursor = null
    void (async () => {
      try {
        const result = await request<NewsStory>(
          '/v1/news/' + key,
          undefined,
          controller.signal,
        )
        if (controller.signal.aborted) return
        story = result
        // Use the captured result, not reactive links, so this effect only follows route/auth.
        const related = [
          ...new Set([
            result.url,
            location.origin + '/news/' + key,
            ...result.sources.slice(0, 14).map((s) => s.url),
          ]),
        ]
        const page = await request<{
          items: Post[]
          nextCursor: string | null
        }>(
          '/v1/feed/page?' +
            new SvelteURLSearchParams({
              roots: 'true',
              links: JSON.stringify(related),
            }),
          undefined,
          controller.signal,
        )
        if (!controller.signal.aborted && auth.actor?.id === actor) {
          posts = page.items
          cursor = page.nextCursor
        }
      } catch (e) {
        if (!controller.signal.aborted)
          error = e instanceof ApiError && e.status === 404 ? m.np_unavailable() : m.ni_load_failed()
      } finally {
        if (!controller.signal.aborted) pending = false
      }
    })()
    return () => controller.abort()
  })
  async function more() {
    if (!cursor || moreBusy) return
    moreBusy = true
    try {
      const page = await request<{ items: Post[]; nextCursor: string | null }>(
        feedURL(cursor),
      )
      posts = [
        ...posts,
        ...page.items.filter((p) => !posts.some((old) => old.id === p.id)),
      ]
      cursor = page.nextCursor
    } catch (e) {
      onError(e instanceof Error ? e.message : m.np_posts_failed())
    } finally {
      moreBusy = false
    }
  }
</script>

{#if pending && !story}<ContentSkeleton />{:else if error}<div
    class="etnos-nodata"
    role="alert"
  >
    <h2>{m.np_unavailable()}</h2>
    <p>{error}</p>
    <div class="news-error-actions">
      <Button variant="outline" onclick={() => retry++}>
        <RefreshCw size={16} />{m.common_retry()}
      </Button>
      <Button href="/news" variant="ghost">{m.news_title()}</Button>
    </div>
  </div>{/if}
{#if story}<article class="news-reader">
    <div class="news-reader-meta">
      <a href="/news">{m.news_title()}</a>
      <span>{newsDate(story.publishedAt)} · {m.news_sources({ count: story.sourceCount })}</span>
    </div>
    <h1>{story.title}</h1>
    {#if story.image && failedImage !== story.image}<figure>
        <img
          src={story.image}
          alt=""
          onerror={() => {
            failedImage = story!.image ?? ''
          }}
        />
        <figcaption>{story.imageCredit}</figcaption>
      </figure>{:else}<div class="news-reader-photo-fallback"><NewsOutletTile outlet={primaryNewsOutlet(story)} /></div>{/if}
    <div class="news-reader-summary">
      <span class="news-summary-label">{m.np_auto_summary()}</span>
      <p>{story.summary}</p>
      {#if story.keyPoints.length}<ul>
          {#each story.keyPoints as point}<li>{point}</li>{/each}
        </ul>{/if}
    </div>
    {#if story.places?.length}<section
        class="news-places"
        aria-label={m.np_places()}
      >
        <div class="news-place-labels">
          {#each story.places as place}<span>
              <MapPin size={13} />{place.name}
            </span>{/each}
        </div>
        <LocatorMap
          places={story.places}
          label={m.np_map()}
        />
        <small class="news-map-note"
          >{m.np_map_note()}</small
        >
      </section>{/if}
    <div class="news-reader-actions">
      <Button
        variant="ghost"
        aria-label={m.np_copy()}
        onclick={async () => {
          try {
            await navigator.clipboard.writeText(
              location.origin + '/news/' + story!.id,
            )
            onError(m.post_link_copied())
          } catch {
            onError(m.common_copy_failed())
          }
        }}
      >
        <Share2 size={17} />
      </Button>
    </div>
    <section class="news-sources">
      <h2>{m.np_sources()}</h2>
      {#each story.sources as source}<a
          href={source.url}
          target="_blank"
          rel="noreferrer"
        >
          <span>
            <small>{source.publisher}</small>
            <strong>{source.title}</strong>
            {#if source.summary}<p>{source.summary}</p>{/if}
          </span>
          <ArrowUpRight size={16} />
        </a>{/each}
    </section>
  </article>
  <section class="news-discussion">
    <div class="thread-toolbar">
      <h2>{m.np_related()}</h2>
      <Button onclick={() => onShare(location.origin + '/news/' + story!.id)}><MessageCircle size={16}/>{m.np_discuss()}</Button>
    </div>
    {#each posts as post}<PostCard
        {post}
        community={communities.find((c) => c.id === post.community_id)}
        loggedIn={!!auth.actor}
        canVote={memberships.some((m) => m.community_id === post.community_id)}
        {onError}
      />{/each}{#if pending}<ContentSkeleton
        rows={1}
      />{:else if !posts.length}<div class="news-discussion-empty">
        <p>{m.np_none()}</p>

      </div>{/if}{#if cursor}<Button
        variant="ghost"
        disabled={moreBusy}
        onclick={more}
      >
        {m.np_more()}
      </Button>{/if}
  </section>{/if}
