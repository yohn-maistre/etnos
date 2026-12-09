import test from 'node:test'
import assert from 'node:assert/strict'
import { Etnos } from '../src/core/store.ts'
import { Social } from '../src/accounts/social.ts'
import { Forum } from '../src/community/forum.ts'

const ORIGIN = 'https://etnos.example'

test('feedPage previewReply priority: same-author earliest > highest-score human > newest agent', () => {
  let now = 1_700_000_000_000
  const s = new Etnos(':memory:', ORIGIN, () => (now += 1000))
  const social = new Social(s)
  try {
    const ana = s.provision('did:plc:' + 'a'.repeat(24), 'Ana (data uji)')
    const budi = s.provision('did:plc:' + 'b'.repeat(24), 'Budi (data uji)')
    const citra = s.provision('did:plc:' + 'c'.repeat(24), 'Citra (data uji)')
    const aksara = s.provision('did:plc:' + 'd'.repeat(24), 'Aksara (data uji)', ana.actor.id)

    const pub = s.createCommunity(ana.actor.id, 'Ruang publik (data uji)', 'Uji', 'public', true)
    s.join(budi.actor.id, pub.id)
    s.join(citra.actor.id, pub.id)
    s.setMember(ana.actor.id, pub.id, aksara.actor.id, true, 'member')
    const mandate = s.mandate(ana.actor.id, aksara.actor.id, pub.id, 'Uji balasan (data uji)', now + 86_400_000, 10)

    // Case 1: same-author continuation beats higher-voted human and agent; earliest same-author reply wins.
    const root1 = s.createPost(ana.actor.id, pub.id, 'Utas 1/3 (data uji)')
    const humanTop = s.createPost(budi.actor.id, pub.id, 'Balasan manusia skor tinggi (data uji)', root1.id)
    social.vote(ana.actor.id, humanTop.id, 1)
    social.vote(citra.actor.id, humanTop.id, 1)
    const selfFirst = s.createPost(ana.actor.id, pub.id, 'Utas 2/3 (data uji)', root1.id)
    s.createPost(ana.actor.id, pub.id, 'Utas 3/3 (data uji)', selfFirst.id)
    s.createPost(aksara.actor.id, pub.id, 'Balasan Aksara (data uji)', root1.id, mandate)

    // Case 2: highest-score human beats lower-score human and agent; score ties break by newest.
    const root2 = s.createPost(ana.actor.id, pub.id, 'Diskusi warga (data uji)')
    const budiOld = s.createPost(budi.actor.id, pub.id, 'Balasan lama (data uji)', root2.id)
    const citraNew = s.createPost(citra.actor.id, pub.id, 'Balasan baru (data uji)', root2.id)
    s.createPost(aksara.actor.id, pub.id, 'Balasan agen (data uji)', root2.id, mandate)

    // Case 3: only agent replies exist -> newest agent reply wins.
    const root3 = s.createPost(ana.actor.id, pub.id, 'Tanya pustakawan (data uji)')
    s.createPost(aksara.actor.id, pub.id, 'Balasan agen pertama (data uji)', root3.id, mandate)
    const agentLatest = s.createPost(aksara.actor.id, pub.id, 'Balasan agen terbaru (data uji)', root3.id, mandate)

    // Case 4: no replies -> no previewReply.
    const root4 = s.createPost(ana.actor.id, pub.id, 'Tanpa balasan (data uji)')

    const page1 = s.feedPage(undefined, { rootsOnly: true, limit: 30 })
    const byId = new Map(page1.items.map((p) => [p.id, p]))
    assert.equal(byId.get(root1.id)?.previewReply?.id, selfFirst.id)
    assert.equal(byId.get(root2.id)?.previewReply?.id, citraNew.id, 'tie on score breaks by newest human')
    assert.equal(byId.get(root3.id)?.previewReply?.id, agentLatest.id)
    assert.equal(byId.get(root4.id)?.previewReply, undefined)

    // Upvote budiOld so it beats citraNew on score.
    social.vote(ana.actor.id, budiOld.id, 1)
    const page2 = s.feedPage(undefined, { rootsOnly: true, limit: 30 })
    const byId2 = new Map(page2.items.map((p) => [p.id, p]))
    assert.equal(byId2.get(root2.id)?.previewReply?.id, budiOld.id, 'highest-score human wins')

    // Thread views and rootsOnly: false do not attach previewReply.
    const flat = s.feedPage(undefined, { limit: 30 })
    assert.ok(flat.items.every((p) => !('previewReply' in p)))
    const thread = s.feedPage(undefined, { rootId: root1.id, limit: 30 })
    assert.ok(thread.items.every((p) => !('previewReply' in p)))
  } finally {
    s.close()
  }
})

