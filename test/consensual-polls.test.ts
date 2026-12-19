import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Etnos } from '../src/core/store.ts'
import { Forum } from '../src/community/forum.ts'
import { Groups } from '../src/community/groups.ts'
import { POLL_MIN_RESPONDENTS } from '../src/core/core.ts'
import { api } from '../src/core/api.ts'

const HOUR = 3_600_000

test('consensual Pilih satu and Tebak dulu polls enforce schema, reveal gating, diversity, and private isolation', async () => {
  let now = Date.parse('2026-12-12T04:00:00Z')
  const s = new Etnos(':memory:', 'https://polls.example.org', () => now)
  const forum = new Forum(s)
  const groups = new Groups(s)
  const handle = api(s)
  try {
    const owner = s.provision('did:web:poll-owner.example', 'Pemilik (data uji)')
    const pub1 = s.createCommunity(owner.actor.id, 'Komunitas Nabire (data uji)', 'Uji', 'public', true, 'open')
    const pub2 = s.createCommunity(owner.actor.id, 'Komunitas Jayapura (data uji)', 'Uji', 'public', true, 'open')
    const secret = s.createCommunity(owner.actor.id, 'Komunitas Rahasia (data uji)', 'Rahasia', 'hidden-private', true, 'invite')

    const nabire = s.get<{ id: string }>("SELECT id FROM contexts WHERE slug='nabire' AND active=1")
    const jayapura = s.get<{ id: string }>("SELECT id FROM contexts WHERE slug='jayapura' AND active=1")
    if (nabire) s.run("INSERT OR IGNORE INTO record_contexts(record_kind,record_id,context_id,created,actor_id) VALUES('community',?,?,?,?)", pub1.id, nabire.id, now, owner.actor.id)
    if (jayapura) s.run("INSERT OR IGNORE INTO record_contexts(record_kind,record_id,context_id,created,actor_id) VALUES('community',?,?,?,?)", pub2.id, jayapura.id, now, owner.actor.id)

    // Pilih satu requires exactly two options.
    assert.throws(() =>
      forum.create(owner.actor.id, {
        communityId: pub1.id,
        text: 'Prioritas utama minggu ini? (data uji)',
        content: {
          poll: {
            mode: 'pilih-satu',
            options: ['Satu', 'Dua', 'Tiga'],
            closesAt: now + 24 * HOUR,
          },
        },
      }, groups),
    )

    // Tebak dulu requires cited stat and source.
    assert.throws(() =>
      forum.create(owner.actor.id, {
        communityId: pub1.id,
        text: 'Berapa panjang garis pantai? (data uji)',
        content: {
          poll: {
            mode: 'tebak-dulu',
            options: ['100 km', '200 km'],
            closesAt: now + 24 * HOUR,
          },
        },
      }, groups),
    )

    // Create a valid Pilih satu poll linked to nabire.
    const pairwise = forum.create(owner.actor.id, {
      communityId: pub1.id,
      text: 'Mana yang lebih mendesak untuk diperbaiki bulan ini? (data uji)',
      content: {
        poll: {
          mode: 'pilih-satu',
          consent: 'totals-only',
          category: 'layanan-publik',
          entrySlug: 'nabire',
          options: ['Jalan pasar pagi', 'Air bersih dermaga'],
          closesAt: now + 24 * HOUR,
        },
      },
    }, groups)
    assert.equal(pairwise.poll?.mode, 'pilih-satu')
    assert.equal(pairwise.poll?.consent, 'totals-only')
    assert.equal(pairwise.poll?.entrySlug, 'nabire')
    assert.equal(pairwise.poll?.category, 'layanan-publik')

    // Create a valid Tebak dulu poll linked to nabire.
    const guess = forum.create(owner.actor.id, {
      communityId: pub1.id,
      text: 'Berapa kabupaten/kota di Papua Tengah? (data uji)',
      content: {
        poll: {
          mode: 'tebak-dulu',
          category: 'riset',
          entrySlug: 'nabire',
          options: ['6 kabupaten', '8 kabupaten', '10 kabupaten'],
          closesAt: now + 24 * HOUR,
          reveal: {
            answerIndex: 1,
            stat: 'Papua Tengah terdiri dari 8 kabupaten menurut data batas wilayah BIG.',
            source: 'Badan Informasi Geospasial',
            sourceUrl: 'https://kspservices.big.go.id/',
          },
        },
      },
    }, groups)

    // Before voting on an open Tebak dulu poll, server MUST withhold reveal!
    const visitorView = s.getPost(undefined, guess.id)
    assert.equal(visitorView.poll?.hasReveal, true)
    assert.equal(visitorView.poll?.reveal, null, 'reveal stays hidden before vote while poll is open')

    // Create a private poll with the same entrySlug: must NEVER leak into /v1/entri/nabire/polls.
    const privatePoll = forum.create(owner.actor.id, {
      communityId: secret.id,
      text: 'Jajak rahasia internal (data uji)',
      content: {
        poll: {
          mode: 'pilih-satu',
          entrySlug: 'nabire',
          options: ['Opsi A', 'Opsi B'],
          closesAt: now + 24 * HOUR,
        },
      },
    }, groups)
    assert.ok(privatePoll.id)

    // Have POLL_MIN_RESPONDENTS distinct human voters from two communities vote on guess.
    const voters: string[] = []
    for (let i = 0; i < POLL_MIN_RESPONDENTS; i++) {
      const u = s.provision(`did:web:voter-${i}.example`, `Pemilih ${i} (data uji)`)
      s.join(u.actor.id, pub1.id)
      if (i % 2 === 1) s.join(u.actor.id, pub2.id)
      forum.poll(u.actor.id, guess.id, i % 3)
      voters.push(u.actor.id)
    }

    // After voting, the voter sees the cited reveal AND aggregate diversity counts.
    const afterVote = s.getPost(voters[0], guess.id)
    assert.equal(afterVote.poll?.results, 'shown')
    assert.equal(afterVote.poll?.total, POLL_MIN_RESPONDENTS)
    assert.equal(afterVote.poll?.reveal?.answerIndex, 1)
    assert.match(afterVote.poll?.reveal?.stat ?? '', /8 kabupaten/)
    assert.ok((afterVote.poll?.diversity?.communities ?? 0) >= 2, 'aggregate community diversity recorded')

    // Entry Riset & data endpoint returns public polls linked to nabire and excludes private poll.
    const res = await handle(new Request(s.base + '/v1/entri/nabire/polls'))
    assert.equal(res.status, 200)
    const body = (await res.json()) as { slug: string; items: Array<{ postId: string; question: string; poll: { mode: string; reveal: unknown } }> }
    assert.equal(body.slug, 'nabire')
    assert.equal(body.items.length, 2)
    assert.equal(body.items.some((x) => x.postId === privatePoll.id), false, 'private poll must never appear in entry polls')
    assert.equal(JSON.stringify(body).includes('Jajak rahasia'), false)

    // Once the poll closes, even a non-voter sees the cited reveal on /v1/entri/nabire/polls.
    now += 25 * HOUR
    const closedRes = await handle(new Request(s.base + '/v1/entri/nabire/polls'))
    const closedBody = (await closedRes.json()) as { items: Array<{ postId: string; poll: { closed: boolean; reveal: { stat: string } | null } }> }
    const closedGuess = closedBody.items.find((x) => x.postId === guess.id)
    assert.equal(closedGuess?.poll.closed, true)
    assert.match(closedGuess?.poll.reveal?.stat ?? '', /8 kabupaten/)
  } finally {
    s.close()
  }
})
