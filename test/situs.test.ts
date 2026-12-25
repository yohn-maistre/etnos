// P5: Situs, a lembaga's own website (the internal note "one page system" §8). Every name here is a fixture.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Etnos } from '../src/core/store.ts'
import { Groups } from '../src/community/groups.ts'
import { Lembaga } from '../src/community/lembaga.ts'
import { Kios } from '../src/community/kios.ts'
import { Media } from '../src/posts/media.ts'
import { Offerings } from '../src/community/offerings.ts'
import { Situs, validConfig, type SitusConfig } from '../src/situs/situs.ts'
import { renderSitus } from '../src/situs/situs-render.ts'
import { SITUS_CSS } from '../src/situs/situs-style.ts'
import { dispatchSubdomain, type DispatchDeps } from '../src/situs/situs-dispatch.ts'
import { statSync } from 'node:fs'
import { ALL_TEMPLATE_IDS, BLOCK_TYPES, DISPLAY_FONT_META, FONTS, PALETTE, TEMPLATES } from '../src/situs/situs-theme.ts'
import { fitName } from '../src/situs/situs-fit.ts'
import { WILAYAH_CAVEAT, heroMapSvg, locatorSvg, ringMapSvg } from '../src/situs/situs-maps.ts'
import { RESERVED_LABELS } from '../packages/pds/src/host/handles.ts'
import { parse } from '../src/core/yaml.ts'
import { check } from '../src/core/schema-check.ts'
import { api } from '../src/core/api.ts'
import situsSchema from '../schemas/situs.schema.json' with { type: 'json' }
import lembagaSchema from '../schemas/lembaga.schema.json' with { type: 'json' }
import { image } from './media-fixture.ts'

function world() {
  let now = Date.parse('2026-11-22T00:00:00Z')
  const s = new Etnos(':memory:', 'https://situs.example', () => (now += 1000))
  const admin = s.provision('did:web:admin.example', 'Operator fixture'),
    steward = s.provision('did:web:steward.example', 'Steward fixture'),
    member = s.provision('did:web:member.example', 'Member fixture'),
    visitor = s.provision('did:web:visitor.example', 'Visitor fixture')
  const groups = new Groups(s, { stewardDid: admin.actor.did }),
    lembaga = new Lembaga(s, groups),
    kios = new Kios(s, groups),
    situs = new Situs(s, groups, lembaga, kios),
    media = new Media(s)
  const g = groups.create(steward.actor.id, 'Sanggar Fixture', 'Sanggar tari (fixture).', 'institution', 'public')
  groups.setMember(steward.actor.id, g.id, member.actor.id, true, 'member')
  const room = (title: string, visibility: 'public' | 'listed-private' | 'hidden-private') => {
    const c = groups.createSpace(steward.actor.id, g.id, { title, description: title + ' (fixture)', visibility })
    s.setMember(steward.actor.id, c.id, member.actor.id, true)
    return c
  }
  const open = room('Ruang terbuka fixture', 'public'),
    listed = room('Ruang anggota fixture', 'listed-private'),
    hidden = room('Ruang rahasia fixture', 'hidden-private')
  const post = (actor: string, communityId: string, text: string, opts: { title?: string; photo?: boolean; warning?: string } = {}) => {
    const photo = opts.photo ? media.upload(actor, communityId, image, 'Foto ' + text) : null
    const content = { ...(opts.title ? { title: opts.title } : {}), ...(opts.warning ? { warning: opts.warning } : {}) }
    const p = s.createPost(actor, communityId, text, undefined, undefined, { content, mediaIds: photo ? [photo.id] : [] })
    return { post: p, photo: photo?.id ?? null }
  }
  const handler = api(s, { stewardDid: admin.actor.did })
  const call = async (token: string | null, path: string, body?: unknown) => {
    const r = await handler(new Request(s.base + path, body === undefined ? { headers: token ? { authorization: 'Bearer ' + token } : {} } : { method: 'POST', headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), 'content-type': 'application/json' }, body: JSON.stringify(body) }))
    const text = await r.text()
    let json: any = null
    try { json = JSON.parse(text) } catch { /* HTML */ }
    return { status: r.status, body: json, text, type: r.headers.get('content-type') ?? '' }
  }
  return { s, admin, steward, member, visitor, groups, lembaga, kios, situs, g, open, listed, hidden, post, call, media }
}
const config = (images: string[] = []): SitusConfig => ({
  version: 1,
  template: 'editorial',
  theme: { primary: 'hutan', accent: 'kunyit', fonts: 'newsreader' },
  navigation: [{ block: 'tentang', label: 'Tentang' }, { block: 'kegiatan', label: 'Kegiatan' }],
  blocks: [
    { id: 'pembuka', type: 'hero', image: 'cover' },
    { id: 'tentang', type: 'tentang' },
    { id: 'kegiatan', type: 'kegiatan', limit: 12 },
    { id: 'galeri', type: 'galeri', images },
    { id: 'komunitas', type: 'komunitas' },
    { id: 'kontak', type: 'kontak' },
  ],
})

test('the theme lists and the situs.yaml schema name the same choices', () => {
  const defs = situsSchema.$defs as Record<string, { enum?: string[] }>
  assert.deepEqual(defs.colour.enum, PALETTE.map((p) => p.id))
  assert.deepEqual(situsSchema.properties.template.enum, [...ALL_TEMPLATE_IDS])
  assert.deepEqual(situsSchema.properties.theme.properties.fonts.enum, FONTS.map((f) => f.id))
  const schemaBlocks = (situsSchema.$defs.block.oneOf as { properties: { type: { const: string } } }[]).map((b) => b.properties.type.const)
  assert.deepEqual(schemaBlocks, [...BLOCK_TYPES])
  for (const t of TEMPLATES) assert.match(SITUS_CSS, new RegExp('\\.t-' + t.id + '\\{'))
  for (const p of PALETTE) assert.match(SITUS_CSS, new RegExp('\\.p-' + p.id + '\\{'))
})

test('only stewards of a public lembaga edit its Situs, and no block carries HTML or script', async () => {
  const w = world()
  try {
    assert.equal((await w.call(w.visitor.token, '/v1/groups/' + w.g.id + '/situs', { name: 'sanggar-fixture' })).status, 403)
    assert.equal((await w.call(w.member.token, '/v1/groups/' + w.g.id + '/situs', { name: 'sanggar-fixture' })).status, 403, 'a member is not a steward')
    assert.equal((await w.call(null, '/v1/groups/' + w.g.id + '/situs/state')).status, 401)
    const saved = await w.call(w.steward.token, '/v1/groups/' + w.g.id + '/situs', { name: 'sanggar-fixture', config: config() })
    assert.equal(saved.status, 200)
    assert.equal(saved.body.name, 'sanggar-fixture')
    assert.equal(saved.body.active, false)
    const bad = { ...config(), blocks: [{ id: 'x', type: 'tentang', html: '<script>alert(1)</script>' }] }
    assert.equal((await w.call(w.steward.token, '/v1/groups/' + w.g.id + '/situs', { config: bad })).status, 400)
    assert.equal((await w.call(w.steward.token, '/v1/groups/' + w.g.id + '/situs', { config: { ...config(), theme: { primary: '#ff00ff', accent: 'kunyit', fonts: 'geist' } } })).status, 400, 'colours come from the palette only')
    assert.throws(() => validConfig({ ...config(), navigation: [{ block: 'nowhere', label: 'X' }] }), /Navigasi/)
    assert.throws(() => validConfig({ ...config(), blocks: [{ id: 'a', type: 'hero' }, { id: 'b', type: 'hero' }] }), /satu blok pembuka/)
    // A hidden-private lembaga has no Situs.
    const secret = w.groups.create(w.steward.actor.id, 'Lembaga tertutup fixture', 'x', 'institution', 'hidden-private')
    assert.equal((await w.call(w.steward.token, '/v1/groups/' + secret.id + '/situs', { name: 'tertutup-fixture' })).status, 400)
    assert.equal((await w.call(w.visitor.token, '/v1/groups/' + secret.id + '/situs')).status, 404)
  } finally {
    w.s.close()
  }
})

