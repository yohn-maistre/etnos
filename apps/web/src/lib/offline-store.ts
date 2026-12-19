// Privacy-strict offline cache for anonymous-identical public GET routes and actor-scoped
// outbox for vote/bookmark intents (A9). Uses IndexedDB with an in-memory fallback for SSR,
// Node unit tests, and restricted browser storage.

const DB_NAME = 'etnos-offline-v1'
const DB_VERSION = 1
const CACHE_STORE = 'public_cache'
const OUTBOX_STORE = 'outbox'
const CACHE_MAX_ENTRIES = 120
const CACHE_TTL_MS = 24 * 60 * 60 * 1000

type CacheEntry = {
  path: string
  data: unknown
  savedAt: number
  lastUsedAt: number
}

export type OutboxEntry = {
  id: string
  actorId: string
  path: string
  body: unknown
  createdAt: number
}

let activeActorId: string | null = null
const memCache = new Map<string, CacheEntry>()
const memOutbox = new Map<string, OutboxEntry>()
let dbPromise: Promise<IDBDatabase | null> | null = null

const EXACT_PUBLIC_PATHS = new Set([
  '/v1/entri',
  '/v1/contexts',
  '/v1/tentang/names',
  '/v1/wiki/timeline',
  '/v1/wiki/discover',
  '/v1/wiki/growing',
  '/v1/wiki/gaps',
  '/v1/topics',
  '/v1/silsilah',
])

