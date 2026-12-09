import test from 'node:test'
import assert from 'node:assert/strict'
import { Etnos } from '../src/core/store.ts'
import { api } from '../src/core/api.ts'
import { Groups } from '../src/community/groups.ts'
import { publicCacheTtl } from '../src/core/edge-cache.ts'
import seed from '../src/silsilah/seed/mee.json' with { type: 'json' }
import { RELATIONS, verdictWording, type Seed } from '../src/silsilah/model.ts'
import { Graph } from '../src/silsilah/graph.ts'

const mee = seed as unknown as Seed
const graph = () => new Graph([mee])

test('every seed claim cites a known source with a place in it, and points at things that exist', () => {
  const sources = new Set(mee.sources.map((s) => s.id)), slugs = new Set(mee.things.map((t) => t.slug))
  assert.equal(slugs.size, mee.things.length, 'slugs are unique')
  for (const c of mee.claims) {
    assert.ok(RELATIONS[c.relation], 'known relation ' + c.relation)
    assert.ok(c.cite.length > 0, c.id)
    for (const x of c.cite) { assert.ok(sources.has(x.source), c.id + ' ' + x.source); assert.ok(x.at.trim(), c.id + ' locator') }
    assert.ok(slugs.has(c.subject), c.id + ' subject ' + c.subject)
    if (c.object) assert.ok(slugs.has(c.object), c.id + ' object ' + c.object)
    assert.ok(c.object || c.value, c.id + ' has an object or a value')
  }
  for (const d of mee.disambiguation) for (const s of d.things) assert.ok(slugs.has(s), d.slug + ' ' + s)
})

test('the seed holds only the four sources that were read, and nothing marked as test data', () => {
  assert.deepEqual(mee.sources.map((s) => s.id).sort(), ['aweida2026', 'goo2023', 'nawipa', 'suroto2019'])
  assert.doesNotMatch(JSON.stringify(mee), /data uji|fixture/i)
})

test('no seed text and no relation reads as a verdict on who is Papuan or who belongs to a suku', () => {
  for (const c of mee.claims) for (const t of [c.value, c.note, c.qualifier]) if (t) assert.equal(verdictWording(t), null, c.id + ': ' + t)
  for (const [id, r] of Object.entries(RELATIONS)) assert.doesNotMatch(id + ' ' + r.label + ' ' + r.inverse, /\bbukan\b|\btidak termasuk\b/i, id)
  assert.ok(verdictWording('Marga ini bukan orang Papua'))
  assert.ok(verdictWording('marga X tidak termasuk suku Mee'))
  assert.ok(verdictWording('bukan bagian dari suku Mee'))
  assert.ok(verdictWording('Marga ini tidak sah'))
  assert.equal(verdictWording('Marga dalam satu kelompok tidak saling kawin.'), null)
})

test('the three accounts of how many groups the Mee have stand side by side, each attributed', () => {
  const page = graph().page('mee')!
  assert.equal(page.kind, 'suku')
  const counts = page.facts.find((f) => f.field === 'jumlah-kelompok')!
  assert.deepEqual(counts.versions.map((v) => [v.text, v.sources.map((s) => s.id)]).sort(), [['Empat kelompok besar.', ['nawipa']], ['Lima kelompok.', ['aweida2026']], ['Tiga fratri.', ['goo2023']]])
  assert.deepEqual(page.groups.map((g) => g.slug).sort(), ['makituma', 'mogopiya', 'wodatuma', 'yinatuma', 'yinatuma-eguwai', 'yinatuma-umagi'])
  // Each group lists its marga; a marga another source places elsewhere says where, in both groups.
  const makituma = page.groups.find((g) => g.slug === 'makituma')!
  assert.equal(makituma.list.length, makituma.members)
  assert.deepEqual(makituma.list.find((m) => m.slug === 'tekege')!.also.map((x) => x.slug), ['mogopiya'])
  assert.deepEqual(page.groups.find((g) => g.slug === 'mogopiya')!.list.find((m) => m.slug === 'tekege')!.also.map((x) => x.slug), ['makituma'])
})