test('address names follow the handle rules and the one shared reserved list', () => {
  const w = world()
  try {
    for (const name of ['situs', 'www', 'pds', 'api', 'aksara', 'wiki', 'kios', 'admin']) {
      assert.ok(RESERVED_LABELS.has(name), name)
      assert.throws(() => w.situs.save(w.steward.actor.id, w.g.id, { name }), /dipakai oleh sistem/, name)
    }
    for (const name of ['ab', '-abc', 'abc-', 'a.b', 'a--b', 'Sanggar Fixture', 'x'.repeat(21)]) assert.throws(() => w.situs.save(w.steward.actor.id, w.g.id, { name }), /Nama/, name)
    w.situs.save(w.steward.actor.id, w.g.id, { name: 'Sanggar-Fixture' })
    assert.equal(w.situs.state(w.steward.actor.id, w.g.id).name, 'sanggar-fixture', 'lowercased like a handle')
    const other = w.groups.create(w.steward.actor.id, 'Yayasan Fixture', 'x', 'institution', 'public')
    assert.throws(() => w.situs.save(w.steward.actor.id, other.id, { name: 'sanggar-fixture' }), /sudah dipakai/)
    assert.equal(w.situs.state(w.steward.actor.id, other.id).suggestedName, 'yayasan-fixture')
  } finally {
    w.s.close()
  }
})

test('only the operator switches situs_aktif; without it stewards draft and preview but cannot publish', async () => {
  const w = world()
  try {
    w.post(w.steward.actor.id, w.open.id, 'Latihan tari sore ini (fixture).')
    await w.call(w.steward.token, '/v1/groups/' + w.g.id + '/situs', { name: 'sanggar-fixture', config: config() })
    const refused = await w.call(w.steward.token, '/v1/groups/' + w.g.id + '/situs/publish', {})
    assert.equal(refused.status, 403)
    assert.match(refused.body.error, /belum diaktifkan/)
    const preview = await w.call(w.steward.token, '/v1/situs/sanggar-fixture/page?versi=draf')
    assert.equal(preview.status, 200)
    assert.match(preview.type, /text\/html/)
    assert.match(preview.text, /Pratinjau draf/)
    assert.equal((await w.call(w.visitor.token, '/v1/situs/sanggar-fixture/page?versi=draf')).status, 404, 'the draft is for stewards only')
    assert.equal((await w.call(null, '/v1/situs/sanggar-fixture/page')).status, 404, 'nothing published yet')
    assert.equal((await w.call(w.steward.token, '/v1/groups/' + w.g.id + '/situs/active', { active: true })).status, 403, 'a steward cannot activate')
    assert.equal((await w.call(w.visitor.token, '/v1/groups/' + w.g.id + '/situs/active', { active: true })).status, 403)
    const on = await w.call(w.admin.token, '/v1/groups/' + w.g.id + '/situs/active', { active: true })
    assert.equal(on.status, 200)
    assert.equal(on.body.active, true)
    assert.equal((await w.call(w.steward.token, '/v1/groups/' + w.g.id + '/situs', { name: 'nama-baru' })).status, 409, 'the name is fixed once active')
    assert.equal((await w.call(w.steward.token, '/v1/groups/' + w.g.id + '/situs/publish', {})).status, 200)
    // Turning activation off stops new publishing but keeps the published page.
    await w.call(w.admin.token, '/v1/groups/' + w.g.id + '/situs/active', { active: false })
    assert.equal((await w.call(null, '/v1/situs/sanggar-fixture/page')).status, 200)
    assert.equal((await w.call(w.steward.token, '/v1/groups/' + w.g.id + '/situs/publish', {})).status, 403)
  } finally {
    w.s.close()
  }
})

