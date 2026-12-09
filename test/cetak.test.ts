import test from 'node:test'
import assert from 'node:assert/strict'
import { Etnos } from '../src/core/store.ts'
import { api } from '../src/core/api.ts'
import { Wiki } from '../src/knowledge/wiki.ts'
import { Kamus, type KamusLexicon } from '../src/kamus/kamus.ts'
import { Periksa } from '../src/knowledge/periksa.ts'
import { parse } from '../src/core/yaml.ts'
import { publicCacheTtl } from '../src/core/edge-cache.ts'
import { seal, takeout, kamusBook, type Book } from '../src/cetak/cetak.ts'

// Every name, word and story in this file is test data (data uji), not real community knowledge.
const draft = (over: Partial<Book> = {}): Book => ({
  kind: 'cerita', id: 'uji', title: 'Buku uji (data uji)', subtitle: 'Komunitas uji', url: 'https://cetak.example/communities/uji',
  printed: '2026-12-08', chapters: [], sources: [], licences: [], nonCommercial: false, contributors: [], notes: [], withheld: 0, ...over,
})

test('a restricted story never reaches a book; its Local Contexts mark shows in its place', () => {
  const book = seal(draft({
    chapters: [{ id: 'c1', title: 'Cerita', blocks: [
      { kind: 'story', title: 'Cerita terbuka (data uji)', access: 'publik', text: 'Teks terbuka uji.' },
      { kind: 'story', title: 'Cerita asal yang dijaga (data uji)', access: 'terbatas', text: 'RAHASIA-UJI kalimat yang tidak boleh dicetak.', mark: { name: 'TK Secret / Sacred', url: 'https://localcontexts.org/label/tk-secret-sacred/' } },
    ] }],
  }))
  const json = JSON.stringify(book)
  assert.doesNotMatch(json, /RAHASIA-UJI/)
  assert.equal(book.withheld, 1)
  const held = book.chapters[0]!.blocks[1]!
  assert.equal(held.kind, 'withheld')
  assert.equal(held.kind === 'withheld' && held.mark.name, 'TK Secret / Sacred')
  assert.equal(book.chapters[0]!.blocks[0]!.kind, 'story')
})

test('a restricted story without a mark still prints only a plain line, never its text', () => {
  const book = seal(draft({ chapters: [{ id: 'c', title: 'C', blocks: [{ kind: 'story', title: 'Dijaga (data uji)', access: 'terbatas', text: 'RAHASIA-UJI' }] }] }))
  assert.doesNotMatch(JSON.stringify(book), /RAHASIA-UJI/)
  const held = book.chapters[0]!.blocks[0]!
  assert.equal(held.kind, 'withheld')
  assert.equal(held.kind === 'withheld' && held.mark.name, 'TK Notice')
})