test('Tekege, Bunai and Keiya show each placement as its own attributed version, with no winner', () => {
  const g = graph()
  for (const [marga, a, b] of [['tekege', 'mogopiya', 'makituma'], ['bunai', 'yinatuma', 'makituma'], ['keiya', 'yinatuma', 'makituma']] as const) {
    const page = g.page(marga)!
    const placement = page.placements
    assert.deepEqual(placement.map((p) => p.group.slug).sort(), [a, b].sort(), marga)
    assert.ok(page.disputed, marga + ' is marked as having more than one version')
    for (const p of placement) assert.ok(p.sources.length >= 1)
    assert.ok(!('winner' in page) && !('score' in page))
  }
  // A group's page says which of its marga other sources place elsewhere, by name.
  const makituma = g.page('makituma')!
  assert.deepEqual(makituma.members.find((m) => m.thing.slug === 'tekege')!.also.map((x) => x.slug), ['mogopiya'])
  assert.deepEqual(makituma.members.find((m) => m.thing.slug === 'nawipa')!.also, [])
  const nawipa = g.page('nawipa')!
  assert.equal(nawipa.disputed, false)
  assert.deepEqual(nawipa.placements.map((p) => [p.group.slug, p.sources.map((s) => s.id).sort()]), [['makituma', ['aweida2026', 'nawipa']]])
  const giyai = g.page('giyai')!
  assert.ok(giyai)
  assert.equal(giyai.kind, 'marga')
  assert.equal(giyai.suku?.slug, 'mee')
  assert.deepEqual(giyai.placements.map((p) => [p.group.slug, p.sources.map((s) => s.id)]), [['yinatuma', ['nawipa']]])
})

test('women are in the lines: wives with their marga, the mother of Anotakai, and Nakapa as a wife-giver', () => {
  const g = graph()
  const t = g.page('tounawude')!
  const rel = (p: ReturnType<Graph['page']>, r: string) => p!.relations.filter((x) => x.relation === r)
  assert.deepEqual(rel(t, 'istri-dari').map((x) => x.other.slug), ['ugiyogouwo'])
  assert.match(t.facts.find((f) => f.field === 'istri')!.versions[0]!.text, /marga Nakapa/)
  const a = g.page('anotakai')!
  assert.deepEqual(rel(a, 'anak-dari').map((x) => x.other.slug).sort(), ['tounawude', 'ugiyogouwo'])
  const amoyepaa = g.page('nawipa-amoyepaa')!
  assert.deepEqual(rel(amoyepaa, 'pemberi-istri').map((x) => [x.other.slug, x.direction]), [['nakapa', 'in']])
  assert.deepEqual(rel(g.page('wonaipai')!, 'leluhur-dari').map((x) => [x.other.slug, x.qualifier ?? '']).sort(), [['muyapa', 'Sebagian marga Muyapa, lewat istri kedua Wonaipai'], ['nawipa', '']])
})

test('look-alike names have their own page that lists each thing apart', () => {
  const g = graph()
  const tigi = g.page('tigi')!
  assert.equal(tigi.kind, 'marga', 'the marga keeps its own slug')
  assert.ok(tigi.lookalikes.some((d) => d.slug === 'tigi'), 'and points at the disambiguation page')
  const d = g.disambiguation('tigi')!
  assert.deepEqual(d.things.map((t) => t.slug), ['tigi', 'tigi-daerah', 'danau-tigi'])
  assert.equal(d.things.find((t) => t.slug === 'danau-tigi')!.wiki, 'danau-tigi')
})

test('a homeland is a point with its source, and nothing in the graph carries a boundary', () => {
  const g = graph()
  const tuwaida = g.page('tuwaida')!
  assert.deepEqual([tuwaida.point?.lat, tuwaida.point?.lon, tuwaida.point?.source.id], [-4.06139, 136.0625, 'goo2023'])
  assert.doesNotMatch(JSON.stringify(mee), /"(polygon|boundary|bounds|coordinates)"/)
  const goo = g.page('goo')!
  assert.ok(goo.relations.some((r) => r.relation === 'mendirikan-kampung' && r.other.slug === 'tuwaida'))
})

test('the path view walks typed claims with their basis and sources, never a score, at most 4 steps and 5 routes', () => {
  const g = graph()
  const routes = g.paths('nawipa', 'pigai')
  assert.ok(routes.length >= 1 && routes.length <= 5)
  const first = routes[0]!
  assert.deepEqual(first.steps.map((s) => [s.from.slug, s.relation, s.to.slug]), [['nawipa', 'anggota-kelompok', 'makituma'], ['makituma', 'anggota-kelompok', 'pigai']])
  assert.deepEqual(first.steps[0]!.sources.map((s) => s.id).sort(), ['aweida2026', 'nawipa'])
  assert.deepEqual(first.steps[0]!.bases, ['tulisan'])
  for (const r of routes) assert.ok(r.steps.length <= 4)
  assert.doesNotMatch(JSON.stringify(routes), /score|percent|rank|close/i)
  // Through the ancestor Wonaipai, whose second wife's line is part of Muyapa.
  const muyapa = g.paths('nawipa', 'muyapa', { basis: 'cerita' })
  assert.deepEqual(muyapa[0]!.steps.map((s) => s.to.slug), ['wonaipai', 'muyapa'])
  assert.ok(muyapa.every((r) => r.steps.every((s) => s.bases.includes('cerita'))))
  // The suku and a whole regency are not paths between two marga.
  assert.ok(g.paths('tigi', 'kammo').every((r) => r.steps.every((s) => s.to.slug !== 'mee' && s.to.slug !== 'dogiyai')))
  assert.deepEqual(g.paths('nawipa', 'nawipa'), [])
})

