<script lang="ts">
  import '../../styles/screens/news.css'
  import { m } from '../../paraglide/messages.js'
  import { intlLocale } from '../../lib/i18n.ts'
  import {
    ArrowLeft,
    ArrowRight,
    ArrowUpRight,
    RefreshCw,
  } from '@lucide/svelte'
  import Choice from '../../components/Choice.svelte'
  import { tabScroll } from '../../lib/tab-scroll'
  import { SvelteURLSearchParams } from 'svelte/reactivity'
  import ContentSkeleton from '../../components/ContentSkeleton.svelte'
  import { Button } from '$lib/components/ui/button/index.js'
  import {
    newsDate,
    newsFreshness,
    primaryNewsOutlet,
    type NewsFeed,
  } from './news.svelte'
  import NewsOutletTile from './NewsOutletTile.svelte'
  import { beginRequest } from '../../lib/network.svelte'
  let {
    search,
    navigate,
  }: { search: string; navigate: (url: string) => void } = $props()
  let feed = $state<NewsFeed | null>(null),
    pending = $state(true),
    error = $state(''),
    retry = $state(0),
    failedPhotos = $state<string[]>([])
  const params = $derived(new SvelteURLSearchParams(search))
  const desk = $derived(params.get('desk') ?? 'focus'),
    place = $derived(params.get('place') ?? ''),
    page = $derived(Number(params.get('page') ?? 1))
  const staleNote = $derived(
    feed?.stale && feed.fetchedAt ? newsFreshness(feed.fetchedAt) : '',
  )
  const desks = [
    { value: 'focus', label: m.ni_focus() },
    { value: 'all', label: m.ni_latest() },
    { value: 'rights', label: m.ni_rights() },
    { value: 'land', label: m.ni_land() },
    { value: 'politics', label: m.ni_politics() },
    { value: 'regional', label: m.ni_regional() },
  ]
  function change(key: string, value: string) {
    const q = new SvelteURLSearchParams(search)
    q.set(key, value)
    if (key !== 'page') q.delete('page')
    if (!value) q.delete(key)
    navigate('/news?' + q)
  }
  $effect(() => {
    const query = new SvelteURLSearchParams(search)
    query.set('limit', '12')
    void retry
    const abort = new AbortController(),
      done = beginRequest()
    pending = true
    error = ''
    let badFilter = false
    fetch('/v1/news?' + query, { credentials: 'omit', signal: abort.signal })
      .then(async (r) => {
        if (!r.ok) {
          badFilter = r.status === 400
          throw Error(badFilter ? m.ni_bad_filter() : m.ni_load_failed())
        }
        return (await r.json()) as NewsFeed
      })
      .then((data) => {
        if (!abort.signal.aborted) feed = data
      })
      .catch(() => {
        if (!abort.signal.aborted)
          error = badFilter ? m.ni_bad_filter() : m.ni_load_failed()
      })
      .finally(() => {
        done()
        if (!abort.signal.aborted) pending = false
      })
    return () => abort.abort()
  })
</script>

<section class="news-index" aria-busy={pending}>
  <header class="news-desk-heading">
    <h1>{m.ni_regional()}</h1>
  </header>
  <nav
    class="news-desk-tabs section-tab-scroll"
    use:tabScroll
    aria-label={m.ni_topics()}
  >
    {#each desks as category}<button
        aria-current={desk === category.value ? 'page' : undefined}
        onclick={() => change('desk', category.value)}
      >
        {category.label}
      </button>{/each}
  </nav>
  <div class="news-desk-tools">
    <span class="news-desk-count" aria-live="polite">
      {pending
        ? m.ni_loading()
        : feed?.selection?.total != null
          ? m.ni_count({ count: feed.selection.total.toLocaleString(intlLocale()) })
          : m.ni_recent()}
      {#if !pending && staleNote}<span class="news-stale-sep"> · {staleNote}</span>{/if}
    </span>
    <Choice
      aria-label={m.ni_pick_place()}
      compact
      value={place}
      items={[
        { value: '', label: m.ni_all_places() },
        ...(feed?.placeOptions ?? []).map((p) => ({
          value: p.slug,
          label: p.name,
        })),
      ]}
      onchange={(value) => change('place', value)}
    />
  </div>
  {#if error}<div class="search-state" role="alert">
      <p>{error}</p>
      <Button variant="outline" onclick={() => retry++}>
        <RefreshCw size={16} />{m.common_retry()}
      </Button>
    </div>
  {:else if pending}<ContentSkeleton rows={3} />
  {:else if feed}
    <div class="news-desk-stories">
      {#each feed.items as item, i}{@const photo =
          !!item.image && !failedPhotos.includes(item.id)}{@const outlet =
          primaryNewsOutlet(item)}
        <a
          class="news-desk-story has-photo"
          class:news-desk-lead={i === 0 && page === 1}
          href={'/news/' + item.id}
        >
          <div class="news-desk-photo">
            {#if photo}<img
                src={item.image}
                alt=""
                loading={i === 0 ? 'eager' : 'lazy'}
                onerror={() => {
                  if (!failedPhotos.includes(item.id))
                    failedPhotos = [...failedPhotos, item.id]
                }}
              />
              {#if item.imageCredit && i === 0 && page === 1}<small>
                  {item.imageCredit}
                </small>{/if}
            {:else}<NewsOutletTile {outlet} />{/if}
          </div>
          <div class="news-desk-copy">
            <span class="news-desk-meta">
              {newsDate(item.publishedAt)}{item.sourceCount
                ? ' · ' + m.news_sources({ count: item.sourceCount })
                : ''}
            </span>
            <h2>{item.title}</h2>
            {#if item.outlets?.length || item.stateMedia}
              <div class="news-outlets">
                {#each (item.outlets ?? []).slice(0, 3) as outletName (outletName)}
                  <span class="news-outlet-pill">{outletName}</span>
                {/each}
                {#if (item.outlets?.length ?? 0) > 3}
                  <span class="news-outlet-pill">+{(item.outlets?.length ?? 0) - 3}</span>
                {/if}
                {#if item.stateMedia}
                  <span class="news-outlet-pill news-state-pill">{m.news_state_media()}</span>
                {/if}
              </div>
            {/if}
            {#if item.summary && i === 0 && page === 1}<p>
                {item.summary}
              </p>{/if}
            {#if photo && item.imageCredit && (i !== 0 || page !== 1)}<small
                class="news-desk-credit"
              >
                {item.imageCredit}
              </small>{/if}
          </div>
          <ArrowUpRight class="news-desk-open" size={16} />
        </a>{/each}
    </div>
    {#if !feed.items.length}<div class="search-state">
        {m.ni_empty()}{#if place}<Button
            variant="ghost"
            onclick={() => change('place', '')}
          >
            {m.ni_all_places()}
          </Button>{/if}
      </div>{/if}
    <nav class="news-pagination" aria-label={m.ni_pages()}>
      <Button
        variant="ghost"
        disabled={page <= 1}
        onclick={() => change('page', String(page - 1))}
      >
        <ArrowLeft size={16} />{m.ni_previous()}
      </Button>
      <span>{m.ni_page({ n: page })}</span>
      <Button
        variant="ghost"
        disabled={!feed.pagination?.nextPage}
        onclick={() => change('page', String(feed?.pagination?.nextPage))}
      >
        {m.ab_next()}<ArrowRight size={16} />
      </Button>
    </nav>
  {/if}
</section>
