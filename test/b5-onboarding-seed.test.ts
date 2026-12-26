import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Etnos } from '../src/core/store.ts'
import { api } from '../src/core/api.ts'
import { Groups } from '../src/community/groups.ts'
import { Lembaga } from '../src/community/lembaga.ts'
import { Kios } from '../src/community/kios.ts'
import { Situs } from '../src/situs/situs.ts'
import { renderSitus } from '../src/situs/situs-render.ts'
import { seedB5Flagships } from '../src/community/starter-pack.ts'
import { B5_FLAGSHIPS, B5_INTEREST_ROOMS } from '../seed/b5-flagships.ts'

const BANNED_PATTERN = /\b(warga|ngobrol|obrolan|mengobrol|eli5)\b|\u2014|ring\s*1[ab]|ring\s*0|titip di etnos\.space/i

function setupNode() {
  let now = Date.parse('2026-12-26T00:00:00Z')
  const s = new Etnos(':memory:', 'https://etnos.example', () => (now += 1000))
  const steward = s.provision('did:plc:' + 'a'.repeat(24), 'Pengelola (data uji)')
  const outsider = s.provision('did:plc:' + 'b'.repeat(24), 'Anggota (data uji)')
  const groups = new Groups(s, { stewardDid: steward.actor.did })
  const lembaga = new Lembaga(s, groups)
  const kios = new Kios(s, groups)
  const situs = new Situs(s, groups, lembaga, kios)
  const handler = api(s, { stewardDid: steward.actor.did })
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
      /* html */
    }
    return { status: res.status, body: json, text }
  }
  return { s, steward, outsider, groups, lembaga, kios, situs, call }
}

test('B5-1 seed copy contains zero banned words, zero em dashes, and zero Ring labels', () => {
  assert.equal(B5_INTEREST_ROOMS.length, 16)
  assert.equal(B5_FLAGSHIPS.length, 2)
  const raw = JSON.stringify({ rooms: B5_INTEREST_ROOMS, flagships: B5_FLAGSHIPS })
  assert.equal(BANNED_PATTERN.test(raw), false, 'Seed copy must be free of banned words, em dashes, and Ring copy')
  assert.equal(/imapa/i.test(raw), false, 'Alumni AS must not claim official IMAPA AS board endorsement')
})

test('B5-1 seeds 16 interest rooms and Abstraksi + Alumni AS flagships idempotently via API, preserving steward edits', async () => {
  const { s, steward, outsider, groups, lembaga, situs, call } = setupNode()
  try {
    // Non-steward cannot trigger flagship seed.
    const denied = await call(outsider.token, '/v1/ops/seed-flagships', {})
    assert.equal(denied.status, 403)

    // Pre-seed two core starter spaces with steward-customized titles to verify reuse without overwrite.
    const existingOpp = s.createCommunity(steward.actor.id, 'Peluang & Karier', 'Deskripsi kustom pengurus.', 'public', false, 'open')
    s.run("INSERT INTO starter_spaces(slug,community_id) VALUES('opportunities',?)", existingOpp.id)
    const existingMarket = s.createCommunity(steward.actor.id, 'Pasar & Titip', 'Kios kustom pengurus.', 'public', false, 'open')
    s.run("INSERT INTO starter_spaces(slug,community_id) VALUES('market',?)", existingMarket.id)

    // First run via API.
    const first = await call(steward.token, '/v1/ops/seed-flagships', {})
    assert.equal(first.status, 200)
    assert.equal(first.body.rooms.length, 16)
    assert.equal(first.body.flagships.length, 2)

    // Reused spaces keep their steward-customized titles and descriptions.
    const oppRow = s.community(existingOpp.id)
    assert.equal(oppRow.title, 'Peluang & Karier')
    assert.equal(oppRow.description, 'Deskripsi kustom pengurus.')
    assert.equal(s.community(existingMarket.id).title, 'Pasar & Titip')

    // Every seeded opening post in public rooms is authored by an AI Aksara agent (never fake humans).
    const seededPosts = s.all<{
      id: string
      author_id: string
      community_id: string
      kind: string
      name: string
      family: string | null
    }>(
      `SELECT p.id, p.author_id, p.community_id, a.kind, a.name, ar.family
         FROM posts p
         JOIN actors a ON a.id=p.author_id
    LEFT JOIN agent_registrations ar ON ar.agent_id=p.author_id
        WHERE p.deleted=0`,
    )
    assert.ok(seededPosts.length >= 18, `expected at least 18 Aksara opening posts, got ${seededPosts.length}`)
    for (const p of seededPosts) {
      assert.equal(p.kind, 'agent', 'Opening thread author must be an agent, never a fabricated human')
      assert.equal(p.name, 'Aksara')
      assert.equal(p.family, 'aksara')
    }

    // Verify zero human actors were fabricated beyond steward + outsider.
    const humans = s.all<{ id: string }>("SELECT id FROM actors WHERE kind='human'")
    assert.equal(humans.length, 2)

    // Verify private Alumni AS room exists, is listed-private, has automation=0, and has ZERO Aksara posts.
    const alumniPrivate = s.get<{ community_id: string }>(
      "SELECT community_id FROM starter_spaces WHERE slug='flagship-alumni-as-internal'",
    )!
    assert.ok(alumniPrivate)
    const privRoom = s.community(alumniPrivate.community_id)
    assert.equal(privRoom.visibility, 'listed-private')
    assert.equal(privRoom.automation, 0)
    assert.equal(
      s.get<{ n: number }>('SELECT count(*) n FROM posts WHERE community_id=?', alumniPrivate.community_id)!.n,
      0,
    )

    // Simulate steward edits before re-running seeder.
    const motor = first.body.rooms.find((r: any) => r.slug === 'motor-touring')
    s.run("UPDATE communities SET title='Touring Papua Kustom' WHERE id=?", motor.communityId)
    const abstraksi = first.body.flagships.find((f: any) => f.slug === 'abstraksi')
    lembaga.setProfile(steward.actor.id, abstraksi.groupId, {
      about: 'Tentang Abstraksi versi edit pengurus.',
    })

    // Second run must be completely idempotent and preserve steward edits.
    const countBefore = s.get<{ n: number }>('SELECT count(*) n FROM posts')!.n
    const commCountBefore = s.get<{ n: number }>('SELECT count(*) n FROM communities')!.n
    const second = seedB5Flagships(s, groups, lembaga, situs, steward.actor.id)
    assert.equal(second.rooms.every((r) => !r.created), true)
    assert.equal(second.flagships.every((f) => !f.created), true)
    assert.equal(s.get<{ n: number }>('SELECT count(*) n FROM posts')!.n, countBefore)
    assert.equal(s.get<{ n: number }>('SELECT count(*) n FROM communities')!.n, commCountBefore)
    assert.equal(s.community(motor.communityId).title, 'Touring Papua Kustom')
    assert.equal(lembaga.profile(abstraksi.groupId)?.about, 'Tentang Abstraksi versi edit pengurus.')

    // First-run suggestions surface public rooms & flagship metadata while excluding private rooms.
    const suggested = await call(outsider.token, '/v1/communities/suggest?contexts=')
    assert.equal(suggested.status, 200)
    assert.ok(suggested.body.general.length >= 16, 'All 16+ public starter rooms should surface in /mulai Step 2')
    const suggestJson = JSON.stringify(suggested.body)
    assert.equal(suggestJson.includes('Ruang Pengurus & Alumni AS'), false, 'Private Alumni AS room must never leak into suggestions')
    assert.equal(suggestJson.includes(alumniPrivate.community_id), false)
  } finally {
    s.close()
  }
})

