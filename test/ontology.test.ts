import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Etnos } from '../src/core/store.ts'
import { api } from '../src/core/api.ts'
import { parse as parseYaml } from '../src/core/yaml.ts'
import { Groups } from '../src/community/groups.ts'
import { Wiki } from '../src/knowledge/wiki.ts'
import { KnowledgeModel } from '../src/knowledge/knowledge-model.ts'
import { Periksa, REASON_CODES } from '../src/knowledge/periksa.ts'
import { OntologyService, UCE_PROBE_THRESHOLD } from '../src/knowledge/ontology-service.ts'
import { CardRegistry } from '../src/posts/card-registry.ts'
import { AgentAccess } from '../src/agents/agent-access.ts'
import { agentRoutes } from '../src/agents/agent-mcp.ts'
import { Graph } from '../src/silsilah/graph.ts'
import { Silsilah } from '../src/silsilah/silsilah.ts'
import { sukuData } from '../src/silsilah/silsilah-api.ts'
import type { Seed } from '../src/silsilah/model.ts'
import meeSeed from '../src/silsilah/seed/mee.json' with { type: 'json' }
import {
  BIOIO_SCHEMAS,
  PROFILE_IDS,
  checkAnswerable,
  composeProfiles,
  filterPaidSafe,
  getProfile,
  listProfiles,
  packEtnosBundle,
  unpackEtnosBundle,
  verifyEtnosBundle,
  type Witness,
} from '../packages/ontology/src/index.ts'

const ROOT = new URL('..', import.meta.url).pathname

function walkFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? walkFiles(full) : [full]
  })
}

function makeFixture() {
  let now = 1_766_500_000_000
  const s = new Etnos(':memory:', 'https://ontology.example', () => now)
  const op = s.provision('did:web:op.example', 'Operator Uji')
  const steward = s.provision('did:web:steward.example', 'Pengurus Uji')
  const member = s.provision('did:web:member.example', 'Anggota Uji')
  const outsider = s.provision('did:web:outsider.example', 'Pengunjung Uji')
  const pubRoom = s.createCommunity(steward.actor.id, 'Ruang Umum Uji', 'Diskusi umum terbuka.', 'public', true, 'open')
  const privRoom = s.createCommunity(steward.actor.id, 'Ruang Rahasia Adat Uji', 'RAHASIA-KOMUNITAS-TERTUTUP', 'hidden-private')
  const listedPriv = s.createCommunity(steward.actor.id, 'Ruang Terdaftar Tertutup Uji', 'RAHASIA-LISTED-PRIVATE', 'listed-private')
  s.setMember(steward.actor.id, pubRoom.id, member.actor.id, true)
  s.setMember(steward.actor.id, privRoom.id, member.actor.id, true)
  s.setMember(steward.actor.id, listedPriv.id, member.actor.id, true)

  const groups = new Groups(s, { stewardDid: op.actor.did })
  const wiki = new Wiki(s)
  const model = new KnowledgeModel(s, groups)
  const silsilah = new Silsilah(s, groups, { operator: (id) => id === op.actor.id })
  const cards = new CardRegistry(s)
  const periksa = new Periksa(s)
  const bundleSecret = 'test-bundle-signing-secret-b1-0123456789abcdef'
  const ontology = new OntologyService({ store: s, groups, wiki, model, silsilah, cards, bundleSecret })
  const agents = new AgentAccess(s, { stewardDid: op.actor.did })
  const handle = api(s, { stewardDid: op.actor.did, agentAccess: agents, bundleSecret })
  const mcp = agentRoutes(s, agents)

  const call = (
    path: string,
    opts: { token?: string; method?: string; body?: unknown; accept?: string } = {},
  ) =>
    handle(
      new Request('https://ontology.example' + path, {
        method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
        headers: {
          ...(opts.token ? { authorization: 'Bearer ' + opts.token } : {}),
          ...(opts.accept ? { accept: opts.accept } : {}),
          ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
        },
        ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      }),
    )

  const callMcp = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await mcp(
      new Request('https://ontology.example/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name, arguments: args },
        }),
      }),
    )
    const raw = await res!.text()
    const payload = JSON.parse(
      raw.startsWith('event:')
        ? raw
            .split('\n')
            .find((l) => l.startsWith('data: '))!
            .slice(6)
        : raw,
    ) as { result?: { isError?: boolean; structuredContent?: { data?: unknown }; content?: { text?: string }[] }; error?: unknown }
    return { status: res!.status, payload }
  }

  return {
    s,
    op,
    steward,
    member,
    outsider,
    pubRoom,
    privRoom,
    listedPriv,
    groups,
    wiki,
    model,
    silsilah,
    cards,
    periksa,
    ontology,
    agents,
    bundleSecret,
    call,
    callMcp,
    tick: (ms: number) => {
      now += ms
    },
  }
}

test('packages/ontology is strictly domain-free, Apache-2.0 licensed, and has zero em dashes', () => {
  const pkgDir = join(ROOT, 'packages', 'ontology')
  const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as {
    name: string
    license: string
    type: string
  }
  assert.equal(pkg.name, '@abstraksi/ontology')
  assert.equal(pkg.license, 'Apache-2.0')
  assert.equal(pkg.type, 'module')

  const forbidden = /\b(papua|mee|nabire|jayapura|cenderawasih|paniai|dogiyai|ekari|wamena|biak|sorong|merauke|intan jaya|deiyai|dani|asmat)\b/i
  const allFiles = walkFiles(pkgDir)
  assert.ok(allFiles.length >= 12, 'packages/ontology contains manifest, LICENSE, 6 YAML profiles, and src files')

  for (const file of allFiles) {
    const content = readFileSync(file, 'utf8')
    assert.doesNotMatch(content, forbidden, `Domain-specific term leaked into ${file}`)
    assert.equal(content.includes('\u2014'), false, `Em dash found in ${file}`)
  }
})

