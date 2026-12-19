import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Etnos } from '../src/core/store.ts'
import { Social } from '../src/accounts/social.ts'
import { ModelBudget, estimateMicroUsd } from '../src/aksara/budget.ts'
import { Meter } from '../src/ops/usage.ts'
import { PostTranslations } from '../src/posts/post-translation.ts'
import { Saluran } from '../src/knowledge/saluran.ts'
import { image } from './media-fixture.ts'

test('ModelBudget enforces node token, per-actor token, and keyed USD circuit breakers', () => {
  const store = new Map<string, unknown>()
  const logs: string[] = []
  const kv = {
    get: <T>(k: string) => store.get(k) as T | undefined,
    put: <T>(k: string, v: T) => {
      store.set(k, structuredClone(v))
    },
  }
  let now = Date.UTC(2026, 11, 19, 10, 0)
  const budget = new ModelBudget(kv, () => now, { nodeDailyTokens: 1000, actorDailyTokens: 400, keyedDailyMicroUsd: 500 }, (l) => logs.push(l))

  assert.equal(estimateMicroUsd('keyless', 1000, 1000), 0)
  assert.ok(estimateMicroUsd('key', 100, 100) > 0)

  budget.record({ actorId: 'u1', route: 'keyless', model: 'gemma-4', inputTokens: 200, outputTokens: 200, ms: 42, traceId: 'abc123456789' })
  assert.throws(() => budget.check('u1'), /Batas pemakaian model AI harian/)
  budget.check('u2')
  assert.equal(JSON.parse(logs[0]).traceId, 'abc123456789')
  assert.equal(JSON.parse(logs[0]).event, 'etnos.llm')

  budget.record({ actorId: 'u2', route: 'key', model: 'gemini', inputTokens: 100, outputTokens: 100, ms: 55 })
  assert.equal(budget.report().nodeTokens, 600)
  budget.record({ actorId: 'u3', route: 'key', model: 'gemini', inputTokens: 300, outputTokens: 200, ms: 60 })
  assert.throws(() => budget.check('u4'), /Batas pemakaian model AI harian/)

  // Next UTC day resets budget cleanly.
  now += 86_400_000
  budget.check('u1')
  assert.equal(budget.report().nodeTokens, 0)
})

test('Meter records optional traceId and bounded RUM histograms', () => {
  const usage = { statements: 0, rowsRead: 0, rowsWritten: 0 }
  const kvStore = new Map<string, unknown>()
  const lines: string[] = []
  const kv = {
    get: <T>(k: string) => kvStore.get(k) as T | undefined,
    put: <T>(k: string, v: T) => {
      kvStore.set(k, structuredClone(v))
    },
    list: <T>({ prefix = '' } = {}) => [...kvStore].filter(([k]) => k.startsWith(prefix)) as [string, T][],
  }
  const meter = new Meter(usage, kv, () => Date.UTC(2026, 11, 19, 10, 0), (l) => lines.push(l))
  const m = meter.start()
  meter.finish(m, 'GET', '/v1/feed', 200, 'trace1234567')
  assert.equal(JSON.parse(lines[0]).traceId, 'trace1234567')

  meter.recordRum({ route: '/communities/c_12345', lcpMs: 1200, inpMs: 80, bootMs: 420 })
  meter.recordRum({ route: '/communities/c_99999', lcpMs: 90000, inpMs: -5, bootMs: 600 })
  const report = meter.report().rum
  assert.equal(report.routes.length, 1)
  assert.equal(report.routes[0].route, '/communities/:id')
  assert.equal(report.routes[0].lcp?.max, 60000)
  assert.equal(report.routes[0].inp?.count, 1)
  assert.equal(report.routes[0].boot?.p50, 600)
})

