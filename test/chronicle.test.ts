import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Etnos } from '../src/core/store.ts'
import { api } from '../src/core/api.ts'
import { Groups } from '../src/community/groups.ts'
import { stageAndSwapChronicle } from '../src/aksara/sleep-consolidation.ts'
import { SqliteMemoryPort } from '../src/aksara/memory-store.ts'
import { Periksa } from '../src/knowledge/periksa.ts'

function makeSessionApi(s: Etnos, stewardDid?: string) {
  let current: { actorId: string } | undefined
  const handler = api(s, {
    stewardDid,
    principal: () => (current ? s.actor(current.actorId) : undefined),
    writeGuard: () => {},
  })
  return {
    handler,
    as(actorId?: string) {
      current = actorId ? { actorId } : undefined
    },
  }
}

test('stageAndSwapChronicle stages, rejects bad Sentinel drafts without overwriting live, and swaps valid/fallback drafts atomically', () => {
  const s = new Etnos(':memory:', 'https://chronicle.example.org')
  try {
    const owner = s.provision('did:web:ch-owner.example', 'Owner')
    const pub = s.createCommunity(owner.actor.id, 'Kampung Danau', 'Public', 'public', true, 'open')
    const priv = s.createCommunity(owner.actor.id, 'Ruang Internal', 'Private', 'hidden-private', false, 'invite')

    // Initial valid swap.
    const first = stageAndSwapChronicle(s, {
      scopeKind: 'community',
      scopeId: pub.id,
      day: '2026-12-24',
      windowFromSeq: 0,
      windowToSeq: 5,
      postCount: 2,
      wikiCount: 1,
      kamusCount: 0,
      periksaCount: 1,
      summary: 'Catatan awal yang bersih tentang kegiatan kampung hari ini.',
      contested: [],
      citations: ['/square/p1'],
      model: 'mock-model',
      forbiddenCommunityIds: [priv.id],
    })
    assert.equal(first.swapped, true)
    assert.equal(first.sentinelPassed, true)
    assert.equal(first.usedFallback, false)
    assert.equal(s.get<{ n: number }>('SELECT COUNT(*) n FROM community_chronicles_staging')!.n, 0)
    assert.equal(s.get<{ n: number }>('SELECT COUNT(*) n FROM aksara_memory WHERE community_id=?', pub.id)!.n, 1)

    // Rejected draft with long dash and no fallback leaves live summary untouched and keeps staging row.
    const badDash = stageAndSwapChronicle(s, {
      scopeKind: 'community',
      scopeId: pub.id,
      day: '2026-12-24',
      windowFromSeq: 5,
      windowToSeq: 7,
      postCount: 3,
      wikiCount: 1,
      kamusCount: 0,
      periksaCount: 1,
      summary: 'Teks ditolak \u2014 berisi tanda pisah panjang.',
      contested: [],
      citations: [],
      model: 'bad-model',
      forbiddenCommunityIds: [priv.id],
    })
    assert.equal(badDash.swapped, false)
    assert.equal(badDash.sentinelPassed, false)
    assert.ok(badDash.sentinelReasons.includes('contains-long-dash'))
    const liveAfterDash = s.get<{ summary: string }>(
      "SELECT summary FROM community_chronicles WHERE scope_kind='community' AND scope_id=? AND day='2026-12-24'",
      pub.id,
    )!
    assert.equal(liveAfterDash.summary, 'Catatan awal yang bersih tentang kegiatan kampung hari ini.')
    assert.equal(s.get<{ n: number }>('SELECT COUNT(*) n FROM community_chronicles_staging WHERE sentinel_passed=0')!.n, 1)

    // Forbidden private community ref with safe fallback triggers atomic fallback swap.
    const withFallback = stageAndSwapChronicle(s, {
      scopeKind: 'community',
      scopeId: pub.id,
      day: '2026-12-24',
      windowFromSeq: 7,
      windowToSeq: 9,
      postCount: 4,
      wikiCount: 1,
      kamusCount: 0,
      periksaCount: 1,
      summary: `Bocoran dari ${priv.id} tidak boleh terbit.`,
      fallbackSummary: 'Catatan deterministik publik tanpa rujukan privat.',
      contested: [],
      citations: [],
      model: 'bad-model',
      forbiddenCommunityIds: [priv.id],
    })
    assert.equal(withFallback.swapped, true)
    assert.equal(withFallback.usedFallback, true)
    const liveAfterFallback = s.get<{ summary: string; model: string }>(
      "SELECT summary,model FROM community_chronicles WHERE scope_kind='community' AND scope_id=? AND day='2026-12-24'",
      pub.id,
    )!
    assert.equal(liveAfterFallback.summary, 'Catatan deterministik publik tanpa rujukan privat.')
    assert.equal(liveAfterFallback.model, 'model-free:konsolidasi-malam')
    const memAfterFallback = s.get<{ digest: string }>(
      "SELECT digest FROM aksara_memory WHERE community_id=? AND day='2026-12-24'",
      pub.id,
    )!
    assert.equal(memAfterFallback.digest, 'Catatan deterministik publik tanpa rujukan privat.')
    assert.equal(s.get<{ n: number }>('SELECT COUNT(*) n FROM community_chronicles_staging WHERE id=?', withFallback.stagedId)!.n, 0)
  } finally {
    s.close()
  }
})

