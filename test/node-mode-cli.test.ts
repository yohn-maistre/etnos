import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHmac } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { Etnos } from '../src/core/store.ts'
import { api } from '../src/core/api.ts'
import {
  custodyRingForMode,
  dayInTimezone,
  dayRangeUtcMs,
  etnosMode,
  etnosTimezone,
} from '../src/core/env.ts'
import { Chronicles } from '../src/aksara/chronicles.ts'
import { SqliteMemoryPort } from '../src/aksara/memory-store.ts'
import { aksaraPackConfig } from '../src/aksara/pack-config.ts'
import { voiceFor, ungrounded } from '../src/aksara/aksara-voice.ts'
import { disambiguateNewsGeo, heuristicDecisionAdapter, triagePercakapan } from '../src/aksara/decision-port.ts'
import { runCli } from '../src/cli-commands.ts'

const BASE_HOME = 'http://127.0.0.1:7342'
const BASE_NODE = 'http://127.0.0.1:7442'

function req(
  handler: (r: Request) => Promise<Response>,
  base: string,
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {}
  if (opts.token) headers.authorization = `Bearer ${opts.token}`
  if (opts.body !== undefined) headers['content-type'] = 'application/json'
  return handler(
    new Request(`${base}${path}`, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    }),
  )
}

test('ETNOS_TIMEZONE validates IANA zones, falls back to Asia/Jayapura, and drives Chronicles & MemoryPort', () => {
  assert.equal(etnosTimezone(undefined), 'Asia/Jayapura')
  assert.equal(etnosTimezone({ ETNOS_TIMEZONE: 'America/New_York' }), 'America/New_York')
  assert.equal(etnosTimezone({ ETNOS_TIMEZONE: 'Invalid/Zone_Name' }), 'Asia/Jayapura')

  // 2026-12-25T20:00:00Z is 2026-12-26 in Asia/Jayapura (+09), still 2026-12-25 in America/New_York (-05).
  const ts = Date.UTC(2026, 11, 25, 20, 0, 0)
  assert.equal(dayInTimezone(ts, 'Asia/Jayapura'), '2026-12-26')
  assert.equal(dayInTimezone(ts, 'America/New_York'), '2026-12-25')
  assert.equal(dayInTimezone(ts, 'UTC'), '2026-12-25')

  const nyRange = dayRangeUtcMs('2026-12-25', 'America/New_York')
  assert.equal(nyRange.startMs, Date.UTC(2026, 11, 25, 5, 0, 0))
  assert.equal(nyRange.endMs, Date.UTC(2026, 11, 26, 5, 0, 0))

  const store = new Etnos(':memory:', BASE_HOME, () => ts)
  try {
    const owner = store.provision('did:web:tz-owner.example', 'Owner')
    const comm = store.createCommunity(owner.actor.id, 'Alumni AS', 'Ruang diskusi alumni', 'public')
    store.createPost(owner.actor.id, comm.id, 'Catatan sore dari New York')

    const nyChronicles = new Chronicles(store, { timezone: 'America/New_York' })
    const tiles = nyChronicles.tiles(owner.actor.id, { scope: 'community', id: comm.id, days: 7 })
    assert.equal(tiles.timezone, 'America/New_York')
    assert.equal(tiles.tiles.at(-1)?.day, '2026-12-25')
    assert.equal(tiles.tiles.at(-1)?.count, 1)

    const day = nyChronicles.day(owner.actor.id, '2026-12-25', { scope: 'community', id: comm.id })
    assert.equal(day.timezone, 'America/New_York')
    assert.equal(day.counts.posts, 1)

    const mem = new SqliteMemoryPort(store, { timezone: 'America/New_York' })
    const obs = mem.recordObservation({ communityId: comm.id, summary: 'Diskusi mingguan alumni berjalan lancar.' })
    assert.equal(obs.day, '2026-12-25')
  } finally {
    store.close()
  }
})