// The contributed parts: claims, stories with their own access, lembaga signatures, withdrawal. Test data (data uji).
function fixture() {
  const s = new Etnos(':memory:', 'https://silsilah.example')
  const op = s.provision('did:web:op.example', 'Operator uji')
  const keeper = s.provision('did:web:keeper.example', 'Penjaga cerita (data uji)'), member = s.provision('did:web:member.example', 'Anggota marga (data uji)'), visitor = s.provision('did:web:visitor.example', 'Pengunjung (data uji)')
  const room = s.createCommunity(keeper.actor.id, 'Ruang marga uji (data uji)', 'Ruang tertutup (data uji)', 'hidden-private')
  s.setMember(keeper.actor.id, room.id, member.actor.id, true)
  const handle = api(s, { stewardDid: op.actor.did })
  const call = (path: string, token?: string, body?: unknown) => handle(new Request('https://silsilah.example' + path, body === undefined ? (token ? { headers: { authorization: 'Bearer ' + token } } : {}) : { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) }))
  return { s, op, keeper, member, visitor, room, call, groups: new Groups(s, { stewardDid: op.actor.did }) }
}

test('a restricted story stays with its audience on the page, in the book and in the takeout', async () => {
  const f = fixture()
  try {
    const body = { about: 'nawipa', title: 'Cerita asal yang dijaga (data uji)', text: 'RAHASIA-UJI isi cerita.', access: 'terbatas', communityId: f.room.id, mark: { name: 'TK Secret / Sacred', url: 'https://localcontexts.org/label/tk-secret-sacred/' }, source: { title: 'Rekaman tua-tua (data uji)', at: 'menit 3' } }
    assert.equal((await f.call('/v1/silsilah/cerita', f.visitor.token, body)).status, 404, 'an outsider cannot add a story to a room it cannot see')
    assert.equal((await f.call('/v1/silsilah/cerita', f.member.token, body)).status, 403, 'only the room stewards set restricted stories')
    const made = await f.call('/v1/silsilah/cerita', f.keeper.token, body)
    assert.equal(made.status, 200)
    for (const who of [undefined, f.visitor.token]) {
      const page = await (await f.call('/v1/silsilah/hal/nawipa', who)).text()
      assert.doesNotMatch(page, /RAHASIA-UJI|Cerita asal yang dijaga/)
      assert.match(page, /TK Secret \/ Sacred/)
    }
    assert.match(await (await f.call('/v1/silsilah/hal/nawipa', f.member.token)).text(), /RAHASIA-UJI/)
    for (const path of ['/v1/cetak/marga/nawipa', '/v1/cetak/marga/nawipa?unduh=yaml', '/v1/cetak/suku/mee?unduh=json', '/v1/silsilah/data/mee?unduh=json', '/v1/silsilah/data/mee?unduh=csv']) {
      const text = await (await f.call(path, f.member.token)).text()
      assert.doesNotMatch(text, /RAHASIA-UJI/, path + ' never carries the text, even for a member')
    }
    assert.match(await (await f.call('/v1/cetak/marga/nawipa', f.member.token)).text(), /TK Secret \/ Sacred/)
  } finally { f.s.close() }
})

test('a contributed claim needs a source and plain wording; it sits beside the seed and can be withdrawn', async () => {
  const f = fixture()
  try {
    const good = { subject: 'tekege', relation: 'anggota-kelompok', object: 'makituma', basis: 'ingatan-keluarga', source: { title: 'Ingatan keluarga (data uji)', at: 'catatan 1' } }
    assert.equal((await f.call('/v1/silsilah/klaim', undefined, good)).status, 401)
    assert.equal((await f.call('/v1/silsilah/klaim', f.member.token, { ...good, source: undefined })).status, 400, 'a source is required')
    assert.equal((await f.call('/v1/silsilah/klaim', f.member.token, { ...good, relation: 'bukan-anggota' })).status, 400, 'no negative relation exists')
    assert.equal((await f.call('/v1/silsilah/klaim', f.member.token, { subject: 'tekege', relation: 'arti-nama', value: 'Tekege bukan orang Papua (data uji)', basis: 'tulisan', source: { title: 'x', at: 'y' } })).status, 400, 'no verdict wording')
    const made = (await (await f.call('/v1/silsilah/klaim', f.member.token, good)).json()) as { id: string; state: string }
    assert.equal(made.state, 'belum-diperiksa')
    type P = { placements: { group: { slug: string }; sources: { id: string; title: string }[] }[]; withdrawn: number }
    const page = (await (await f.call('/v1/silsilah/hal/tekege')).json()) as P
    assert.deepEqual(page.placements.find((p) => p.group.slug === 'makituma')!.sources.map((s) => s.id).sort(), ['aweida2026', 'kontribusi:' + made.id].sort())
    assert.equal((await f.call('/v1/silsilah/klaim/' + made.id + '/tarik', f.visitor.token, {})).status, 403)
    assert.equal((await f.call('/v1/silsilah/klaim/' + made.id + '/tarik', f.member.token, {})).status, 200)
    const after = (await (await f.call('/v1/silsilah/hal/tekege')).json()) as P
    assert.doesNotMatch(JSON.stringify(after), /Ingatan keluarga \(data uji\)/)
    assert.equal(after.withdrawn, 1, 'a line says that a version was withdrawn')
  } finally { f.s.close() }
})