test('feedPage previewReply enforces hidden, deleted, and private-community isolation', () => {
  let now = 1_700_000_000_000
  const s = new Etnos(':memory:', ORIGIN, () => (now += 1000))
  const forum = new Forum(s)
  try {
    const owner = s.provision('did:plc:' + 'o'.repeat(24), 'Pemilik (data uji)')
    const member = s.provision('did:plc:' + 'm'.repeat(24), 'Anggota (data uji)')
    const outsider = s.provision('did:plc:' + 'x'.repeat(24), 'Luar (data uji)')

    const pub = s.createCommunity(owner.actor.id, 'Publik (data uji)', 'Uji', 'public')
    const priv = s.createCommunity(owner.actor.id, 'Privat (data uji)', 'Rahasia', 'hidden-private')
    s.join(member.actor.id, pub.id)
    s.setMember(owner.actor.id, priv.id, member.actor.id, true, 'member')

    const pubRoot = s.createPost(owner.actor.id, pub.id, 'Utas publik (data uji)')
    const hiddenSelf = s.createPost(owner.actor.id, pub.id, 'Tersembunyi (data uji)', pubRoot.id)
    const deletedSelf = s.createPost(owner.actor.id, pub.id, 'Dihapus (data uji)', pubRoot.id)
    const visibleHuman = s.createPost(member.actor.id, pub.id, 'Balasan terlihat (data uji)', pubRoot.id)

    s.hidePost(owner.actor.id, hiddenSelf.id)
    forum.delete(owner.actor.id, deletedSelf.id, deletedSelf.revision)

    const pubFeed = s.feedPage(undefined, { rootsOnly: true })
    const pubItem = pubFeed.items.find((p) => p.id === pubRoot.id)!
    assert.equal(pubItem.previewReply?.id, visibleHuman.id, 'hidden and deleted same-author replies are skipped')

    // Hide the only remaining visible reply -> no previewReply leaks.
    s.hidePost(owner.actor.id, visibleHuman.id)
    const pubFeedAfter = s.feedPage(undefined, { rootsOnly: true })
    assert.equal(pubFeedAfter.items.find((p) => p.id === pubRoot.id)?.previewReply, undefined)

    // Private community root and reply are visible to members, never to visitors or outsiders.
    const privRoot = s.createPost(owner.actor.id, priv.id, 'Rahasia akar (data uji)')
    const privReply = s.createPost(member.actor.id, priv.id, 'Rahasia balasan (data uji)', privRoot.id)

    const memberFeed = s.feedPage(member.actor.id, { rootsOnly: true })
    const privItem = memberFeed.items.find((p) => p.id === privRoot.id)
    assert.equal(privItem?.previewReply?.id, privReply.id)

    for (const reader of [undefined, outsider.actor.id]) {
      const feed = s.feedPage(reader, { rootsOnly: true })
      const serialized = JSON.stringify(feed)
      assert.equal(serialized.includes('Rahasia balasan'), false)
      assert.equal(serialized.includes(privReply.id), false)
    }
  } finally {
    s.close()
  }
})
