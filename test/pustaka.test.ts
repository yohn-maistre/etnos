import test from 'node:test'
import assert from 'node:assert/strict'
import { Etnos } from '../src/core/store.ts'
import { api } from '../src/core/api.ts'
import { DERIVATIVE_NSID, sanitizePublicCitations } from '../src/knowledge/pustaka.ts'

const BASE = 'https://etnos.space'

function call(
  handler: (r: Request) => Promise<Response>,
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {}
  if (opts.token) headers.authorization = `Bearer ${opts.token}`
  if (opts.body !== undefined) headers['content-type'] = 'application/json'
  return handler(
    new Request(`${BASE}${path}`, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }),
  )
}

test('sanitizePublicCitations keeps verified HTTPS links and strips internal, loopback, and AT Space URIs', () => {
  const res = sanitizePublicCitations(
    [
      'https://id.wikipedia.org/wiki/Danau_Tigi',
      'at:space/did:web:lembaga.etnos.space/managedspace/abc',
      'http://127.0.0.1:7342/v1/posts/123',
      '/square/private-post-99',
      'https://example.org/rooms/secret-room-id',
      'https://id.wikipedia.org/wiki/Danau_Tigi',
    ],
    ['secret-room-id'],
  )
  assert.deepEqual(res.kept, ['https://id.wikipedia.org/wiki/Danau_Tigi'])
  assert.equal(res.strippedCount, 4)
  assert.ok(res.strippedReasons.includes('private_space_uri'))
  assert.ok(res.strippedReasons.includes('internal_path_citation'))
  assert.ok(res.strippedReasons.includes('private_room_reference'))
})

