import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Etnos, LocalDatabase } from '../src/core/store.ts'
import { api } from '../src/core/api.ts'
import { migrations, migrate } from '../src/core/schema.ts'

const origin = 'https://changes.example.org'

async function getChanges(
  handler: (req: Request) => Promise<Response>,
  query = '',
  token?: string,
) {
  const headers: Record<string, string> = {}
  if (token) headers.authorization = 'Bearer ' + token
  const res = await handler(new Request(origin + '/v1/changes' + query, { headers }))
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  return (await res.json()) as {
    epoch: string
    cursor: string
    events: Array<{
      seq: number
      entity_kind: string
      entity_id: string
      action: string
      community_id: string | null
      visibility: string
      actor_id: string | null
      payload: Record<string, unknown>
      created: number
    }>
    hasMore: boolean
    reset: boolean
  }
}

test('GET /v1/changes supports incremental deltas, pagination, and self-healing resets', async () => {
  const s = new Etnos(':memory:', origin)
  try {
    const handler = api(s)
    const owner = s.provision('did:web:changes-owner.example', 'Owner')
    const pub = s.createCommunity(owner.actor.id, 'Ruang Publik', 'Deskripsi', 'public', false, 'open')

    // Initial call without since returns reset:true at current visible head (0).
    const init = await getChanges(handler)
    assert.equal(init.reset, true)
    assert.equal(init.hasMore, false)
    assert.deepEqual(init.events, [])
    assert.equal(init.cursor, `${init.epoch}:0`)

    // Valid since at current head returns reset:false and empty events.
    const quiet = await getChanges(handler, `?since=${encodeURIComponent(init.cursor)}`)
    assert.equal(quiet.reset, false)
    assert.equal(quiet.hasMore, false)
    assert.deepEqual(quiet.events, [])
    assert.equal(quiet.cursor, init.cursor)

    // Create 3 public posts and read them with limit=2 pagination.
    const p1 = s.createPost(owner.actor.id, pub.id, 'Post 1')
    const p2 = s.createPost(owner.actor.id, pub.id, 'Post 2')
    const p3 = s.createPost(owner.actor.id, pub.id, 'Post 3')

    const page1 = await getChanges(handler, `?since=${encodeURIComponent(init.cursor)}&limit=2`)
    assert.equal(page1.reset, false)
    assert.equal(page1.hasMore, true)
    assert.deepEqual(
      page1.events.map((e) => e.entity_id),
      [p1.id, p2.id],
    )
    assert.equal(page1.cursor, `${init.epoch}:${page1.events[1].seq}`)

    const page2 = await getChanges(handler, `?since=${encodeURIComponent(page1.cursor)}&limit=2`)
    assert.equal(page2.reset, false)
    assert.equal(page2.hasMore, false)
    assert.deepEqual(
      page2.events.map((e) => e.entity_id),
      [p3.id],
    )

    // Caught up at head again.
    const caughtUp = await getChanges(handler, `?since=${encodeURIComponent(page2.cursor)}`)
    assert.equal(caughtUp.reset, false)
    assert.deepEqual(caughtUp.events, [])
    assert.equal(caughtUp.cursor, page2.cursor)

    // Malformed, wrong-epoch, or ahead-of-head cursors self-heal with reset:true.
    for (const bad of ['?since=bad', '?since=wrong-epoch:0', `?since=${init.epoch}:99999`, `?since=${init.epoch}:-1`]) {
      const r = await getChanges(handler, bad)
      assert.equal(r.reset, true, `expected reset for ${bad}`)
      assert.deepEqual(r.events, [])
      assert.equal(r.hasMore, false)
      assert.equal(r.cursor, page2.cursor)
    }

    // Simulate retention pruning of earliest rows: cursor older than retained window triggers reset:true.
    s.run('DELETE FROM domain_events WHERE seq <= ?', page1.events[1].seq)
    const pruned = await getChanges(handler, `?since=${init.epoch}:0`)
    assert.equal(pruned.reset, true)
    assert.deepEqual(pruned.events, [])
    assert.equal(pruned.cursor, page2.cursor)
  } finally {
    s.close()
  }
})

