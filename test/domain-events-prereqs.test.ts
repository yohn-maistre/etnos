import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Etnos } from '../src/core/store.ts'
import { DomainEvents } from '../src/core/domain-events.ts'
import { PrereqDag } from '../src/knowledge/prereqs.ts'
import { Periksa } from '../src/knowledge/periksa.ts'
import { Media } from '../src/posts/media.ts'
import { Voice } from '../src/posts/voice.ts'
import { exportNode, importNode } from '../src/ops/node-backup.ts'
import { image } from './media-fixture.ts'

test('domain_events CDC triggers emit accurate public/private rows and survive backup restore without duplicates', async () => {
  const s = new Etnos(':memory:', 'https://cdc.example.org')
  try {
    const owner = s.provision('did:web:cdc-owner.example', 'Owner')
    const member = s.provision('did:web:cdc-member.example', 'Member')
    const pub = s.createCommunity(owner.actor.id, 'Public Room', 'Public', 'public', false, 'open')
    const priv = s.createCommunity(owner.actor.id, 'Private Room', 'Private', 'hidden-private', false, 'invite')
    s.setMember(owner.actor.id, pub.id, member.actor.id, true)

    const pubPost = s.createPost(owner.actor.id, pub.id, 'Public post')
    const privPost = s.createPost(owner.actor.id, priv.id, 'Private secret post')

    const periksa = new Periksa(s)
    const claim = periksa.propose(owner.actor.id, pub.id, {
      kind: 'word',
      subject: 'danau-tigi',
      statement: 'Nama lokalnya Tigi',
      evidence: [{ text: 'Catatan komunitas', source: 'Cerita warga' }],
    })
    periksa.answer(member.actor.id, claim.id, { answer: 'yes' })

    // Sensitive kamus entry in public room MUST emit visibility='private'
    s.run(
      "INSERT INTO kamus_entries(id,community_id,lemma,norm,gloss,pos,context,source,licence,state,uses,speakers,examples,created,updated,sensitive) VALUES('k-pub',?,'ebe','ebe','orang','n','','test','CC0','seed',0,1,'[]',?,?,0)",
      pub.id,
      s.clock(),
      s.clock(),
    )
    s.run(
      "INSERT INTO kamus_entries(id,community_id,lemma,norm,gloss,pos,context,source,licence,state,uses,speakers,examples,created,updated,sensitive) VALUES('k-sens',?,'sacred','sacred','rahasia','n','','test','CC0','seed',0,1,'[]',?,?,1)",
      pub.id,
      s.clock(),
      s.clock(),
    )

    s.run(
      "INSERT INTO silsilah_claims(id,subject,relation,object,value,basis,source,holder,state,proposer_id,created) VALUES('sc-1','marga-uji','asal-tempat',NULL,'Tuwaida','cerita','Catatan uji','Tetua uji','belum-diperiksa',?,?)",
      owner.actor.id,
      s.clock(),
    )

    const media = new Media(s)
    media.upload(owner.actor.id, pub.id, image, 'Public photo')

    const voice = new Voice(s)
    const oggBuf = Buffer.alloc(128, 0x22)
    oggBuf.write('OggS', 0, 'latin1')
    oggBuf.write('OpusHead', 28, 'latin1')
    const oggBytes = oggBuf.toString('base64')
    await voice.upload(owner.actor.id, { communityId: pub.id, bytes: oggBytes, durationMs: 1200, peaks: [0.2, 0.5], speaker: 'Anon', language: 'mee', protocol: 'community' })
    await voice.upload(owner.actor.id, { communityId: pub.id, bytes: oggBytes, durationMs: 1200, peaks: [0.2, 0.5], speaker: 'Anon', language: 'mee', protocol: 'public', consentPublic: true })

    s.hidePost(owner.actor.id, pubPost.id)

    const cdc = new DomainEvents(s)
    const all = cdc.list({ limit: 100 }).events
    const pubEvents = cdc.list({ visibility: 'public', limit: 100 }).events

    assert.ok(all.some((e) => e.action === 'post.created' && e.entity_id === pubPost.id && e.visibility === 'public'))
    assert.ok(all.some((e) => e.action === 'post.created' && e.entity_id === privPost.id && e.visibility === 'private'))
    assert.ok(all.some((e) => e.action === 'post.hidden' && e.entity_id === pubPost.id && e.visibility === 'public'))
    assert.ok(all.some((e) => e.action === 'periksa.proposed' && e.entity_id === claim.id && e.visibility === 'public'))
    assert.ok(all.some((e) => e.action === 'kamus.entry' && e.entity_id === 'k-pub' && e.visibility === 'public'))
    assert.ok(all.some((e) => e.action === 'kamus.entry' && e.entity_id === 'k-sens' && e.visibility === 'private'))
    assert.ok(all.some((e) => e.action === 'silsilah.claim' && e.visibility === 'public'))
    assert.ok(all.some((e) => e.action === 'media.uploaded' && e.visibility === 'public'))

    const voiceEvents = all.filter((e) => e.action === 'voice.uploaded')
    assert.equal(voiceEvents.filter((e) => e.visibility === 'private').length, 1)
    assert.equal(voiceEvents.filter((e) => e.visibility === 'public').length, 1)

    // Public listing never exposes private posts, sensitive kamus entries or non-public voice clips.
    assert.equal(pubEvents.some((e) => e.entity_id === privPost.id || e.entity_id === 'k-sens'), false)

    // Backup/restore round-trip preserves exact domain_events rows without trigger duplication.
    const snapshot = exportNode(s, s.clock())
    const restored = new Etnos(':memory:', 'https://cdc.example.org')
    try {
      importNode(restored, snapshot)
      const after = new DomainEvents(restored).list({ limit: 200 }).events
      assert.equal(after.length, all.length)
      assert.deepEqual(
        after.map((e) => [e.seq, e.action, e.entity_id, e.visibility]),
        all.map((e) => [e.seq, e.action, e.entity_id, e.visibility]),
      )
    } finally {
      restored.close()
    }
  } finally {
    s.close()
  }
})

