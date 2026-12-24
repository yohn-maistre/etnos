import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Etnos } from '../src/core/store.ts'
import { api } from '../src/core/api.ts'
import { AgentAccess } from '../src/agents/agent-access.ts'
import { Wiki } from '../src/knowledge/wiki.ts'
import { Groups } from '../src/community/groups.ts'
import { HARNESS_LIMITS, wrapResidentProviderAsHarness } from '../src/aksara/harness-port.ts'
import { evaluateSentinel, shouldPassGroupChat, verifyQuoteFold } from '../src/aksara/sentinel.ts'
import { listSkillSummaries, loadSkillPlaybook, parseSkillMarkdown } from '../src/aksara/skills.ts'
import { SqliteMemoryPort } from '../src/aksara/memory-store.ts'
import { fetchGbifSource, runAutonomousSkill } from '../src/aksara/aksara-auto.ts'
import { parseFeed } from '../src/news/discovery.ts'
import { enforcePluralKabarCap, publicNewsImage, type NewsItem } from '../src/news/news.ts'
import { fetchDirectKabarPack, sqliteNewsImageCache } from '../src/news/kabar-pack.ts'

const JPEG_BYTES = new Uint8Array([255, 216, 255, 224, 0, 16, 74, 70, 73, 70])

test('AksaraHarness adapter seam and HARNESS_LIMITS', async () => {
  assert.equal(HARNESS_LIMITS.maxDepth, 2)
  assert.equal(HARNESS_LIMITS.maxParallel, 4)
  const harness = wrapResidentProviderAsHarness(
    {
      label: 'mock-provider',
      researchTools: true,
      draft: async () => ({ text: 'ok', model: 'mock' }),
    },
    'pi-durable',
  )
  assert.equal(harness.id, 'pi-durable')
  assert.equal(harness.supportsSubagents, true)
  const out = await harness.draft({} as Parameters<typeof harness.draft>[0], new AbortController().signal)
  assert.equal(out.text, 'ok')
})

test('evaluateSentinel enforces quote folding, paidSafe, long dashes, private refs, and subagent bounds', () => {
  assert.equal(verifyQuoteFold('Danau Tigi di Deiyai', 'Catatan: danau tigi di deiyai sangat jernih.'), true)
  assert.equal(verifyQuoteFold('Danau Sentani', 'Catatan: danau tigi di deiyai.'), false)

  assert.equal(
    evaluateSentinel({
      visibility: 'public',
      text: 'Catatan publik bersih.',
      quotes: [{ quote: 'catatan publik', sourceText: 'Ini adalah catatan publik dari lapangan.' }],
      paidOutput: true,
      licences: ['CC BY-4.0'],
      depth: 2,
      parallelCount: 4,
    }).ok,
    true,
  )

  assert.ok(evaluateSentinel({ visibility: 'hidden-private', text: 'Ok' }).reasons.includes('private-trust-domain'))
  assert.ok(evaluateSentinel({ visibility: 'public', text: 'Ada tanda \u2014 panjang.' }).reasons.includes('contains-long-dash'))
  assert.ok(
    evaluateSentinel({ visibility: 'public', text: 'Rujuk comm-secret', forbiddenCommunityIds: ['comm-secret'] }).reasons.some((r) =>
      r.startsWith('forbidden-community-ref:'),
    ),
  )
  assert.ok(
    evaluateSentinel({ visibility: 'public', text: 'Ok', paidOutput: true, licences: ['CC BY-NC-4.0'] }).reasons.includes(
      'non-commercial-or-unlicensed-row',
    ),
  )
  assert.ok(
    evaluateSentinel({
      visibility: 'public',
      text: 'Ok',
      quotes: [{ quote: 'tidak ada di sumber', sourceText: 'Teks asli singkat.' }],
    }).reasons.includes('quote-fold-mismatch'),
  )
  assert.ok(evaluateSentinel({ visibility: 'public', text: 'Ok', depth: 3 }).reasons.includes('subagent-depth-exceeded'))
  assert.ok(evaluateSentinel({ visibility: 'public', text: 'Ok', parallelCount: 5 }).reasons.includes('subagent-parallel-exceeded'))
})