const PUBLIC_SINGLE_SEGMENT = /^\/v1\/entri\/[^/?#]+$/
const PUBLIC_SILSILAH_NAMA = /^\/v1\/silsilah\/nama\/[^/?#]+$/
const PUBLIC_SILSILAH_DATA = /^\/v1\/silsilah\/data\/[^/?#]+$/
const PUBLIC_SILSILAH_JALUR = /^\/v1\/silsilah\/jalur(?:\?[^#]*)?$/
const QUEUEABLE_MUTATION = /^\/v1\/posts\/[A-Za-z0-9_-]+\/(?:vote|bookmark)$/

/** Strict allowlist: returns true only for GET paths whose server output is identical for anonymous visitors. */
export function isPublicCacheablePath(rawPath: string): boolean {
  if (!rawPath || typeof rawPath !== 'string' || !rawPath.startsWith('/v1/')) return false
  if (rawPath.includes('#')) return false
  if (PUBLIC_SILSILAH_JALUR.test(rawPath)) return true
  if (rawPath.includes('?')) return false
  if (EXACT_PUBLIC_PATHS.has(rawPath)) return true
  if (PUBLIC_SINGLE_SEGMENT.test(rawPath)) return true
  if (PUBLIC_SILSILAH_NAMA.test(rawPath)) return true
  if (PUBLIC_SILSILAH_DATA.test(rawPath)) return true
  return false
}

/** Strict allowlist: only vote and bookmark POSTs may wait in the offline outbox. */
export function isQueueableMutationPath(rawPath: string): boolean {
  return typeof rawPath === 'string' && QUEUEABLE_MUTATION.test(rawPath)
}

export function currentOfflineActor(): string | null {
  return activeActorId
}

function hasIdb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null
}

function openDb(): Promise<IDBDatabase | null> {
  if (!hasIdb()) return Promise.resolve(null)
  if (dbPromise) return dbPromise
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(CACHE_STORE)) {
          db.createObjectStore(CACHE_STORE, { keyPath: 'path' })
        }
        if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
          db.createObjectStore(OUTBOX_STORE, { keyPath: 'id' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      req.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return dbPromise
}

function reqDone<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

function outboxKey(actorId: string, path: string): string {
  return `${actorId}:${path}`
}

async function clearOutboxExcept(keepActorId: string | null): Promise<void> {
  for (const [key, entry] of memOutbox.entries()) {
    if (!keepActorId || entry.actorId !== keepActorId) memOutbox.delete(key)
  }
  const db = await openDb()
  if (!db) return
  try {
    const tx = db.transaction(OUTBOX_STORE, 'readwrite')
    const store = tx.objectStore(OUTBOX_STORE)
    const all = (await reqDone(store.getAll())) as OutboxEntry[]
    for (const entry of all) {
      if (!keepActorId || entry.actorId !== keepActorId) store.delete(entry.id)
    }
    await txDone(tx)
  } catch {
    /* ignore storage cleanup errors */
  }
}

export function setOfflineActor(actorId: string | null): void {
  const next = actorId && actorId.trim() ? actorId.trim() : null
  if (next === activeActorId) return
  activeActorId = next
  void clearOutboxExcept(next)
}

export async function clearOfflineSession(): Promise<void> {
  activeActorId = null
  memOutbox.clear()
  const db = await openDb()
  if (!db) return
  try {
    const tx = db.transaction(OUTBOX_STORE, 'readwrite')
    tx.objectStore(OUTBOX_STORE).clear()
    await txDone(tx)
  } catch {
    /* ignore storage cleanup errors */
  }
}

export async function readPublicCache<T>(path: string, now = Date.now()): Promise<T | null> {
  if (!isPublicCacheablePath(path)) return null
  const db = await openDb()
  if (!db) {
    const hit = memCache.get(path)
    if (!hit) return null
    if (now - hit.savedAt > CACHE_TTL_MS) {
      memCache.delete(path)
      return null
    }
    hit.lastUsedAt = now
    return hit.data as T
  }
  try {
    const tx = db.transaction(CACHE_STORE, 'readwrite')
    const store = tx.objectStore(CACHE_STORE)
    const hit = (await reqDone(store.get(path))) as CacheEntry | undefined
    if (!hit) return null
    if (now - hit.savedAt > CACHE_TTL_MS) {
      store.delete(path)
      await txDone(tx)
      return null
    }
    hit.lastUsedAt = now
    store.put(hit)
    await txDone(tx)
    return hit.data as T
  } catch {
    return null
  }
}

export async function writePublicCache(path: string, data: unknown, now = Date.now()): Promise<void> {
  if (!isPublicCacheablePath(path)) return
  const entry: CacheEntry = { path, data, savedAt: now, lastUsedAt: now }
  const db = await openDb()
  if (!db) {
    memCache.set(path, entry)
    if (memCache.size > CACHE_MAX_ENTRIES) {
      const oldest = [...memCache.values()].sort((a, b) => a.lastUsedAt - b.lastUsedAt)
      while (memCache.size > CACHE_MAX_ENTRIES && oldest.length) {
        const drop = oldest.shift()!
        memCache.delete(drop.path)
      }
    }
    return
  }
  try {
    const tx = db.transaction(CACHE_STORE, 'readwrite')
    const store = tx.objectStore(CACHE_STORE)
    store.put(entry)
    const all = (await reqDone(store.getAll())) as CacheEntry[]
    if (all.length > CACHE_MAX_ENTRIES) {
      all.sort((a, b) => a.lastUsedAt - b.lastUsedAt)
      const excess = all.length - CACHE_MAX_ENTRIES
      for (let i = 0; i < excess; i++) {
        store.delete(all[i]!.path)
      }
    }
    await txDone(tx)
  } catch {
    /* quota or private-mode error; skip cache write */
  }
}

export async function enqueueMutation(
  actorId: string | null,
  path: string,
  body: unknown,
  now = Date.now(),
): Promise<boolean> {
  if (!actorId || actorId !== activeActorId || !isQueueableMutationPath(path)) return false
  const id = outboxKey(actorId, path)
  const entry: OutboxEntry = { id, actorId, path, body, createdAt: now }
  const db = await openDb()
  if (!db) {
    memOutbox.set(id, entry)
    return true
  }
  try {
    const tx = db.transaction(OUTBOX_STORE, 'readwrite')
    tx.objectStore(OUTBOX_STORE).put(entry)
    await txDone(tx)
    return true
  } catch {
    return false
  }
}

export async function pendingOutboxCount(actorId: string | null = activeActorId): Promise<number> {
  if (!actorId) return 0
  const db = await openDb()
  if (!db) {
    let n = 0
    for (const entry of memOutbox.values()) if (entry.actorId === actorId) n++
    return n
  }
  try {
    const tx = db.transaction(OUTBOX_STORE, 'readonly')
    const all = (await reqDone(tx.objectStore(OUTBOX_STORE).getAll())) as OutboxEntry[]
    return all.filter((e) => e.actorId === actorId).length
  } catch {
    return 0
  }
}

export async function flushOutbox(
  actorId: string | null,
  sender: (path: string, body: unknown) => Promise<unknown>,
): Promise<{ flushed: number; failed: number }> {
  if (!actorId || actorId !== activeActorId) return { flushed: 0, failed: 0 }
  const db = await openDb()
  let items: OutboxEntry[] = []
  if (!db) {
    items = [...memOutbox.values()].filter((e) => e.actorId === actorId)
  } else {
    try {
      const tx = db.transaction(OUTBOX_STORE, 'readonly')
      const all = (await reqDone(tx.objectStore(OUTBOX_STORE).getAll())) as OutboxEntry[]
      items = all.filter((e) => e.actorId === actorId)
    } catch {
      return { flushed: 0, failed: 0 }
    }
  }
  items.sort((a, b) => a.createdAt - b.createdAt)

  let flushed = 0
  let failed = 0
  for (const item of items) {
    if (activeActorId !== actorId) break
    try {
      await sender(item.path, item.body)
      flushed++
      if (!db) {
        if (memOutbox.get(item.id)?.createdAt === item.createdAt) memOutbox.delete(item.id)
      } else {
        const tx = db.transaction(OUTBOX_STORE, 'readwrite')
        const store = tx.objectStore(OUTBOX_STORE)
        const latest = (await reqDone(store.get(item.id))) as OutboxEntry | undefined
        if (latest && latest.createdAt === item.createdAt) store.delete(item.id)
        await txDone(tx)
      }
    } catch (err) {
      const status = typeof (err as { status?: unknown })?.status === 'number' ? (err as { status: number }).status : 0
      if (status >= 400 && status < 500 && status !== 429) {
        // Drop permanent client rejections (401/403/404/409/422) so they never retry forever.
        if (!db) memOutbox.delete(item.id)
        else {
          try {
            const tx = db.transaction(OUTBOX_STORE, 'readwrite')
            tx.objectStore(OUTBOX_STORE).delete(item.id)
            await txDone(tx)
          } catch {
            /* ignore */
          }
        }
      }
      failed++
    }
  }
  return { flushed, failed }
}