test('publish makes a new version each time; unpublish takes the page down; an old version comes back as the draft', async () => {
  const w = world()
  try {
    w.post(w.steward.actor.id, w.open.id, 'Pentas pertama (fixture).')
    w.situs.save(w.steward.actor.id, w.g.id, { name: 'sanggar-fixture', config: config() })
    w.situs.setActive(w.admin.actor.id, w.g.id, true)
    assert.equal(w.situs.publish(w.steward.actor.id, w.g.id).published, 1)
    w.situs.save(w.steward.actor.id, w.g.id, { config: { ...config(), template: 'lembaga' } })
    const draftPage = await w.call(w.steward.token, '/v1/situs/sanggar-fixture/page?versi=draf')
    assert.match(draftPage.text, /class="t-kampus/)
    assert.match((await w.call(null, '/v1/situs/sanggar-fixture/page')).text, /class="t-poster/, 'readers see the published version, not the draft')
    const second = w.situs.publish(w.steward.actor.id, w.g.id)
    assert.equal(second.published, 2)
    assert.deepEqual(second.versions.map((v: { version: number }) => v.version), [2, 1])
    assert.match((await w.call(null, '/v1/situs/sanggar-fixture/page')).text, /class="t-kampus/)
    w.situs.restore(w.steward.actor.id, w.g.id, 1)
    assert.equal(w.situs.state(w.steward.actor.id, w.g.id).draft.template, 'editorial')
    assert.equal((await w.call(w.visitor.token, '/v1/groups/' + w.g.id + '/situs/unpublish', {})).status, 403)
    assert.equal((await w.call(w.steward.token, '/v1/groups/' + w.g.id + '/situs/unpublish', {})).status, 200)
    assert.equal((await w.call(null, '/v1/situs/sanggar-fixture/page')).status, 404)
    assert.deepEqual((await w.call(null, '/v1/situs/sanggar-fixture')).body, { groupId: w.g.id, published: false })
    // The operator may take a page down too.
    w.situs.publish(w.steward.actor.id, w.g.id)
    w.situs.unpublish(w.admin.actor.id, w.g.id)
    assert.equal((await w.call(null, '/v1/situs/sanggar-fixture/page')).status, 404)
  } finally {
    w.s.close()
  }
})

test('private community content never appears, checked at save, at publish and at every view', async () => {
  const w = world()
  try {
    const pub = w.post(w.member.actor.id, w.open.id, 'Kegiatan terbuka fixture. Semua boleh baca.', { photo: true })
    const members = w.post(w.member.actor.id, w.listed.id, 'Catatan anggota fixture.', { photo: true })
    const secret = w.post(w.member.actor.id, w.hidden.id, 'Rahasia fixture.', { photo: true })
    const warned = w.post(w.member.actor.id, w.open.id, 'Peringatan fixture.', { warning: 'Isi sensitif' })
    w.s.run("UPDATE communities SET admission='open' WHERE id=?", w.open.id)
    w.s.join(w.visitor.actor.id, w.open.id)
    w.post(w.visitor.actor.id, w.open.id, 'Tulisan orang luar fixture.')
    const before = w.situs.pictures(w.g.id).map((p) => p.id)
    assert.deepEqual(before, [pub.photo], 'only photos of public posts by members are offered')
    assert.throws(() => w.situs.save(w.steward.actor.id, w.g.id, { name: 'sanggar-fixture', config: config([`media:${members.photo}`]) }), /posting publik/)
    assert.throws(() => w.situs.save(w.steward.actor.id, w.g.id, { name: 'sanggar-fixture', config: config([`media:${secret.photo}`]) }), /posting publik/)
    assert.throws(() => w.situs.save(w.steward.actor.id, w.g.id, { cover: secret.photo }), /posting publik/)
    w.situs.save(w.steward.actor.id, w.g.id, { name: 'sanggar-fixture', config: config([`media:${pub.photo}`]), cover: pub.photo })
    w.situs.setActive(w.admin.actor.id, w.g.id, true)
    w.situs.publish(w.steward.actor.id, w.g.id)
    const html = (await w.call(null, '/v1/situs/sanggar-fixture/page')).text
    assert.match(html, /Kegiatan terbuka fixture/)
    assert.match(html, new RegExp('/v1/media/' + pub.photo))
    assert.match(html, /Ruang terbuka fixture/)
    for (const hiddenText of ['Catatan anggota fixture', 'Rahasia fixture', 'Ruang anggota fixture', 'Ruang rahasia fixture', 'Peringatan fixture', 'Tulisan orang luar fixture', members.photo!, secret.photo!])
      assert.ok(!html.includes(hiddenText), hiddenText)
    const stored = w.s.get<{ snapshot: string }>('SELECT snapshot FROM situs_versions WHERE group_id=?', w.g.id)!.snapshot
    for (const hiddenText of ['Catatan anggota', 'Rahasia', 'Ruang anggota', 'Ruang rahasia', members.photo!, secret.photo!]) assert.ok(!stored.includes(hiddenText), 'snapshot: ' + hiddenText)
    assert.ok(!stored.includes(warned.post.id))

    // After publishing: the post is hidden, so it drops out of the page and its photo with it, without a republish.
    w.s.hidePost(w.steward.actor.id, pub.post.id)
    const after = (await w.call(null, '/v1/situs/sanggar-fixture/page')).text
    assert.ok(!after.includes('Kegiatan terbuka fixture'))
    assert.ok(!after.includes(pub.photo!))
    // The open room turns private: its name leaves the page too.
    w.s.run("UPDATE communities SET visibility='listed-private' WHERE id=?", w.open.id)
    assert.ok(!(await w.call(null, '/v1/situs/sanggar-fixture/page')).text.includes('Ruang terbuka fixture'))
    // The lembaga turns hidden-private: the page is gone.
    w.s.run("UPDATE groups SET visibility='hidden-private' WHERE id=?", w.g.id)
    assert.equal((await w.call(null, '/v1/situs/sanggar-fixture/page')).status, 404)
    assert.equal((await w.call(null, '/v1/situs/sanggar-fixture')).status, 404)
  } finally {
    w.s.close()
  }
})

test('an edited post leaves the page until the next publish, and offers stay in the Kios block only', async () => {
  const w = world()
  try {
    const p = w.post(w.member.actor.id, w.open.id, 'Teks pertama fixture.')
    const o = new Offerings(w.s).create(w.member.actor.id, { communityId: w.open.id, text: 'Noken fixture.', content: { title: 'Noken fixture' }, kind: 'offer', price: 150000, unit: 'buah', requestKey: randomUUID() })
    w.kios.set(w.steward.actor.id, { kind: 'group', id: w.g.id }, { open: true, acceptRules: true, whatsapp: '081234567890' })
    w.situs.save(w.steward.actor.id, w.g.id, { name: 'sanggar-fixture', config: { ...config(), blocks: [...config().blocks, { id: 'kios', type: 'kios' }] } })
    w.situs.setActive(w.admin.actor.id, w.g.id, true)
    w.situs.publish(w.steward.actor.id, w.g.id)
    const html = (await w.call(null, '/v1/situs/sanggar-fixture/page')).text
    assert.match(html, /Teks pertama fixture/)
    assert.match(html, /Noken fixture/)
    assert.match(html, /Rp150\.000/)
    assert.match(html, /wa\.me\/6281234567890/)
    assert.equal(html.match(/Noken fixture/g)!.length, 1, 'the offer is not also an activity')
    w.s.run("UPDATE posts SET text='Teks kedua fixture.',revision=revision+1 WHERE id=?", p.post.id)
    const after = (await w.call(null, '/v1/situs/sanggar-fixture/page')).text
    assert.ok(!after.includes('Teks pertama fixture'))
    assert.ok(!after.includes('Teks kedua fixture'), 'the new text waits for a publish')
    w.s.run("UPDATE offerings SET status='withdrawn' WHERE post_id=?", o.id)
    assert.ok(!(await w.call(null, '/v1/situs/sanggar-fixture/page')).text.includes('Noken fixture'))
  } finally {
    w.s.close()
  }
})

test('the page escapes what the lembaga wrote and carries no script or inline style', async () => {
  const w = world()
  try {
    w.s.run("UPDATE groups SET title=?,description=? WHERE id=?", 'Sanggar <script>alert(1)</script> fixture', '"><img src=x onerror=alert(1)>', w.g.id)
    w.lembaga.setProfile(w.steward.actor.id, w.g.id, { about: 'Paragraf satu <b>tebal</b>.\n\nParagraf dua.', contacts: [{ label: 'Surel', value: 'halo@sanggar.example' }, { label: 'Telepon', value: '+62 812 3456 7890' }, { label: 'Catatan', value: 'javascript:alert(1)' }], website: 'https://sanggar.example' })
    w.situs.save(w.steward.actor.id, w.g.id, { name: 'sanggar-fixture', config: config() })
    const page = w.situs.page('sanggar-fixture', { draft: true, actorId: w.steward.actor.id })
    const html = renderSitus(page, { origin: 'https://situs.example', canonical: 'https://situs.example/situs/sanggar-fixture', siteName: 'etnos', styleVersion: 'x' })
    assert.ok(!/<script/i.test(html))
    assert.ok(!/<[^>]*\son[a-z]+=/i.test(html.replace(/"[^"]*"/g, '""')), 'no event handler attributes')
    assert.ok(!/ style=/i.test(html), 'no inline styles, so the CSP needs no unsafe-inline')
    assert.ok(!html.includes('href="javascript:'))
    assert.match(html, /Sanggar &lt;script&gt;alert\(1\)&lt;\/script&gt; fixture/)
    assert.match(html, /&lt;b&gt;tebal&lt;\/b&gt;/)
    assert.match(html, /href="mailto:halo@sanggar\.example"/)
    assert.match(html, /href="tel:\+6281234567890"/)
    assert.match(html, /Bagian dari etnos/)
    assert.match(html, /href="https:\/\/situs\.example\/groups\//, 'the link back to the lembaga page')
    assert.match(html, /<meta name="robots" content="noindex, nofollow">/, 'a draft is never indexed')
  } finally {
    w.s.close()
  }
})

test('export gives situs.yaml and lembaga.yaml that read back and match their schemas', async () => {
  const w = world()
  try {
    const pub = w.post(w.member.actor.id, w.open.id, 'Foto pentas (fixture).', { photo: true })
    w.lembaga.setProfile(w.steward.actor.id, w.g.id, { about: 'Tentang sanggar fixture.', contacts: [{ label: 'Surel', value: 'halo@sanggar.example' }, { label: 'Instagram', value: 'https://instagram.example/sanggar' }, { label: 'Kantor', value: 'Jalan Fixture 1' }], website: 'https://sanggar.example' })
    w.situs.save(w.steward.actor.id, w.g.id, { name: 'sanggar-fixture', config: config([`media:${pub.photo}`]), cover: pub.photo, communities: [w.open.id] })
    assert.equal((await w.call(w.visitor.token, '/v1/groups/' + w.g.id + '/situs/export')).status, 403)
    const files = (await w.call(w.steward.token, '/v1/groups/' + w.g.id + '/situs/export')).body
    const situs = parse(files.situs) as Record<string, unknown>,
      lembaga = parse(files.lembaga) as Record<string, any>
    assert.deepEqual(check(situsSchema, situs), [])
    assert.deepEqual(check(lembagaSchema, lembaga), [])
    assert.equal(situs.name, 'sanggar-fixture')
    assert.equal(lembaga.name, 'Sanggar Fixture')
    assert.deepEqual(lembaga.contacts.email, ['halo@sanggar.example'])
    assert.deepEqual(lembaga.contacts.links.map((l: { url: string }) => l.url), ['https://sanggar.example/', 'https://instagram.example/sanggar'])
    assert.deepEqual(lembaga.contacts.other, [{ label: 'Kantor', value: 'Jalan Fixture 1' }])
    assert.equal(lembaga.cover.ref, 'media:' + pub.photo)
    assert.equal(lembaga.cover.url, 'https://situs.example/v1/media/' + pub.photo)
    assert.deepEqual(lembaga.communities, [w.open.id])
    assert.ok(!files.lembaga.includes(w.hidden.id) && !files.lembaga.includes('Ruang rahasia'))
  } finally {
    w.s.close()
  }
})

test('the subdomain dispatcher is off by default, passes the DID file to the identity host and 404s reserved names', async () => {
  const calls: string[] = []
  const deps = (over: Partial<DispatchDeps> = {}): DispatchDeps => ({
    enabled: true,
    zone: 'etnos.space',
    origin: 'https://etnos.space',
    identity: async (r) => { calls.push('identity ' + new URL(r.url).host); return new Response('did:plc:fixture') },
    page: async (name) => { calls.push('page ' + name); return name === 'sanggar-fixture' ? new Response('<html>situs</html>') : null },
    lembaga: async (name) => { calls.push('lembaga ' + name); return name === 'yayasan-fixture' ? 'group-fixture' : null },
    css: () => new Response('css'),
    asset: async (p) => new Response('font ' + p),
    image: async (p) => new Response('image ' + p),
    ...over,
  })
  const go = (url: string, over?: Partial<DispatchDeps>, init?: RequestInit) => dispatchSubdomain(new Request(url, init), deps(over))
  assert.equal(await go('https://sanggar-fixture.etnos.space/', { enabled: false }), null, 'off: the caller handles the host as before')
  assert.equal(await go('https://etnos.space/'), null, 'the main host is not a subdomain')
  assert.equal(await go('https://other.example/'), null)

  calls.length = 0
  const did = (await go('https://someone.etnos.space/.well-known/atproto-did'))!
  assert.equal(await did.text(), 'did:plc:fixture')
  assert.deepEqual(calls, ['identity someone.etnos.space'], 'the DID file goes to the identity host and nothing else runs')
  assert.equal((await go('https://someone.etnos.space/.well-known/atproto-did', { identity: undefined }))!.status, 404)

  for (const name of ['pds', 'api', 'situs', 'aksara', 'admin']) assert.equal((await go(`https://${name}.etnos.space/`))!.status, 404, name)
  const www = (await go('https://www.etnos.space/wiki?q=1'))!
  assert.equal(www.status, 301)
  assert.equal(www.headers.get('location'), 'https://etnos.space/wiki?q=1')
  assert.equal((await go('https://a.b.etnos.space/'))!.status, 404, 'only first-level names')
  assert.equal((await go('https://x.etnos.space/'))!.status, 404, 'too short to be a name')

  assert.equal(await (await go('https://sanggar-fixture.etnos.space/'))!.text(), '<html>situs</html>')
  const fallback = (await go('https://yayasan-fixture.etnos.space/'))!
  assert.equal(fallback.status, 302)
  assert.equal(fallback.headers.get('location'), 'https://etnos.space/groups/group-fixture')
  assert.equal((await go('https://nobody-fixture.etnos.space/'))!.status, 404)
  assert.equal((await go('https://sanggar-fixture.etnos.space/v1/me'))!.status, 404, 'the API is not reachable there')
  assert.equal((await go('https://sanggar-fixture.etnos.space/situs/other'))!.status, 404)
  assert.equal((await go('https://sanggar-fixture.etnos.space/', undefined, { method: 'POST', body: 'x' }))!.status, 405)
  assert.equal(await (await go('https://sanggar-fixture.etnos.space/situs/_/situs.css'))!.text(), 'css')
  assert.equal(await (await go('https://sanggar-fixture.etnos.space/fonts/situs/geist.woff2'))!.text(), 'font /fonts/situs/geist.woff2')
  const id = randomUUID()
  assert.equal(await (await go('https://sanggar-fixture.etnos.space/v1/media/' + id))!.text(), 'image /v1/media/' + id)
})

test('a published page on a subdomain names that host as its canonical address', async () => {
  const w = world()
  try {
    w.situs.save(w.steward.actor.id, w.g.id, { name: 'sanggar-fixture', config: config() })
    w.situs.setActive(w.admin.actor.id, w.g.id, true)
    w.situs.publish(w.steward.actor.id, w.g.id)
    assert.match((await w.call(null, '/v1/situs/sanggar-fixture/page')).text, /rel="canonical" href="https:\/\/situs\.example\/situs\/sanggar-fixture"/)
    assert.match((await w.call(null, '/v1/situs/sanggar-fixture/page?alamat=sub')).text, /rel="canonical" href="https:\/\/sanggar-fixture\.situs\.example\/"/)
  } finally {
    w.s.close()
  }
})

test('short-name suggestions cut at word boundaries and never chop mid-word', async () => {
  const { suggestName, suggestNames } = await import('../src/situs/situs.ts')
  assert.equal(suggestName('Dinas Kehutanan Kabupaten Jayapura'), 'dinas-kehutanan')
  assert.equal(suggestName('Yayasan Pusaka Bentala Rakyat'), 'yayasan-pusaka')
  assert.equal(suggestName('Sanggar Fixture'), 'sanggar-fixture')
  const pusaka = suggestNames('Yayasan Pusaka Bentala Rakyat')
  assert.ok(pusaka.includes('yayasan-pusaka') && pusaka.includes('pusaka-bentala') && pusaka.includes('pusaka'), JSON.stringify(pusaka))
  const dishut = suggestNames('Dinas Kehutanan Kabupaten Jayapura')
  assert.ok(!dishut.some((s) => s.includes('kabu')), 'never truncates mid-word: ' + JSON.stringify(dishut))
  assert.ok(dishut.includes('dinas-kehutanan') && dishut.includes('kehutanan-jayapura'), JSON.stringify(dishut))
})

test('unified namespace refuses AT handles locally and remotely, fails closed, and supports operator rename', async () => {
  const w = world()
  try {
    // A local enrolled actor whose handle is under etnos.space reserves that name.
    w.s.provision('did:web:person1.example', 'yose-fixture.etnos.space')
    assert.throws(() => w.situs.save(w.steward.actor.id, w.g.id, { name: 'yose-fixture' }), /akun etnos/)

    // Remote identity host check through API options: taken -> 409, unreachable -> 503 (fail-closed), free -> 200.
    let remoteState: Record<string, boolean | null> = { 'taken-on-host': true, 'outage-name': null }
    const handler = api(w.s, { stewardDid: w.admin.actor.did, handleTaken: async (label) => (label in remoteState ? remoteState[label] : false) })
    const callApi = async (token: string | null, path: string, body?: unknown) => {
      const r = await handler(new Request(w.s.base + path, body === undefined ? { headers: token ? { authorization: 'Bearer ' + token } : {} } : { method: 'POST', headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), 'content-type': 'application/json' }, body: JSON.stringify(body) }))
      return { status: r.status, body: await r.json().catch(() => null) }
    }

    assert.deepEqual((await callApi(null, '/v1/situs/available?name=pusaka')).body, { ok: true, available: true, label: 'pusaka', handle: 'pusaka.etnos.space' })
    const takenAvail = await callApi(null, '/v1/situs/available?name=taken-on-host')
    assert.equal(takenAvail.status, 200)
    assert.equal(takenAvail.body.available, false)
    assert.match(takenAvail.body.reason, /akun etnos/)
    // scope=situs (used by the identity host) skips actor/host checks so there is never a circular call.
    const situsScope = await callApi(null, '/v1/situs/available?name=taken-on-host&scope=situs')
    assert.equal(situsScope.status, 200)
    assert.equal(situsScope.body.available, true)
    const outageAvail = await callApi(null, '/v1/situs/available?name=outage-name')
    assert.equal(outageAvail.status, 503)

    // Saving a Situs draft enforces remote handle check and fails closed on outage.
    assert.equal((await callApi(w.steward.token, '/v1/groups/' + w.g.id + '/situs', { name: 'taken-on-host', config: config() })).status, 409)
    assert.equal((await callApi(w.steward.token, '/v1/groups/' + w.g.id + '/situs', { name: 'outage-name', config: config() })).status, 503)
    const okSave = await callApi(w.steward.token, '/v1/groups/' + w.g.id + '/situs', { name: 'pusaka', config: config() })
    assert.equal(okSave.status, 200)
    assert.equal(okSave.body.name, 'pusaka')
    // Now scope=situs reports pusaka as taken (so the identity host will refuse account signup for pusaka.etnos.space).
    assert.equal((await callApi(null, '/v1/situs/available?name=pusaka&scope=situs')).body.available, false)
    // Same group checking its own draft name sees it as available.
    assert.equal((await callApi(null, '/v1/situs/available?name=pusaka&groupId=' + w.g.id)).body.available, true)

    // Activate & publish, then verify steward cannot rename but operator can (still enforcing host uniqueness).
    await callApi(w.admin.token, '/v1/groups/' + w.g.id + '/situs/active', { active: true })
    await callApi(w.steward.token, '/v1/groups/' + w.g.id + '/situs/publish', {})
    assert.equal((await callApi(w.steward.token, '/v1/groups/' + w.g.id + '/situs/rename', { name: 'pusaka-baru' })).status, 403)
    assert.equal((await callApi(w.admin.token, '/v1/groups/' + w.g.id + '/situs/rename', { name: 'taken-on-host' })).status, 409)
    const renamed = await callApi(w.admin.token, '/v1/groups/' + w.g.id + '/situs/rename', { name: 'pusaka-baru' })
    assert.equal(renamed.status, 200)
    assert.equal(renamed.body.name, 'pusaka-baru')
    assert.equal(renamed.body.draft.name, 'pusaka-baru')
    // Old name is released and new name serves the published Situs immediately.
    assert.equal((await callApi(null, '/v1/situs/available?name=pusaka&scope=situs')).body.available, true)
    assert.equal((await callApi(null, '/v1/situs/available?name=pusaka-baru&scope=situs')).body.available, false)
    assert.equal((await w.call(null, '/v1/situs/pusaka/page')).status, 404)
    assert.equal((await w.call(null, '/v1/situs/pusaka-baru/page')).status, 200)
  } finally {
    w.s.close()
  }
})

test('custom hostname validation, Cloudflare for SaaS reconciliation, API lifecycle and edge routing', async () => {
  const { checkCustomHostname, cloudflareSaas } = await import('../src/situs/situs-domains.ts')
  // Validation boundaries.
  assert.deepEqual(checkCustomHostname(' https://Situs.STTK.ac.id/ ', 'etnos.space'), { ok: true, hostname: 'situs.sttk.ac.id' })
  assert.deepEqual(checkCustomHostname('pusaka.or.id.', 'etnos.space'), { ok: true, hostname: 'pusaka.or.id' })
  for (const bad of ['', 'localhost', '127.0.0.1', 'foo.local', 'a.workers.dev', 'etnos.space', 'pusaka.etnos.space', 'bad host.id', 'no-tld', '-bad.id', 'bad-.id', 'site.id:8080', 'site.id/path']) {
    assert.equal(checkCustomHostname(bad, 'etnos.space').ok, false, bad)
  }

  // Cloudflare for SaaS adapter: create, 1406 duplicate reconciliation, lookup, delete (404 idempotent).
  const cfCalls: string[] = []
  let cfStatus: 'pending' | 'active' = 'pending'
  let dupOnce = true
  const saas = cloudflareSaas({
    zoneId: 'zone-fixture',
    apiToken: 'token-fixture',
    fetcher: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      const method = init?.method ?? 'GET'
      cfCalls.push(`${method} ${url.pathname}${url.search}`)
      if (method === 'POST') {
        const body = JSON.parse(String(init?.body))
        if (dupOnce && body.hostname === 'dup.lembaga.or.id') {
          dupOnce = false
          return Response.json({ success: false, errors: [{ code: 1406, message: 'already exists' }] }, { status: 409 })
        }
        return Response.json({
          success: true,
          result: {
            id: 'cf-' + body.hostname,
            hostname: body.hostname,
            status: cfStatus,
            ssl: { status: cfStatus },
            ownership_verification: { name: '_cf-custom-hostname.' + body.hostname, value: 'verify-tok' },
          },
        })
      }
      if (method === 'GET' && url.searchParams.has('hostname')) {
        const h = url.searchParams.get('hostname')!
        return Response.json({ success: true, result: [{ id: 'cf-' + h, hostname: h, status: cfStatus, ssl: { status: cfStatus }, ownership_verification: { name: '_cf.' + h, value: 'v2' } }] })
      }
      if (method === 'GET') {
        const id = url.pathname.split('/').pop()!
        const h = id.replace(/^cf-/, '')
        return Response.json({ success: true, result: { id, hostname: h, status: cfStatus, ssl: { status: cfStatus }, ownership_verification: { name: '_cf.' + h, value: 'v2' } } })
      }
      if (method === 'DELETE') return new Response(null, { status: 404 })
      return new Response('unexpected', { status: 400 })
    }) as typeof fetch,
  })
  const reconciled = await saas.create('dup.lembaga.or.id')
  assert.equal(reconciled.id, 'cf-dup.lembaga.or.id')
  assert.equal(reconciled.txtValue, 'v2')

  // End-to-end API lifecycle on a node with Cloudflare for SaaS wired in.
  const w = world()
  try {
    const handler = api(w.s, { stewardDid: w.admin.actor.did, situsSaas: saas, situsCnameTarget: 'situs.etnos.space' })
    const callApi = async (token: string | null, path: string, body?: unknown) => {
      const r = await handler(new Request(w.s.base + path, body === undefined ? { headers: token ? { authorization: 'Bearer ' + token } : {} } : { method: 'POST', headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), 'content-type': 'application/json' }, body: JSON.stringify(body) }))
      const text = await r.text()
      let parsed: any = null
      try { parsed = JSON.parse(text) } catch { /* HTML */ }
      return { status: r.status, body: parsed, text }
    }
    w.post(w.member.actor.id, w.open.id, 'Kabar lembaga untuk domain sendiri (fixture).')
    await callApi(w.steward.token, '/v1/groups/' + w.g.id + '/situs', { name: 'sanggar-fixture', config: config() })
    // Refused before Situs is active.
    assert.equal((await callApi(w.steward.token, '/v1/groups/' + w.g.id + '/situs/domain', { hostname: 'situs.sanggar.or.id' })).status, 403)
    await callApi(w.admin.token, '/v1/groups/' + w.g.id + '/situs/active', { active: true })
    // Unauthorized visitor/member cannot connect a domain.
    assert.equal((await callApi(w.member.token, '/v1/groups/' + w.g.id + '/situs/domain', { hostname: 'situs.sanggar.or.id' })).status, 403)
    // Steward connects custom domain.
    const connected = await callApi(w.steward.token, '/v1/groups/' + w.g.id + '/situs/domain', { hostname: 'situs.sanggar.or.id' })
    assert.equal(connected.status, 200)
    assert.equal(connected.body.customDomain.hostname, 'situs.sanggar.or.id')
    assert.equal(connected.body.customDomain.status, 'pending')
    assert.equal(connected.body.customDomain.cnameTarget, 'situs.etnos.space')
    assert.equal(connected.body.customDomain.txtValue, 'verify-tok')
    // Another lembaga cannot hijack the same custom domain.
    const other = w.groups.create(w.steward.actor.id, 'Yayasan Lain Fixture', 'x', 'institution', 'public')
    await callApi(w.steward.token, '/v1/groups/' + other.id + '/situs', { name: 'yayasan-lain', config: config() })
    await callApi(w.admin.token, '/v1/groups/' + other.id + '/situs/active', { active: true })
    assert.equal((await callApi(w.steward.token, '/v1/groups/' + other.id + '/situs/domain', { hostname: 'situs.sanggar.or.id' })).status, 409)

    // Refresh status once Cloudflare marks hostname + SSL active.
    cfStatus = 'active'
    const checked = await callApi(w.steward.token, '/v1/groups/' + w.g.id + '/situs/domain/check', {})
    assert.equal(checked.status, 200)
    assert.equal(checked.body.customDomain.status, 'active')

    // Unpublished Situs: lookup finds groupId (so edge redirects to /groups/:id), /page returns 404.
    assert.deepEqual((await callApi(null, '/v1/situs-host/situs.sanggar.or.id')).body, { groupId: w.g.id, name: 'sanggar-fixture', published: false, status: 'active' })
    assert.equal((await callApi(null, '/v1/situs-host/situs.sanggar.or.id/page')).status, 404)

    // Publish: /v1/situs-host/:host/page renders HTML with canonical https://situs.sanggar.or.id/.
    await callApi(w.steward.token, '/v1/groups/' + w.g.id + '/situs/publish', {})
    const html = await callApi(null, '/v1/situs-host/situs.sanggar.or.id/page')
    assert.equal(html.status, 200)
    assert.match(html.text, /rel="canonical" href="https:\/\/situs\.sanggar\.or\.id\/"/)
    assert.match(html.text, /Kabar lembaga untuk domain sendiri/)

    // Edge dispatcher routes custom host strictly to Situs assets and /, blocks /v1 and /.well-known, and returns null for unknown hosts.
    const ddeps: DispatchDeps = {
      enabled: true,
      zone: 'etnos.space',
      origin: 'https://etnos.space',
      page: async () => null,
      lembaga: async () => null,
      customHost: {
        lookup: async (h) => (h === 'situs.sanggar.or.id' ? { groupId: w.g.id, published: true } : h === 'draft.sanggar.or.id' ? { groupId: w.g.id, published: false } : null),
        page: async (h) => (h === 'situs.sanggar.or.id' ? new Response('<html>custom</html>') : null),
      },
      css: () => new Response('css'),
      asset: async (p) => new Response('font ' + p),
      image: async (p) => new Response('img ' + p),
    }
    assert.equal(await (await dispatchSubdomain(new Request('https://situs.sanggar.or.id/'), ddeps))!.text(), '<html>custom</html>')
    assert.equal(await (await dispatchSubdomain(new Request('https://situs.sanggar.or.id/situs/_/situs.css'), ddeps))!.text(), 'css')
    assert.equal((await dispatchSubdomain(new Request('https://situs.sanggar.or.id/v1/me'), ddeps))!.status, 404)
    assert.equal((await dispatchSubdomain(new Request('https://situs.sanggar.or.id/.well-known/atproto-did'), ddeps))!.status, 404)
    assert.equal((await dispatchSubdomain(new Request('https://situs.sanggar.or.id/', { method: 'POST', body: 'x' }), ddeps))!.status, 405)
    const draftRedirect = (await dispatchSubdomain(new Request('https://draft.sanggar.or.id/'), ddeps))!
    assert.equal(draftRedirect.status, 302)
    assert.equal(draftRedirect.headers.get('location'), 'https://etnos.space/groups/' + w.g.id)
    assert.equal(await dispatchSubdomain(new Request('https://unregistered.example/'), ddeps), null, 'unknown external host falls through')

    // Turning lembaga hidden-private immediately hides the custom domain everywhere.
    w.s.run("UPDATE groups SET visibility='hidden-private' WHERE id=?", w.g.id)
    assert.equal((await callApi(null, '/v1/situs-host/situs.sanggar.or.id')).status, 404)
    assert.equal((await callApi(null, '/v1/situs-host/situs.sanggar.or.id/page')).status, 404)
    w.s.run("UPDATE groups SET visibility='public' WHERE id=?", w.g.id)

    // Remove custom domain cleanly.
    const removed = await callApi(w.steward.token, '/v1/groups/' + w.g.id + '/situs/domain/remove', {})
    assert.equal(removed.status, 200)
    assert.equal(removed.body.customDomain, null)
    assert.equal((await callApi(null, '/v1/situs-host/situs.sanggar.or.id')).status, 404)
    assert.ok(cfCalls.some((c) => c.startsWith('DELETE ')))
  } finally {
    w.s.close()
  }
})