test('Scoped Pustaka isolates private rooms from visitors and Lembaga public Pustaka, and Publish Derivative Gate enforces distinct IDs & citation stripping', async () => {
  const store = new Etnos(':memory:', BASE)
  try {
    const handler = api(store, { nodeMode: 'home' })
    const steward = store.provision('did:web:steward.example', 'Pengurus')
    const member = store.provision('did:web:member.example', 'Anggota')
    const outsider = store.provision('did:web:outsider.example', 'Tamu')

    // Create public Lembaga with 1 public room and 1 hidden-private room.
    const grp = (await (
      await call(handler, '/v1/groups', {
        token: steward.token,
        body: { title: 'Lembaga Riset Danau', description: 'Lembaga riset', kind: 'institution', visibility: 'public' },
      })
    ).json()) as { id: string }

    const pubRoom = (await (
      await call(handler, `/v1/groups/${grp.id}/spaces`, {
        token: steward.token,
        body: { title: 'Ruang Publik', description: 'Terbuka', visibility: 'public' },
      })
    ).json()) as { id: string }

    const privRoom = (await (
      await call(handler, `/v1/groups/${grp.id}/spaces`, {
        token: steward.token,
        body: { title: 'Ruang Riset Privat', description: 'Rahasia anggota', visibility: 'hidden-private' },
      })
    ).json()) as { id: string }
    store.setMember(steward.actor.id, privRoom.id, member.actor.id, true, 'member')

    // Add a working knowledge note inside the PRIVATE room with PII and private room ID.
    const noteRes = await call(handler, '/v1/knowledge', {
      token: steward.token,
      body: {
        requestKey: 'req-note-1',
        communityId: privRoom.id,
        title: 'Catatan Lapangan Danau Tigi',
        text: `Hasil wawancara di Danau Tigi (kontak internal: rahasia@example.org, ruang ${privRoom.id}). Air danau jernih di musim kemarau.`,
        kind: 'note',
        citations: ['https://id.wikipedia.org/wiki/Danau_Tigi'],
        language: 'id',
      },
    })
    assert.equal(noteRes.status, 200, await noteRes.clone().text())
    const privNote = (await noteRes.json()) as { id: string }

    // Add a public wiki page inside the PUBLIC room.
    const pubWikiRes = await call(handler, `/v1/communities/${pubRoom.id}/wiki`, {
      token: steward.token,
      body: { title: 'Profil Umum Lembaga' },
    })
    assert.equal(pubWikiRes.status, 200)

    // 1. Outsider/anonymous gets 404 on private community Pustaka.
    assert.equal((await call(handler, `/v1/communities/${privRoom.id}/pustaka`)).status, 404)
    assert.equal((await call(handler, `/v1/communities/${privRoom.id}/pustaka`, { token: outsider.token })).status, 404)

    // 2. Public Lembaga Pustaka read by anonymous or outsider NEVER leaks private room items or counts.
    const visitorGroupPustaka = (await (
      await call(handler, `/v1/groups/${grp.id}/pustaka`)
    ).json()) as { counts: { wiki: number }; wiki: Array<{ id: string; title: string; communityId: string }> }
    assert.equal(visitorGroupPustaka.counts.wiki, 1)
    assert.equal(visitorGroupPustaka.wiki[0].title, 'Profil Umum Lembaga')
    assert.ok(!visitorGroupPustaka.wiki.some((w) => w.id === privNote.id))
    assert.ok(!visitorGroupPustaka.wiki.some((w) => w.communityId === privRoom.id))

    // 3. Active member sees private room Pustaka with Ring 1A custody tag and cannot publish derivatives (steward only).
    const memberPrivPustaka = (await (
      await call(handler, `/v1/communities/${privRoom.id}/pustaka`, { token: member.token })
    ).json()) as { custodyRing: string; canPublishDerivative: boolean; wiki: Array<{ id: string }> }
    assert.equal(memberPrivPustaka.custodyRing, '1A')
    assert.equal(memberPrivPustaka.canPublishDerivative, false)
    assert.equal(memberPrivPustaka.wiki.length, 1)

    const memberPublishFail = await call(handler, '/v1/federation/publish-derivative', {
      token: member.token,
      body: {
        sourceKind: 'note',
        sourceId: privNote.id,
        sourceCommunityId: privRoom.id,
        targetCommunityId: pubRoom.id,
      },
    })
    assert.equal(memberPublishFail.status, 403)

    // 4. Cannot publish derivative into a private target community.
    const privateTargetFail = await call(handler, '/v1/federation/publish-derivative', {
      token: steward.token,
      body: {
        sourceKind: 'note',
        sourceId: privNote.id,
        sourceCommunityId: privRoom.id,
        targetCommunityId: privRoom.id,
      },
    })
    assert.equal(privateTargetFail.status, 409)

    // 5. Steward publishes approved public derivative from private note -> public Ensiklopedia page.
    const pubDerivRes = await call(handler, '/v1/federation/publish-derivative', {
      token: steward.token,
      body: {
        sourceKind: 'note',
        sourceId: privNote.id,
        sourceCommunityId: privRoom.id,
        targetCommunityId: pubRoom.id,
        title: 'Ringkasan Publik Danau Tigi',
        citations: [
          'https://id.wikipedia.org/wiki/Danau_Tigi',
          'at:space/did:web:lembaga.etnos.space/managedspace/internal-1',
          '/square/private-thread-1',
        ],
      },
    })
    assert.equal(pubDerivRes.status, 200)
    const deriv = (await pubDerivRes.json()) as {
      derivativeId: string
      nsid: string
      sourceId: string
      targetWikiPageId: string
      outboxState: string
      citations: string[]
      strippedCitationsCount: number
      strippedMetadata: string[]
      body: string
      contract: { $type: string; derivativeId: string }
    }

    // Distinct IDs invariant!
    assert.notEqual(deriv.derivativeId, privNote.id)
    assert.notEqual(deriv.targetWikiPageId, privNote.id)
    assert.equal(deriv.nsid, DERIVATIVE_NSID)
    assert.equal(deriv.contract.$type, DERIVATIVE_NSID)
    assert.equal(deriv.outboxState, 'local-committed')

    // Private citations, email PII, and private room ID stripped!
    assert.deepEqual(deriv.citations, ['https://id.wikipedia.org/wiki/Danau_Tigi'])
    assert.equal(deriv.strippedCitationsCount, 2)
    assert.ok(deriv.strippedMetadata.includes('private_room_id'))
    assert.ok(!deriv.body.includes('rahasia@example.org'))
    assert.ok(!deriv.body.includes(privRoom.id))

    // Public visitor can now read the new public derivative wiki page in Ensiklopedia,
    // while the custodial private original stays 404 and private source IDs are redacted!
    const publicWiki = await call(handler, `/v1/wiki/${deriv.targetWikiPageId}`)
    assert.equal(publicWiki.status, 200)
    const publicWikiBody = (await publicWiki.json()) as { title: string; current?: { text: string } }
    assert.equal(publicWikiBody.title, 'Ringkasan Publik Danau Tigi')
    assert.ok(!publicWikiBody.current?.text.includes(privRoom.id))

    assert.equal((await call(handler, `/v1/knowledge/${privNote.id}`, { token: outsider.token })).status, 404)

    const visitorAfter = (await (
      await call(handler, `/v1/groups/${grp.id}/pustaka`)
    ).json()) as { derivatives: Array<{ sourceId: string; sourceCommunityId: string; derivativeId: string }> }
    assert.equal(visitorAfter.derivatives.length, 1)
    assert.equal(visitorAfter.derivatives[0].derivativeId, deriv.derivativeId)
    assert.equal(visitorAfter.derivatives[0].sourceId, 'redacted')
    assert.equal(visitorAfter.derivatives[0].sourceCommunityId, 'redacted')
  } finally {
    store.close()
  }
})
