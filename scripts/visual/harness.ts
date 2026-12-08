// Local visual-check entry only (scripts/visual/serve.mjs). Never deploy it: /__visual/session signs anyone in.
import {createHash,randomBytes} from 'node:crypto'
import {PerfNode} from '../perf/harness.ts'
import perf from '../perf/harness.ts'
import {EtnosCore} from '../../src/core/core.ts'
import {CloudflareDatabase} from '../../src/core/cloudflare-database.ts'
export {ResidentAuthority,ModelGateway} from '../perf/harness.ts'

export class VisualNode extends PerfNode{
  /** A browser session for the seeded steward (did:web:perf-owner.example), as the sign-in callback would make it. */
  visualSession(){
    const s=new EtnosCore(new CloudflareDatabase(this.ctx.storage),this.config.ETNOS_ORIGIN)
    const owner=s.get<{id:string}>("SELECT id FROM actors WHERE did='did:web:perf-owner.example'")
    if(!owner)throw Error('Seed first')
    const sid=randomBytes(32).toString('base64url'),now=Date.now()
    s.run('INSERT INTO browser_sessions VALUES(?,?,?,?,?,0)',createHash('sha256').update(sid).digest('hex'),owner.id,'visual-csrf',now,now+86400000)
    s.run('INSERT OR IGNORE INTO first_run_done(actor_id,done) VALUES(?,?)',owner.id,now)
    return sid
  }
}
export default {
  async fetch(request:Request,env:Cloudflare.Env&{STRATA:DurableObjectNamespace<VisualNode>}){
    const url=new URL(request.url),node=()=>env.STRATA.getByName((env as unknown as {ETNOS_NODE:string}).ETNOS_NODE)
    if(url.pathname==='/__perf/seed'&&request.method==='POST')return new Response(await node().seedPerf())
    if(url.pathname==='/__visual/session'&&request.method==='POST')return new Response(await node().visualSession())
    return perf.fetch(request,env as never)
  },
}