test('shouldPassGroupChat implements Hermes-style restraint and direct-mention override', () => {
  assert.deepEqual(
    shouldPassGroupChat({ recentAuthors: ['aksara', 'u1'], agentId: 'aksara', hasDirectMention: false, lastHumanBurstCount: 1 }),
    { pass: true, reason: 'adjacent-agent' },
  )
  assert.deepEqual(
    shouldPassGroupChat({ recentAuthors: ['u1', 'u2', 'aksara', 'u3'], agentId: 'aksara', hasDirectMention: false, lastHumanBurstCount: 1 }),
    { pass: true, reason: 'cadence-cap' },
  )
  assert.deepEqual(
    shouldPassGroupChat({ recentAuthors: ['u1', 'u2', 'u3', 'u4', 'u5'], agentId: 'aksara', hasDirectMention: false, lastHumanBurstCount: 3 }),
    { pass: true, reason: 'human-burst' },
  )
  assert.deepEqual(
    shouldPassGroupChat({ recentAuthors: ['aksara', 'aksara'], agentId: 'aksara', hasDirectMention: true, lastHumanBurstCount: 5 }),
    { pass: false, reason: 'direct-mention' },
  )
  assert.deepEqual(
    shouldPassGroupChat({ recentAuthors: ['u1', 'u2'], agentId: 'aksara', hasDirectMention: false, lastHumanBurstCount: 1 }),
    { pass: false, reason: 'clear' },
  )
})

test('SKILL.md registry parses frontmatter, loads all 6 skills, and avoids forbidden copy', () => {
  const parsed = parseSkillMarkdown(
    '---\nname: contoh-uji\ndescription: "Deskripsi singkat."\nregister: santai\nmaxTurns: 2\n---\n1. Langkah pertama.',
  )
  assert.equal(parsed.name, 'contoh-uji')
  assert.equal(parsed.register, 'santai')
  assert.equal(parsed.maxTurns, 2)
  assert.equal(parsed.body, '1. Langkah pertama.')

  const summaries = listSkillSummaries()
  assert.equal(summaries.length, 6)
  for (const s of summaries) {
    const full = loadSkillPlaybook(s.name)
    assert.ok(full)
    assert.doesNotMatch(full.raw, /\bwarga\b/i)
    assert.doesNotMatch(full.raw, /[\u2014\u2013]/)
  }
  assert.equal(loadSkillPlaybook('tidak-ada'), null)
})

test('SqliteMemoryPort compresses observations past 12 rows and refuses private rooms', () => {
  const s = new Etnos(':memory:', 'https://mem.example.org')
  try {
    const owner = s.provision('did:web:mem-owner.example', 'Owner')
    const pub = s.createCommunity(owner.actor.id, 'Publik', 'Public', 'public', true, 'open')
    const priv = s.createCommunity(owner.actor.id, 'Privat', 'Private', 'hidden-private', false, 'invite')
    const mem = new SqliteMemoryPort(s)

    assert.throws(() => mem.recordObservation({ communityId: priv.id, summary: 'Rahasia' }), /publik/i)
    assert.deepEqual(mem.listObservations(priv.id), [])

    for (let i = 1; i <= 14; i++) {
      mem.recordObservation({
        communityId: pub.id,
        summary: `Catatan lapangan nomor ${i} tentang tanaman kebun.`,
        citations: [`/square/p${i}`],
      })
    }
    const all = mem.listObservations(pub.id, 30)
    const reflections = all.filter((r) => r.kind === 'reflection')
    const raw = all.filter((r) => r.kind === 'observation')
    assert.ok(reflections.length >= 1)
    assert.ok(raw.length <= 12)
  } finally {
    s.close()
  }
})

