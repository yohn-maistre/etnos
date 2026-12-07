import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { Etnos } from '../src/core/store.ts'
import { Groups } from '../src/community/groups.ts'
import { Periksa } from '../src/knowledge/periksa.ts'
import { api } from '../src/core/api.ts'

// The privacy boundary for etnos.space accounts in Bluesky apps (the internal note "bluesky apps").
// Everything in a member's AT repository goes out on the identity host's firehose, so only what a member
// chose to publish in a public community may ever be written there. Every name here is test data.
const did = (c: string) => 'did:plc:' + c.repeat(24)
const FRI = Date.parse('2026-12-04T01:00:00Z')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') ? [path] : []
  })
}

test('only the post outbox can write to an AT repository, and nothing in production builds a publisher', () => {
  const sources = files('src').map(path => ({ path, text: readFileSync(path, 'utf8') }))
  const writers = sources.filter(f => /com\.atproto\.repo\.(createRecord|putRecord|applyWrites|deleteRecord|uploadBlob)|com\.atproto\.space\.(createRecord|putRecord|applyWrites)/.test(f.text)).map(f => f.path)
  assert.deepEqual(writers, [join('src', 'core', 'atproto-publisher.ts')], 'the publisher is the one place that writes records')
  const outboxInserts = sources.flatMap(f => (f.text.match(/INSERT (OR IGNORE )?INTO outbox\b/g) ?? []).map(() => f.path))
  assert.deepEqual(outboxInserts, [join('src', 'core', 'core.ts'), join('src', 'core', 'core.ts')], 'a put on post creation and a delete on withdrawal')
  assert.deepEqual(sources.filter(f => /new AtprotoPublisher\(/.test(f.text)).map(f => f.path), [], 'no production code constructs a publisher yet')
  const core = readFileSync('src/core/core.ts', 'utf8')
  assert.match(core, /const uri = c\.visibility === 'public' && c\.publication==='atproto'/, 'a post gets an AT URI only in a public AT community')
  assert.match(core, /community\.visibility !== 'public' \|\| community\.publication !== 'atproto'\) throw/, 'delivery checks the community again at send time')
  const oauth = readFileSync('src/accounts/oauth.ts', 'utf8')
  assert.match(oauth, /scope=body\.mode!=='signup' && body\.publishing===true && this\.config\.publishingEnabled\?this\.client\.clientMetadata\.scope:'atproto'/, 'sign-in asks only for identity unless publishing is switched on')
  for (const config of ['wrangler.jsonc', 'wrangler.web.jsonc'])
    assert.match(readFileSync(config, 'utf8'), /"STRATA_PUBLISHING_ENABLED": "false"/, `${config} keeps publishing off`)
})