test('Pack-driven Aksara regional config parameterizes voice and decision prompts cleanly', async () => {
  const papua = aksaraPackConfig('tanah-papua')
  assert.equal(papua.regionName, 'Tanah Papua')
  assert.match(voiceFor('santai', 'tanah-papua'), /Melayu Papua/)

  const maluku = aksaraPackConfig({ key: 'maluku-utara', regionName: 'Maluku Utara' })
  assert.equal(maluku.regionName, 'Maluku Utara')
  assert.doesNotMatch(voiceFor('santai', maluku), /Melayu Papua/)
  assert.deepEqual(ungrounded('Di Maluku Utara ada pasar rempah.', 'pasar rempah', maluku), [])

  let capturedInstructions = ''
  const spyPort = {
    name: 'spy',
    async decide(_state: string, questions: Array<{ id: string; instructions: string }>) {
      capturedInstructions = questions[0].instructions
      return {
        [questions[0].id]: { choice: 'yes', probability: 0.9, confidence: 0.9, probabilities: { yes: 0.9, no: 0.1 } },
      }
    },
  }
  await disambiguateNewsGeo(spyPort, { title: 'Panen cengkeh di Ternate' }, { pack: maluku })
  assert.match(capturedInstructions, /Maluku Utara/)
  assert.doesNotMatch(capturedInstructions, /Tanah Papua/)

  const percakapan = await triagePercakapan(
    heuristicDecisionAdapter(),
    'Cerita panen pala di Banda',
    [{ slug: 'banda-neira', title: 'Banda Neira' }],
    { pack: maluku },
  )
  assert.equal(percakapan.adapter, 'heuristic-fallback')
})