test('runRisetEnsiklopedia records Wikipedia, OpenAlex, Wikidata, and Glottolog external IDs; fetchGbifSource matches GBIF', async () => {
  const s = new Etnos(':memory:', 'https://riset.example.org')
  try {
    const owner = s.provision('did:web:riset-owner.example', 'Owner')
    const pub = s.createCommunity(owner.actor.id, 'Bahasa Papua', 'Public', 'public', true, 'open')
    const access = new AgentAccess(s)
    const agent = access.enroll(owner.actor.id, { communityId: pub.id, name: 'Aksara', role: 'steward', family: 'aksara' })
    access.admit(owner.actor.id, agent.agent_id)
    const editorial = new Wiki(s).grant(owner.actor.id, agent.agent_id, pub.id, 'Research', s.clock() + 86_400_000)

    s.run(
      "INSERT INTO contexts(id,slug,title,kind,description,language,aliases,created,active,facet) VALUES('ctx-mee-uji','bahasa-mee-uji','Mee','language','Bahasa di pegunungan tengah Papua','id','[]',?,1,'language')",
      s.clock(),
    )
    s.run('INSERT INTO community_contexts(community_id,context_id,issuer_id,created) VALUES(?,?,?,?)', pub.id, 'ctx-mee-uji', owner.actor.id, s.clock())

    const stubFetch: typeof fetch = async (input) => {
      const u = String(input)
      if (u.includes('id.wikipedia.org')) {
        return Response.json({
          query: {
            search: [{ title: 'Bahasa Mee' }],
            pages: {
              1: {
                pageid: 1,
                title: 'Bahasa Mee',
                fullurl: 'https://id.wikipedia.org/wiki/Bahasa_Mee',
                extract: 'Bahasa Mee dituturkan oleh masyarakat di dataran tinggi Papua Tengah. Penuturnya tersebar di sekitar Danau Paniai dan Danau Tigi. Bahasa ini memiliki sistem vokal dan konsonan yang terdokumentasi.',
              },
            },
          },
        })
      }
      if (u.includes('api.openalex.org')) {
        return Response.json({
          results: [
            {
              id: 'https://openalex.org/W123456789',
              display_name: 'Phonology of Mee',
              publication_year: 2024,
            },
          ],
        })
      }
      if (u.includes('www.wikidata.org')) {
        return Response.json({
          search: [{ id: 'Q3441754', label: 'Bahasa Ekari', description: 'bahasa di Papua Tengah, Indonesia' }],
        })
      }
      if (u.includes('glottolog.org')) {
        return Response.json({
          id: 'ekar1243',
          name: 'Ekari',
          family: { name: 'Paniai Lakes' },
        })
      }
      if (u.includes('api.gbif.org')) {
        return Response.json({
          usageKey: 2494225,
          scientificName: 'Paradisaea apoda',
          order: 'Passeriformes',
          family: 'Paradisaeidae',
          matchType: 'EXACT',
        })
      }
      return new Response('not found', { status: 404 })
    }

    const prepared = await runAutonomousSkill(
      s,
      'riset-ensiklopedia',
      {
        communityId: pub.id,
        communityTitle: pub.title,
        agentId: agent.agent_id,
        postingMandateId: null,
        editorialMandateId: editorial.id,
      },
      { fetcher: stubFetch, openAlexKey: () => 'test-openalex-key' },
      () => {},
    )
    const committed = prepared.commit()
    assert.equal(committed.resultKind, 'wiki')

    const extRows = s.all<{ scheme: string; external_id: string }>(
      "SELECT scheme,external_id FROM km_external_ids WHERE subject_slug='bahasa-mee-uji' ORDER BY scheme",
    )
    const schemes = extRows.map((r) => r.scheme)
    assert.ok(schemes.includes('wikidata'), `expected wikidata in ${schemes.join(',')}`)
    assert.ok(schemes.includes('openalex'), `expected openalex in ${schemes.join(',')}`)
    assert.ok(schemes.includes('glottolog'), `expected glottolog in ${schemes.join(',')}`)

    const gbif = await fetchGbifSource(
      { id: 'sp-1', slug: 'cenderawasih', title: 'Paradisaea apoda', kind: 'species', facet: 'biota', description: '' },
      stubFetch,
    )
    assert.ok(gbif)
    assert.equal(gbif.externalIds?.[0].scheme, 'gbif')
    assert.equal(gbif.externalIds?.[0].externalId, '2494225')
  } finally {
    s.close()
  }
})

