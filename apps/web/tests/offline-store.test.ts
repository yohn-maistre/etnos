import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  clearOfflineSession,
  currentOfflineActor,
  enqueueMutation,
  flushOutbox,
  isPublicCacheablePath,
  isQueueableMutationPath,
  pendingOutboxCount,
  readPublicCache,
  setOfflineActor,
  writePublicCache,
} from '../src/lib/offline-store.ts'

test('isPublicCacheablePath allows only anonymous-identical public endpoints and blocks private or viewer-dependent paths', () => {
  for (const ok of [
    '/v1/entri',
    '/v1/entri/danau-tigi',
    '/v1/contexts',
    '/v1/tentang/names',
    '/v1/wiki/timeline',
    '/v1/wiki/discover',
    '/v1/wiki/growing',
    '/v1/wiki/gaps',
    '/v1/topics',
    '/v1/silsilah',
    '/v1/silsilah/nama/tigi',
    '/v1/silsilah/jalur?dari=nawipa&ke=pigai',
    '/v1/silsilah/data/mee',
  ]) {
    assert.equal(isPublicCacheablePath(ok), true, `expected cacheable: ${ok}`)
  }

  for (const denied of [
    '/v1/silsilah/hal/nawipa',
    '/v1/silsilah/data/mee?unduh=csv',
    '/v1/datasets',
    '/v1/entri/mee/percakapan',
    '/v1/entri/mee/polls',
    '/v1/entri?q=rahasia',
    '/v1/feed',
    '/v1/bootstrap',
    '/v1/communities',
    '/v1/communities/abc/posts',
    '/v1/posts/123',
    '/v1/messages',
    '/v1/activity',
    '/v1/situs',
    '/auth/session',
    '/v1/ops/events',
  ]) {
    assert.equal(isPublicCacheablePath(denied), false, `expected denied: ${denied}`)
  }
})

test('public cache respects TTL, LRU max 120 entries, and ignores non-allowlisted paths', async () => {
  const t0 = 1_000_000
  await writePublicCache('/v1/feed', { secret: true }, t0)
  assert.equal(await readPublicCache('/v1/feed', t0), null)

  await writePublicCache('/v1/entri/noken', { title: 'Noken' }, t0)
  assert.deepEqual(await readPublicCache('/v1/entri/noken', t0 + 1000), { title: 'Noken' })
  // Expired after 24h TTL
  assert.equal(await readPublicCache('/v1/entri/noken', t0 + 25 * 60 * 60 * 1000), null)

  // Fill > 120 entries and confirm oldest gets evicted while newest survives.
  for (let i = 0; i < 125; i++) {
    await writePublicCache(`/v1/entri/item-${i}`, { i }, t0 + i * 10)
  }
  assert.equal(await readPublicCache('/v1/entri/item-0', t0 + 2000), null)
  assert.deepEqual(await readPublicCache('/v1/entri/item-124', t0 + 2000), { i: 124 })
})

test('outbox restricts paths, deduplicates rapid toggles, flushes in order, and wipes on logout or actor switch', async () => {
  await clearOfflineSession()
  setOfflineActor('actor-a')
  assert.equal(currentOfflineActor(), 'actor-a')

  assert.equal(isQueueableMutationPath('/v1/posts/abc_123/vote'), true)
  assert.equal(isQueueableMutationPath('/v1/posts/abc_123/bookmark'), true)
  assert.equal(isQueueableMutationPath('/v1/posts/abc_123/delete'), false)
  assert.equal(isQueueableMutationPath('/v1/messages'), false)

  assert.equal(await enqueueMutation('actor-a', '/v1/messages', { text: 'no' }), false)
  assert.equal(await enqueueMutation('actor-b', '/v1/posts/p1/vote', { value: 1 }), false)

  // Rapid vote toggle deduplicates to latest intent.
  assert.equal(await enqueueMutation('actor-a', '/v1/posts/p1/vote', { value: 1 }, 10), true)
  assert.equal(await enqueueMutation('actor-a', '/v1/posts/p1/vote', { value: 0 }, 20), true)
  assert.equal(await enqueueMutation('actor-a', '/v1/posts/p2/bookmark', { save: true }, 30), true)
  assert.equal(await pendingOutboxCount('actor-a'), 2)

  const sent: { path: string; body: unknown }[] = []
  const result = await flushOutbox('actor-a', async (path, body) => {
    sent.push({ path, body })
  })
  assert.deepEqual(result, { flushed: 2, failed: 0 })
  assert.deepEqual(sent, [
    { path: '/v1/posts/p1/vote', body: { value: 0 } },
    { path: '/v1/posts/p2/bookmark', body: { save: true } },
  ])
  assert.equal(await pendingOutboxCount('actor-a'), 0)

  // Actor switch and logout wipe queued intents.
  await enqueueMutation('actor-a', '/v1/posts/p3/vote', { value: 1 }, 40)
  assert.equal(await pendingOutboxCount('actor-a'), 1)
  setOfflineActor('actor-b')
  assert.equal(await pendingOutboxCount('actor-a'), 0)
  await enqueueMutation('actor-b', '/v1/posts/p4/bookmark', { save: true }, 50)
  await clearOfflineSession()
  assert.equal(currentOfflineActor(), null)
  assert.equal(await pendingOutboxCount('actor-b'), 0)
})
