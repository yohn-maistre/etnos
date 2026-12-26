import { test } from 'node:test'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { Etnos } from '../src/core/store.ts'
import { api, json } from '../src/core/api.ts'
import { bootstrap, BOOTSTRAP_PATH } from '../src/core/bootstrap.ts'
import { Groups } from '../src/community/groups.ts'
import { Lembaga } from '../src/community/lembaga.ts'
import { Kios } from '../src/community/kios.ts'
import { Situs } from '../src/situs/situs.ts'
import { Wiki } from '../src/knowledge/wiki.ts'
import { seedB5Flagships } from '../src/community/starter-pack.ts'

const PRIVATE_POST_MARKER = 'RAHASIA_PENGURUS_PILOT_991'
const PRIVATE_WIKI_MARKER = 'CATATAN_INTERNAL_ANGGARAN_882'

test('B5-4 100-user alpha load and privacy gate isolation across bootstrap, feed, search, pustaka, suggestions, and situs', async () => {
  let now = Date.parse('2026-12-26T00:00:00Z')
  const s = new Etnos(':memory:', 'https://etnos.example', () => (now += 250))
  const steward = s.provision('did:plc:' + 's'.repeat(24), 'Pengelola (data uji)')
  const groups = new Groups(s, { stewardDid: steward.actor.did })
  const lembaga = new Lembaga(s, groups)
  const kios = new Kios(s, groups)
  const situs = new Situs(s, groups, lembaga, kios)
  const wiki = new Wiki(s)
  const apiHandler = api(s, { stewardDid: steward.actor.did })
  const handler = async (req: Request): Promise<Response> => {
    const u = new URL(req.url)
    if (u.pathname === BOOTSTRAP_PATH) return bootstrap(req, handler)
    if (u.pathname === '/auth/me') {
      const auth = req.headers.get('authorization')
      const actor = auth?.startsWith('Bearer ') ? s.authenticate(auth.slice(7)) : null
      return json(200, { actor })
    }
    return apiHandler(req)
  }

  const call = async (token: string | null, path: string, body?: unknown) => {
    const res = await handler(
      new Request(
        s.base + path,
        body === undefined
          ? { headers: token ? { authorization: 'Bearer ' + token } : {} }
          : {
              method: 'POST',
              headers: {
                ...(token ? { authorization: 'Bearer ' + token } : {}),
                'content-type': 'application/json',
              },
              body: JSON.stringify(body),
            },
      ),
    )
    const text = await res.text()
    let json: any = null
    try {
      json = JSON.parse(text)
    } catch {
      /* HTML */
    }
    return { status: res.status, body: json, text }
  }

  try {
    const seeded = seedB5Flagships(s, groups, lembaga, situs, steward.actor.id)
    assert.equal(seeded.rooms.length, 16)
    const alumni = seeded.flagships.find((f) => f.slug === 'alumni-as')!
    assert.ok(alumni)

    const alumniPrivateId = s.get<{ community_id: string }>(
      "SELECT community_id FROM starter_spaces WHERE slug='flagship-alumni-as-internal'",
    )!.community_id
    const alumniPublicId = s.get<{ community_id: string }>(
      "SELECT community_id FROM starter_spaces WHERE slug='flagship-alumni-as-publik'",
    )!.community_id

    // Provision 100 human pilot accounts (10 private Alumni AS members + 90 public outsiders).
    const users = Array.from({ length: 100 }, (_, i) => {
      const idx = String(i + 1).padStart(3, '0')
      return s.provision(`did:web:u${idx}.etnos.example`, `Peserta ${idx} (data uji)`)
    })
    const insiders = users.slice(0, 10)
    const outsiders = users.slice(10)

    // Admit the 10 insiders to the private Alumni AS room and create private posts + private knowledge note.
    for (const u of insiders) {
      s.setMember(steward.actor.id, alumniPrivateId, u.actor.id, true)
    }
    s.createPost(
      insiders[0].actor.id,
      alumniPrivateId,
      `Catatan rapat internal ${PRIVATE_POST_MARKER} hanya untuk anggota ruang privat.`,
    )
    // Public Wiki refuses private communities by design.
    assert.throws(() =>
      wiki.create(steward.actor.id, alumniPrivateId, `Anggaran Internal ${PRIVATE_WIKI_MARKER}`),
    )
    // Private room knowledge note belongs only to scoped Pustaka of authorized members.
    s.run(
      "INSERT INTO knowledge_notes(id,community_id,author_id,title,text,kind,citations,language,state,revision,created,updated) VALUES(?,?,?,?,?,'note','[]','id','working',1,?,?)",
      'priv-note-b5-1',
      alumniPrivateId,
      insiders[0].actor.id,
      `Anggaran Internal ${PRIVATE_WIKI_MARKER}`,
      `Ringkasan ${PRIVATE_WIKI_MARKER} tidak boleh tampil di publik.`,
      s.clock(),
      s.clock(),
    )

    // 100-user activity burst: join public rooms and post across the 16 interest rooms + Alumni AS public room.
    const startedAt = performance.now()
    const publicRoomIds = [...seeded.rooms.map((r) => r.communityId), alumniPublicId]

    for (let i = 0; i < users.length; i++) {
      const u = users[i]
      const roomA = publicRoomIds[i % publicRoomIds.length]
      const roomB = publicRoomIds[(i + 5) % publicRoomIds.length]
      const j1 = await call(u.token, `/v1/communities/${roomA}/join`, {})
      assert.equal(j1.status, 200)
      const j2 = await call(u.token, `/v1/communities/${roomB}/join`, {})
      assert.equal(j2.status, 200)
      if (i % 2 === 0) {
        const postRes = await call(u.token, '/v1/posts', {
          communityId: roomA,
          text: `Kabar peserta ${i + 1} dari uji beban 100 akun (data uji).`,
        })
        assert.equal(postRes.status, 200)
      }
    }

    // Concurrent read wave across visitor + outsiders + insiders on bootstrap, feed, search, pustaka, suggest, situs.
    const checkOutsiderLeak = async (token: string | null) => {
      const [boot, feed, searchRes, pustakaRes, suggestRes, situsRes] = await Promise.all([
        call(token, '/v1/bootstrap?roots=true&limit=30'),
        call(token, '/v1/feed/page?roots=true&limit=30'),
        call(token, '/v1/search?q=' + encodeURIComponent(PRIVATE_POST_MARKER)),
        call(token, `/v1/groups/${alumni.groupId}/pustaka`),
        call(token, '/v1/communities/suggest?contexts='),
        call(token, '/v1/situs/alumni-as/page'),
      ])
      assert.equal(boot.status, 200)
      assert.equal(feed.status, 200)
      assert.equal(searchRes.status, 200)
      assert.equal(pustakaRes.status, 200)
      assert.equal(suggestRes.status, 200)
      assert.equal(situsRes.status, 200)

      assert.equal(searchRes.body.posts.length, 0, 'Private post must never appear in outsider search results')
      assert.equal(searchRes.body.wiki.length, 0, 'Private note must never appear in outsider search results')

      for (const payload of [boot.text, feed.text, pustakaRes.text, suggestRes.text, situsRes.text]) {
        assert.equal(payload.includes(PRIVATE_POST_MARKER), false, 'Private post marker must never leak to outsiders')
        assert.equal(payload.includes(PRIVATE_WIKI_MARKER), false, 'Private note marker must never leak to outsiders')
      }
    }

    // Check anonymous visitor + 20 outsiders in parallel batches.
    await checkOutsiderLeak(null)
    await Promise.all(outsiders.slice(0, 20).map((u) => checkOutsiderLeak(u.token)))

    // Authorized insider CAN see private note & private post inside scoped group pustaka and private room feed.
    const insiderPustaka = await call(insiders[0].token, `/v1/groups/${alumni.groupId}/pustaka`)
    assert.equal(insiderPustaka.status, 200)
    assert.ok(insiderPustaka.text.includes(PRIVATE_WIKI_MARKER), 'Authorized insider should see private note in group Pustaka')

    const insiderRoomFeed = await call(insiders[0].token, `/v1/feed/page?community=${alumniPrivateId}&roots=true&limit=20`)
    assert.equal(insiderRoomFeed.status, 200)
    assert.ok(insiderRoomFeed.text.includes(PRIVATE_POST_MARKER), 'Authorized insider should see private post in private room')

    // Outsider querying private room feed directly must never see private content.
    const outsiderDirect = await call(outsiders[0].token, `/v1/feed/page?community=${alumniPrivateId}&roots=true&limit=20`)
    assert.equal(outsiderDirect.text.includes(PRIVATE_POST_MARKER), false)

    const elapsedMs = performance.now() - startedAt
    assert.ok(elapsedMs < 30_000, `100-user load verification took too long: ${Math.round(elapsedMs)}ms`)
  } finally {
    s.close()
  }
})