test('parseFeed extracts RSS enclosure, media:content, and JSON Feed imageUrl', () => {
  const rss = `<?xml version="1.0"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel>
    <item><title>Satu</title><link>https://jubi.id/satu</link><description>Berita Papua</description><enclosure url="https://jubi.id/a.jpg" type="image/jpeg"/></item>
    <item><title>Dua</title><link>https://jubi.id/dua</link><description>Berita Papua dua</description><media:content url="https://jubi.id/b.png"/></item>
  </channel></rss>`
  const rssEntries = parseFeed(rss)
  assert.equal(rssEntries[0].imageUrl, 'https://jubi.id/a.jpg')
  assert.equal(rssEntries[1].imageUrl, 'https://jubi.id/b.png')

  const jf = JSON.stringify({
    version: 'https://jsonfeed.org/version/1.1',
    items: [{ url: 'https://jubi.id/tiga', title: 'Tiga', image: 'https://jubi.id/c.webp' }],
  })
  assert.equal(parseFeed(jf)[0].imageUrl, 'https://jubi.id/c.webp')
})

test('enforcePluralKabarCap, fetchDirectKabarPack (CSP-safe thumbnails), and sqliteNewsImageCache', async () => {
  const stateItems: NewsItem[] = Array.from({ length: 5 }, (_, i) => ({
    id: String(i + 1),
    title: `State ${i}`,
    url: `https://antara.example/${i}`,
    publishedAt: null,
    sourceCount: 1,
    summary: '',
    image: null,
    imageCredit: '',
    places: [],
    outlets: ['ANTARA'],
    stateMedia: true,
  }))
  const indItems: NewsItem[] = Array.from({ length: 6 }, (_, i) => ({
    id: String(i + 10),
    title: `Ind ${i}`,
    url: `https://jubi.example/${i}`,
    publishedAt: null,
    sourceCount: 1,
    summary: '',
    image: null,
    imageCredit: '',
    places: [],
    outlets: ['Jubi'],
    stateMedia: false,
  }))
  const capped = enforcePluralKabarCap([...stateItems, ...indItems], 8)
  assert.equal(capped.length, 8)
  assert.ok(capped.filter((i) => i.stateMedia).length <= 2)

  const s = new Etnos(':memory:', 'https://news.example.org')
  try {
    const imgCache = sqliteNewsImageCache(s)
    const sampleSource = [
      {
        id: 'jubi',
        name: 'Jubi',
        homepage: 'https://jubi.id',
        feedUrl: 'https://jubi.id/feed',
        region: 'tanah-papua',
        stateMedia: false,
        stateLabel: null,
        defaultEnabled: true,
        imageHosts: ['jubi.id'],
        enabled: true,
      },
    ]
    const rssXml = `<rss version="2.0"><channel><item><title>Pasar pagi di Jayapura kembali ramai</title><link>https://jubi.id/papua-pasar</link><description>Warga Papua Tengah dan Jayapura membuka lapak pagi.</description><enclosure url="https://jubi.id/foto.jpg" type="image/jpeg"/></item></channel></rss>`
    const feedOnlyFetch: typeof fetch = async (input) => {
      if (String(input).endsWith('/feed')) return new Response(rssXml, { headers: { 'content-type': 'application/rss+xml' } })
      return new Response(JPEG_BYTES, { headers: { 'content-type': 'image/jpeg' } })
    }

    // Without imageCache, direct RSS external URLs are never exposed raw (CSP safety).
    const withoutCache = await fetchDirectKabarPack(feedOnlyFetch, sampleSource)
    assert.equal(withoutCache.length, 1)
    assert.equal(withoutCache[0].image, null)

    // With imageCache, allowlisted raster thumbnails are stored and exposed at /v1/news/:id/image.
    const withCache = await fetchDirectKabarPack(feedOnlyFetch, sampleSource, { imageCache: imgCache })
    assert.equal(withCache.length, 1)
    assert.equal(withCache[0].image, `/v1/news/${withCache[0].id}/image`)

    // publicNewsImage serves cached bytes when upstream fails.
    const cachedRes = await publicNewsImage(
      withCache[0].id,
      async () => new Response('down', { status: 503 }),
      async () => new Response('down', { status: 503 }),
      null,
      imgCache,
    )
    assert.equal(cachedRes.status, 200)
    assert.equal(cachedRes.headers.get('x-etnos-image-cache'), 'hit')

    // Pruning keeps at most 60 rows.
    for (let i = 0; i < 65; i++) {
      imgCache.write(`img-${i}`, { contentType: 'image/jpeg', bytes: JPEG_BYTES })
    }
    assert.equal(s.get<{ n: number }>('SELECT COUNT(*) n FROM news_image_cache')!.n, 60)
  } finally {
    s.close()
  }
})