test('private communities, Periksa and Kamus claims and event drafts never enter the AT outbox', async () => {
  const clock = { now: FRI }
  const s = new Etnos(':memory:', 'https://etnos.example', () => clock.now)
  try {
    const ana = s.provision(did('a'), 'Ana (data uji)'), budi = s.provision(did('b'), 'Budi (data uji)')
    new Groups(s, { stewardDid: ana.actor.did })
    const pub = s.createCommunity(ana.actor.id, 'Publik AT (data uji)', 'Uji', 'public', true, 'open', 'atproto')
    const local = s.createCommunity(ana.actor.id, 'Publik lokal (data uji)', 'Uji', 'public')
    const listed = s.createCommunity(ana.actor.id, 'Privat (data uji)', 'Uji', 'listed-private')
    const hidden = s.createCommunity(ana.actor.id, 'Tersembunyi (data uji)', 'Uji', 'hidden-private')
    let hiddenAt: { id: string } | null = null
    try { hiddenAt = s.createCommunity(ana.actor.id, 'Tersembunyi AT (data uji)', 'Uji', 'hidden-private', true, 'open', 'atproto') } catch { /* refused outright is also fine */ }
    s.join(budi.actor.id, pub.id)
    const app = api(s)
    const post = async (who: { token: string }, communityId: string, text: string, parentId?: string, extra: Record<string, unknown> = {}) => {
      clock.now += 60000
      const r = await app(new Request(s.base + '/v1/posts', { method: 'POST', headers: { authorization: 'Bearer ' + who.token, 'content-type': 'application/json' }, body: JSON.stringify({ communityId, text, ...(parentId ? { parentId } : {}), ...extra }) }))
      assert.equal(r.status, 200, await r.clone().text())
      return (await r.json() as { id: string }).id
    }
    const outbox = () => s.all<{ post_id: string; record: string }>('SELECT post_id, record FROM outbox')

    // The one thing that may be published: a post Ana writes in the public AT community.
    const open = await post(ana, pub.id, 'Bakar-bakar di Base-G besok? (data uji)')
    assert.deepEqual(outbox().map(r => r.post_id), [open])

    // Private and local places: nothing.
    const secrets = ['Rahasia komunitas privat (data uji)', 'Rahasia komunitas tersembunyi (data uji)', 'Hanya di ETNOS (data uji)']
    const secretRoot = await post(ana, listed.id, secrets[0])
    await post(ana, listed.id, 'Balasan privat (data uji)', secretRoot)
    await post(ana, hidden.id, secrets[1])
    await post(ana, local.id, secrets[2])
    if (hiddenAt) await post(ana, hiddenAt.id, 'Tersembunyi walau ditandai AT (data uji)')

    // Periksa claims, including a Kamus word claim, in public and private communities: nothing.
    const periksa = new Periksa(s)
    periksa.propose(ana.actor.id, pub.id, { kind: 'word', subject: 'noukai', statement: 'Artinya teman (data uji)', evidence: [{ text: 'Dari percakapan (data uji)' }] })
    periksa.propose(ana.actor.id, listed.id, { kind: 'sense', subject: 'rahasia', statement: 'Klaim di komunitas privat (data uji)', evidence: [] })

    // An event draft read from a public thread: the draft itself is never published.
    const ask = await post(budi, pub.id, '[@Aksara](/people/x) tolong bikin acaranya besok jam 5 sore', open, { requestKey: crypto.randomUUID(), agentMention: { actorId: 'x', choiceKey: '0'.repeat(64) } })
    const drafts = s.all<{ fields: string }>('SELECT fields FROM event_drafts')
    assert.equal(drafts.length, 1, 'the event draft exists on the node')

    const rows = outbox()
    assert.deepEqual(rows.map(r => r.post_id).sort(), [open, ask].sort(), 'only the two posts written in the public AT community')
    for (const row of rows) {
      const record = JSON.parse(row.record)
      assert.deepEqual(Object.keys(record).sort().filter(k => !['replyTo'].includes(k)), ['$type', 'actorKind', 'community', 'createdAt', 'text'])
      const source = s.get<{ text: string }>('SELECT text FROM posts WHERE id=?', row.post_id)!
      assert.equal(record.text, source.text, 'a record carries the post as written, nothing more')
      for (const secret of secrets) assert.ok(!row.record.includes(secret))
      assert.ok(!row.record.includes('noukai') && !row.record.includes('Klaim di komunitas privat'))
      for (const d of drafts) assert.ok(!row.record.includes(d.fields))
    }
    // A post moved out of public view is refused at delivery even though it was queued.
    s.run("UPDATE communities SET visibility='listed-private' WHERE id=?", pub.id)
    const job = s.all<{ id: string }>("SELECT id FROM outbox WHERE post_id=?", open)[0]!
    const publisher = { did: ana.actor.did, put: async () => { throw new Error('must not be called') }, read: async () => null, remove: async () => { throw new Error('must not be called') } }
    await assert.rejects(s.deliver(ana.actor.id, job.id, publisher), /unavailable for AT publication/)
  } finally {
    s.close()
  }
})