test('B5-1 Abstraksi and Alumni AS render valid zero-JS Studio Situs v2 HTML across subpages and ?lang=en', () => {
  const { s, steward, groups, lembaga, situs } = setupNode()
  try {
    seedB5Flagships(s, groups, lembaga, situs, steward.actor.id)

    for (const slug of ['abstraksi', 'alumni-as'] as const) {
      const page = situs.page(slug)
      assert.ok(page, `Expected published Situs for ${slug}`)
      assert.equal(page.config.bilingual, true)
      assert.deepEqual(page.config.pages, ['karya', 'pustaka', 'kontak'])

      for (const subpath of ['', 'karya', 'pustaka', 'kontak'] as const) {
        for (const lang of ['id', 'en'] as const) {
          const html = renderSitus(page, {
            origin: 'https://etnos.space',
            canonical: `https://${slug}.etnos.space/${subpath}`,
            siteName: 'ETNOS',
            styleVersion: 'test',
            subpath,
            lang,
          })
          assert.ok(html.includes('<!doctype html>'))
          assert.equal(/<script\b/i.test(html), false, `${slug}/${subpath} must ship zero JavaScript`)
          assert.equal(/\sstyle="/i.test(html), false, `${slug}/${subpath} must ship zero inline styles`)
          assert.equal(html.includes(`lang="${lang}"`), true)
          assert.equal(html.includes('Ruang Pengurus &amp; Alumni AS'), false, 'Private room must never appear in Situs HTML')
          assert.equal(html.includes('Ruang Pengurus & Alumni AS'), false)
        }
      }

      const homeHtml = renderSitus(page, {
        origin: 'https://etnos.space',
        canonical: `https://${slug}.etnos.space/`,
        siteName: 'ETNOS',
        styleVersion: 'test',
      })
      assert.ok(homeHtml.includes('bento-links'), `${slug} should render Linktree-2026 Kartu tautan & aksi bento block`)
      if (slug === 'abstraksi') {
        assert.ok(homeHtml.includes('abstraksi.tech'), 'Abstraksi Situs should highlight abstraksi.tech target domain')
        assert.ok(homeHtml.includes('c-grafit'), 'Abstraksi Situs should use Grafit charcoal/paper palette')
      }
    }
  } finally {
    s.close()
  }
})