test('first-run readiness tracks public logo, about, contacts, 3 photos and 1 event, and SITUS_CSS uses the 4-token shape grammar (B3)', () => {
  const w = world()
  try {
    // 1. Bare lembaga starts at 0/5 readiness.
    const empty = w.situs.state(w.steward.actor.id, w.g.id).readiness
    assert.equal(empty.done, 0)
    assert.equal(empty.total, 5)
    assert.equal(empty.ready, false)

    // 2. Private-community photos and private events must never count toward Situs readiness.
    for (let i = 0; i < 3; i++) w.post(w.steward.actor.id, w.hidden.id, 'Foto rahasia ' + i, { photo: true })
    w.s.createPost(w.steward.actor.id, w.hidden.id, 'Rapat rahasia', undefined, undefined, {
      content: { title: 'Rapat rahasia', event: { startsAt: Date.parse('2026-12-20T09:00:00Z'), location: 'Rahasia' } },
    })
    const stillEmpty = w.situs.state(w.steward.actor.id, w.g.id).readiness
    assert.equal(stillEmpty.done, 0, 'private photos and private events do not satisfy Situs readiness')

    // 3. Fill profile (logo, about, contact) + 3 public photos + 1 public event.
    w.lembaga.setLogo(w.steward.actor.id, w.g.id, image)
    w.lembaga.setProfile(w.steward.actor.id, w.g.id, {
      about: 'Sanggar tari dan musik tradisional Papua.',
      contacts: [{ label: 'Surel', value: 'halo@sanggar.example' }],
    })
    for (let i = 0; i < 3; i++) w.post(w.steward.actor.id, w.open.id, 'Latihan ' + i, { photo: true })
    w.s.createPost(w.steward.actor.id, w.open.id, 'Pertunjukan bulan ini', undefined, undefined, {
      content: { title: 'Pertunjukan', event: { startsAt: Date.parse('2026-12-22T10:00:00Z'), location: 'Jayapura' } },
    })

    const full = w.situs.state(w.steward.actor.id, w.g.id).readiness
    assert.equal(full.done, 5)
    assert.equal(full.total, 5)
    assert.equal(full.ready, true)
    assert.deepEqual(full.items.map((i) => [i.key, i.done]), [
      ['logo', true],
      ['about', true],
      ['contacts', true],
      ['photos', true],
      ['event', true],
    ])

    // 4. SITUS_CSS uses the 4-token shape grammar with no stray legacy px radii.
    for (const token of ['--r-pill:999px', '--r-field:12px', '--r-card:16px', '--r-sheet:22px']) {
      assert.ok(SITUS_CSS.includes(token), 'SITUS_CSS defines ' + token)
    }
    assert.doesNotMatch(SITUS_CSS, /border-radius:(?:6|9|10|14|18|20)px/)
  } finally {
    w.s.close()
  }
})

