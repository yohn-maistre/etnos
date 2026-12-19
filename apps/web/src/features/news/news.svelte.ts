import { beginRequest } from '../../lib/network.svelte'
import { intlLocale } from '../../lib/i18n.ts'
export type NewsPlace = {
  name: string
  slug: string
  latitude: number | null
  longitude: number | null
}
export type NewsItem = {
  id: string
  title: string
  url: string
  publishedAt: string | null
  sourceCount: number
  summary?: string
  image?: string | null
  imageCredit?: string
  places?: NewsPlace[]
  outlets?: string[]
}
export type NewsStory = NewsItem & {
  keyPoints: string[]
  sources: { title: string; url: string; publisher: string; summary: string }[]
}
export type NewsFeed = {
  source: { name: string; url: string }
  items: NewsItem[]
  available: boolean
  selection?: { desk: string; place: string; total: number | null }
  pagination?: {
    page: number
    pageSize: number
    hasMore: boolean
    nextPage: number | null
  }
  placeOptions?: { slug: string; name: string }[]
}
export const news = $state<{ feed: NewsFeed | null; pending: boolean; error: boolean }>({
  feed: null,
  pending: false,
  error: false,
})
let inflight: Promise<void> | undefined,
  loadedAt = 0,
  lastFailedAt = 0,
  lastGoodFeed: NewsFeed | null = null

export function loadNews(force = false) {
  if (inflight) return inflight
  if (!force && loadedAt > 0 && Date.now() - loadedAt < 300000) return Promise.resolve()
  if (!force && news.error && Date.now() - lastFailedAt < 15000) return Promise.resolve()
  news.pending = true
  news.error = false
  inflight = (async () => {
    const done = beginRequest()
    try {
      const fetchFeed = async (): Promise<NewsFeed | null> => {
        const res = await fetch('/v1/news', {
          credentials: 'omit',
          signal: AbortSignal.timeout(10000),
        }).catch(() => null)
        if (!res?.ok) return null
        const data = (await res.json().catch(() => null)) as NewsFeed | null
        if (!data || !Array.isArray(data.items)) return null
        if (!data.available && !data.items.length) return null
        return data
      }
      let feed = await fetchFeed()
      // Backoff retries avoid getting stuck on transient upstream hiccups.
      for (const delay of [1000, 2400]) {
        if (feed) break
        await new Promise((resolve) => setTimeout(resolve, delay))
        feed = await fetchFeed()
      }
      if (!feed) throw Error('unavailable')
      news.feed = feed
      lastGoodFeed = feed.items.length > 0 ? feed : lastGoodFeed
      news.error = false
      if (feed.available && feed.items.length > 0) loadedAt = Date.now()
    } catch {
      lastFailedAt = Date.now()
      if (lastGoodFeed) {
        news.feed = lastGoodFeed
        news.error = false
      } else {
        news.error = true
        news.feed = {
          source: { name: 'etnos', url: '/news' },
          items: [],
          available: false,
        }
      }
    } finally {
      news.pending = false
      inflight = undefined
      done()
    }
  })()
  return inflight
}
export function newsDate(value: string | null) {
  return value
    ? new Intl.DateTimeFormat(intlLocale(), {
        day: 'numeric',
        month: 'short',
        timeZone: 'Asia/Jayapura',
      }).format(Date.parse(value))
    : ''
}