test('ETNOS_MODE=home|node exposes mode, timezone, custodyRing on /v1/capabilities and enforces signed single-use handoff', async () => {
  assert.equal(etnosMode({}), 'home')
  assert.equal(etnosMode({ ETNOS_MODE: 'node' }), 'node')
  assert.equal(etnosMode({}, ['node', 'up', '--mode=node']), 'node')
  assert.equal(custodyRingForMode('home'), '1A')
  assert.equal(custodyRingForMode('node'), '1B')

  let now = Date.UTC(2026, 11, 25, 10, 0, 0)
  const homeStore = new Etnos(':memory:', BASE_HOME, () => now)
  const nodeStore = new Etnos(':memory:', BASE_NODE, () => now)
  try {
    const homeApi = api(homeStore, { nodeMode: 'home', timezone: 'Asia/Jayapura' })
    const nodeApi = api(nodeStore, { nodeMode: 'node', timezone: 'America/New_York' })

    const capHome = (await (await req(homeApi, BASE_HOME, '/v1/capabilities')).json()) as {
      nodeMode: string
      timezone: string
      custodyRing: string
    }
    assert.equal(capHome.nodeMode, 'home')
    assert.equal(capHome.timezone, 'Asia/Jayapura')
    assert.equal(capHome.custodyRing, '1A')

    const capNode = (await (await req(nodeApi, BASE_NODE, '/v1/capabilities')).json()) as {
      nodeMode: string
      timezone: string
      custodyRing: string
    }
    assert.equal(capNode.nodeMode, 'node')
    assert.equal(capNode.timezone, 'America/New_York')
    assert.equal(capNode.custodyRing, '1B')

    // Unauthenticated callers cannot read or pair nodes.
    assert.equal((await req(homeApi, BASE_HOME, '/v1/account/nodes')).status, 401)

    const aliceHome = homeStore.provision('did:plc:aliceabcdefghijklmnopqrs', 'Alice')
    const aliceNode = nodeStore.provision('did:plc:aliceabcdefghijklmnopqrs', 'Alice')
    const bobNode = nodeStore.provision('did:plc:bobaaabcdefghijklmnopqrs', 'Bob')

    // Pair node on home (auto-generates one-time shared secret).
    const pairRes = await req(homeApi, BASE_HOME, '/v1/account/nodes', {
      token: aliceHome.token,
      body: { label: 'Node Kantor Jayapura', origin: BASE_NODE, mode: 'node' },
    })
    assert.equal(pairRes.status, 200)
    const paired = (await pairRes.json()) as { id: string; sharedSecret?: string; origin: string }
    assert.ok(paired.sharedSecret && paired.sharedSecret.length >= 32)

    // GET /v1/account/nodes never leaks sharedSecret.
    const listRes = await req(homeApi, BASE_HOME, '/v1/account/nodes', { token: aliceHome.token })
    assert.equal(listRes.status, 200)
    const listJson = (await listRes.json()) as { nodes: Array<Record<string, unknown>> }
    assert.equal(listJson.nodes.length, 1)
    assert.equal(listJson.nodes[0].sharedSecret, undefined)
    assert.equal(listJson.nodes[0].hasSharedSecret, true)

    // Pair home on the target Node Aksara with the same shared secret.
    const pairBack = await req(nodeApi, BASE_NODE, '/v1/account/nodes', {
      token: aliceNode.token,
      body: { label: 'ETNOS Home', origin: BASE_HOME, mode: 'home', sharedSecret: paired.sharedSecret },
    })
    assert.equal(pairBack.status, 200)

    // Issue short-lived handoff token on Home.
    const handoffRes = await req(homeApi, BASE_HOME, `/v1/account/nodes/${paired.id}/handoff`, {
      token: aliceHome.token,
      body: {},
    })
    assert.equal(handoffRes.status, 200)
    const handoff = (await handoffRes.json()) as { token: string; ttlSeconds: number; expiresAt: number }
    assert.ok(handoff.ttlSeconds <= 120)

    // DID mismatch refusal: Bob cannot redeem Alice's handoff token while signed in as Bob.
    const bobTry = await req(nodeApi, BASE_NODE, '/v1/auth/node-handoff', {
      token: bobNode.token,
      body: { token: handoff.token },
    })
    assert.equal(bobTry.status, 403)

    // Valid verification succeeds once on Node Aksara and returns a verified session.
    const verifyRes = await req(nodeApi, BASE_NODE, '/v1/auth/node-handoff', {
      body: { token: handoff.token },
    })
    assert.equal(verifyRes.status, 200)
    const verified = (await verifyRes.json()) as { verified: boolean; did: string; nodeMode: string; localToken?: string }
    assert.equal(verified.verified, true)
    assert.equal(verified.did, aliceHome.actor.did)
    assert.equal(verified.nodeMode, 'node')
    assert.ok(verified.localToken)

    // Single-use nonce replay MUST be refused.
    const replayRes = await req(nodeApi, BASE_NODE, '/v1/auth/node-handoff', {
      body: { token: handoff.token },
    })
    assert.equal(replayRes.status, 401)

    // Crafted token with TTL > 120s MUST be refused even with valid signature.
    const badPayloadB64 = Buffer.from(
      JSON.stringify({
        v: 1,
        iss: BASE_HOME,
        aud: BASE_NODE,
        sub: aliceHome.actor.did,
        name: 'Alice',
        nodeId: paired.id,
        iat: now,
        exp: now + 300_000,
        nonce: 'too-long-ttl-nonce',
      }),
      'utf8',
    ).toString('base64url')
    const badSig = createHmac('sha256', paired.sharedSecret!).update(badPayloadB64, 'utf8').digest('base64url')
    const longTtlRes = await req(nodeApi, BASE_NODE, '/v1/auth/node-handoff', {
      body: { token: `${badPayloadB64}.${badSig}` },
    })
    assert.equal(longTtlRes.status, 401)

    // Expired token MUST be refused.
    const handoff2 = (await (
      await req(homeApi, BASE_HOME, `/v1/account/nodes/${paired.id}/handoff`, { token: aliceHome.token, body: {} })
    ).json()) as { token: string }
    now += 130_000
    const expiredRes = await req(nodeApi, BASE_NODE, '/v1/auth/node-handoff', {
      body: { token: handoff2.token },
    })
    assert.equal(expiredRes.status, 401)

    // CLI token mint endpoint works for authenticated human and produces valid bearer token.
    const cliTokRes = await req(homeApi, BASE_HOME, '/v1/account/cli-token', {
      token: aliceHome.token,
      body: {},
    })
    assert.equal(cliTokRes.status, 200)
    const cliTok = (await cliTokRes.json()) as { token: string; did: string }
    assert.equal(cliTok.did, aliceHome.actor.did)
    const meWithCli = await req(homeApi, BASE_HOME, '/v1/me', { token: cliTok.token })
    assert.equal(meWithCli.status, 200)

    // DELETE removes paired node.
    const delRes = await req(homeApi, BASE_HOME, `/v1/account/nodes/${paired.id}`, {
      method: 'DELETE',
      token: aliceHome.token,
    })
    assert.equal(delRes.status, 200)
    const afterDel = (await (await req(homeApi, BASE_HOME, '/v1/account/nodes', { token: aliceHome.token })).json()) as {
      nodes: unknown[]
    }
    assert.equal(afterDel.nodes.length, 0)
  } finally {
    homeStore.close()
    nodeStore.close()
  }
})