test('GET /v1/changes enforces strict request-time privacy isolation for anonymous, non-member, active and removed members', async () => {
  const s = new Etnos(':memory:', origin)
  try {
    const handler = api(s)
    const owner = s.provision('did:web:priv-owner.example', 'Owner')
    const outsider = s.provision('did:web:priv-outsider.example', 'Outsider')
    const member = s.provision('did:web:priv-member.example', 'Member')
    const pub = s.createCommunity(owner.actor.id, 'Public', 'Public room', 'public', false, 'open')
    const priv = s.createCommunity(owner.actor.id, 'Secret', 'Private room', 'hidden-private', false, 'invite')

    const pubPost = s.createPost(owner.actor.id, pub.id, 'Public hello')
    const anonStart = await getChanges(handler)
    const epoch = anonStart.epoch

    // Private post + sensitive kamus entry + node-only event + orphaned community event.
    const privPost1 = s.createPost(owner.actor.id, priv.id, 'Secret note 1')
    const privPost2 = s.createPost(owner.actor.id, priv.id, 'Secret note 2')
    s.run(
      "INSERT INTO kamus_entries(id,community_id,lemma,norm,gloss,pos,context,source,licence,state,uses,speakers,examples,created,updated,sensitive) VALUES('k-sens',?,'rahasia','rahasia','rahasia','n','','test','CC0','seed',0,1,'[]',?,?,1)",
      pub.id,
      s.clock(),
      s.clock(),
    )
    s.run(
      "INSERT INTO domain_events(entity_kind,entity_id,action,community_id,visibility,actor_id,payload,created) VALUES('ops','node-1','node.tick',NULL,'node',NULL,'{}',?)",
      s.clock(),
    )
    s.run(
      "INSERT INTO domain_events(entity_kind,entity_id,action,community_id,visibility,actor_id,payload,created) VALUES('post','orphan-1','post.created','missing-community-id','public',NULL,'{}',?)",
      s.clock(),
    )

    // Anonymous caller: visible head cursor did NOT move on private activity (zero timing/count leak).
    const anonAfterPriv = await getChanges(handler, `?since=${encodeURIComponent(anonStart.cursor)}`)
    assert.equal(anonAfterPriv.reset, false)
    assert.deepEqual(anonAfterPriv.events, [])
    assert.equal(anonAfterPriv.cursor, anonStart.cursor)

    // Anonymous full scan from seq 0 sees only the public post.
    const anonFromZero = await getChanges(handler, `?since=${epoch}:0`)
    assert.deepEqual(
      anonFromZero.events.map((e) => e.entity_id),
      [pubPost.id],
    )
    assert.equal(JSON.stringify(anonFromZero).includes(priv.id), false)
    assert.equal(JSON.stringify(anonFromZero).includes(privPost1.id), false)
    assert.equal(JSON.stringify(anonFromZero).includes('k-sens'), false)
    assert.equal(JSON.stringify(anonFromZero).includes('node-1'), false)
    assert.equal(JSON.stringify(anonFromZero).includes('orphan-1'), false)

    // Signed-in non-member also sees ONLY the public post and never private room metadata.
    const outsiderView = await getChanges(handler, `?since=${epoch}:0`, outsider.token)
    assert.deepEqual(
      outsiderView.events.map((e) => e.entity_id),
      [pubPost.id],
    )
    assert.equal(JSON.stringify(outsiderView).includes(priv.id), false)

    // Add member to private room -> member now sees public + private room events.
    s.setMember(owner.actor.id, priv.id, member.actor.id, true)
    const memberActive = await getChanges(handler, `?since=${epoch}:0`, member.token)
    assert.deepEqual(
      memberActive.events.map((e) => e.entity_id),
      [pubPost.id, privPost1.id, privPost2.id],
    )
    // Node-only and orphaned unknown-community events remain hidden even from signed-in members.
    assert.equal(JSON.stringify(memberActive).includes('node-1'), false)
    assert.equal(JSON.stringify(memberActive).includes('orphan-1'), false)

    // Remove member from private room -> private events immediately disappear on next request.
    s.setMember(owner.actor.id, priv.id, member.actor.id, false)
    const memberRemoved = await getChanges(handler, `?since=${epoch}:0`, member.token)
    assert.deepEqual(
      memberRemoved.events.map((e) => e.entity_id),
      [pubPost.id],
    )
    assert.equal(JSON.stringify(memberRemoved).includes(priv.id), false)
    assert.equal(JSON.stringify(memberRemoved).includes(privPost1.id), false)
  } finally {
    s.close()
  }
})

test('S5 non-destructive starter migration scrubs untouched shipped banned copy and preserves steward edits', () => {
  const db = new LocalDatabase(':memory:')
  try {
    // Run every migration before the Bundle B0 S5 migration.
    const b0Index = migrations.findIndex((m) => m.includes('news_snapshot_cache'))
    assert.ok(b0Index > 0, 'Bundle B0 migration exists')
    db.transaction(() => {
      db.exec('CREATE TABLE IF NOT EXISTS strata_migrations (version INTEGER PRIMARY KEY)')
      for (let i = 0; i < b0Index; i++) {
        db.exec(migrations[i])
        db.run('INSERT INTO strata_migrations(version) VALUES(?)', i + 1)
      }
    })

    // Seed two untouched shipped starter rows and one steward-edited row.
    db.run(
      "INSERT INTO communities(id,title,description,visibility,automation,admission,publication,archived) VALUES('c-square','Alun-Alun','Obrolan santai sehari-hari, cerita acak, dan sapaan warga Tanah Papua.','public',0,'open','local',0)",
    )
    db.run(
      "INSERT INTO communities(id,title,description,visibility,automation,admission,publication,archived) VALUES('c-ask','Tanya & Bantu','Tanya apa saja, minta tolong, jelaskan sederhana (ELI5), dan berbagi pengalaman.','public',0,'open','local',0)",
    )
    db.run(
      "INSERT INTO communities(id,title,description,visibility,automation,admission,publication,archived) VALUES('c-steward','Alun-Alun Khusus','Deskripsi khusus yang sudah diubah pengurus sendiri.','public',0,'open','local',0)",
    )

    // Apply the latest migration.
    migrate(db)

    const square = db.get<{ description: string }>("SELECT description FROM communities WHERE id='c-square'")!
    const ask = db.get<{ description: string }>("SELECT description FROM communities WHERE id='c-ask'")!
    const steward = db.get<{ description: string }>("SELECT description FROM communities WHERE id='c-steward'")!

    assert.doesNotMatch(square.description, /obrolan|warga|eli5/i)
    assert.doesNotMatch(ask.description, /obrolan|warga|eli5/i)
    assert.equal(steward.description, 'Deskripsi khusus yang sudah diubah pengurus sendiri.')
  } finally {
    db.close()
  }
})