test('comma-separated operator DIDs allow any listed operator to activate and rename Situs and refuse others', async () => {
  const s = new Etnos(':memory:', 'https://situs.example')
  try {
    const op1 = s.provision('did:web:op1.example', 'Operator 1 fixture')
    const op2 = s.provision('did:web:op2.example', 'Operator 2 fixture')
    const steward = s.provision('did:web:steward.example', 'Steward fixture')
    const visitor = s.provision('did:web:visitor.example', 'Visitor fixture')
    const rawDids = `  ${op1.actor.did} , , ${op2.actor.did} , ${op1.actor.did}  `
    const handler = api(s, { stewardDid: rawDids })
    const call = async (token: string | null, path: string, body?: unknown) => {
      const r = await handler(
        new Request(
          s.base + path,
          body === undefined
            ? { headers: token ? { authorization: 'Bearer ' + token } : {} }
            : { method: 'POST', headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), 'content-type': 'application/json' }, body: JSON.stringify(body) },
        ),
      )
      return { status: r.status, body: await r.json().catch(() => null) as Record<string, any> }
    }
    const created = await call(steward.token, '/v1/groups', { title: 'Sanggar Multi Operator', description: 'Fixture', kind: 'institution', visibility: 'public' })
    assert.equal(created.status, 200)
    const gid = created.body.id as string
    assert.equal((await call(steward.token, `/v1/groups/${gid}/situs`, { name: 'sanggar-multi', config: config() })).status, 200)

    // Non-operators (steward and visitor) cannot activate or rename.
    assert.equal((await call(steward.token, `/v1/groups/${gid}/situs/active`, { active: true })).status, 403)
    assert.equal((await call(visitor.token, `/v1/groups/${gid}/situs/active`, { active: true })).status, 403)

    // First operator activates, second operator renames and reads deployment etnos.yaml.
    const activated = await call(op1.token, `/v1/groups/${gid}/situs/active`, { active: true })
    assert.equal(activated.status, 200)
    assert.equal(activated.body.active, true)
    assert.equal((await call(steward.token, `/v1/groups/${gid}/situs/rename`, { name: 'sanggar-baru' })).status, 403)
    const renamed = await call(op2.token, `/v1/groups/${gid}/situs/rename`, { name: 'sanggar-baru' })
    assert.equal(renamed.status, 200)
    assert.equal(renamed.body.name, 'sanggar-baru')

    const yaml = await call(op2.token, '/v1/deployment/etnos-yaml')
    assert.equal(yaml.status, 200)
    assert.equal(yaml.body.file.operator.did, `${op1.actor.did}, ${op2.actor.did}`)
    assert.equal((await call(steward.token, '/v1/deployment/etnos-yaml')).status, 403)
  } finally {
    s.close()
  }
})

