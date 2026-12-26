/**
 * Direct plural Kabar Source Pack (Tanah Papua).
 *
 * Manages curated Papua RSS feeds, Dasbor enable/disable toggles, Source Scout
 * proposals (always operator-approved before activation), bounded direct RSS
 * ingestion, and SQLite thumbnail caching (`news_image_cache`).
 */
import { randomUUID } from 'node:crypto'
import type { EtnosCore } from '../core/core.ts'
import { Fault } from '../core/core.ts'
import type { Binding } from '../core/database.ts'
import { publicURL } from '../core/commons.ts'
import packData from '../catalogues/kabar-tanah-papua.json' with { type: 'json' }
import { parseFeed } from './discovery.ts'
import {
  canonicalPublisher,
  clusterNewsItems,
  enforcePluralKabarCap,
  extractDirectPlaces,
  isRegionRelevant,
  type NewsImageCacheRecord,
  type NewsImageCacheStore,
  type NewsItem,
} from './news.ts'

export { enforcePluralKabarCap }

export type KabarPackSource = {
  id: string
  name: string
  homepage: string
  feedUrl: string
  region: string
  stateMedia: boolean
  stateLabel: string | null
  defaultEnabled: boolean
  domains?: string[]
  aliases?: string[]
  prefixes?: string[]
  imageHosts: string[]
  enabled: boolean
}

export type KabarSourceProposal = {
  id: string
  name: string
  feedUrl: string
  homepageUrl: string
  stateMedia: boolean
  rationale: string
  proposedBy: string
  state: 'proposed' | 'approved' | 'rejected'
  reviewerId: string | null
  created: number
  updated: number
}

const CATALOGUE_SOURCES = (packData.sources ?? []) as Array<Omit<KabarPackSource, 'enabled'>>

function derivedHosts(...urls: string[]): string[] {
  const hosts = new Set<string>()
  for (const raw of urls) {
    try {
      const parsed = new URL(raw)
      if (parsed.protocol !== 'https:') continue
      const host = parsed.hostname.toLowerCase()
      hosts.add(host)
      const bare = host.replace(/^www\./, '').replace(/^m\./, '')
      if (bare) hosts.add(bare)
    } catch {
      /* ignore invalid URL */
    }
  }
  return [...hosts]
}

/** Returns curated Kabar sources plus approved Dasbor proposals merged with operator overrides in kabar_source_settings. */
export function listKabarSources(store: EtnosCore): KabarPackSource[] {
  const rows = store.all<{ source_id: string; enabled: number }>(
    'SELECT source_id,enabled FROM kabar_source_settings',
  )
  const overrides = new Map(rows.map((r) => [r.source_id, r.enabled === 1]))
  const base: KabarPackSource[] = CATALOGUE_SOURCES.map((s) => ({
    ...s,
    enabled: overrides.has(s.id) ? overrides.get(s.id)! : s.defaultEnabled,
  }))
  const approved = store.all<{
    id: string
    name: string
    feed_url: string
    homepage_url: string
    state_media: number
  }>("SELECT id,name,feed_url,homepage_url,state_media FROM kabar_source_proposals WHERE state='approved' ORDER BY updated ASC LIMIT 50")
  const knownFeeds = new Set(base.map((s) => s.feedUrl.toLowerCase()))
  for (const row of approved) {
    if (knownFeeds.has(row.feed_url.toLowerCase())) continue
    knownFeeds.add(row.feed_url.toLowerCase())
    const id = 'proposal:' + row.id
    const hosts = derivedHosts(row.homepage_url, row.feed_url)
    const stateMedia = row.state_media === 1
    base.push({
      id,
      name: row.name,
      homepage: row.homepage_url,
      feedUrl: row.feed_url,
      region: packData.region ?? 'Tanah Papua',
      stateMedia,
      stateLabel: stateMedia ? 'Media negara' : null,
      defaultEnabled: true,
      domains: hosts,
      aliases: [row.name],
      imageHosts: hosts,
      enabled: overrides.has(id) ? overrides.get(id)! : true,
    })
  }
  return base
}

/** Toggles one curated or approved Kabar source on or off (operator-checked by caller). */
export function setKabarSourceEnabled(
  store: EtnosCore,
  sourceId: string,
  enabled: boolean,
): KabarPackSource {
  const found = listKabarSources(store).find((s) => s.id === sourceId)
  if (!found) throw new Fault(404, 'Sumber kabar tidak ditemukan')
  const now = store.clock()
  store.run(
    `INSERT INTO kabar_source_settings(source_id,enabled,updated) VALUES(?,?,?)
     ON CONFLICT(source_id) DO UPDATE SET enabled=excluded.enabled, updated=excluded.updated`,
    sourceId,
    enabled ? 1 : 0,
    now,
  )
  return { ...found, enabled }
}

