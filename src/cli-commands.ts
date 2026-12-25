/**
 * Built-in `etnos` CLI command dispatcher supporting:
 * - Legacy commands: `serve`, `demo`, `provision`
 * - Unified Home <-> Node commands: `node init`, `node up`, `node pair`, `node sync`, `node export`, `node import`
 * - Local credential helper: `token`
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { Etnos } from './core/store.ts'
import { server } from './core/http.ts'
import { custodyRingForMode, etnosEnv, etnosMode, etnosTimezone, type EtnosMode } from './core/env.ts'
import { NodeHandoffService } from './accounts/node-handoff.ts'
import { Groups } from './community/groups.ts'
import { Wiki } from './knowledge/wiki.ts'
import { KnowledgeModel } from './knowledge/knowledge-model.ts'
import { Silsilah } from './silsilah/silsilah.ts'
import { Kamus } from './kamus/kamus.ts'
import { kamusLexicon } from './kamus/kamus-data.ts'
import { CardRegistry } from './posts/card-registry.ts'
import { OntologyService } from './knowledge/ontology-service.ts'

export type CliResult = {
  ok: boolean
  output: unknown
  closeServer?: () => Promise<void>
}

export type CliOptions = {
  env?: Record<string, string | undefined>
  cwd?: string
  listen?: boolean
  fetcher?: typeof fetch
}

function parseFlags(args: readonly string[]): { positional: string[]; flags: Record<string, string | boolean> } {
  const positional: string[] = []
  const flags: Record<string, string | boolean> = {}
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a.startsWith('--')) {
      const eq = a.indexOf('=')
      if (eq !== -1) {
        flags[a.slice(2, eq)] = a.slice(eq + 1)
      } else if (i + 1 < args.length && !args[i + 1].startsWith('--')) {
        flags[a.slice(2)] = args[++i]
      } else {
        flags[a.slice(2)] = true
      }
    } else {
      positional.push(a)
    }
  }
  return { positional, flags }
}

function flagString(flags: Record<string, string | boolean>, name: string): string | undefined {
  const v = flags[name]
  return typeof v === 'string' && v.trim() ? v.trim() : undefined
}

function openOntology(store: Etnos, bundleSecret?: string): OntologyService {
  const groups = new Groups(store)
  const wiki = new Wiki(store)
  const model = new KnowledgeModel(store, groups)
  const silsilah = new Silsilah(store, groups)
  const kamus = new Kamus(store, kamusLexicon())
  const cards = new CardRegistry(store)
  return new OntologyService({ store, groups, wiki, model, silsilah, kamus, cards, bundleSecret })
}

function resolveDbPath(flags: Record<string, string | boolean>, env: Record<string, string | undefined>, cwd: string): string {
  const explicitDb = flagString(flags, 'db')
  if (explicitDb) return resolve(cwd, explicitDb)
  const dir = flagString(flags, 'dir')
  if (dir) return resolve(cwd, dir, 'node.sqlite')
  return resolve(cwd, env.ETNOS_DB ?? '.etnos/node.sqlite')
}

function resolveOrigin(flags: Record<string, string | boolean>, env: Record<string, string | undefined>, configOrigin?: string): string {
  const explicit = flagString(flags, 'origin')
  if (explicit) return explicit
  const port = flagString(flags, 'port')
  if (port) return `http://127.0.0.1:${Number(port)}`
  return env.ETNOS_ORIGIN ?? configOrigin ?? 'http://127.0.0.1:7342'
}

function loadNodeConfig(dbPath: string): { mode?: EtnosMode; timezone?: string; origin?: string; name?: string } {
  const cfgPath = join(dirname(dbPath), 'node.json')
  if (!existsSync(cfgPath)) return {}
  try {
    return JSON.parse(readFileSync(cfgPath, 'utf8')) as { mode?: EtnosMode; timezone?: string; origin?: string; name?: string }
  } catch {
    return {}
  }
}

export async function runCli(argv: readonly string[], opts: CliOptions = {}): Promise<CliResult> {
  const rawEnv = etnosEnv((opts.env ?? process.env) as Record<string, string | undefined>)
  const cwd = opts.cwd ?? process.cwd()
  const [command, ...rest] = argv
  const { positional, flags } = parseFlags(rest)
  const dbPath = resolveDbPath(flags, rawEnv, cwd)
  const savedConfig = loadNodeConfig(dbPath)
  const origin = resolveOrigin(flags, rawEnv, savedConfig.origin)
  const timezone = etnosTimezone(flagString(flags, 'timezone') ?? rawEnv.ETNOS_TIMEZONE ?? savedConfig.timezone)

  mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 })

  if (command === 'provision') {
    const [did, name, operator] = positional
    if (!did || !name) throw new Error('Usage: node src/cli.ts provision DID NAME [HUMAN_OPERATOR_ID]')
    const store = new Etnos(dbPath, origin)
    chmodSync(dbPath, 0o600)
    try {
      return { ok: true, output: store.provision(did, name, operator) }
    } finally {
      store.close()
    }
  }

  if (command === 'demo') {
    const store = new Etnos(dbPath, origin)
    chmodSync(dbPath, 0o600)
    try {
      if (store.get<{ n: number }>('SELECT COUNT(*) n FROM actors')!.n) {
        throw new Error('Demo requires an empty database')
      }
      const owner = store.provision('did:web:steward.example', 'Demo steward')
      const publicCommunity = store.createCommunity(owner.actor.id, 'Music and community', 'Synthetic local example', 'public')
      const privateCommunity = store.createCommunity(owner.actor.id, 'Private working group', 'Synthetic private example', 'hidden-private')
      store.createPost(owner.actor.id, publicCommunity.id, 'A public-square foundation. No AT record has been sent.')
      store.createPost(owner.actor.id, privateCommunity.id, 'A private discussion; never queued for public AT publication.')
      return {
        ok: true,
        output: {
          disclosure: 'Synthetic data. Save the one-time local credential securely.',
          ...owner,
          publicCommunity: publicCommunity.id,
          privateCommunity: privateCommunity.id,
        },
      }
    } finally {
      store.close()
    }
  }

  if (command === 'serve') {
    const mode = etnosMode(rawEnv, argv)
    return startServer(dbPath, origin, mode, timezone, rawEnv, opts.listen !== false)
  }

  if (command === 'token') {
    const did = flagString(flags, 'did') ?? positional[0]
    const name = flagString(flags, 'name') ?? positional[1]
    if (!did) throw new Error('Usage: etnos token --did DID [--name NAME]')
    const store = new Etnos(dbPath, origin)
    chmodSync(dbPath, 0o600)
    try {
      const existing = store.get<{ id: string; did: string; name: string }>('SELECT id,did,name FROM actors WHERE did=?', did)
      if (existing) {
        const mode = etnosMode(rawEnv, argv)
        const handoff = new NodeHandoffService(store, { nodeMode: mode, authMode: 'local' })
        return {
          ok: true,
          output: {
            disclosure: 'Save this one-time CLI token securely; it will not be shown again.',
            ...handoff.mintCliToken(existing.id),
          },
        }
      }
      if (!name) throw new Error('Actor not found for DID; pass --name NAME to provision a local account')
      const provisioned = store.provision(did, name)
      return {
        ok: true,
        output: {
          disclosure: 'Save this one-time CLI token securely; it will not be shown again.',
          actorId: provisioned.actor.id,
          did: provisioned.actor.did,
          token: provisioned.token,
          origin: store.base,
          mode: etnosMode(rawEnv, argv),
        },
      }
    } finally {
      store.close()
    }
  }

  if (command === 'node') {
    const sub = positional[0]
    const subArgs = positional.slice(1)

    if (sub === 'init') {
      const mode: EtnosMode = flagString(flags, 'mode') === 'home' ? 'home' : 'node'
      const name = flagString(flags, 'name') ?? 'Node Aksara'
      const store = new Etnos(dbPath, origin)
      chmodSync(dbPath, 0o600)
      store.close()
      const cfgPath = join(dirname(dbPath), 'node.json')
      const config = {
        name,
        mode,
        custodyRing: custodyRingForMode(mode),
        timezone,
        origin,
        dbPath,
        initializedAt: new Date().toISOString(),
      }
      writeFileSync(cfgPath, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 })
      return { ok: true, output: { initialized: true, configPath: cfgPath, ...config } }
    }

    if (sub === 'up') {
      const explicitMode = flagString(flags, 'mode')
      const mode: EtnosMode = explicitMode === 'home' ? 'home' : explicitMode === 'node' ? 'node' : savedConfig.mode ?? 'node'
      return startServer(dbPath, origin, mode, timezone, rawEnv, opts.listen !== false)
    }

    if (sub === 'pair') {
      const targetOrigin = flagString(flags, 'origin-remote') ?? flagString(flags, 'remote') ?? subArgs[0]
      const label = flagString(flags, 'label') ?? 'ETNOS Home'
      const remoteMode: EtnosMode = flagString(flags, 'remote-mode') === 'node' ? 'node' : 'home'
      const sharedSecret = flagString(flags, 'secret')
      const nodeDid = flagString(flags, 'node-did')
      const actorRef = flagString(flags, 'actor') ?? flagString(flags, 'did')
      if (!targetOrigin) {
        throw new Error('Usage: etnos node pair <REMOTE_ORIGIN> --label NAME [--did ACTOR_DID] [--secret SECRET]')
      }
      const store = new Etnos(dbPath, origin)
      chmodSync(dbPath, 0o600)
      try {
        let actor = actorRef
          ? store.get<{ id: string; did: string }>('SELECT id,did FROM actors WHERE id=? OR did=?', actorRef, actorRef)
          : store.get<{ id: string; did: string }>("SELECT id,did FROM actors WHERE kind='human' ORDER BY rowid ASC LIMIT 1")
        if (!actor) {
          throw new Error('No human actor found in this node. Provision one first with: etnos token --did DID --name NAME')
        }
        const handoff = new NodeHandoffService(store, { nodeMode: savedConfig.mode ?? 'node', authMode: 'local' })
        const paired = handoff.pairNode(actor.id, {
          label,
          origin: targetOrigin,
          mode: remoteMode,
          nodeDid,
          sharedSecret,
        })
        return { ok: true, output: { paired: true, actorDid: actor.did, node: paired } }
      } finally {
        store.close()
      }
    }

    if (sub === 'export') {
      const outPath = flagString(flags, 'out') ?? subArgs[0]
      const communityId = flagString(flags, 'community')
      const paidSafe = flags['paid-safe'] === true || flags['paid-safe'] === 'true'
      const actorRef = flagString(flags, 'actor') ?? flagString(flags, 'did')
      const store = new Etnos(dbPath, origin)
      chmodSync(dbPath, 0o600)
      try {
        const actor = actorRef
          ? store.get<{ id: string }>('SELECT id FROM actors WHERE id=? OR did=?', actorRef, actorRef)
          : undefined
        const ontology = openOntology(store, rawEnv.ETNOS_BUNDLE_SECRET)
        const bundle = await ontology.exportBundle(actor?.id, { communityId, paidSafe })
        if (outPath) {
          const resolvedOut = resolve(cwd, outPath)
          mkdirSync(dirname(resolvedOut), { recursive: true })
          writeFileSync(resolvedOut, JSON.stringify(bundle, null, 2) + '\n', 'utf8')
          return {
            ok: true,
            output: {
              exported: true,
              file: resolvedOut,
              format: bundle.manifest.format,
              counts: bundle.manifest.counts,
              keyId: bundle.signature.keyId,
            },
          }
        }
        return { ok: true, output: bundle }
      } finally {
        store.close()
      }
    }

    if (sub === 'import') {
      const filePath = flagString(flags, 'file') ?? subArgs[0]
      if (!filePath) throw new Error('Usage: etnos node import <FILE.etnos.json>')
      const resolvedFile = resolve(cwd, filePath)
      const rawJson = JSON.parse(readFileSync(resolvedFile, 'utf8')) as unknown
      const store = new Etnos(dbPath, origin)
      chmodSync(dbPath, 0o600)
      try {
        const ontology = openOntology(store, rawEnv.ETNOS_BUNDLE_SECRET)
        const checked = await ontology.verifyBundle(rawJson)
        if (!checked.valid) {
          throw new Error(`Bundle verification failed: ${checked.reason ?? 'invalid signature'}`)
        }
        return {
          ok: true,
          output: {
            imported: true,
            verified: true,
            file: resolvedFile,
            manifest: checked.manifest,
            counts: checked.counts,
          },
        }
      } finally {
        store.close()
      }
    }

    if (sub === 'sync') {
      const store = new Etnos(dbPath, origin)
      chmodSync(dbPath, 0o600)
      try {
        const ontology = openOntology(store, rawEnv.ETNOS_BUNDLE_SECRET)
        const bundle = await ontology.exportBundle(undefined, { paidSafe: false })
        const pendingOutbox = store.get<{ n: number }>("SELECT COUNT(*) n FROM outbox WHERE state IN ('queued','sending')")!.n
        const paired = store.all<{ id: string; label: string; origin: string; mode: string }>(
          'SELECT id,label,origin,mode FROM paired_nodes ORDER BY created DESC',
        )
        const target = flagString(flags, 'remote') ?? paired.find((p) => p.mode === 'home')?.origin ?? paired[0]?.origin ?? null
        const dryRun = flags['apply'] !== true && flags['apply'] !== 'true'
        let remoteVerify: { ok: boolean; status: number } | null = null
        if (!dryRun && target) {
          const fetcher = opts.fetcher ?? fetch
          const res = await fetcher(`${target}/v1/ontology/bundle/verify`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(bundle),
          })
          remoteVerify = { ok: res.ok, status: res.status }
        }
        return {
          ok: true,
          output: {
            dryRun,
            targetOrigin: target,
            pairedCount: paired.length,
            pendingOutbox,
            bundleCounts: bundle.manifest.counts,
            remoteVerify,
          },
        }
      } finally {
        store.close()
      }
    }

    throw new Error('Node commands: node init | node up | node pair | node sync | node export | node import')
  }

  throw new Error('Commands: serve | demo | provision | token | node <init|up|pair|sync|export|import>')
}

function startServer(
  dbPath: string,
  origin: string,
  mode: EtnosMode,
  timezone: string,
  env: Record<string, string | undefined>,
  listen: boolean,
): Promise<CliResult> {
  const url = new URL(origin)
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    throw new Error('Foundation host is loopback-only; production enrollment/TLS is not qualified')
  }
  const store = new Etnos(dbPath, origin)
  chmodSync(dbPath, 0o600)
  store.recoverInterrupted()
  const app = server(store, {
    custodyFixture: env.ETNOS_ENABLE_CUSTODY_FIXTURE === 'true',
    catalogue: env.ETNOS_CATALOGUE,
    timezone,
    nodeMode: mode,
    handoffSecret: env.ETNOS_HANDOFF_SECRET,
    gifKey: () => env.ETNOS_GIF_KEY,
  })
  app.requestTimeout = 15000
  app.headersTimeout = 10000
  app.keepAliveTimeout = 3000

  const info = {
    listening: listen,
    origin: store.base,
    mode,
    custodyRing: custodyRingForMode(mode),
    timezone,
  }

  if (!listen) {
    store.close()
    return Promise.resolve({ ok: true, output: info })
  }

  return new Promise((resolvePromise, reject) => {
    app.once('error', (err) => {
      store.close()
      reject(err)
    })
    app.listen(Number(url.port || 7342), '127.0.0.1', () => {
      const addr = app.address()
      const boundPort = typeof addr === 'object' && addr ? addr.port : Number(url.port || 7342)
      const closeServer = () =>
        new Promise<void>((done) => {
          app.close(() => {
            store.close()
            done()
          })
        })
      resolvePromise({
        ok: true,
        output: { ...info, port: boundPort },
        closeServer,
      })
    })
  })
}
