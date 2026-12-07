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
export const news = $state<{ feed: NewsFeed | null; pending: boolean }>({
  feed: null,
  pending: true,
})
let inflight: Promise<void> | undefined,
  loadedAt = 0
export function loadNews() {
  if (inflight) return inflight
  if (Date.now() - loadedAt < 300000) return Promise.resolve()
  news.pending = true
  inflight = (async () => {
    const done = beginRequest()
    try {
      const request = () =>
        fetch('/v1/news', {
          credentials: 'omit',
          signal: AbortSignal.timeout(10000),
        })
      let res = await request().catch(() => null)
      // The desk recovers quickly; one quiet retry avoids a false "unavailable".
      if (!res?.ok) {
        await new Promise((resolve) => setTimeout(resolve, 1200))
        res = await request()
      }
      if (!res.ok) throw Error('unavailable')
      const feed = (await res.json()) as NewsFeed
      if (!Array.isArray(feed.items)) throw Error('invalid feed')
      news.feed = feed
      loadedAt = Date.now()
    } catch {
      news.feed = {
        source: { name: 'ETNOS', url: '/news' },
        items: [],
        available: false,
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