test('several lembaga adat sign their own versions of one marga; none stands alone and only their stewards sign', async () => {
  const f = fixture()
  try {
    const a = f.groups.create(f.keeper.actor.id, 'Lembaga adat uji A (data uji)', 'Uji', 'institution', 'public')
    const b = f.groups.create(f.member.actor.id, 'Lembaga adat uji B (data uji)', 'Uji', 'institution', 'public')
    const sign = { groupId: a.id, subject: 'tekege', note: 'Versi lembaga uji A (data uji).' }
    const claimId = mee.claims.find((c) => c.subject === 'tekege' && c.object === 'mogopiya')!.id
    const otherId = mee.claims.find((c) => c.subject === 'tekege' && c.object === 'makituma')!.id
    assert.equal((await f.call('/v1/silsilah/tanda', f.member.token, { ...sign, claims: [claimId] })).status, 403)
    assert.equal((await f.call('/v1/silsilah/tanda', f.keeper.token, { ...sign, claims: [claimId] })).status, 200)
    assert.equal((await f.call('/v1/silsilah/tanda', f.member.token, { groupId: b.id, subject: 'tekege', claims: [otherId], note: 'Versi lembaga uji B (data uji).' })).status, 200)
    type P = { attestations: { group: { title: string }; claims: string[] }[]; placements: { group: { slug: string }; attested: string[] }[] }
    const page = (await (await f.call('/v1/silsilah/hal/tekege')).json()) as P
    assert.deepEqual(page.attestations.map((x) => x.group.title).sort(), ['Lembaga adat uji A (data uji)', 'Lembaga adat uji B (data uji)'])
    assert.deepEqual(page.placements.map((p) => [p.group.slug, p.attested]).sort(), [['makituma', ['Lembaga adat uji B (data uji)']], ['mogopiya', ['Lembaga adat uji A (data uji)']]])
  } finally { f.s.close() }
})

test('marga and suku books carry their sources, the plain OAP line, and open at /v1/cetak', async () => {
  const f = fixture()
  try {
    type B = { kind: string; title: string; chapters: { title: string }[]; sources: { id: string }[]; notes: string[] }
    const marga = (await (await f.call('/v1/cetak/marga/nawipa')).json()) as B
    assert.equal(marga.kind, 'marga')
    assert.ok(marga.sources.some((s) => s.id === 'nawipa'))
    assert.ok(marga.notes.some((n) => /Orang Asli Papua/.test(n)))
    const suku = (await (await f.call('/v1/cetak/suku/mee')).json()) as B
    assert.ok(suku.chapters.length >= 6)
    assert.equal(suku.sources.length, 4)
    assert.equal((await f.call('/v1/cetak/marga/tidak-ada')).status, 404)
    assert.equal((await f.call('/v1/cetak/marga/mee')).status, 404, 'a suku is not a marga book')
  } finally { f.s.close() }
})

test('visitors read Silsilah from the edge cache; signed-in readers never do', () => {
  for (const p of ['/v1/silsilah', '/v1/silsilah/hal/nawipa', '/v1/silsilah/jalur?dari=nawipa&ke=pigai', '/v1/silsilah/data/mee'])
    assert.equal(publicCacheTtl(new Request('https://silsilah.example' + p)), 60, p)
  assert.equal(publicCacheTtl(new Request('https://silsilah.example/v1/silsilah/hal/nawipa', { headers: { cookie: 'a=b' } })), null)
})

test('silsilah index includes each suku wiki slug for dynamic Ensiklopedia matching', async () => {
  const f = fixture()
  try {
    const idx = (await (await f.call('/v1/silsilah')).json()) as { suku: { slug: string; wiki?: string }[] }
    const meeSuku = idx.suku.find((x) => x.slug === 'mee')
    assert.ok(meeSuku)
    assert.equal(meeSuku.wiki, 'suku-mee')
  } finally { f.s.close() }
})