test('HTTP /v1/ops/kabar-sources enforces operator vs steward/agent permissions and double-decide 409', async () => {
  const s = new Etnos(':memory:', 'https://ops.example.org')
  try {
    const op = s.provision('did:web:op-kabar.example', 'Operator')
    const steward = s.provision('did:web:steward-kabar.example', 'Steward')
    const member = s.provision('did:web:member-kabar.example', 'Member')
    const pub = s.createCommunity(steward.actor.id, 'Kabar Komunitas', 'Desc', 'public', true, 'open')
    const access = new AgentAccess(s, { stewardDid: op.actor.did })
    const agent = access.enroll(steward.actor.id, { communityId: pub.id, name: 'Scout', role: 'worker', family: 'aksara' })

    let current: string | undefined
    const handler = api(s, {
      stewardDid: op.actor.did,
      agentAccess: access,
      principal: () => (current ? s.actor(current) : undefined),
      writeGuard: () => {},
    })

    // Non-operator cannot read or toggle.
    current = member.actor.id
    assert.equal((await handler(new Request('https://ops.example.org/v1/ops/kabar-sources'))).status, 403)
    assert.equal(
      (await handler(new Request('https://ops.example.org/v1/ops/kabar-sources/jubi', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled: false }),
      }))).status,
      403,
    )
    // Plain non-steward member cannot propose.
    assert.equal(
      (await handler(new Request('https://ops.example.org/v1/ops/kabar-sources/proposals', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Radio Lokal', feedUrl: 'https://radiolokal.example.org/rss', homepageUrl: 'https://radiolokal.example.org' }),
      }))).status,
      403,
    )

    // Enrolled agent and steward can propose.
    current = agent.agent_id
    const propRes = await handler(new Request('https://ops.example.org/v1/ops/kabar-sources/proposals', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Radio Lokal', feedUrl: 'https://radiolokal.example.org/rss', homepageUrl: 'https://radiolokal.example.org', rationale: 'Liputan daerah' }),
    }))
    assert.equal(propRes.status, 200)
    const prop = (await propRes.json()) as { id: string; state: string }
    assert.equal(prop.state, 'proposed')

    // Steward cannot decide proposal or toggle source.
    current = steward.actor.id
    assert.equal(
      (await handler(new Request(`https://ops.example.org/v1/ops/kabar-sources/proposals/${prop.id}/decide`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ decision: 'approved' }),
      }))).status,
      403,
    )

    // Operator can read, toggle, and decide once (409 on double decide).
    current = op.actor.id
    const listRes = await handler(new Request('https://ops.example.org/v1/ops/kabar-sources'))
    assert.equal(listRes.status, 200)
    const list = (await listRes.json()) as { sources: Array<{ id: string; enabled: boolean }>; proposals: Array<{ id: string }> }
    assert.ok(list.sources.length >= 8)
    assert.equal(list.proposals.length, 1)

    const toggleRes = await handler(new Request('https://ops.example.org/v1/ops/kabar-sources/jubi', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    }))
    assert.equal(toggleRes.status, 200)
    assert.equal(((await toggleRes.json()) as { enabled: boolean }).enabled, false)

    const decideRes = await handler(new Request(`https://ops.example.org/v1/ops/kabar-sources/proposals/${prop.id}/decide`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'approved' }),
    }))
    assert.equal(decideRes.status, 200)
    assert.equal(((await decideRes.json()) as { state: string }).state, 'approved')

    const secondDecide = await handler(new Request(`https://ops.example.org/v1/ops/kabar-sources/proposals/${prop.id}/decide`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'rejected' }),
    }))
    assert.equal(secondDecide.status, 409)
  } finally {
    s.close()
  }
})

