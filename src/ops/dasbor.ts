/**
 * Dasbor routes (the internal note "dasbor"). Every answer is built by Angka (src/ops/angka.ts), which checks access
 * at the moment of the request: the node section for the operator only, a community for its current owners and
 * moderators (and the operator).
 *
 *   GET /v1/dashboard                          who the viewer is here, and one card per community they look after
 *   GET /v1/dashboard/node                     the whole node, with the free plan, capacity and what is broken
 *   GET /v1/dashboard/communities/:id          one community's numbers
 *   GET /v1/dashboard/communities/:id/members  its members, for its stewards
 */
import { Fault } from '../core/core.ts'
import { json } from '../core/api.ts'
import type { Angka } from './angka.ts'

export type Broken = { kind: 'backup' | 'model-key' | 'free-plan'; message: string; since: number | null }
export type NodeSystem = {
  backups: { configured: boolean; last: { created: number; size: number; rows: number } | null; error: string | null }
  model: { keyed: boolean; keyFailing: { at: number; status: number } | null }
  broken: Broken[]
}

export async function dasborRoute(request: Request, url: URL, deps: { angka: Angka; principal: (r: Request) => { id: string } | undefined; system?: () => Promise<NodeSystem> | NodeSystem }): Promise<Response | undefined> {
  const path = url.pathname
  if (path !== '/v1/dashboard' && !path.startsWith('/v1/dashboard/')) return undefined
  try {
    if (request.method !== 'GET') throw new Fault(405, 'Method not allowed')
    let viewer: { id: string } | undefined
    try { viewer = deps.principal(request) } catch { viewer = undefined }
    if (!viewer) throw new Fault(401, 'Authentication required')
    const parts = path.split('/').filter(Boolean)
    if (parts.length === 2) return json(200, { operator: deps.angka.operator(viewer.id), communities: deps.angka.stewarded(viewer.id) })
    if (parts.length === 3 && parts[2] === 'node') {
      const numbers = deps.angka.node(viewer.id)
      return json(200, { ...numbers, system: deps.system ? await deps.system() : null })
    }
    if (parts[2] === 'communities' && parts[3] && parts.length === 4) return json(200, deps.angka.community(viewer.id, parts[3]))
    if (parts[2] === 'communities' && parts[3] && parts[4] === 'members' && parts.length === 5) return json(200, { members: deps.angka.members(viewer.id, parts[3]) })
    throw new Fault(404, 'Not found')
  } catch (error) {
    return json(error instanceof Fault ? error.status : 400, { error: error instanceof Fault ? error.message : 'Permintaan tidak valid.' })
  }
}