/** Lists Source Scout / steward source proposals for operators. */
export function listKabarSourceProposals(store: EtnosCore): KabarSourceProposal[] {
  const rows = store.all<{
    id: string
    name: string
    feed_url: string
    homepage_url: string
    state_media: number
    rationale: string
    proposed_by: string
    state: 'proposed' | 'approved' | 'rejected'
    reviewer_id: string | null
    created: number
    updated: number
  }>('SELECT * FROM kabar_source_proposals ORDER BY created DESC LIMIT 100')
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    feedUrl: r.feed_url,
    homepageUrl: r.homepage_url,
    stateMedia: r.state_media === 1,
    rationale: r.rationale,
    proposedBy: r.proposed_by,
    state: r.state,
    reviewerId: r.reviewer_id,
    created: r.created,
    updated: r.updated,
  }))
}

/** Records a new Kabar feed proposal (never auto-activated). */
export function proposeKabarSource(
  store: EtnosCore,
  actorId: string,
  input: {
    name?: unknown
    feedUrl?: unknown
    homepageUrl?: unknown
    stateMedia?: unknown
    rationale?: unknown
  },
): KabarSourceProposal {
  const name = typeof input.name === 'string' ? input.name.replace(/\s+/g, ' ').trim().slice(0, 100) : ''
  if (name.length < 2) throw new Fault(400, 'Nama sumber wajib diisi')
  const feedUrl = publicURL(input.feedUrl)
  const homepageUrl = publicURL(input.homepageUrl)
  const stateMedia = input.stateMedia === true
  const rationale =
    typeof input.rationale === 'string'
      ? input.rationale.replace(/[—–]/g, ', ').replace(/\s+/g, ' ').trim().slice(0, 300)
      : ''
  const now = store.clock()
  const id = randomUUID()
  store.run(
    `INSERT INTO kabar_source_proposals(id,name,feed_url,homepage_url,state_media,rationale,proposed_by,state,reviewer_id,created,updated)
     VALUES(?,?,?,?,?,?,?,'proposed',NULL,?,?)`,
    id,
    name,
    feedUrl,
    homepageUrl,
    stateMedia ? 1 : 0,
    rationale,
    actorId,
    now,
    now,
  )
  return {
    id,
    name,
    feedUrl,
    homepageUrl,
    stateMedia,
    rationale,
    proposedBy: actorId,
    state: 'proposed',
    reviewerId: null,
    created: now,
    updated: now,
  }
}

/** Approves or rejects a pending Kabar source proposal (operator-only). */
export function decideKabarSourceProposal(
  store: EtnosCore,
  reviewerId: string,
  id: string,
  decision: unknown,
): KabarSourceProposal {
  if (decision !== 'approved' && decision !== 'rejected') {
    throw new Fault(400, 'Keputusan harus approved atau rejected')
  }
  const existing = store.get<{ id: string; state: string }>(
    'SELECT id,state FROM kabar_source_proposals WHERE id=?',
    id,
  )
  if (!existing) throw new Fault(404, 'Usulan sumber tidak ditemukan')
  if (existing.state !== 'proposed') throw new Fault(409, 'Usulan sumber sudah diputuskan')
  const now = store.clock()
  store.run(
    'UPDATE kabar_source_proposals SET state=?, reviewer_id=?, updated=? WHERE id=?',
    decision,
    reviewerId,
    now,
    id,
  )
  const updated = listKabarSourceProposals(store).find((p) => p.id === id)
  if (!updated) throw new Fault(404, 'Usulan sumber tidak ditemukan')
  return updated
}

async function digestShort(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  const view = new Uint8Array(bytes)
  // Numeric id compatible with news id regex (/^\d{1,12}$/).
  let acc = 0
  for (let i = 0; i < 5; i++) acc = (acc * 256 + view[i]) % 999_999_999_999
  return String(Math.max(1, acc))
}

