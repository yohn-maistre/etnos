<script lang="ts">
  import { ExternalLink, Globe, BookOpen, Newspaper } from '@lucide/svelte'
  import { isUpstreamNewsUrl, localNewsPath, newsHeadline, newsStoryId } from '../knowledge/wiki/wiki-sources'
  import { loadEntry } from '../knowledge/entri'
  import { m } from '../../paraglide/messages.js'
  let {
    url,
    title = '',
    enabled = true,
  }: { url: string; title?: string; enabled?: boolean } = $props()
  let preview = $state<{
    title: string
    description: string
    site: string
    image: string | null
  } | null>(null)
  let imageFailed = $state(false)
  const supported = new Set([
    'github.com',
    'en.wikipedia.org',
    'id.wikipedia.org',
    'www.antaranews.com',
    'suarapapua.com',
    'jubi.id',
  ])
  // An Ensiklopedia link on this site shows as an entry card, read from the public entry API.
  function entryPath(u: string): string | null {
    try {
      const x = new URL(u, location.origin)
      const own = x.host === location.host || x.hostname === 'etnos.space'
      return own && /^\/wiki\/[^/]+$/.test(x.pathname) && x.pathname !== '/wiki/peta' && x.pathname !== '/wiki/peta-kata' ? x.pathname : null
    } catch {
      return null
    }
  }
  // A card is read when it comes within a screen or so of view, so a feed of thirty posts does not ask for thirty
  // previews on the first load (docs/performance.md).
  let card = $state<HTMLAnchorElement>()
  let near = $state(typeof IntersectionObserver === 'undefined')
  $effect(() => {
    if (near || !card) return
    const watch = new IntersectionObserver((seen) => { if (seen.some((e) => e.isIntersecting)) near = true }, { rootMargin: '800px 0px' })
    watch.observe(card)
    return () => watch.disconnect()
  })
  const entry = $derived(entryPath(url))
  // Upstream news-desk links open as ETNOS story pages, titled from our own copy of the story.
  const upstreamNews = $derived(isUpstreamNewsUrl(url))
  const local = $derived(entry ?? localNewsPath(url) ?? (upstreamNews ? '/news' : null))
  const isNewsLocal = $derived(!!local && !entry)
  const safeHost = (u: string) => {
    try {
      return new URL(u).hostname
    } catch {
      return ''
    }
  }
  const cleanTitle = $derived(
    title && !(upstreamNews && (title.trim() === url.trim() || isUpstreamNewsUrl(title)))
      ? title
      : '',
  )
  const displayTitle = $derived(
    preview?.title ||
      cleanTitle ||
      (entry
        ? decodeURIComponent(entry.slice(6)).replace(/-/g, ' ')
        : isNewsLocal
          ? m.link_news_read()
          : url),
  )
  const siteLabel = $derived(
    preview?.site ?? (entry ? 'Ensiklopedia' : local ? m.link_news() : safeHost(url)),
  )
  const hasImage = $derived(!!preview?.image && !imageFailed)
  $effect(() => {
    const target = url,
      abort = new AbortController()
    preview = null
    imageFailed = false
    if (!near) return
    if (entry) {
      void loadEntry(decodeURIComponent(entry.slice(6)), abort.signal)
        .then((e) => {
          if (abort.signal.aborted || !e) return
          const lead = (e.description || e.article?.text || '').replace(/\[[\d,\s]+\]/g, '').replace(/\s+/g, ' ').trim()
          preview = {
            title: e.title,
            description: lead.split(/(?<=[.!?])\s/)[0] ?? '',
            site: e.kindLabel + (e.article?.review === 'unreviewed' ? m.link_unreviewed() : ''),
            image: e.media.find((m) => m.thumb)?.thumb ?? null,
          }
        })
        .catch(() => {})
      return () => abort.abort()
    }
    if (local) {
      const id = newsStoryId(target)
      if (id) void newsHeadline(id).then((h) => { if (!abort.signal.aborted && h) preview = { title: h.title, description: '', site: m.link_news(), image: null } })
      return () => abort.abort()
    }
    try {
      if (!enabled || !supported.has(new URL(target).hostname)) return
    } catch {
      return
    }
    const timer = setTimeout(
      () =>
        void fetch('/v1/link-preview?url=' + encodeURIComponent(target), {
          credentials: 'omit',
          signal: abort.signal,
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((p) => {
            if (!abort.signal.aborted) preview = p
          })
          .catch(() => {}),
      250,
    )
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  })
</script>

<a
  bind:this={card}
  class="external-preview"
  class:entry-card={!!entry}
  class:has-image={hasImage}
  href={local ?? url}
  target={local ? undefined : '_blank'}
  rel={local ? undefined : 'noopener noreferrer nofollow'}
  referrerpolicy="no-referrer"
  title={displayTitle}
>
  {#if hasImage && preview?.image}
    <div class="external-preview-cover">
      <img
        src={preview.image}
        alt=""
        loading="lazy"
        decoding="async"
        onerror={() => (imageFailed = true)}
      />
    </div>
  {/if}
  <div class="external-preview-meta">
    <div class="external-preview-host">
      {#if entry}
        <BookOpen size={13} aria-hidden="true" />
      {:else if isNewsLocal}
        <Newspaper size={13} aria-hidden="true" />
      {:else}
        <Globe size={13} aria-hidden="true" />
      {/if}
      <small>{siteLabel}</small>
      {#if !local}<ExternalLink size={14} class="external-preview-ext" aria-hidden="true" />{/if}
    </div>
    <strong>{displayTitle}</strong>
    {#if preview?.description}<p>{preview.description}</p>{/if}
  </div>
</a>
