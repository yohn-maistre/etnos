/** The Silsilah routes. Reads are public and cacheable; a restricted story's text is served only to its audience.
 *
 *   GET  /v1/silsilah                       suku, groups and marga in the seed and what people added
 *   GET  /v1/silsilah/hal/<slug>            one page: versions side by side, relations, places, stories, signatures
 *   GET  /v1/silsilah/nama/<slug>           things that share a look-alike name
 *   GET  /v1/silsilah/jalur?dari=&ke=&dasar= how two things are related, step by step, with sources and no score
 *   GET  /v1/silsilah/data/<suku>[?unduh=json|csv]  everything public about one suku, as a file
 *   POST /v1/silsilah/klaim, /klaim/<id>/tarik, /cerita, /cerita/<id>/tarik, /tanda */
import { Fault } from '../core/core.ts'
import type { Graph } from './graph.ts'
import type { Reader, Silsilah } from './silsilah.ts'

export function silsilahGet(s: Silsilah, parts: string[], url: URL, reader: Reader): unknown | Response | undefined {
  if (parts[1] !== 'silsilah') return undefined
  if (parts.length === 2) return s.index()
  if (parts.length === 4 && parts[2] === 'hal') return s.page(reader, decodeURIComponent(parts[3]!))
  if (parts.length === 4 && parts[2] === 'nama') return s.name(decodeURIComponent(parts[3]!))
  if (parts.length === 3 && parts[2] === 'jalur') return s.paths(url.searchParams.get('dari') ?? '', url.searchParams.get('ke') ?? '', url.searchParams.get('dasar') || null)
  if (parts.length === 4 && parts[2] === 'data') return takeout(s.graph(undefined), decodeURIComponent(parts[3]!), url.searchParams.get('unduh'), s.today())
  return undefined
}

export function silsilahPost(s: Silsilah, parts: string[], caller: string, b: Record<string, unknown>): unknown | undefined {
  if (parts[1] !== 'silsilah') return undefined
  if (parts.length === 3 && parts[2] === 'klaim') return s.addClaim(caller, b)
  if (parts.length === 5 && parts[2] === 'klaim' && parts[4] === 'tarik') return s.withdrawClaim(caller, parts[3]!)
  if (parts.length === 3 && parts[2] === 'cerita') return s.addStory(caller, b)
  if (parts.length === 5 && parts[2] === 'cerita' && parts[4] === 'tarik') return s.withdrawStory(caller, parts[3]!)
  if (parts.length === 3 && parts[2] === 'tanda') return s.attest(caller, b)
  return undefined
}

/** One suku as data that can leave ETNOS: the things, every claim with its sources, and the public stories. Built
 * from the visitor graph, so a restricted story arrives as its title-less mark. */
export function sukuData(g: Graph, slug: string) {
  const suku = g.things.get(slug)
  if (!suku || suku.kind !== 'suku') throw new Fault(404, 'Not found')
  const inSuku = (t: string | undefined) => !!t && (t === slug || g.things.get(t)?.suku === slug)
  const claims = g.claims.filter((c) => inSuku(c.subject) || inSuku(c.object))
  const slugs = new Set([slug, ...[...g.things.values()].filter((t) => t.suku === slug).map((t) => t.slug), ...claims.flatMap((c) => [c.subject, ...(c.object ? [c.object] : [])])])
  const seed = g.seeds.find((x) => x.suku === slug)
  return {
    format: 'etnos-silsilah', version: 1, suku: slug, about: seed?.about ?? '',
    note: 'ETNOS mencatat siapa mengatakan apa. Data ini tidak menentukan status Orang Asli Papua dan tidak menentukan keabsahan sebuah marga.',
    sources: seed?.sources ?? [],
    things: [...slugs].map((x) => g.things.get(x)).filter((t) => !!t),
    claims: claims.map((c) => ({ id: c.id, subject: c.subject, relation: c.relation, ...(c.object ? { object: c.object } : {}), ...(c.value ? { value: c.value } : {}), basis: c.basis, sources: c.sources.map((r) => ({ id: r.id, at: r.at, ...(r.id.startsWith('kontribusi:') ? { title: r.title } : {}) })), holder: c.holder, state: c.state, ...(c.qualifier ? { qualifier: c.qualifier } : {}), ...(c.note ? { note: c.note } : {}) })),
    stories: g.stories.filter((st) => st.about.some((a) => slugs.has(a))).map((st) => st.access === 'publik' ? st : { id: st.id, about: st.about, access: st.access, mark: st.mark }),
    disambiguation: seed?.disambiguation ?? [],
    kinship: seed?.kinship,
  }
}

const csvCell = (v: unknown) => { const t = v === undefined || v === null ? '' : String(v); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t }

function takeout(g: Graph, slug: string, unduh: string | null, printed: string): unknown | Response {
  const data = sukuData(g, slug)
  if (!unduh) return data
  if (unduh !== 'json' && unduh !== 'csv') throw new Fault(400, 'Use unduh=json or unduh=csv')
  const name = `etnos-silsilah-${slug}-${printed}.${unduh}`
  const headers = { 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'public, max-age=60' }
  if (unduh === 'json') return new Response(JSON.stringify(data, null, 2), { headers: { ...headers, 'content-type': 'application/json; charset=utf-8' } })
  const names = new Map(data.things.map((t) => [t!.slug, t!.name]))
  const head = ['id', 'subjek', 'relasi', 'objek', 'nilai', 'dasar', 'sumber', 'pemegang', 'status', 'keterangan']
  const rows = data.claims.map((c) => [c.id, names.get(c.subject) ?? c.subject, c.relation, c.object ? names.get(c.object) ?? c.object : '', c.value ?? '', c.basis, c.sources.map((r) => r.id + (r.at ? ' ' + r.at : '')).join('; '), c.holder, c.state, c.qualifier ?? ''])
  const body = '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
  return new Response(body, { headers: { ...headers, 'content-type': 'text/csv; charset=utf-8' } })
}