test('takeout writes the sealed book as YAML that reads back, and as JSON', () => {
  const book = seal(draft({ sources: [{ id: 's1', text: 'Sumber uji (data uji)', url: 'https://example.org/uji' }], chapters: [{ id: 'c', title: 'Bab uji', blocks: [{ kind: 'paragraph', text: 'Isi: dengan titik dua dan "kutip".' }, { kind: 'story', title: 'X', access: 'terbatas', text: 'RAHASIA-UJI' }] }] }))
  const y = takeout(book, 'yaml')
  assert.equal(y.contentType, 'application/yaml; charset=utf-8')
  assert.match(y.filename, /^etnos-cerita-uji-2026-12-08\.yaml$/)
  assert.match(y.body, /^# /)
  assert.doesNotMatch(y.body, /RAHASIA-UJI/)
  const back = parse(y.body) as { book: Book }
  assert.equal(back.book.chapters[0]!.title, 'Bab uji')
  assert.equal((back.book.chapters[0]!.blocks[0] as { text: string }).text, 'Isi: dengan titik dua dan "kutip".')
  const j = takeout(book, 'json')
  assert.equal(j.contentType, 'application/json; charset=utf-8')
  assert.equal((JSON.parse(j.body) as { book: Book }).book.title, book.title)
})

test('a NonCommercial source marks the whole book as not for sale', () => {
  assert.equal(seal(draft({ licences: ['CC BY 4.0'] })).nonCommercial, false)
  assert.equal(seal(draft({ licences: ['CC BY-NC 4.0', 'CC BY-NC 4.0'] })).nonCommercial, true)
  assert.deepEqual(seal(draft({ licences: ['CC BY-NC 4.0', 'CC BY-NC 4.0', ''] })).licences, ['CC BY-NC 4.0'])
})

// A synthetic lexicon, as in test/kamus.test.ts. Not real dictionary data.
const lexicon: KamusLexicon = {
  contact: new Set(['kami', 'dan', 'ini', 'lagi', 'yang', 'sudah']),
  seeds: { test: { language: { name: 'Uji', glottocode: 'test' }, sources: { list: { licence: 'CC BY-NC 4.0' } }, entries: [{ lemma: 'ugee', gloss_id: 'ubi jalar', source: 'list', page: 3 }] } },
}

test('the Kamus word book holds only checked words, grouped by first letter, with the live address', () => {
  const s = new Etnos(':memory:', 'https://cetak.example')
  try {
    const a = s.provision('did:web:a.example', 'Pemilik uji')
    const k = new Kamus(s, lexicon, { operator: (id) => id === a.actor.id }), p = new Periksa(s)
    const b = s.provision('did:web:b.example', 'Budi uji'), c = s.provision('did:web:c.example', 'Citra uji')
    const ag = s.provision('did:web:aksara.example', 'Aksara', a.actor.id)
    const room = s.createCommunity(a.actor.id, 'Uji', 'Ruang bahasa uji', 'public', true)
    for (const m of [b, c, ag]) s.setMember(a.actor.id, room.id, m.actor.id, true)
    k.setSettings(a.actor.id, room.id, { machineReading: true, language: 'test' })
    s.setSwitch(a.actor.id, ag.actor.id, room.id, { posts: true, wiki: false, dailyLimit: 10, enabled: true })
    k.importSeed(a.actor.id, room.id)
    s.createPost(b.actor.id, room.id, 'Tugi enaa.'); s.createPost(c.actor.id, room.id, 'Tugi lagi.'); k.scan(a.actor.id, room.id)
    const cand = k.candidatesForGloss(room.id)[0]!
    k.applyGlosses(a.actor.id, room.id, [{ id: cand.id, gloss: 'jagung', pos: 'kata benda', context: 'Kebun' }])
    const card = p.list(undefined, room.id)[0]!
    p.answer(b.actor.id, card.id, { answer: 'yes' }); p.answer(c.actor.id, card.id, { answer: 'yes' })

    const book = kamusBook(k.list(undefined, room.id, { state: 'checked', limit: 400 }), { id: room.id, title: room.title }, 'https://cetak.example', '2026-12-08')
    assert.equal(book.kind, 'kamus')
    assert.deepEqual(book.chapters.map((ch) => ch.title), ['T'])
    const words = book.chapters.flatMap((ch) => ch.blocks).filter((b) => b.kind === 'entry')
    assert.deepEqual(words.map((w) => w.kind === 'entry' && w.head), ['tugi'], 'seed rows that no member checked stay out')
    assert.equal(book.url, 'https://cetak.example/communities/' + room.id + '?tab=kamus')
  } finally { s.close() }
})

test('public book routes: visitors only, public communities only, downloads carry the same rules', async () => {
  const s = new Etnos(':memory:', 'https://cetak.example')
  try {
    const owner = s.provision('did:web:o.example', 'Pemilik uji')
    const open = s.createCommunity(owner.actor.id, 'Kampung uji', 'Komunitas terbuka (data uji)', 'public')
    const closed = s.createCommunity(owner.actor.id, 'Ruang tertutup uji', 'Komunitas tertutup (data uji)', 'hidden-private')
    const wiki = new Wiki(s)
    wiki.setLive(owner.actor.id, open.id, true)
    const page = wiki.create(owner.actor.id, open.id, 'Cerita kebun (data uji)')
    wiki.propose(owner.actor.id, page.id, null, '## Awal\n\nCerita uji tentang kebun.', ['https://example.org/sumber-uji'], 'id', 'komunitas uji')
    const handle = api(s)
    const get = (path: string, token?: string) => handle(new Request('https://cetak.example' + path, token ? { headers: { authorization: 'Bearer ' + token } } : {}))

    const stories = (await (await get('/v1/cetak/cerita/' + open.id)).json()) as Book
    assert.equal(stories.kind, 'cerita')
    assert.deepEqual(stories.chapters.map((c) => c.title), ['Cerita kebun (data uji)'])
    assert.deepEqual(stories.sources.map((x) => x.url), ['https://example.org/sumber-uji'])
    assert.deepEqual(stories.contributors, ['Pemilik uji'])

    assert.equal((await get('/v1/cetak/cerita/' + closed.id)).status, 404)
    assert.equal((await get('/v1/cetak/cerita/' + closed.id, owner.token)).status, 404, 'a public book is never built from a private room, even for its members')
    assert.equal((await get('/v1/cetak/kamus/' + closed.id)).status, 404)
    assert.equal((await get('/v1/cetak/kamus/' + open.id)).status, 200)

    const file = await get('/v1/cetak/cerita/' + open.id + '?unduh=yaml')
    assert.equal(file.headers.get('content-type'), 'application/yaml; charset=utf-8')
    assert.match(file.headers.get('content-disposition') ?? '', /attachment; filename="etnos-cerita-/)
    assert.match(await file.text(), /Cerita kebun \(data uji\)/)
    assert.equal((await get('/v1/cetak/cerita/' + open.id + '?unduh=pdf')).status, 400)
  } finally { s.close() }
})

test('visitors get public books from the edge cache; a signed-in reader never does', () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
  assert.equal(publicCacheTtl(new Request('https://cetak.example/v1/cetak/kamus/' + id)), 60)
  assert.equal(publicCacheTtl(new Request('https://cetak.example/v1/cetak/kamus/' + id + '?bebas_nc=1')), 60)
  assert.equal(publicCacheTtl(new Request('https://cetak.example/v1/cetak/cerita/' + id + '?unduh=yaml')), 60)
  assert.equal(publicCacheTtl(new Request('https://cetak.example/v1/cetak/kamus/' + id, { headers: { authorization: 'Bearer x' } })), null)
  assert.equal(publicCacheTtl(new Request('https://cetak.example/v1/cetak/lain/' + id)), null)
})

test('bebas_nc=1 strips CC BY-NC and unlicenced seed words, preserves CC BY 4.0 and community words, and keeps sensitive/private rows out', async () => {
  const s = new Etnos(':memory:', 'https://cetak.example')
  try {
    const owner = s.provision('did:web:o.example', 'Pemilik uji')
    const b = s.provision('did:web:b.example', 'Budi uji')
    const c = s.provision('did:web:c.example', 'Citra uji')
    const open = s.createCommunity(owner.actor.id, 'Kampung Bahasa Uji', 'Ruang uji', 'public', true)
    const closed = s.createCommunity(owner.actor.id, 'Ruang Tertutup Uji', 'Tertutup', 'hidden-private')
    for (const m of [b, c]) s.setMember(owner.actor.id, open.id, m.actor.id, true)
    const now = s.clock()
    const addChecked = (communityId: string, id: string, lemma: string, gloss: string, source: string, licence: string, sensitive = 0) => {
      const claimId = 'claim-' + id
      s.run("INSERT INTO claims(id,community_id,kind,subject,statement,evidence,proposer_id,state,created,settled) VALUES(?,?,?,?,?,?,?,?,?,?)",
        claimId, communityId, 'word', lemma, `"${lemma}" artinya "${gloss}".`, '[]', owner.actor.id, 'checked', now, now)
      s.run("INSERT INTO kamus_entries(id,community_id,lemma,norm,gloss,pos,context,source,licence,page,state,claim_id,uses,speakers,examples,created,updated,sensitive) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        id, communityId, lemma, lemma.toLowerCase(), gloss, 'kata benda', 'Alam', source, licence, null, 'proposed', claimId, 1, 1, '[]', now, now, sensitive)
    }
    addChecked(open.id, 'e-nc', 'ugee', 'ubi jalar', 'seed:steltenpool1969', 'CC BY-NC 3.0')
    addChecked(open.id, 'e-nol', 'nokouji', 'tanpa lisensi', 'seed:unknown', '')
    addChecked(open.id, 'e-ccby', 'uwo', 'air', 'seed:tng', 'CC BY 4.0')
    addChecked(open.id, 'e-room', 'tugi', 'jagung', 'room', '')
    addChecked(open.id, 'e-concept', 'emoge', 'makan', 'concept', '')
    addChecked(open.id, 'e-sens', 'rahasia', 'kata dijaga', 'room', '', 1)
    addChecked(closed.id, 'e-priv', 'tertutup', 'kata privat', 'room', '')

    const handle = api(s)
    const get = (path: string) => handle(new Request('https://cetak.example' + path))

    // Default keeps CC BY-NC rows and marks the book nonCommercial, while still omitting sensitive words.
    const full = (await (await get('/v1/cetak/kamus/' + open.id)).json()) as Book
    const fullHeads = full.chapters.flatMap((ch) => ch.blocks).map((bk) => bk.kind === 'entry' ? bk.head : '')
    assert.deepEqual(fullHeads, ['emoge', 'nokouji', 'tugi', 'ugee', 'uwo'])
    assert.equal(full.nonCommercial, true)
    assert.ok(!JSON.stringify(full).includes('rahasia'))

    // ?bebas_nc=1 strips CC BY-NC and unlicenced seeds, keeps CC BY 4.0 + community-checked rows (room/concept), sets nonCommercial=false.
    const paid = (await (await get('/v1/cetak/kamus/' + open.id + '?bebas_nc=1')).json()) as Book
    const paidHeads = paid.chapters.flatMap((ch) => ch.blocks).map((bk) => bk.kind === 'entry' ? bk.head : '')
    assert.deepEqual(paidHeads, ['emoge', 'tugi', 'uwo'])
    assert.equal(paid.nonCommercial, false)
    assert.deepEqual(paid.licences, ['CC BY 4.0'])
    assert.ok(paid.notes.some((n) => n.includes('Tanpa sumber non-komersial') || n.includes('tanpa sumber non-komersial')))
    assert.ok(!JSON.stringify(paid).includes('ugee'))
    assert.ok(!JSON.stringify(paid).includes('nokouji'))
    assert.ok(!JSON.stringify(paid).includes('rahasia'))

    // YAML and JSON takeout carry the same bebas_nc filter.
    const yamlRes = await get('/v1/cetak/kamus/' + open.id + '?unduh=yaml&bebas_nc=1')
    assert.equal(yamlRes.status, 200)
    const yamlText = await yamlRes.text()
    assert.ok(!yamlText.includes('ugee') && !yamlText.includes('nokouji') && !yamlText.includes('rahasia'))
    assert.ok(yamlText.includes('uwo') && yamlText.includes('tugi') && yamlText.includes('emoge'))
    const parsed = parse(yamlText) as { book: Book }
    assert.equal(parsed.book.nonCommercial, false)

    // Private community still returns 404 even with bebas_nc=1.
    assert.equal((await get('/v1/cetak/kamus/' + closed.id + '?bebas_nc=1')).status, 404)
  } finally { s.close() }
})