test('all 6 YAML profiles match the worker-safe TS registry and include BioIO wetware envelopes', () => {
  assert.equal(PROFILE_IDS.length, 6)
  assert.equal(listProfiles().length, 6)

  for (const id of PROFILE_IDS) {
    const yamlPath = join(ROOT, 'packages', 'ontology', 'profiles', `${id}.yaml`)
    const parsed = parseYaml(readFileSync(yamlPath, 'utf8')) as Record<string, unknown>
    const registered = getProfile(id)
    assert.ok(registered, `Profile ${id} registered`)
    assert.equal(parsed.id, registered.id)
    assert.equal(parsed.version, registered.version)
    assert.equal(parsed.title, registered.title)
    assert.deepEqual(parsed.subjectKinds, registered.subjectKinds)
    assert.deepEqual(parsed.predicates, registered.predicates)
    assert.deepEqual(parsed.metricKeys, registered.metricKeys)
    assert.deepEqual(parsed.externalIdSchemes, registered.externalIdSchemes)
    assert.deepEqual(parsed.cardActions, registered.cardActions)
  }

  const discovery = getProfile('discovery')!
  assert.ok(discovery.schemas)
  assert.ok(discovery.schemas['dev.abstraksi.wetware.spikeTrace'])
  assert.ok(discovery.schemas['dev.abstraksi.wetware.assayEnvelope'])
  assert.ok(BIOIO_SCHEMAS['dev.abstraksi.wetware.spikeTrace'])
  assert.ok(BIOIO_SCHEMAS['dev.abstraksi.wetware.assayEnvelope'])

  const composed = composeProfiles(['bioregion', 'discovery'])
  assert.ok(composed.subjectKinds.includes('place'), 'inherits generic')
  assert.ok(composed.subjectKinds.includes('watershed'), 'includes bioregion')
  assert.ok(composed.subjectKinds.includes('assay'), 'includes discovery')
  assert.ok(composed.schemas?.['dev.abstraksi.wetware.spikeTrace'])
  assert.throws(() => composeProfiles(['does-not-exist']), /Unknown ontology profile/)
})

test('reader-first eligibility enforces withdrawn, inactive witness, private scope, agent public-only, and paidSafe', () => {
  const activeWitness: Witness = {
    id: 'w-active',
    kind: 'document',
    title: 'Open source report',
    licence: 'CC-BY-4.0',
    visibility: 'public',
    communityId: null,
    active: true,
  }
  const withdrawnWitness: Witness = {
    id: 'w-gone',
    kind: 'document',
    title: 'Withdrawn source',
    licence: 'CC-BY-4.0',
    visibility: 'public',
    communityId: null,
    active: false,
    withdrawn: true,
  }
  const index = new Map<string, Witness>([
    [activeWitness.id, activeWitness],
    [withdrawnWitness.id, withdrawnWitness],
  ])

  const anon = { actorKind: 'anonymous' as const }
  const member = { actorId: 'u1', actorKind: 'human' as const, memberCommunityIds: ['room-1'] }
  const outsider = { actorId: 'u2', actorKind: 'human' as const, memberCommunityIds: ['room-2'] }
  const agent = { actorId: 'a1', actorKind: 'agent' as const, memberCommunityIds: ['room-1'] }

  assert.equal(checkAnswerable(anon, { visibility: 'public', withdrawn: true }).reason, 'withdrawn')
  assert.equal(checkAnswerable(anon, { visibility: 'public', active: false }).reason, 'inactive-witness')
  assert.equal(
    checkAnswerable(anon, { visibility: 'public', witnessIds: ['w-gone'] }, index).reason,
    'inactive-witness',
  )
  assert.equal(
    checkAnswerable(anon, { visibility: 'public', witnessIds: ['w-active'] }, index).allowed,
    true,
  )

  const privItem = { visibility: 'community' as const, communityId: 'room-1', licence: 'CC-BY-4.0' }
  assert.equal(checkAnswerable(anon, privItem).allowed, false)
  assert.equal(checkAnswerable(outsider, privItem).allowed, false)
  assert.equal(checkAnswerable(agent, privItem).reason, 'agent-public-only')
  assert.equal(checkAnswerable(member, privItem).allowed, true)

  const ncRow = { visibility: 'public' as const, licence: 'CC BY-NC 3.0' }
  const openRow = { visibility: 'public' as const, licence: 'CC-BY-4.0' }
  const unknownRow = { visibility: 'public' as const, licence: '' }
  assert.equal(checkAnswerable({ ...anon, paidOutput: true }, ncRow).reason, 'non-commercial-excluded')
  assert.equal(checkAnswerable({ ...anon, paidOutput: true }, unknownRow).reason, 'missing-licence')
  assert.equal(checkAnswerable({ ...anon, paidOutput: true }, openRow).allowed, true)
  assert.deepEqual(filterPaidSafe([ncRow, openRow, unknownRow]), [openRow])
})