test('GET /v1/chronicles/tiles, /day/:day, and /catatan enforce 84-day WIT grid, AI-off fallback, and zero private timing leak', async () => {
  const s = new Etnos(':memory:', 'https://chronicle.example.org')
  try {
    const owner = s.provision('did:web:tiles-owner.example', 'Owner')
    const outsider = s.provision('did:web:tiles-out.example', 'Outsider')
    const groups = new Groups(s)
    const org = groups.create(owner.actor.id, 'Lembaga Publik', 'Deskripsi', 'institution', 'public')
    const pub = s.createCommunity(owner.actor.id, 'Ruang Publik', 'Public', 'public', true, 'open')
    const priv = s.createCommunity(owner.actor.id, 'Ruang Privat', 'Private', 'hidden-private', false, 'invite')
    groups.bind(owner.actor.id, org.id, pub.id)
    groups.bind(owner.actor.id, org.id, priv.id)

    s.createPost(owner.actor.id, pub.id, 'Kiriman publik untuk Jejak Hari.')
    s.createPost(owner.actor.id, priv.id, 'Rahasia satu.')
    s.createPost(owner.actor.id, priv.id, 'Rahasia dua.')
    s.createPost(owner.actor.id, priv.id, 'Rahasia tiga.')

    const client = makeSessionApi(s)
    client.as(undefined)

    const nodeTilesRes = await client.handler(new Request('https://chronicle.example.org/v1/chronicles/tiles?scope=node&days=84'))
    assert.equal(nodeTilesRes.status, 200)
    const nodeTiles = (await nodeTilesRes.json()) as {
      timezone: string
      days: number
      tiles: Array<{ day: string; count: number; level: number; hasSummary: boolean }>
    }
    assert.equal(nodeTiles.timezone, 'Asia/Jayapura')
    assert.equal(nodeTiles.days, 84)
    assert.equal(nodeTiles.tiles.length, 84)
    const nodeTotal = nodeTiles.tiles.reduce((acc, t) => acc + t.count, 0)
    // Only the 1 public post may appear; 3 private posts MUST NOT leak into counts or timing.
    assert.equal(nodeTotal, 1)

    const groupTilesRes = await client.handler(new Request(`https://chronicle.example.org/v1/chronicles/tiles?scope=group&id=${org.id}`))
    assert.equal(groupTilesRes.status, 200)
    const groupTiles = (await groupTilesRes.json()) as { tiles: Array<{ day: string; count: number }> }
    assert.equal(groupTiles.tiles.reduce((acc, t) => acc + t.count, 0), 1)

    const today = nodeTiles.tiles.at(-1)!.day
    const pubDayRes = await client.handler(new Request(`https://chronicle.example.org/v1/chronicles/day/${today}?scope=community&id=${pub.id}`))
    assert.equal(pubDayRes.status, 200)
    const pubDay = (await pubDayRes.json()) as { aiUsed: boolean; counts: { posts: number }; summary: string }
    assert.equal(pubDay.aiUsed, false)
    assert.equal(pubDay.counts.posts, 1)
    assert.match(pubDay.summary, /1 kiriman/)

    const catatanRes = await client.handler(new Request(`https://chronicle.example.org/v1/communities/${pub.id}/catatan`))
    assert.equal(catatanRes.status, 200)
    const catatan = (await catatanRes.json()) as { aiUsed: boolean; counts: { posts: number } }
    assert.equal(catatan.aiUsed, false)
    assert.equal(catatan.counts.posts, 1)

    // Outsider cannot read private room tiles, day, or catatan.
    client.as(outsider.actor.id)
    assert.equal((await client.handler(new Request(`https://chronicle.example.org/v1/chronicles/tiles?scope=community&id=${priv.id}`))).status, 404)
    assert.equal((await client.handler(new Request(`https://chronicle.example.org/v1/chronicles/day/${today}?scope=community&id=${priv.id}`))).status, 404)
    assert.equal((await client.handler(new Request(`https://chronicle.example.org/v1/communities/${priv.id}/catatan`))).status, 404)

    // Active member of private room gets deterministic zero-AI counts and summary.
    client.as(owner.actor.id)
    const privDayRes = await client.handler(new Request(`https://chronicle.example.org/v1/chronicles/day/${today}?scope=community&id=${priv.id}`))
    assert.equal(privDayRes.status, 200)
    const privDay = (await privDayRes.json()) as { aiUsed: boolean; counts: { posts: number } }
    assert.equal(privDay.aiUsed, false)
    assert.equal(privDay.counts.posts, 3)

    // Stored summary marks aiUsed=true only when model is not model-free.
    stageAndSwapChronicle(s, {
      scopeKind: 'community',
      scopeId: pub.id,
      day: today,
      windowFromSeq: 0,
      windowToSeq: 1,
      postCount: 1,
      wikiCount: 0,
      kamusCount: 0,
      periksaCount: 0,
      summary: 'Ringkasan publik tersimpan dari sesi uji.',
      contested: [],
      citations: [],
      model: 'custom-synthesis',
    })
    const storedDay = (await (await client.handler(new Request(`https://chronicle.example.org/v1/chronicles/day/${today}?scope=community&id=${pub.id}`))).json()) as { aiUsed: boolean; summary: string }
    assert.equal(storedDay.aiUsed, true)
    assert.equal(storedDay.summary, 'Ringkasan publik tersimpan dari sesi uji.')
  } finally {
    s.close()
  }
})