test('runPertanyaanHarian uses warm santai voice in casual rooms and calm tenang voice in civic rooms', async () => {
  const s = new Etnos(':memory:', 'https://voice.example.org')
  try {
    const owner = s.provision('did:web:voice-owner.example', 'Owner')
    const casual = s.createCommunity(owner.actor.id, 'Kopi Sore', 'Casual', 'public', true, 'open')
    const civic = s.createCommunity(owner.actor.id, 'Forum Musyawarah', 'Civic', 'public', true, 'open')
    const groups = new Groups(s)
    const civicOrg = groups.create(owner.actor.id, 'Dewan Uji', 'Desc', 'institution', 'public')
    groups.bind(owner.actor.id, civicOrg.id, civic.id)
    s.run(
      "INSERT INTO contexts(id,slug,title,kind,description,language,aliases,created,active,facet) VALUES('ctx-kind-musy','komunitas-musyawarah','Musyawarah','topic','Civic','id','[]',?,1,'community-kind')",
      s.clock(),
    )
    s.run('INSERT INTO community_contexts(community_id,context_id,issuer_id,created) VALUES(?,?,?,?)', civic.id, 'ctx-kind-musy', owner.actor.id, s.clock())
    s.run(
      "INSERT INTO contexts(id,slug,title,kind,description,language,aliases,created,active,facet) VALUES('ctx-danau-uji','danau-uji','Danau Uji','place','Danau di pegunungan','id','[]',?,1,'place')",
      s.clock(),
    )

    const access = new AgentAccess(s)
    const casualAgent = access.enroll(owner.actor.id, { communityId: casual.id, name: 'Aksara', role: 'steward', family: 'aksara' })
    access.admit(owner.actor.id, casualAgent.agent_id)
    const casualMandate = s.mandate(owner.actor.id, casualAgent.agent_id, casual.id, 'Ask', s.clock() + 86_400_000, 10)

    const civicAgent = access.enroll(owner.actor.id, { communityId: civic.id, name: 'Aksara Civic', role: 'steward', family: 'aksara' })
    access.admit(owner.actor.id, civicAgent.agent_id)
    const civicMandate = s.mandate(owner.actor.id, civicAgent.agent_id, civic.id, 'Ask', s.clock() + 86_400_000, 10)

    const pCasual = await runAutonomousSkill(
      s,
      'pertanyaan-harian',
      { communityId: casual.id, communityTitle: casual.title, agentId: casualAgent.agent_id, postingMandateId: casualMandate, editorialMandateId: null },
      {},
      () => {},
    )
    const idCasual = pCasual.commit().resultId
    const textCasual = s.get<{ text: string }>('SELECT text FROM posts WHERE id=?', idCasual)!.text
    assert.match(textCasual, /\b(ko|su|kah)\b/i)

    const pCivic = await runAutonomousSkill(
      s,
      'pertanyaan-harian',
      { communityId: civic.id, communityTitle: civic.title, agentId: civicAgent.agent_id, postingMandateId: civicMandate, editorialMandateId: null },
      {},
      () => {},
    )
    const idCivic = pCivic.commit().resultId
    const textCivic = s.get<{ text: string }>('SELECT text FROM posts WHERE id=?', idCivic)!.text
    assert.doesNotMatch(textCivic, /\b(sa|ko|su|kah|trada|dorang)\b/i)
  } finally {
    s.close()
  }
})
