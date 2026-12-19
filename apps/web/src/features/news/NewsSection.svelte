<script lang="ts">
  import { m } from '../../paraglide/messages.js'
  import { onMount } from 'svelte'
  import { ArrowUpRight } from '@lucide/svelte'
  import { news, loadNews, newsDate } from './news.svelte'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  let { compact = false }: { compact?: boolean } = $props()
  let root = $state<HTMLElement>()
  let failedPhotos = $state<string[]>([])
  const items = $derived(news.feed?.items.slice(0, compact ? 4 : 3) ?? [])
  onMount(() => {
    const recover = () => {
      if (news.error && document.visibilityState === 'visible') void loadNews(false)
    }
    window.addEventListener('online', recover)
    window.addEventListener('focus', recover)
    document.addEventListener('visibilitychange', recover)
    let io: IntersectionObserver | undefined
    if (!compact || !('IntersectionObserver' in window) || !root || root.getClientRects().length > 0) {
      void loadNews()
    } else {
      io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          void loadNews()
          io?.disconnect()
        }
      })
      io.observe(root)
    }
    return () => {
      io?.disconnect()
      window.removeEventListener('online', recover)
      window.removeEventListener('focus', recover)
      document.removeEventListener('visibilitychange', recover)
    }
  })
</script>

<section
  bind:this={root}
  class="news-section"
  class:compact
  aria-label={m.news_title()}
>
  <div class="news-section-head">
    <h2>{m.news_title()}</h2>
    <a href="/news">
      {m.news_see_all()} <ArrowUpRight size={13} />
    </a>
  </div>
  {#if news.pending || (!news.feed && !news.error)}<ContentSkeleton rows={2} />
  {:else if items.length}<div class="news-grid">
      {#each items as item, i}{@const photo =
          !!item.image && !failedPhotos.includes(item.id)}
        <a
          class="news-item"
          class:news-lead={!compact && i === 0}
          class:news-photo={!compact && photo}
          class:news-text-only={!compact && !photo}
          class:no-thumb={compact && !photo}
          href={'/news/' + item.id}
          title={item.title}
        >
          {#if photo}<img
              class:news-compact-thumbnail={compact}
              src={item.image}
              alt=""
              loading="lazy"
              decoding="async"
              onerror={() => {
                failedPhotos = [...failedPhotos, item.id]
              }}
            />{/if}
          <div class="news-tile-copy">
            <strong>{item.title}</strong>
            {#if !compact && !photo && item.summary}<p
                class="news-fallback-summary"
              >
                {item.summary}
              </p>{/if}
            {#if item.outlets?.length}
              <div class="news-outlets">
                {#each item.outlets.slice(0, compact ? 2 : 3) as outlet (outlet)}
                  <span class="news-outlet-pill">{outlet}</span>
                {/each}
                {#if item.outlets.length > (compact ? 2 : 3)}
                  <span class="news-outlet-pill">+{item.outlets.length - (compact ? 2 : 3)}</span>
                {/if}
              </div>
            {/if}
            <span>
              {newsDate(item.publishedAt)}{item.sourceCount
                ? ' · ' + m.news_sources({ count: item.sourceCount })
                : ''}<ArrowUpRight size={13} />
            </span>
          </div>
          {#if !compact && photo && item.imageCredit}<small
              class="news-photo-credit"
            >
              {item.imageCredit}
            </small>{/if}
        </a>{/each}
    </div>{:else}<div class="news-unavailable">
      <p>{m.news_unavailable()}</p>
      <button type="button" class="news-retry" onclick={() => void loadNews(true)}>{m.common_retry()}</button>
    </div>{/if}
</section>