test('PrereqDag enforces community isolation, rejects hard cycles and self-edges, and sorts topologically', () => {
  const s = new Etnos(':memory:', 'https://dag.example.org')
  try {
    const steward = s.provision('did:web:dag-steward.example', 'Steward')
    const outsider = s.provision('did:web:dag-outsider.example', 'Outsider')
    const pub = s.createCommunity(steward.actor.id, 'Kamus Mee', 'Public', 'public', false, 'open')
    const priv = s.createCommunity(steward.actor.id, 'Internal Kurikulum', 'Private', 'hidden-private', false, 'invite')
    const dag = new PrereqDag(s)

    assert.throws(
      () => dag.add(steward.actor.id, pub.id, { fromKind: 'kamus', fromId: 'a', toKind: 'kamus', toId: 'a', kind: 'hard' }),
      /dirinya sendiri/,
    )
    const e1 = dag.add(steward.actor.id, pub.id, { fromKind: 'kamus', fromId: 'a', toKind: 'kamus', toId: 'b', kind: 'hard', reason: 'Dasar bunyi' })
    dag.add(steward.actor.id, pub.id, { fromKind: 'kamus', fromId: 'b', toKind: 'entry', toId: 'c', kind: 'hard' })
    // Soft reverse edge is allowed (non-blocking suggestion).
    dag.add(steward.actor.id, pub.id, { fromKind: 'entry', fromId: 'c', toKind: 'kamus', toId: 'a', kind: 'soft' })
    // Duplicate pair is rejected.
    assert.throws(
      () => dag.add(steward.actor.id, pub.id, { fromKind: 'entry', fromId: 'c', toKind: 'kamus', toId: 'a', kind: 'hard' }),
      /sudah ada/,
    )
    // Hard cycle through a new node is rejected.
    assert.throws(
      () => dag.add(steward.actor.id, pub.id, { fromKind: 'kamus', fromId: 'b', toKind: 'kamus', toId: 'a', kind: 'hard' }),
      /lingkaran/,
    )
    // Non-steward cannot mutate.
    assert.throws(
      () => dag.add(outsider.actor.id, pub.id, { fromKind: 'kamus', fromId: 'x', toKind: 'kamus', toId: 'y', kind: 'soft' }),
    )
    // Private DAG is invisible to outsiders.
    dag.add(steward.actor.id, priv.id, { fromKind: 'topic', fromId: 't1', toKind: 'topic', toId: 't2', kind: 'hard' })
    assert.throws(() => dag.list(outsider.actor.id, priv.id), /Not found/)

    const listed = dag.list(undefined, pub.id)
    assert.equal(listed.edges.length, 3)
    assert.deepEqual(
      listed.order.map((n) => [n.key, n.depth]),
      [
        ['kamus:a', 0],
        ['kamus:b', 1],
        ['entry:c', 2],
      ],
    )

    assert.deepEqual(dag.remove(steward.actor.id, e1.id), { deleted: true, id: e1.id })
    assert.equal(dag.list(undefined, pub.id).edges.length, 2)
  } finally {
    s.close()
  }
})