test('signed .etnos bundle round-trips cleanly and fails closed on any tampering', async () => {
  const secret = 'unit-test-hmac-secret-xyz'
  const bundle = await packEtnosBundle({
    origin: 'https://node.example',
    scope: 'public',
    communityId: null,
    paidSafe: true,
    createdAt: 1_766_500_000_000,
    keyId: 'k1',
    secret,
    profiles: listProfiles(),
    subjects: [
      {
        slug: 'river-basin',
        kind: 'watershed',
        title: 'Upper River Basin',
        description: 'Open watershed reference',
        aliases: ['URB'],
        visibility: 'public',
        communityId: null,
        licence: 'CC-BY-4.0',
      },
    ],
    witnesses: [
      {
        id: 'w1',
        kind: 'measurement',
        title: 'Gauge Log 2026',
        licence: 'CC-BY-4.0',
        visibility: 'public',
        communityId: null,
        active: true,
      },
    ],
    assertions: [],
    relations: [],
    metrics: [],
  })

  const ok = await verifyEtnosBundle(bundle, secret)
  assert.equal(ok.valid, true)
  if (ok.valid) {
    assert.equal(ok.counts.subjects, 1)
    assert.equal(ok.counts.witnesses, 1)
  }

  const unpacked = await unpackEtnosBundle(bundle, secret)
  assert.equal(unpacked.payload.subjects[0]!.slug, 'river-basin')

  // Tamper payload subject title -> fails closed
  const tamperedPayload = structuredClone(bundle)
  tamperedPayload.payload.subjects[0]!.title = 'Tampered Basin'
  const resPayload = await verifyEtnosBundle(tamperedPayload, secret)
  assert.equal(resPayload.valid, false)
  await assert.rejects(() => unpackEtnosBundle(tamperedPayload, secret), /Tampered payload/)

  // Tamper manifest paidSafe flag -> fails signature check
  const tamperedManifest = structuredClone(bundle)
  tamperedManifest.manifest.paidSafe = false
  const resManifest = await verifyEtnosBundle(tamperedManifest, secret)
  assert.equal(resManifest.valid, false)

  // Wrong secret -> fails closed
  const resWrongSecret = await verifyEtnosBundle(bundle, 'other-secret')
  assert.equal(resWrongSecret.valid, false)
})