test('Situs publikasi links public Cetak kamus and cerita books and drops private or sensitive ones on every read', async () => {
  const { Wiki } = await import('../src/knowledge/wiki.ts')
  const w = world()
  try {
    const now = w.s.clock()
    const addCheckedWord = (communityId: string, id: string, lemma: string, sensitive = 0) => {
      const claimId = 'claim-' + id
      w.s.run('INSERT INTO claims(id,community_id,kind,subject,statement,evidence,proposer_id,state,created,settled) VALUES(?,?,?,?,?,?,?,?,?,?)',
        claimId, communityId, 'word', lemma, `"${lemma}" artinya "arti uji".`, '[]', w.steward.actor.id, 'checked', now, now)
      w.s.run('INSERT INTO kamus_entries(id,community_id,lemma,norm,gloss,pos,context,source,licence,page,state,claim_id,uses,speakers,examples,created,updated,sensitive) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        id, communityId, lemma, lemma, 'arti uji', 'kata benda', 'Alam', 'room', '', null, 'proposed', claimId, 1, 1, '[]', now, now, sensitive)
    }
    addCheckedWord(w.open.id, 'w-pub', 'tugi', 0)
    const wiki = new Wiki(w.s)
    wiki.setLive(w.steward.actor.id, w.open.id, true)
    const pubPage = wiki.create(w.steward.actor.id, w.open.id, 'Cerita danau uji (fixture)')
    wiki.propose(w.steward.actor.id, pubPage.id, null, 'Isi cerita uji.', ['https://example.org/cerita-uji'], 'id', 'lembaga uji')

    addCheckedWord(w.listed.id, 'w-listed', 'rahasialisted', 0)
    addCheckedWord(w.hidden.id, 'w-hidden', 'rahasiahidden', 0)

    const sensOnly = w.groups.createSpace(w.steward.actor.id, w.g.id, { title: 'Ruang sensitif fixture', description: 'Fixture', visibility: 'public' })
    addCheckedWord(sensOnly.id, 'w-sens', 'katadijaga', 1)

    const cfg: SitusConfig = {
      ...config(),
      blocks: [...config().blocks, { id: 'publikasi', type: 'publikasi' }],
    }
    w.situs.save(w.steward.actor.id, w.g.id, { name: 'sanggar-fixture', config: cfg })
    w.situs.setActive(w.admin.actor.id, w.g.id, true)
    w.situs.publish(w.steward.actor.id, w.g.id)

    const html = (await w.call(null, '/v1/situs/sanggar-fixture/page')).text
    assert.match(html, new RegExp(`/cetak/kamus/${w.open.id}`))
    assert.match(html, new RegExp(`/cetak/cerita/${w.open.id}`))
    assert.ok(!html.includes(`/cetak/kamus/${w.listed.id}`), 'listed-private community never gets a Cetak link')
    assert.ok(!html.includes(`/cetak/kamus/${w.hidden.id}`), 'hidden-private community never gets a Cetak link')
    assert.ok(!html.includes(`/cetak/kamus/${sensOnly.id}`), 'sensitive-only Kamus never gets a Cetak link')
    assert.ok(!/<script/i.test(html) && !/ style=/i.test(html), 'zero JS and zero inline styles preserved')

    w.s.run("UPDATE communities SET visibility='listed-private' WHERE id=?", w.open.id)
    const after = (await w.call(null, '/v1/situs/sanggar-fixture/page')).text
    assert.ok(!after.includes(`/cetak/kamus/${w.open.id}`), 'kamus link drops immediately after community turns private')
    assert.ok(!after.includes(`/cetak/cerita/${w.open.id}`), 'cerita link drops immediately after community turns private')
  } finally {
    w.s.close()
  }
})

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}
function contrast(a: string, b: string): number {
  const l1 = luminance(a)
  const l2 = luminance(b)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

test('all Situs palette colours pass WCAG AA contrast (>= 4.5:1) in light and dark themes', () => {
  for (const p of PALETTE) {
    for (const mode of ['light', 'dark'] as const) {
      const t = p[mode]
      assert.ok(contrast(t.on, t.field) >= 4.5, `${p.id}.${mode} on/field ${contrast(t.on, t.field).toFixed(2)}`)
      assert.ok(contrast(t.ink, t.tint) >= 4.5, `${p.id}.${mode} ink/tint ${contrast(t.ink, t.tint).toFixed(2)}`)
      assert.ok(contrast(t.ink, t.step) >= 4.5, `${p.id}.${mode} ink/step ${contrast(t.ink, t.step).toFixed(2)}`)
    }
  }
})

test('Situs whole-word name fitter never splits a word and keeps <= 3 lines across long names', () => {
  const names = [
    'IPMADU Jayapura',
    'Sinode Gereja Kemah Injil Kingmi di Tanah Papua',
    'Yayasan Pusaka Bentala Rakyat',
    'Universitas Cenderawasih',
    'Dewan Adat Wilayah Meepago',
    'Sanggar Tifa Pagi',
    'Kombai',
  ]
  for (const t of TEMPLATES) {
    for (const name of names) {
      const fitted = fitName(name, t.displayFont, { maxLines: 3, upper: t.id === 'poster' })
      assert.ok(fitted.lines.length >= 1 && fitted.lines.length <= 3, `${t.id}: ${name} -> ${fitted.lines.length} lines`)
      const expectedWords = (t.id === 'poster' ? name.toUpperCase() : name).split(/\s+/)
      assert.deepEqual(fitted.lines.join(' ').split(/\s+/), expectedWords, `${t.id}: words preserved for ${name}`)
      assert.match(fitted.className, /^em-\d+ cap-\d+ fill-\d+$/)
    }
  }
})

test('Situs Wilayah SVGs draw Paniai, Biak Numfor, both wilayah for contested Nabire, stay < 12 KB, and omit unknown places', () => {
  const paniaiHero = heroMapSvg(['paniai'])
  const paniaiLoc = locatorSvg(['paniai'])
  assert.ok(paniaiHero.includes('<svg') && Buffer.byteLength(paniaiHero, 'utf8') < 12288, 'paniai hero < 12 KB')
  assert.ok(paniaiLoc.includes('<svg') && Buffer.byteLength(paniaiLoc, 'utf8') < 12288, 'paniai locator < 12 KB')

  const biakRing = ringMapSvg(['biak-numfor'])
  assert.ok(biakRing.includes('r-6') && Buffer.byteLength(biakRing, 'utf8') < 12288, 'biak ring < 12 KB')

  const nabireLoc = locatorSvg(['nabire'])
  assert.match(nabireLoc, /Mee Pago.*Saireri/)
  assert.ok((nabireLoc.match(/class="w"/g) ?? []).length === 2, 'contested Nabire highlights both Mee Pago and Saireri')
  assert.ok(Buffer.byteLength(nabireLoc, 'utf8') < 12288, 'nabire locator < 12 KB')

  assert.equal(heroMapSvg(['tempat-tidak-dikenal']), '')
  assert.equal(ringMapSvg([]), '')
  assert.equal(locatorSvg(['tempat-tidak-dikenal']), '')
})

test('all 7 Situs v1 templates + legacy editorial/lembaga render with zero script/style and <= 2 preloaded fonts (<= 40 KB)', () => {
  const w = world()
  try {
    const pub = w.post(w.member.actor.id, w.open.id, 'Foto sampul uji (fixture).', { photo: true })
    const nabire = w.groups.createContext(w.admin.actor.id, { slug: 'nabire', title: 'Nabire', kind: 'place', description: 'Kabupaten Nabire (fixture).', language: 'id', aliases: [] })
    w.groups.attach(w.steward.actor.id, 'group', w.g.id, nabire.id)
    const geistSize = statSync('apps/web/public/fonts/situs/geist.woff2').size
    for (const t of TEMPLATES) {
      const cfg: SitusConfig = {
        version: 1,
        shortName: 'UNUJI',
        template: t.id,
        theme: { primary: t.id === 'poster' ? 'kunyit' : 'tanah' },
        blocks: [
          { id: 'pembuka', type: 'hero', image: 'cover' },
          { id: 'wilayah', type: 'wilayah' },
          { id: 'tentang', type: 'tentang' },
          { id: 'kontak', type: 'kontak' },
        ],
      }
      w.situs.save(w.steward.actor.id, w.g.id, { name: 'sanggar-fixture', config: cfg, cover: pub.photo })
      const page = w.situs.page('sanggar-fixture', { draft: true, actorId: w.steward.actor.id })
      const html = renderSitus(page, { origin: 'https://situs.example', canonical: 'https://sanggar-fixture.situs.example/', siteName: 'etnos', styleVersion: 'v1' })
      assert.ok(!/<script/i.test(html), t.id + ' no script')
      assert.ok(!/ style=/i.test(html), t.id + ' no inline style')
      assert.ok(!html.includes('—'), t.id + ' no em dash')
      const preloads = [...html.matchAll(/<link rel="preload" as="font" type="font\/woff2" href="\/fonts\/situs\/([^"]+)" crossorigin>/g)].map((m) => m[1])
      assert.equal(preloads.length, 2, `${t.id} preloads 2 fonts`)
      const displaySize = statSync(`apps/web/public/fonts/situs/${DISPLAY_FONT_META[t.displayFont].file}`).size
      assert.ok(geistSize + displaySize <= 40 * 1024, `${t.id} fonts <= 40 KB (${geistSize + displaySize})`)
      if (t.id === 'tanah' || t.id === 'pesisir') assert.ok(html.includes(WILAYAH_CAVEAT), t.id + ' includes caveat once')
      if (t.id === 'kampus') assert.ok(html.includes('UNUJI'), 'kampus renders shortName')
    }
    // Legacy template configs remain valid and render through mapped v1 templates.
    for (const legacy of ['editorial', 'lembaga'] as const) {
      const cfg: SitusConfig = { version: 1, template: legacy, theme: { primary: 'biru' }, blocks: [{ id: 'pembuka', type: 'hero' }, { id: 'tentang', type: 'tentang' }] }
      w.situs.save(w.steward.actor.id, w.g.id, { name: 'sanggar-fixture', config: cfg })
      const html = renderSitus(w.situs.page('sanggar-fixture', { draft: true, actorId: w.steward.actor.id }), { origin: 'https://situs.example', canonical: 'https://sanggar-fixture.situs.example/', siteName: 'etnos', styleVersion: 'v1' })
      assert.ok(!/<script/i.test(html) && !/ style=/i.test(html))
      assert.match(html, legacy === 'editorial' ? /class="t-sampul / : /class="t-kampus /)
    }
  } finally {
    w.s.close()
  }
})

test('Situs Acara drops past, hidden and private events at view time; Bahasa rotates checked licence-safe words by date', () => {
  const w = world()
  try {
    const now = w.s.clock()
    // Public upcoming event, public past event, private upcoming event.
    const upcoming = w.s.createPost(w.member.actor.id, w.open.id, 'Pertemuan mendatang (fixture).', undefined, undefined, {
      content: { title: 'Pertemuan Mendatang', event: { startsAt: now + 86400_000 * 5, location: 'Waghete' } },
    })
    w.s.createPost(w.member.actor.id, w.open.id, 'Pertemuan lewat (fixture).', undefined, undefined, {
      content: { title: 'Pertemuan Sudah Lewat', event: { startsAt: now - 86400_000 * 5, location: 'Waghete' } },
    })
    w.s.createPost(w.steward.actor.id, w.hidden.id, 'Rapat privat (fixture).', undefined, undefined, {
      content: { title: 'Rapat Rahasia', event: { startsAt: now + 86400_000 * 3, location: 'Privat' } },
    })

    const addWord = (id: string, lemma: string, gloss: string, licence: string, sensitive = 0) => {
      const cid = 'cl-' + id
      w.s.run('INSERT INTO claims(id,community_id,kind,subject,statement,evidence,proposer_id,state,created,settled) VALUES(?,?,?,?,?,?,?,?,?,?)',
        cid, w.open.id, 'word', lemma, `${lemma} = ${gloss}`, '[]', w.steward.actor.id, 'checked', now, now)
      w.s.run('INSERT INTO kamus_entries(id,community_id,lemma,norm,gloss,pos,context,source,licence,page,state,claim_id,uses,speakers,examples,created,updated,sensitive) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        id, w.open.id, lemma, lemma, gloss, 'kata benda', 'Umum', 'room', licence, null, 'proposed', cid, 1, 1, '[]', now, now, sensitive)
    }
    addWord('kb-1', 'ekowai', 'bekerja bersama', 'CC BY 4.0', 0)
    addWord('kb-2', 'paniya', 'tepi danau', 'CC BY 4.0', 0)
    addWord('kb-nc', 'ncrahasia', 'sumber non-komersial', 'CC BY-NC 4.0', 0)
    addWord('kb-sens', 'sensrahasia', 'kata sensitif', 'CC BY 4.0', 1)

    const cfg: SitusConfig = {
      version: 1,
      template: 'bahasa',
      theme: { primary: 'kunyit' },
      blocks: [{ id: 'pembuka', type: 'hero' }, { id: 'acara', type: 'acara', limit: 6 }, { id: 'kontak', type: 'kontak' }],
    }
    w.situs.save(w.steward.actor.id, w.g.id, { name: 'sanggar-fixture', config: cfg })
    w.situs.setActive(w.admin.actor.id, w.g.id, true)
    w.situs.publish(w.steward.actor.id, w.g.id)

    const page = w.situs.page('sanggar-fixture')
    const day1 = renderSitus(page, { origin: 'https://situs.example', canonical: 'https://sanggar-fixture.situs.example/', siteName: 'etnos', styleVersion: 'v1', now: Date.parse('2026-12-19T06:00:00Z') })
    const day2 = renderSitus(page, { origin: 'https://situs.example', canonical: 'https://sanggar-fixture.situs.example/', siteName: 'etnos', styleVersion: 'v1', now: Date.parse('2026-12-20T06:00:00Z') })
    assert.ok(day1.includes('Pertemuan Mendatang') && !day1.includes('Pertemuan Sudah Lewat') && !day1.includes('Rapat Rahasia'))
    assert.ok(!day1.includes('ncrahasia') && !day1.includes('sensrahasia'), 'paid Situs omits NC and sensitive Kamus words')
    assert.notEqual(day1, day2, 'Bahasa word of the day rotates by Jayapura date')

    // Hide the upcoming event and verify it drops immediately at view time.
    w.s.hidePost(w.steward.actor.id, upcoming.id)
    const afterHide = renderSitus(w.situs.page('sanggar-fixture'), { origin: 'https://situs.example', canonical: 'https://sanggar-fixture.situs.example/', siteName: 'etnos', styleVersion: 'v1' })
    assert.ok(!afterHide.includes('Pertemuan Mendatang'), 'hidden event drops at view time')
  } finally {
    w.s.close()
  }
})

test('Studio Situs v2: multi-page subpaths (/, /karya, /pustaka, /kontak), bilingual toggle, and Kartu Tautan & Aksi zero-JS bento block', async () => {
  const w = world()
  try {
    w.lembaga.setProfile(w.steward.actor.id, w.g.id, {
      about: 'Sanggar dokumentasi budaya terbuka.',
      contacts: [{ label: 'Email', value: 'halo@sanggar.example' }],
      website: 'https://sanggar.example',
    })
    w.post(w.steward.actor.id, w.open.id, 'Latihan tari bulanan dibuka untuk umum.', { title: 'Latihan Bulanan' })

    const cfg: SitusConfig = {
      version: 1,
      template: 'kampus',
      shortName: 'SANGGAR',
      bilingual: true,
      pages: ['karya', 'pustaka', 'kontak'],
      theme: { primary: 'grafit', fonts: 'geist' },
      blocks: [
        { id: 'pembuka', type: 'hero', image: 'none' },
        {
          id: 'tautan',
          type: 'tautan',
          title: 'Tautan cepat',
          items: [
            { label: 'Daftar lokakarya', url: 'https://sanggar.example/daftar', note: 'Terbuka untuk pelajar', primary: true },
            { label: 'Arsip dokumentasi', url: 'https://sanggar.example/arsip', note: 'Koleksi terbuka' },
          ],
        },
        { id: 'kegiatan', type: 'kegiatan', limit: 6 },
        { id: 'tentang', type: 'tentang' },
        { id: 'kontak', type: 'kontak' },
      ],
    }

    // Reject javascript: or http: URLs in Kartu Tautan & Aksi.
    assert.throws(
      () =>
        validConfig({
          ...cfg,
          blocks: [
            { id: 'pembuka', type: 'hero' },
            { id: 'tautan', type: 'tautan', items: [{ label: 'Bad', url: 'javascript:alert(1)' }] },
          ],
        }),
    )

    w.situs.save(w.steward.actor.id, w.g.id, { name: 'sanggar-v2', config: cfg })
    w.situs.setActive(w.admin.actor.id, w.g.id, true)
    w.situs.publish(w.steward.actor.id, w.g.id)

    // Render home, /karya, /pustaka, /kontak and English toggle via API.
    const homeRes = await w.call(null, '/v1/situs/sanggar-v2/page')
    assert.equal(homeRes.status, 200)
    assert.match(homeRes.text, /class="bento-links"/)
    assert.match(homeRes.text, /class="bento-card primary"/)
    assert.match(homeRes.text, /Daftar lokakarya/)
    assert.match(homeRes.text, /\/situs\/sanggar-v2\/karya/)
    assert.match(homeRes.text, /\/situs\/sanggar-v2\/pustaka/)
    assert.match(homeRes.text, /\/situs\/sanggar-v2\/kontak/)
    assert.match(homeRes.text, /class="lang-switch"/)
    assert.doesNotMatch(homeRes.text, /<script\b/i, 'strictly zero-JS static output')

    const karyaEn = await w.call(null, '/v1/situs/sanggar-v2/page?sub=karya&lang=en')
    assert.equal(karyaEn.status, 200)
    assert.match(karyaEn.text, /<html lang="en"/)
    assert.match(karyaEn.text, /<h1>Work<\/h1>/)
    assert.match(karyaEn.text, /Latihan Bulanan/)
    assert.doesNotMatch(karyaEn.text, /<script\b/i)

    const pustakaRes = await w.call(null, '/v1/situs/sanggar-v2/page?sub=pustaka')
    assert.equal(pustakaRes.status, 200)
    assert.match(pustakaRes.text, /<h1>Pustaka<\/h1>/)

    const kontakRes = await w.call(null, '/v1/situs/sanggar-v2/page?sub=kontak')
    assert.equal(kontakRes.status, 200)
    assert.match(kontakRes.text, /<h1>Kontak<\/h1>/)
    assert.match(kontakRes.text, /halo@sanggar\.example/)

    // Subdomain dispatch forwards /karya, /pustaka, /kontak and rejects unknown subpaths with 404.
    const seen: Array<{ name: string; subpath?: string; lang?: string }> = []
    const deps: DispatchDeps = {
      enabled: true,
      zone: 'situs.example',
      origin: 'https://situs.example',
      page: async (name, opts) => {
        seen.push({ name, subpath: opts?.subpath, lang: opts?.lang })
        return new Response('ok', { status: 200 })
      },
      lembaga: async () => null,
      css: () => new Response('css'),
      asset: async () => new Response('font'),
      image: async () => new Response('img'),
    }
    const subKarya = await dispatchSubdomain(new Request('https://sanggar-v2.situs.example/karya?lang=en'), deps)
    assert.equal(subKarya?.status, 200)
    assert.deepEqual(seen[0], { name: 'sanggar-v2', subpath: 'karya', lang: 'en' })

    const subUnknown = await dispatchSubdomain(new Request('https://sanggar-v2.situs.example/rahasia'), deps)
    assert.equal(subUnknown?.status, 404)
  } finally {
    w.s.close()
  }
})


