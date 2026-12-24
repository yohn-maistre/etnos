import { beginRequest } from '../../lib/network.svelte'
import { intlLocale } from '../../lib/i18n.ts'
import { m } from '../../paraglide/messages.js'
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
  stateMedia?: boolean
}
export type NewsStory = NewsItem & {
  keyPoints: string[]
  sources: { title: string; url: string; publisher: string; summary: string }[]
}
export type NewsFeed = {
  source: { name: string; url: string }
  items: NewsItem[]
  available: boolean
  stale?: boolean
  fetchedAt?: string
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
      if (feed.available && feed.items.length > 0 && !feed.stale) loadedAt = Date.now()
    } catch {
      lastFailedAt = Date.now()
      if (lastGoodFeed) {
        news.feed = {
          ...lastGoodFeed,
          stale: true,
          fetchedAt: lastGoodFeed.fetchedAt ?? new Date(loadedAt || Date.now()).toISOString(),
        }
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
export function newsFreshness(fetchedAt?: string | null): string {
  if (!fetchedAt) return ''
  const ts = Date.parse(fetchedAt)
  if (!Number.isFinite(ts)) return ''
  const diff = Math.max(0, Date.now() - ts)
  const when =
    diff < 60000
      ? m.time_just_now()
      : diff < 3600000
        ? m.time_minutes_ago({ count: Math.max(1, Math.floor(diff / 60000)) })
        : diff < 86400000
          ? m.time_hours_ago({ count: Math.max(1, Math.floor(diff / 3600000)) })
          : diff < 172800000
            ? m.time_yesterday()
            : newsDate(fetchedAt)
  return m.news_updated_at({ when })
}
const OUTLET_MONOGRAMS: Record<string, string> = {
  antara: 'AN',
  jubi: 'JB',
  suarapapua: 'SP',
  cenderawasihpos: 'CP',
  papua60detik: 'P60',
  kabarmapegaa: 'KM',
  odiyaiwuu: 'OD',
  wagadei: 'WG',
  kompas: 'KP',
  tempo: 'TP',
  cnnindonesia: 'CNN',
  rri: 'RRI',
}
export function primaryNewsOutlet(item: { outlets?: string[]; imageCredit?: string }): string {
  const direct = item.outlets?.find((o) => o && o.trim())?.trim()
  if (direct) return direct
  const credit = item.imageCredit
    ?.replace(/^(?:foto|dok\.?|sumber|ilustrasi)\s*[:/-]\s*/i, '')
    .split(/\s*[/|]\s*/)[0]
    ?.trim()
  return credit && credit.length >= 2 ? credit : m.news_title()
}
export function newsOutletMonogram(outlet: string): string {
  const clean = outlet.trim()
  if (!clean) return 'KB'
  const mapped = OUTLET_MONOGRAMS[clean.toLowerCase().replace(/[^a-z0-9]/g, '')]
  if (mapped) return mapped
  const words = clean.split(/[\s.-]+/).filter(Boolean)
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase()
  return clean.slice(0, clean.length <= 3 ? clean.length : 2).toUpperCase()
}