test('PostTranslations prepare/commit and Saluran preparePlantId/commitPlantId preserve privacy and hash guards', () => {
  const s = new Etnos(':memory:', 'https://offload.example.org')
  try {
    const owner = s.provision('did:web:off-owner.example', 'Owner')
    const pub = s.createCommunity(owner.actor.id, 'Public', 'Public', 'public', false, 'open')
    const priv = s.createCommunity(owner.actor.id, 'Private', 'Private', 'hidden-private', false, 'invite')
    const post = s.createPost(owner.actor.id, pub.id, 'Selamat pagi teman-teman, kami sedang mencatat cerita kampung dari pinggir danau.')

    const tr = new PostTranslations(s)
    const p1 = tr.prepare(owner.actor.id, post.id, 'en')
    assert.ok('pending' in p1)
    const c1 = tr.commit(owner.actor.id, p1.pending, {
      text: '<text>Good morning friends, we are recording village stories from the lakeside.</text>',
      model: 'test-model',
      inputTokens: 40,
      outputTokens: 20,
    })
    assert.equal(c1.fresh, true)

    // Repeat returns cache hit without another model call.
    const hit = tr.prepare(owner.actor.id, post.id, 'en')
    assert.ok('hit' in hit)

    // Edit post after prepare -> commit refuses stale hash (409).
    const post2 = s.createPost(owner.actor.id, pub.id, 'Ini adalah cerita kedua tentang kebun dan hujan yang turun di pegunungan.')
    const p2 = tr.prepare(owner.actor.id, post2.id, 'en')
    assert.ok('pending' in p2)
    s.run('UPDATE posts SET text=? WHERE id=?', 'Ini cerita yang sudah berubah sama sekali sebelum model selesai.', post2.id)
    assert.throws(
      () => tr.commit(owner.actor.id, p2.pending, { text: '<text>Changed story</text>', model: 'test', inputTokens: 1, outputTokens: 1 }),
      /Post changed/,
    )

    // Flipping community to private after prepare -> commit refuses (404).
    const post3 = s.createPost(owner.actor.id, pub.id, 'Ini catatan ketiga yang ditulis untuk publik sebelum ruang menjadi privat.')
    const p3 = tr.prepare(owner.actor.id, post3.id, 'en')
    assert.ok('pending' in p3)
    s.run("UPDATE communities SET visibility='hidden-private' WHERE id=?", pub.id)
    assert.throws(
      () => tr.commit(owner.actor.id, p3.pending, { text: '<text>Private leak</text>', model: 'test', inputTokens: 1, outputTokens: 1 }),
      /Not found/,
    )

    // Saluran preparePlantId allows enabled public room and strictly blocks private room.
    const pub2 = s.createCommunity(owner.actor.id, 'Flora Publik', 'Public', 'public', false, 'open')
    const saluran = new Saluran(s, { origin: s.base })
    saluran.setSettings(owner.actor.id, pub2.id, { plantId: true })
    const b64 = image
    s.run('INSERT INTO media(id,owner_id,community_id,bytes,size,width,height,alt,created) VALUES(?,?,?,?,?,?,?,?,?)', 'm-pub', owner.actor.id, pub2.id, Buffer.from(b64, 'base64'), 100, 10, 10, 'Daun', s.clock())
    s.run('INSERT INTO media(id,owner_id,community_id,bytes,size,width,height,alt,created) VALUES(?,?,?,?,?,?,?,?,?)', 'm-priv', owner.actor.id, priv.id, Buffer.from(b64, 'base64'), 100, 10, 10, 'Rahasia', s.clock())

    const pp = saluran.preparePlantId(owner.actor.id, pub2.id, { mediaId: 'm-pub', organ: 'leaf' })
    const committed = saluran.commitPlantId(owner.actor.id, pub2.id, pp, [{ scientificName: 'Metroxylon sagu', commonNames: ['Sagu'], score: 0.92 }])
    assert.equal(committed.species[0].scientificName, 'Metroxylon sagu')
    assert.ok(committed.claim?.id)

    assert.throws(() => saluran.preparePlantId(owner.actor.id, priv.id, { mediaId: 'm-priv' }), /privat/)
  } finally {
    s.close()
  }
})

test('Social block, mute, and 1-click steward quarantine filter feeds and stop posting', () => {
  const s = new Etnos(':memory:', 'https://safety.example.org')
  try {
    const steward = s.provision('did:web:safe-steward.example', 'Steward')
    const alice = s.provision('did:web:safe-alice.example', 'Alice')
    const bob = s.provision('did:web:safe-bob.example', 'Bob')
    const comm = s.createCommunity(steward.actor.id, 'Alun-Alun', 'Public', 'public', false, 'open')
    s.setMember(steward.actor.id, comm.id, alice.actor.id, true)
    s.setMember(steward.actor.id, comm.id, bob.actor.id, true)

    const pSteward = s.createPost(steward.actor.id, comm.id, 'Steward note')
    const pAlice = s.createPost(alice.actor.id, comm.id, 'Alice note')
    const pBob = s.createPost(bob.actor.id, comm.id, 'Bob note')

    const social = new Social(s)
    // Alice blocks Bob -> Bob disappears for Alice, Alice disappears for Bob, still visible to visitors.
    social.setBlock(alice.actor.id, bob.actor.id, true)
    assert.equal(s.feedPage(alice.actor.id, { rootsOnly: true }).items.some((p) => p.id === pBob.id), false)
    assert.equal(s.feedPage(bob.actor.id, { rootsOnly: true }).items.some((p) => p.id === pAlice.id), false)
    assert.equal(s.feedPage(undefined, { rootsOnly: true }).items.some((p) => p.id === pBob.id), true)

    // Steward mutes Alice -> Alice disappears for Steward only.
    social.setMute(steward.actor.id, alice.actor.id, true)
    assert.equal(s.feedPage(steward.actor.id, { rootsOnly: true }).items.some((p) => p.id === pAlice.id), false)
    assert.equal(s.feedPage(undefined, { rootsOnly: true }).items.some((p) => p.id === pAlice.id), true)
    assert.equal(social.blocksAndMutes(alice.actor.id).blocked.length, 1)
    assert.equal(social.blocksAndMutes(steward.actor.id).muted.length, 1)

    // Steward quarantines Bob -> hidden from EVERYONE and Bob cannot post.
    social.setQuarantine(steward.actor.id, comm.id, bob.actor.id, true, 'Spam berulang')
    assert.equal(s.feedPage(undefined, { rootsOnly: true }).items.some((p) => p.id === pBob.id), false)
    assert.equal(s.feedPage(steward.actor.id, { rootsOnly: true }).items.some((p) => p.id === pSteward.id), true)
    assert.throws(() => s.createPost(bob.actor.id, comm.id, 'Trying to post'), /dibatasi/)
    assert.equal(social.listQuarantined(steward.actor.id, comm.id).length, 1)

    // Un-quarantine restores Bob's post and posting ability.
    social.setQuarantine(steward.actor.id, comm.id, bob.actor.id, false)
    assert.equal(s.feedPage(undefined, { rootsOnly: true }).items.some((p) => p.id === pBob.id), true)
    assert.ok(s.createPost(bob.actor.id, comm.id, 'Back again'))
  } finally {
    s.close()
  }
})