test('peer-card opt-in gating and public-only Lembaga mental model endpoints', async () => {
  const s = new Etnos(':memory:', 'https://peer.example.org')
  try {
    const alice = s.provision('did:web:alice.example', 'Alice')
    const bob = s.provision('did:web:bob.example', 'Bob')
    const groups = new Groups(s)
    const pubOrg = groups.create(alice.actor.id, 'Alumni Uji', 'Public org', 'institution', 'public')
    const privOrg = groups.create(alice.actor.id, 'Dewan Privat', 'Private org', 'institution', 'hidden-private')
    const pubSpace = s.createCommunity(alice.actor.id, 'Forum Alumni', 'Public', 'public', true, 'open')
    const privSpace = s.createCommunity(alice.actor.id, 'Rapat Pengurus', 'Private', 'hidden-private', false, 'invite')
    const privOrgSpace = s.createCommunity(alice.actor.id, 'Ruang Dewan Privat', 'Private', 'hidden-private', false, 'invite')
    groups.bind(alice.actor.id, pubOrg.id, pubSpace.id)
    groups.bind(alice.actor.id, pubOrg.id, privSpace.id)
    groups.bind(alice.actor.id, privOrg.id, privOrgSpace.id)

    s.createPost(alice.actor.id, pubSpace.id, 'Diskusi publik alumni.')
    s.createPost(alice.actor.id, privSpace.id, 'Rapat rahasia tidak boleh masuk model mental.')
    new Periksa(s).propose(alice.actor.id, pubSpace.id, {
      kind: 'place',
      subject: 'Kampung Uji',
      statement: 'Catatan verifikasi publik.',
      evidence: [{ text: 'Arsip', source: 'Buku' }],
    })

    const client = makeSessionApi(s)
    // Default peer card is private/opt-out.
    client.as(alice.actor.id)
    const initial = (await (await client.handler(new Request('https://peer.example.org/v1/me/peer-card'))).json()) as { optIn: boolean }
    assert.equal(initial.optIn, false)

    client.as(bob.actor.id)
    assert.equal((await client.handler(new Request(`https://peer.example.org/v1/actors/${alice.actor.id}/peer-card`))).status, 404)

    // Opt in with topics, languages, places.
    client.as(alice.actor.id)
    const putOn = await client.handler(new Request('https://peer.example.org/v1/me/peer-card', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ optIn: true, topics: ['Ekologi', 'Arsip'], languages: ['Mee'], places: ['Deiyai'], note: 'Terbuka untuk berbagi sumber.' }),
    }))
    assert.equal(putOn.status, 200)

    client.as(bob.actor.id)
    const visible = await client.handler(new Request(`https://peer.example.org/v1/actors/${alice.actor.id}/peer-card`))
    assert.equal(visible.status, 200)
    const card = (await visible.json()) as { optIn: boolean; topics: string[]; languages: string[] }
    assert.equal(card.optIn, true)
    assert.deepEqual(card.topics, ['Ekologi', 'Arsip'])
    assert.deepEqual(card.languages, ['Mee'])

    // Revoke opt-in -> immediately 404 for others.
    client.as(alice.actor.id)
    await client.handler(new Request('https://peer.example.org/v1/me/peer-card', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ optIn: false }),
    }))
    client.as(bob.actor.id)
    assert.equal((await client.handler(new Request(`https://peer.example.org/v1/actors/${alice.actor.id}/peer-card`))).status, 404)

    // Lembaga mental model includes only public child spaces.
    const memory = new SqliteMemoryPort(s)
    const compiled = memory.compileLembagaMentalModel(pubOrg.id)
    assert.ok(compiled)
    assert.match(compiled.summary, /1 ruang publik/)
    assert.doesNotMatch(compiled.summary, /Rapat/)
    assert.equal(memory.compileLembagaMentalModel(privOrg.id), null)

    const mmRes = await client.handler(new Request(`https://peer.example.org/v1/groups/${pubOrg.id}/mental-model`))
    assert.equal(mmRes.status, 200)
    const mm = (await mmRes.json()) as { summary: string; openQuestions: string[] }
    assert.match(mm.summary, /Forum Alumni|1 ruang publik/)
    assert.equal(mm.openQuestions.length, 1)
    assert.equal((await client.handler(new Request(`https://peer.example.org/v1/groups/${privOrg.id}/mental-model`))).status, 404)
  } finally {
    s.close()
  }
})