async function boundedText(response: Response, maxBytes = 524288): Promise<string> {
  const reader = response.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.byteLength
      if (size > maxBytes) throw new Fault(413, 'Feed too large')
      chunks.push(part.value)
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  const buf = new Uint8Array(size)
  let offset = 0
  for (const c of chunks) {
    buf.set(c, offset)
    offset += c.byteLength
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(buf)
}

function isValidRaster(contentType: string, bytes: Uint8Array): boolean {
  if (contentType === 'image/jpeg') {
    return bytes.byteLength >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  }
  if (contentType === 'image/png') {
    return (
      bytes.byteLength >= 8 &&
      bytes[0] === 137 &&
      bytes[1] === 80 &&
      bytes[2] === 78 &&
      bytes[3] === 71 &&
      bytes[4] === 13 &&
      bytes[5] === 10 &&
      bytes[6] === 26 &&
      bytes[7] === 10
    )
  }
  if (contentType === 'image/webp') {
    return (
      bytes.byteLength >= 12 &&
      new TextDecoder().decode(bytes.slice(0, 4)) === 'RIFF' &&
      new TextDecoder().decode(bytes.slice(8, 12)) === 'WEBP'
    )
  }
  return false
}

async function boundedBytes(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  const reader = response.body?.getReader()
  if (!reader) return null
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.byteLength
      if (size > maxBytes) return null
      chunks.push(part.value)
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  const buf = new Uint8Array(size)
  let offset = 0
  for (const c of chunks) {
    buf.set(c, offset)
    offset += c.byteLength
  }
  return buf
}

async function cacheDirectThumbnail(
  id: string,
  imageUrl: string,
  allowedHosts: readonly string[],
  imageCache: NewsImageCacheStore,
  imageFetcher: typeof fetch,
): Promise<boolean> {
  let host = ''
  try {
    const parsed = new URL(imageUrl)
    if (parsed.protocol !== 'https:') return false
    host = parsed.hostname.toLowerCase()
  } catch {
    return false
  }
  if (!allowedHosts.some((h) => h.toLowerCase() === host)) return false
  try {
    const res = await imageFetcher(imageUrl, {
      method: 'GET',
      redirect: 'manual',
      credentials: 'omit',
      headers: { accept: 'image/jpeg,image/png,image/webp' },
      signal: AbortSignal.timeout(4000),
    })
    const contentType = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? ''
    if (!res.ok || !['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
      await res.body?.cancel().catch(() => {})
      return false
    }
    const bytes = await boundedBytes(res, MAX_IMAGE_CACHE_BYTES)
    if (!bytes || !isValidRaster(contentType, bytes)) return false
    await imageCache.write(id, { contentType, bytes })
    return true
  } catch {
    return false
  }
}

/** Fetches enabled Tanah Papua RSS feeds with bounded concurrency, geo-filter, and clustering. */
export async function fetchDirectKabarPack(
  fetcher: typeof fetch = fetch,
  sources: readonly KabarPackSource[] = CATALOGUE_SOURCES.map((s) => ({ ...s, enabled: s.defaultEnabled })),
  opts: {
    perSourceLimit?: number
    timeoutMs?: number
    limit?: number
    imageCache?: NewsImageCacheStore
    imageFetcher?: typeof fetch
  } = {},
): Promise<NewsItem[]> {
  const active = sources.filter((s) => s.enabled)
  if (!active.length) return []
  const perSourceLimit = Math.max(1, Math.min(12, opts.perSourceLimit ?? 6))
  const timeoutMs = Math.max(1000, Math.min(12000, opts.timeoutMs ?? 6000))
  const imgFetch = opts.imageFetcher ?? fetcher
  const rawItems: NewsItem[] = []

  const batches = await Promise.allSettled(
    active.map(async (src) => {
      const response = await fetcher(src.feedUrl, {
        method: 'GET',
        headers: {
          accept: 'application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml;q=0.9',
          'user-agent': 'ETNOS-Kabar/0.1 (+https://etnos.space)',
        },
        redirect: 'manual',
        credentials: 'omit',
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!response.ok || response.status >= 300) {
        await response.body?.cancel().catch(() => {})
        return [] as NewsItem[]
      }
      const xml = await boundedText(response, 524288)
      const entries = parseFeed(xml)
      const isAggregator = /^https:\/\/news\.google\.com\//i.test(src.feedUrl)
      const defaultOutlet = canonicalPublisher(src.name, active) || src.name
      const maxAgeMs = 14 * 24 * 60 * 60 * 1000
      const nowMs = Date.now()
      const items: NewsItem[] = []
      for (const entry of entries) {
        if (items.length >= perSourceLimit) break
        let title = entry.title.replace(/[\u200B-\u200D\uFEFF]/g, '').trim()
        let outlet = defaultOutlet
        if (isAggregator) {
          const suffix = /\s+-\s+([^-\n]{2,50})$/.exec(title)
          if (suffix) {
            const candidate = canonicalPublisher(suffix[1].trim(), active)
            if (candidate) outlet = candidate
            else if (src.id === 'nasional-papua') outlet = suffix[1].trim()
            title = title.slice(0, suffix.index).trim()
          }
          // Skip bare section/category pages, topic index pages, and stale archive items from search RSS.
          if (title.length < 22 || !title.includes(' ')) continue
          if (/\b(?:terbaru hari ini|page\s+\d+|indeks berita|arsip berita)\b/i.test(title)) continue
          if (/^foto\s*:/i.test(title)) title = title.replace(/^foto\s*:\s*/i, '').trim()
          if (entry.published && nowMs - entry.published > maxAgeMs) continue
        }
        const summary = isAggregator ? '' : entry.summary
        const itemPlaces = extractDirectPlaces({ title, summary })
        if (!isRegionRelevant({ title, summary, places: itemPlaces })) continue
        if (src.region === 'Nasional' && !itemPlaces.length && !/\bpapua\b/i.test(title)) continue
        const id = await digestShort(entry.url)
        let image: string | null = null
        let imageCredit = ''
        if (entry.imageUrl && opts.imageCache) {
          const cached = await cacheDirectThumbnail(id, entry.imageUrl, src.imageHosts ?? [], opts.imageCache, imgFetch)
          if (cached) {
            image = `/v1/news/${id}/image`
            imageCredit = outlet
          }
        }
        items.push({
          id,
          title,
          url: entry.url,
          publishedAt: entry.published ? new Date(entry.published).toISOString() : null,
          sourceCount: 1,
          summary,
          image,
          imageCredit,
          places: itemPlaces,
          outlets: [outlet],
          stateMedia: src.stateMedia,
        })
      }
      return items
    }),
  )

  for (const res of batches) {
    if (res.status === 'fulfilled') rawItems.push(...res.value)
  }

  const clustered = clusterNewsItems(rawItems)
  clustered.sort((a, b) => (Date.parse(b.publishedAt ?? '') || 0) - (Date.parse(a.publishedAt ?? '') || 0))
  // Keep top slots plural across outlets (at most 1 per outlet in the leading 4, at most 2 in the top 8).
  const diversified: NewsItem[] = []
  const overflow: NewsItem[] = []
  const outletCounts = new Map<string, number>()
  for (const item of clustered) {
    const key = (item.outlets?.[0] ?? 'other').toLowerCase()
    const seen = outletCounts.get(key) ?? 0
    const capForOutlet = diversified.length < 4 ? 1 : diversified.length < 10 ? 2 : 99
    if (seen < capForOutlet) {
      diversified.push(item)
      outletCounts.set(key, seen + 1)
    } else {
      overflow.push(item)
    }
  }
  return enforcePluralKabarCap([...diversified, ...overflow], opts.limit ?? 24, active)
}

type SqliteImageTarget = {
  get<T>(sql: string, ...args: Binding[]): T | undefined
  run(sql: string, ...args: Binding[]): void
}

const MAX_IMAGE_CACHE_BYTES = 262144
const MAX_IMAGE_CACHE_ROWS = 60

/** SQLite-backed news thumbnail cache (`news_image_cache`), pruning oldest past 60 entries. */
export function sqliteNewsImageCache(db: SqliteImageTarget): NewsImageCacheStore {
  return {
    read(cacheKey: string): NewsImageCacheRecord | null {
      const row = db.get<{ content_type: string; bytes: Uint8Array }>(
        'SELECT content_type,bytes FROM news_image_cache WHERE cache_key=?',
        cacheKey,
      )
      if (!row || !row.bytes) return null
      const bytes = row.bytes instanceof Uint8Array ? row.bytes : new Uint8Array(row.bytes)
      if (!bytes.byteLength) return null
      return { contentType: row.content_type, bytes }
    },
    write(cacheKey: string, record: NewsImageCacheRecord): void {
      if (!record.bytes.byteLength || record.bytes.byteLength > MAX_IMAGE_CACHE_BYTES) return
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(record.contentType)) return
      const now = Date.now()
      db.run(
        `INSERT INTO news_image_cache(cache_key,content_type,bytes,fetched_at) VALUES(?,?,?,?)
         ON CONFLICT(cache_key) DO UPDATE SET content_type=excluded.content_type, bytes=excluded.bytes, fetched_at=excluded.fetched_at`,
        cacheKey,
        record.contentType,
        record.bytes,
        now,
      )
      db.run(
        `DELETE FROM news_image_cache WHERE cache_key NOT IN (
           SELECT cache_key FROM news_image_cache ORDER BY fetched_at DESC LIMIT ?
         )`,
        MAX_IMAGE_CACHE_ROWS,
      )
    },
  }
}