test('HTTP ontology endpoints, subject bridges, paidSafe NC exclusion, and adversarial privacy isolation', async () => {
  const f = makeFixture()
  try {
    // Public place & language contexts
    const placeCtx = f.groups.createContext(f.op.actor.id, {
      slug: 'danau-tigi',
      title: 'Danau Tigi',
      kind: 'place',
      description: 'Danau di dataran tinggi tengah.',
      language: 'id',
      aliases: [],
      facet: 'regency',
    })
    f.groups.createContext(f.op.actor.id, {
      slug: 'bahasa-ekari',
      title: 'Bahasa Mee',
      kind: 'language',
      description: 'Bahasa penutur di wilayah Paniai.',
      language: 'id',
      aliases: ['glottocode:ekar1243'],
    })
    f.groups.labelCommunity(f.steward.actor.id, f.pubRoom.id, placeCtx.id, false, 'about')

    // Public and private institutions
    const pubGroup = f.groups.create(f.steward.actor.id, 'Lembaga Terbuka Uji', 'Lembaga publik.', 'institution', 'public')
    f.groups.create(f.steward.actor.id, 'Lembaga Rahasia Uji', 'RAHASIA-LEMBAGA', 'institution', 'hidden-private')

    // Accepted public wiki page + unaccepted draft
    const page = f.wiki.create(f.steward.actor.id, f.pubRoom.id, 'Danau Tigi')
    const prop = f.wiki.propose(
      f.steward.actor.id,
      page.id,
      null,
      'Danau Tigi terletak di wilayah pegunungan tengah [1].',
      ['https://example.org/danau-tigi'],
      'id',
      'Catatan umum',
    )
    f.wiki.decide(f.steward.actor.id, prop.id, prop.digest, true)
    f.wiki.createDraft(f.steward.actor.id, f.pubRoom.id, 'Draf Rahasia Belum Terbit', {
      text: 'RAHASIA-DRAF-WIKI',
      citations: ['https://example.org/draf'],
      language: 'id',
      perspective: 'Draf',
    })

    // KnowledgeModel seed: 1 public entity with 1 CC-BY-4.0 witness + 1 CC BY-NC 3.0 witness
    f.model.importSeed(f.op.actor.id, {
      version: 1,
      entities: [
        {
          slug: 'danau-tigi',
          class: 'tempat',
          title: 'Danau Tigi',
          description: 'Danau di kawasan pegunungan.',
          aliases: ['Tigi'],
          context: 'danau-tigi',
          origin: 'uji',
        },
        {
          slug: 'paniai',
          class: 'tempat',
          title: 'Paniai',
          description: 'Wilayah danau di dataran tinggi.',
          aliases: [],
          context: null,
          origin: 'uji',
        },
      ],
      witnesses: [
        {
          key: 'open-report-2026',
          kind: 'document',
          title: 'Laporan Terbuka 2026',
          url: 'https://example.org/open-report',
          publisher: 'Pusat Data Terbuka',
          licence: 'CC-BY-4.0',
          year: 2026,
          language: 'id',
          voice: 'akademik',
          excerpts: [{ digest: 'd1', text: 'Danau Tigi berada di kawasan Paniai.', section: 'hlm 1' }],
        },
        {
          key: 'steltenpool-nc-1969',
          kind: 'document',
          title: 'Sumber NC Steltenpool 1969',
          url: 'https://example.org/nc-1969',
          publisher: 'Penerbit NC',
          licence: 'CC BY-NC 3.0',
          year: 1969,
          language: 'id',
          voice: 'misi',
          excerpts: [{ digest: 'd2', text: 'Catatan NC khusus tentang Danau Tigi.', section: 'hlm 9' }],
        },
      ],
      mentions: [
        { entity: 'danau-tigi', witness: 'open-report-2026', excerpt: 'd1', surface: 'Danau Tigi' },
        { entity: 'danau-tigi', witness: 'steltenpool-nc-1969', excerpt: 'd2', surface: 'Danau Tigi' },
      ],
      assertions: [
        {
          subject: 'danau-tigi',
          predicate: 'berada-di',
          object: 'paniai',
          status: 'accepted',
          origin: 'uji',
          support: [{ witness: 'open-report-2026', excerpt: 'd1' }],
        },
        {
          subject: 'danau-tigi',
          predicate: 'bagian-dari',
          object: 'paniai',
          status: 'accepted',
          origin: 'uji',
          support: [{ witness: 'steltenpool-nc-1969', excerpt: 'd2' }],
        },
      ],
    })

    // Private km_entity in hidden-private community
    f.s.run(
      "INSERT INTO km_entities VALUES('lokasi-rahasia','tempat','Lokasi Rahasia Uji','RAHASIA-ENTITAS','[]',NULL,?,'accepted',NULL,'uji',?,?,1,?,?)",
      f.privRoom.id,
      f.steward.actor.id,
      f.steward.actor.id,
      f.s.clock(),
      f.s.clock(),
    )

    // External IDs, public + NC + private metrics, public + private staged concepts
    f.ontology.addExternalId({
      subjectSlug: 'danau-tigi',
      scheme: 'wikidata',
      externalId: 'Q5214954',
      url: 'https://www.wikidata.org/entity/Q5214954',
      verified: true,
    })
    f.ontology.addMetric({
      id: 'm-open',
      subjectSlug: 'danau-tigi',
      metricKey: 'elevation_m',
      valueNum: 1700,
      unit: 'm',
      period: '2026',
      visibility: 'public',
      licence: 'CC-BY-4.0',
    })
    f.ontology.addMetric({
      id: 'm-nc',
      subjectSlug: 'danau-tigi',
      metricKey: 'rainfall_mm',
      valueNum: 3200,
      unit: 'mm',
      period: '1969',
      visibility: 'public',
      licence: 'CC BY-NC 4.0',
    })
    f.ontology.addMetric({
      id: 'm-priv',
      subjectSlug: 'danau-tigi',
      metricKey: 'sacred_site_count',
      valueNum: 3,
      valueText: 'RAHASIA-METRIK-PRIVAT',
      unit: 'lokasi',
      period: '2026',
      visibility: 'community',
      licence: 'CC-BY-4.0',
      communityId: f.privRoom.id,
    })

    f.ontology.upsertConcept({ conceptId: 'u:highland-lake', bank: 'universal', label: 'Danau dataran tinggi' })
    f.ontology.upsertConcept({
      conceptId: 'l:rahasia-adat',
      bank: 'local',
      label: 'RAHASIA-KONSEP-PRIVAT',
      authorityDid: 'did:web:dewan-adat.example',
    })
    f.ontology.tagItemConcept({
      entityKind: 'subject',
      entityId: 'danau-tigi',
      conceptId: 'u:highland-lake',
      bank: 'universal',
      visibility: 'public',
    })
    f.ontology.tagItemConcept({
      entityKind: 'subject',
      entityId: 'danau-tigi',
      conceptId: 'l:rahasia-adat',
      bank: 'local',
      visibility: 'community',
      communityId: f.privRoom.id,
    })

    // Public Kamus entries (1 CC-BY-4.0 + 1 CC BY-NC 3.0) + 1 Private Kamus entry
    f.s.run(
      `INSERT INTO kamus_entries(id,community_id,lemma,norm,gloss,pos,context,source,licence,page,state,claim_id,uses,speakers,examples,created,updated,sensitive)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      'k-open', f.pubRoom.id, 'uwo', 'uwo', 'air', 'nomina', 'Alam', 'penutur', 'CC-BY-4.0', null, 'proposed', null, 5, 2, '[]', f.s.clock(), f.s.clock(), 0,
    )
    f.s.run(
      `INSERT INTO kamus_entries(id,community_id,lemma,norm,gloss,pos,context,source,licence,page,state,claim_id,uses,speakers,examples,created,updated,sensitive)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      'k-nc', f.pubRoom.id, 'ugee', 'ugee', 'ubi jalar (sumber NC)', 'nomina', 'Kebun', 'seed:steltenpool', 'CC BY-NC 3.0', 12, 'seed', null, 1, 0, '[]', f.s.clock(), f.s.clock(), 0,
    )
    f.s.run(
      `INSERT INTO kamus_entries(id,community_id,lemma,norm,gloss,pos,context,source,licence,page,state,claim_id,uses,speakers,examples,created,updated,sensitive)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      'k-priv', f.privRoom.id, 'rahasiaword', 'rahasiaword', 'RAHASIA-KAMUS-PRIVAT', 'nomina', 'Adat', 'penutur', 'CC-BY-4.0', null, 'proposed', null, 2, 1, '[]', f.s.clock(), f.s.clock(), 0,
    )

    // 1. Civic SWM topology.json: public-only, zero private metadata
    const topoRes = await f.call('/v1/ontology/topology.json')
    assert.equal(topoRes.status, 200)
    const topoText = await topoRes.text()
    assert.doesNotMatch(topoText, /RAHASIA-KOMUNITAS-TERTUTUP|RAHASIA-LISTED-PRIVATE|RAHASIA-LEMBAGA|Ruang Rahasia Adat|Ruang Terdaftar Tertutup/)
    const topo = JSON.parse(topoText) as {
      schema: string
      profiles: string[]
      places: { slug: string }[]
      languages: { slug: string; glottocode: string | null }[]
      communities: { id: string }[]
      institutions: { id: string }[]
      cards: { cardType: string; defaultEnabled: boolean }[]
    }
    assert.equal(topo.schema, 'etnos.ontology.topology/v1')
    assert.equal(topo.profiles.length, 6)
    assert.ok(topo.places.some((p) => p.slug === 'danau-tigi'))
    assert.ok(topo.languages.some((l) => l.slug === 'bahasa-ekari' && l.glottocode === 'ekar1243'))
    assert.deepEqual(topo.communities.map((c) => c.id), [f.pubRoom.id])
    assert.deepEqual(topo.institutions.map((g) => g.id), [pubGroup.id])
    assert.equal(topo.cards.find((c) => c.cardType === 'bagasi')?.defaultEnabled, false)

    // 2. Apache Ossie YAML & W3C SKOS Turtle + ?paid_safe=1 NC exclusion
    const ossieFreeRes = await f.call('/v1/ontology/ossie.yaml')
    assert.equal(ossieFreeRes.status, 200)
    assert.match(ossieFreeRes.headers.get('content-type') ?? '', /^text\/yaml/)
    const ossieFree = await ossieFreeRes.text()
    assert.match(ossieFree, /^schema: apache-ossie\/v1/m)
    assert.match(ossieFree, /danau-tigi/)
    assert.match(ossieFree, /Sumber NC Steltenpool 1969/)
    assert.match(ossieFree, /rainfall_mm/)
    assert.doesNotMatch(ossieFree, /RAHASIA-/)

    const ossiePaid = await (await f.call('/v1/ontology/ossie.yaml?paid_safe=1')).text()
    assert.match(ossiePaid, /paidSafe: true/)
    assert.match(ossiePaid, /elevation_m/)
    assert.match(ossiePaid, /kamus:.*:uwo/)
    assert.doesNotMatch(ossiePaid, /Sumber NC Steltenpool 1969|rainfall_mm|ugee|RAHASIA-/)

    const skosFreeRes = await f.call('/v1/ontology/skos.ttl')
    assert.equal(skosFreeRes.status, 200)
    assert.match(skosFreeRes.headers.get('content-type') ?? '', /^text\/turtle/)
    const skosFree = await skosFreeRes.text()
    assert.match(skosFree, /@prefix skos:/)
    assert.match(skosFree, /skos:exactMatch <https:\/\/www\.wikidata\.org\/entity\/Q5214954>/)
    assert.match(skosFree, /ugee/)
    assert.doesNotMatch(skosFree, /RAHASIA-/)

    const skosPaid = await (await f.call('/v1/ontology/skos.ttl?paid_safe=1')).text()
    assert.match(skosPaid, /uwo/)
    assert.doesNotMatch(skosPaid, /ugee|RAHASIA-/)

    // 3. Unified Subject resolution across km_entities + wiki + silsilah + kamus, JSON & JSON-LD
    const subAnon = (await (await f.call('/v1/ontology/subject/danau-tigi')).json()) as {
      subject: { slug: string; externalIds: { externalId: string }[] }
      metrics: { id: string }[]
      concepts: { conceptId: string }[]
      bridges: string[]
      voices: Record<string, number>
    }
    assert.equal(subAnon.subject.slug, 'danau-tigi')
    assert.ok(subAnon.bridges.includes('knowledge-model'))
    assert.ok(subAnon.bridges.includes('wiki'))
    assert.ok(subAnon.bridges.includes('silsilah'))
    assert.ok(subAnon.subject.externalIds.some((e) => e.externalId === 'Q5214954'))
    assert.deepEqual(subAnon.metrics.map((m) => m.id).sort(), ['m-nc', 'm-open'])
    assert.deepEqual(subAnon.concepts.map((c) => c.conceptId), ['u:highland-lake'])

    // Member sees private metric & private concept on danau-tigi, outsider does not
    const subMember = (await (await f.call('/v1/ontology/subject/danau-tigi', { token: f.member.token })).json()) as {
      metrics: { id: string }[]
      concepts: { conceptId: string }[]
    }
    assert.ok(subMember.metrics.some((m) => m.id === 'm-priv'))
    assert.ok(subMember.concepts.some((c) => c.conceptId === 'l:rahasia-adat'))

    const subOutsider = (await (await f.call('/v1/ontology/subject/danau-tigi', { token: f.outsider.token })).json()) as {
      metrics: { id: string }[]
      concepts: { conceptId: string }[]
    }
    assert.equal(subOutsider.metrics.some((m) => m.id === 'm-priv'), false)
    assert.equal(subOutsider.concepts.some((c) => c.conceptId === 'l:rahasia-adat'), false)

    // Private-only entity & private-only kamus lexeme return 404 for outsider/anon/agent, 200 for human member
    const agentRec = f.s.provision('did:web:agent-b1.example', 'Aksara Uji', f.steward.actor.id)
    f.s.setMember(f.steward.actor.id, f.privRoom.id, agentRec.actor.id, true)
    assert.equal((await f.call('/v1/ontology/subject/lokasi-rahasia')).status, 404)
    assert.equal((await f.call('/v1/ontology/subject/lokasi-rahasia', { token: f.outsider.token })).status, 404)
    assert.equal((await f.call('/v1/ontology/subject/lokasi-rahasia', { token: agentRec.token })).status, 404)
    assert.equal((await f.call('/v1/ontology/subject/lokasi-rahasia', { token: f.member.token })).status, 200)
    assert.equal((await f.call('/v1/ontology/subject/kamus:rahasiaword')).status, 404)
    assert.equal((await f.call('/v1/ontology/subject/kamus:rahasiaword', { token: agentRec.token })).status, 404)
    assert.equal((await f.call('/v1/ontology/subject/kamus:rahasiaword', { token: f.member.token })).status, 200)
    const subAgent = (await (await f.call('/v1/ontology/subject/danau-tigi', { token: agentRec.token })).json()) as {
      metrics: { id: string }[]
      concepts: { conceptId: string }[]
    }
    assert.equal(subAgent.metrics.some((m) => m.id === 'm-priv'), false)
    assert.equal(subAgent.concepts.some((c) => c.conceptId === 'l:rahasia-adat'), false)

    // Silsilah bridge via /v1/ontology/subject/suku-mee and /v1/ontology/subject/nawipa
    const silsilahSuku = (await (await f.call('/v1/ontology/subject/suku-mee')).json()) as {
      subject: { slug: string; kind: string }
      bridges: string[]
      assertions: { predicate: string }[]
    }
    assert.equal(silsilahSuku.subject.slug, 'mee')
    assert.ok(silsilahSuku.bridges.includes('silsilah'))
    assert.ok(silsilahSuku.assertions.some((a) => a.predicate === 'jumlah-kelompok'))

    const silsilahSub = (await (await f.call('/v1/ontology/subject/nawipa')).json()) as {
      subject: { slug: string; kind: string }
      bridges: string[]
      relations: { predicate: string }[]
    }
    assert.equal(silsilahSub.subject.slug, 'nawipa')
    assert.ok(silsilahSub.bridges.includes('silsilah'))
    assert.ok(silsilahSub.relations.some((r) => r.predicate === 'anggota-kelompok'))

    // Kamus public subject with ?paid_safe=1 strips NC entry
    assert.equal((await f.call('/v1/ontology/subject/kamus:ugee')).status, 200)
    assert.equal((await f.call('/v1/ontology/subject/kamus:ugee?paid_safe=1')).status, 404)
    assert.equal((await f.call('/v1/ontology/subject/kamus:uwo?paid_safe=1')).status, 200)

    // JSON-LD + PROV-O via Accept header and ?format=jsonld
    const ldRes = await f.call('/v1/ontology/subject/danau-tigi', { accept: 'application/ld+json' })
    assert.equal(ldRes.status, 200)
    assert.match(ldRes.headers.get('content-type') ?? '', /^application\/ld\+json/)
    const ld = (await ldRes.json()) as Record<string, unknown>
    assert.ok(ld['@context'])
    assert.ok(Array.isArray(ld['prov:wasDerivedFrom']) && (ld['prov:wasDerivedFrom'] as unknown[]).length >= 1)
    assert.ok(Array.isArray(ld['owl:sameAs']) && (ld['owl:sameAs'] as string[]).includes('https://www.wikidata.org/entity/Q5214954'))

    const ldQueryRes = await f.call('/v1/ontology/subject/danau-tigi?format=jsonld')
    assert.match(ldQueryRes.headers.get('content-type') ?? '', /^application\/ld\+json/)

    // 4. Signed .etnos bundle HTTP export + verify + tamper rejection + steward scoping
    const pubBundleRes = await f.call('/v1/ontology/bundle?paid_safe=1')
    assert.equal(pubBundleRes.status, 200)
    const pubBundleText = await pubBundleRes.text()
    assert.doesNotMatch(pubBundleText, /RAHASIA-|Sumber NC Steltenpool|ugee|m-nc/)
    const pubBundle = JSON.parse(pubBundleText) as {
      manifest: { scope: string; paidSafe: boolean }
      payload: { subjects: { title: string }[]; metrics: { id: string; metricKey: string }[] }
    }
    assert.equal(pubBundle.payload.metrics.some((m) => m.id === 'm-nc' || m.metricKey === 'rainfall_mm'), false)
    assert.equal(pubBundle.payload.metrics.some((m) => m.id === 'm-open'), true)
    assert.equal(pubBundle.manifest.scope, 'public')
    assert.equal(pubBundle.manifest.paidSafe, true)

    const verifyOk = await f.call('/v1/ontology/bundle/verify', { method: 'POST', body: pubBundle })
    assert.equal(verifyOk.status, 200)
    const verifyOkBody = (await verifyOk.json()) as { valid: boolean; counts: { subjects: number } }
    assert.equal(verifyOkBody.valid, true)
    assert.ok(verifyOkBody.counts.subjects >= 1)

    const tampered = structuredClone(pubBundle)
    tampered.payload.subjects[0]!.title = 'Diubah diam-diam'
    const verifyBad = await f.call('/v1/ontology/bundle/verify', { method: 'POST', body: tampered })
    assert.equal(verifyBad.status, 400)

    // Community-scoped bundle requires steward auth
    assert.equal((await f.call(`/v1/ontology/bundle?communityId=${f.privRoom.id}`)).status, 401)
    assert.equal((await f.call(`/v1/ontology/bundle?communityId=${f.privRoom.id}`, { token: f.outsider.token })).status, 404)
    assert.equal((await f.call(`/v1/ontology/bundle?communityId=${f.privRoom.id}`, { token: f.member.token })).status, 403)
    const stewardBundleRes = await f.call(`/v1/ontology/bundle?communityId=${f.privRoom.id}`, { token: f.steward.token })
    assert.equal(stewardBundleRes.status, 200)
    const stewardBundle = (await stewardBundleRes.json()) as { manifest: { scope: string; communityId: string } }
    assert.equal(stewardBundle.manifest.scope, 'community')
    assert.equal(stewardBundle.manifest.communityId, f.privRoom.id)
    assert.equal((await f.call('/v1/ontology/bundle/verify', { method: 'POST', body: stewardBundle })).status, 200)

    // 5. Public MCP ontology tools: strictly public-only
    const mcpTopo = await f.callMcp('etnos_ontology_topology')
    assert.equal(mcpTopo.status, 200)
    const mcpTopoJson = JSON.stringify(mcpTopo.payload)
    assert.match(mcpTopoJson, /danau-tigi/)
    assert.doesNotMatch(mcpTopoJson, /RAHASIA-/)

    const mcpSubPublic = await f.callMcp('etnos_ontology_subject', { slug: 'danau-tigi' })
    assert.equal(mcpSubPublic.status, 200)
    const mcpSubJson = JSON.stringify(mcpSubPublic.payload)
    assert.match(mcpSubJson, /Danau Tigi/)
    assert.doesNotMatch(mcpSubJson, /RAHASIA-|m-priv|l:rahasia-adat/)

    const mcpSubPrivate = await f.callMcp('etnos_ontology_subject', { slug: 'lokasi-rahasia' })
    assert.equal(mcpSubPrivate.payload.result?.isError, true)
    assert.doesNotMatch(JSON.stringify(mcpSubPrivate.payload), /RAHASIA-/)

    const mcpGaps = await f.callMcp('etnos_ontology_gaps', { limit: 10 })
    assert.equal(mcpGaps.status, 200)
    const mcpGapsJson = JSON.stringify(mcpGaps.payload)
    assert.match(mcpGapsJson, /bahasa-ekari/)
    assert.doesNotMatch(mcpGapsJson, /RAHASIA-|Draf Rahasia/)
  } finally {
    f.s.close()
  }
})

test('Periksa reason receipts preserve plural authority_did norms and keep backward compatibility', async () => {
  const f = makeFixture()
  try {
    const voterA = f.s.provision('did:web:voter-a.example', 'Penutur A')
    const voterB = f.s.provision('did:web:voter-b.example', 'Penutur B')
    f.s.setMember(f.steward.actor.id, f.pubRoom.id, voterA.actor.id, true)
    f.s.setMember(f.steward.actor.id, f.pubRoom.id, voterB.actor.id, true)

    const claim = f.periksa.propose(f.steward.actor.id, f.pubRoom.id, {
      kind: 'sense',
      subject: 'uwo',
      statement: 'Uwo berarti air dalam bahasa Mee.',
      evidence: [{ text: 'Percakapan harian.' }],
    })

    // Invalid reason code / URI / authority DID are rejected
    assert.throws(
      () => f.periksa.answer(voterA.actor.id, claim.id, { answer: 'yes', reasonCode: 'invented-code' }),
      /Invalid reason code/,
    )
    assert.throws(
      () =>
        f.periksa.answer(voterA.actor.id, claim.id, {
          answer: 'yes',
          reasonCode: 'cited-primary-source',
          precedentUri: 'javascript:alert(1)',
        }),
      /Invalid precedent URI/,
    )
    assert.throws(
      () =>
        f.periksa.answer(voterA.actor.id, claim.id, {
          answer: 'yes',
          reasonCode: 'cited-primary-source',
          authorityDid: 'not-a-did',
        }),
      /Invalid authority DID/,
    )

    // Backward-compatible call without reason fields still works
    const legacy = f.periksa.answer(f.member.actor.id, claim.id, { answer: 'yes' })
    assert.equal(legacy.claim.yes, 1)
    assert.equal(legacy.claim.reasons, undefined)

    // Two distinct authorities answer with structured reason receipts
    f.periksa.answer(voterA.actor.id, claim.id, {
      answer: 'yes',
      reasonCode: REASON_CODES[0],
      authorityDid: 'did:web:dewan-adat.example',
      precedentUri: 'https://ontology.example/wiki/bahasa-mee',
      note: 'Dipakai sehari-hari di lembah.',
    })
    const resB = f.periksa.answer(voterB.actor.id, claim.id, {
      answer: 'no',
      reasonCode: 'regional-variant',
      authorityDid: 'did:web:kampus-bahasa.example',
      precedentUri: 'https://ontology.example/wiki/dialek-barat',
    })

    assert.ok(resB.claim.reasons)
    assert.equal(resB.claim.reasons.length, 2, 'plural authority norms remain separate side by side')
    const adat = resB.claim.reasons.find((r) => r.authorityDid === 'did:web:dewan-adat.example')
    const kampus = resB.claim.reasons.find((r) => r.authorityDid === 'did:web:kampus-bahasa.example')
    assert.deepEqual(adat, {
      authorityDid: 'did:web:dewan-adat.example',
      reasonCode: 'verified-local-speaker',
      count: 1,
      precedentUris: ['https://ontology.example/wiki/bahasa-mee'],
    })
    assert.deepEqual(kampus, {
      authorityDid: 'did:web:kampus-bahasa.example',
      reasonCode: 'regional-variant',
      count: 1,
      precedentUris: ['https://ontology.example/wiki/dialek-barat'],
    })

    // Retracting an answer removes that actor's reason receipt
    const retracted = f.periksa.answer(voterB.actor.id, claim.id, { answer: null })
    assert.equal(retracted.claim.reasons?.length, 1)
    assert.equal(retracted.claim.reasons?.[0]?.authorityDid, 'did:web:dewan-adat.example')

    // Also verify HTTP route passes reason receipt fields cleanly
    const httpRes = await f.call(`/v1/claims/${claim.id}/answer`, {
      token: voterB.token,
      method: 'POST',
      body: {
        answer: 'yes',
        reasonCode: 'cited-primary-source',
        authorityDid: 'did:web:arsip.example',
        precedentUri: 'https://ontology.example/wiki/sumber-utama',
      },
    })
    assert.equal(httpRes.status, 200)
    const httpData = (await httpRes.json()) as { claim: { reasons?: { authorityDid: string | null; reasonCode: string }[] } }
    assert.ok(httpData.claim.reasons?.some((r) => r.authorityDid === 'did:web:arsip.example' && r.reasonCode === 'cited-primary-source'))
  } finally {
    f.s.close()
  }
})

test('staged Two-Bank UCE gate keeps probe_ready=0 until 20 verified examples and flips to 1 at 20', () => {
  const f = makeFixture()
  try {
    assert.equal(UCE_PROBE_THRESHOLD, 20)
    const created = f.ontology.upsertConcept({
      conceptId: 'local:kebun-lereng',
      bank: 'local',
      label: 'Kebun lereng pegunungan',
      authorityDid: 'did:web:tani.example',
    })
    assert.equal(created.verifiedCount, 0)
    assert.equal(created.probeReady, false)

    const at19 = f.ontology.recordVerifiedLocalConcept('local:kebun-lereng', 19)
    assert.equal(at19.verifiedCount, 19)
    assert.equal(at19.probeReady, false, 'must stay probe_ready=0 while verified_count < 20')

    const at20 = f.ontology.recordVerifiedLocalConcept('local:kebun-lereng', 1)
    assert.equal(at20.verifiedCount, 20)
    assert.equal(at20.probeReady, true, 'flips probe_ready=1 once verified_count reaches 20')

    const backTo19 = f.ontology.recordVerifiedLocalConcept('local:kebun-lereng', -1)
    assert.equal(backTo19.verifiedCount, 19)
    assert.equal(backTo19.probeReady, false, 'reverts to probe_ready=0 if verified count drops below 20')
  } finally {
    f.s.close()
  }
})

test('Silsilah F7: each suku card reports claims scoped to that suku rather than global or direct-only counts', () => {
  const f = makeFixture()
  try {
    const idx = f.silsilah.index()
    const g = f.silsilah.graph(undefined)
    const mee = idx.suku.find((x) => x.slug === 'mee')!
    assert.ok(mee)
    assert.equal(mee.claims, sukuData(g, 'mee').claims.length)
    assert.ok(mee.claims > 50, 'mee suku claim count covers its marga and member things, not only direct mentions')

    // Multi-suku isolation: each suku reports ONLY its own scoped claims, never the global sum
    const seedA: Seed = {
      format: 'etnos-silsilah',
      version: 1,
      suku: 'suku-a',
      about: 'Uji suku A',
      sources: [{ id: 'src-a', author: 'Penulis A', title: 'Sumber A', kind: 'buku', year: '2026', published: 'Terbitan uji A', rights: 'CC-BY-4.0', basis: 'tulisan' }],
      things: [
        { slug: 'suku-a', kind: 'suku', name: 'Suku A' },
        { slug: 'klp-a', kind: 'kelompok', name: 'Kelompok A', suku: 'suku-a' },
        { slug: 'marga-a1', kind: 'marga', name: 'Marga A1', suku: 'suku-a' },
        { slug: 'marga-a2', kind: 'marga', name: 'Marga A2', suku: 'suku-a' },
      ],
      claims: [
        { id: 'ca1', subject: 'klp-a', relation: 'bagian-suku', object: 'suku-a', basis: 'tulisan', cite: [{ source: 'src-a', at: '1' }] },
        { id: 'ca2', subject: 'marga-a1', relation: 'anggota-kelompok', object: 'klp-a', basis: 'tulisan', cite: [{ source: 'src-a', at: '2' }] },
        { id: 'ca3', subject: 'marga-a2', relation: 'anggota-kelompok', object: 'klp-a', basis: 'tulisan', cite: [{ source: 'src-a', at: '3' }] },
        { id: 'ca4', subject: 'marga-a1', relation: 'arti-nama', value: 'Nama uji A1', basis: 'tulisan', cite: [{ source: 'src-a', at: '4' }] },
      ],
      stories: [],
      disambiguation: [],
      kinship: (meeSeed as unknown as Seed).kinship,
    }
    const seedB: Seed = {
      format: 'etnos-silsilah',
      version: 1,
      suku: 'suku-b',
      about: 'Uji suku B',
      sources: [{ id: 'src-b', author: 'Penulis B', title: 'Sumber B', kind: 'buku', year: '2026', published: 'Terbitan uji B', rights: 'CC-BY-4.0', basis: 'tulisan' }],
      things: [
        { slug: 'suku-b', kind: 'suku', name: 'Suku B' },
        { slug: 'marga-b1', kind: 'marga', name: 'Marga B1', suku: 'suku-b' },
      ],
      claims: [
        { id: 'cb1', subject: 'marga-b1', relation: 'arti-nama', value: 'Nama uji B1', basis: 'tulisan', cite: [{ source: 'src-b', at: '1' }] },
      ],
      stories: [],
      disambiguation: [],
      kinship: (meeSeed as unknown as Seed).kinship,
    }
    const multi = new Graph([seedA, seedB])
    assert.equal(multi.claims.length, 5)
    const sukuList = multi.list('suku')
    assert.equal(sukuList.find((x) => x.slug === 'suku-a')?.claims, 4)
    assert.equal(sukuList.find((x) => x.slug === 'suku-b')?.claims, 1)
  } finally {
    f.s.close()
  }
})

test('Modular Card Registry defaults bagasi to disabled and enforces community read eligibility', async () => {
  const f = makeFixture()
  try {
    const res = await f.call('/v1/cards/registry')
    assert.equal(res.status, 200)
    const data = (await res.json()) as { cards: { cardType: string; defaultEnabled: boolean; enabled: boolean }[] }
    const types = new Set(data.cards.map((c) => c.cardType))
    for (const expected of ['poll', 'tebak-dulu', 'periksa', 'event', 'offering', 'dossier-delta', 'bio-reading']) {
      assert.ok(types.has(expected), `card ${expected} registered`)
      const card = data.cards.find((c) => c.cardType === expected)!
      assert.equal(card.defaultEnabled, true)
      assert.equal(card.enabled, true)
    }
    const bagasi = data.cards.find((c) => c.cardType === 'bagasi')!
    assert.equal(bagasi.defaultEnabled, false)
    assert.equal(bagasi.enabled, false)

    // Private community steward enables bagasi only inside that private community
    f.cards.setCommunityCard(f.steward.actor.id, f.privRoom.id, {
      id: randomUUID(),
      packId: 'pack.kios',
      cardType: 'bagasi',
      title: 'Titip bagasi',
      enabled: true,
    })

    // Outsider & anonymous get 404 for private community registry; global default stays false
    assert.equal((await f.call(`/v1/cards/registry?communityId=${f.privRoom.id}`)).status, 404)
    assert.equal((await f.call(`/v1/cards/registry?communityId=${f.privRoom.id}`, { token: f.outsider.token })).status, 404)

    const memberReg = (await (await f.call(`/v1/cards/registry?communityId=${f.privRoom.id}`, { token: f.member.token })).json()) as {
      cards: { cardType: string; enabled: boolean }[]
    }
    assert.equal(memberReg.cards.find((c) => c.cardType === 'bagasi')?.enabled, true)

    const globalAfter = (await (await f.call('/v1/cards/registry')).json()) as {
      cards: { cardType: string; enabled: boolean }[]
    }
    assert.equal(globalAfter.cards.find((c) => c.cardType === 'bagasi')?.enabled, false)
  } finally {
    f.s.close()
  }
})