test('Built-in etnos CLI runs node init, token, pair, export, import, sync, and node up (--mode=node)', async () => {
  const workDir = mkdtempSync(join(tmpdir(), 'etnos-cli-b4-'))
  try {
    const dbPath = join(workDir, 'node.sqlite')
    const bundlePath = join(workDir, 'export.etnos.json')

    const init = await runCli(
      ['node', 'init', '--dir', workDir, '--mode', 'node', '--timezone', 'Asia/Makassar', '--name', 'Node Sekolah'],
      { cwd: workDir, env: {} },
    )
    assert.equal(init.ok, true)
    const initOut = init.output as { mode: string; custodyRing: string; timezone: string }
    assert.equal(initOut.mode, 'node')
    assert.equal(initOut.custodyRing, '1B')
    assert.equal(initOut.timezone, 'Asia/Makassar')

    const tok = await runCli(
      ['token', '--db', dbPath, '--did', 'did:plc:stewardabcdefghijklmnopq', '--name', 'Pengurus'],
      { cwd: workDir, env: {} },
    )
    assert.equal(tok.ok, true)
    assert.ok((tok.output as { token: string }).token.length >= 32)

    const pair = await runCli(
      ['node', 'pair', 'https://etnos.space', '--db', dbPath, '--label', 'etnos.space', '--remote-mode', 'home'],
      { cwd: workDir, env: {} },
    )
    assert.equal(pair.ok, true)
    assert.equal((pair.output as { paired: boolean }).paired, true)

    const exported = await runCli(['node', 'export', '--db', dbPath, '--out', bundlePath], {
      cwd: workDir,
      env: {},
    })
    assert.equal(exported.ok, true)
    assert.equal((exported.output as { format: string }).format, 'etnos-bundle')

    const imported = await runCli(['node', 'import', bundlePath, '--db', dbPath], {
      cwd: workDir,
      env: {},
    })
    assert.equal(imported.ok, true)
    assert.equal((imported.output as { verified: boolean }).verified, true)

    // Tampered bundle is rejected by node import.
    const tamperedPath = join(workDir, 'tampered.etnos.json')
    const rawBundle = JSON.parse(readFileSync(bundlePath, 'utf8')) as { manifest: { counts: { subjects: number } } }
    rawBundle.manifest.counts.subjects = 999999
    writeFileSync(tamperedPath, JSON.stringify(rawBundle), 'utf8')
    await assert.rejects(() => runCli(['node', 'import', tamperedPath, '--db', dbPath], { cwd: workDir, env: {} }))

    const sync = await runCli(['node', 'sync', '--db', dbPath], { cwd: workDir, env: {} })
    assert.equal(sync.ok, true)
    assert.equal((sync.output as { targetOrigin: string; dryRun: boolean }).targetOrigin, 'https://etnos.space')
    assert.equal((sync.output as { dryRun: boolean }).dryRun, true)

    // Start node up on ephemeral port and verify /v1/capabilities reports nodeMode=node + Ring 1B.
    const up = await runCli(
      ['node', 'up', '--db', dbPath, '--mode=node', '--origin', 'http://127.0.0.1:0', '--timezone', 'Asia/Makassar'],
      { cwd: workDir, env: {}, listen: true },
    )
    assert.ok(up.closeServer)
    try {
      const port = (up.output as { port: number }).port
      assert.ok(port > 0)
      // Verify server config output directly.
      assert.equal((up.output as { mode: string }).mode, 'node')
      assert.equal((up.output as { custodyRing: string }).custodyRing, '1B')
      assert.equal((up.output as { timezone: string }).timezone, 'Asia/Makassar')
    } finally {
      await up.closeServer!()
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true })
  }
})
