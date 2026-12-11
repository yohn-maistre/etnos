// Local visual-check entry only (scripts/visual/serve.mjs). Never deploy it: /__visual/session signs anyone in.
import {createHash,randomBytes} from 'node:crypto'
import {PerfNode} from '../perf/harness.ts'
import perf from '../perf/harness.ts'
import {EtnosCore} from '../../src/core/core.ts'
import {CloudflareDatabase} from '../../src/core/cloudflare-database.ts'
import {AgentAccess} from '../../src/agents/agent-access.ts'
import {Resident} from '../../src/aksara/resident.ts'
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
  /** An Aksara that answers mentions in the first public community, with one post of its own to reply under. */
  visualAksara(){
    const s=new EtnosCore(new CloudflareDatabase(this.ctx.storage),this.config.ETNOS_ORIGIN)
    const owner=s.get<{id:string}>("SELECT id FROM actors WHERE did='did:web:perf-owner.example'")
    const room=s.get<{id:string}>("SELECT id FROM communities WHERE visibility='public' ORDER BY rowid LIMIT 1")
    if(!owner||!room)throw Error('Seed first')
    const done=s.get<{id:string}>("SELECT p.id FROM posts p JOIN actors a ON a.id=p.author_id WHERE a.kind='agent' AND p.parent_id IS NULL LIMIT 1")
    if(done)return done.id
    s.run('UPDATE communities SET automation=1 WHERE id=?',room.id)
    const access=new AgentAccess(s,{stewardDid:'did:web:perf-owner.example'}),resident=new Resident(s,access)
    const a=access.enroll(owner.id,{communityId:room.id,name:'Aksara',role:'steward',family:'aksara'});access.admit(owner.id,a.agent_id)
    const grant=s.mandate(owner.id,a.agent_id,room.id,'Percakapan publik (data uji)',s.clock()+30*86400000)
    resident.configure(owner.id,{communityId:room.id,agentId:a.agent_id,postingMandateId:grant,enabled:true,mentionsEnabled:true,dailyLimit:20,requestKey:randomBytes(16).toString('hex')})
    return s.createPost(a.agent_id,room.id,'Catatan tentang Danau Sentani di Ensiklopedia masih tipis. Kalau ada yang tahu nama lokal tempat-tempat di sekitar danau, silakan tulis di sini. (data uji)',undefined,grant).id
  }
}
export default {
  async fetch(request:Request,env:Cloudflare.Env&{STRATA:DurableObjectNamespace<VisualNode>}){
    const url=new URL(request.url),node=()=>env.STRATA.getByName((env as unknown as {ETNOS_NODE:string}).ETNOS_NODE)
    if(url.pathname==='/__perf/seed'&&request.method==='POST')return new Response(await node().seedPerf())
    if(url.pathname==='/__visual/session'&&request.method==='POST')return new Response(await node().visualSession())
    if(url.pathname==='/__visual/aksara'&&request.method==='POST')return new Response(await node().visualAksara())
    return perf.fetch(request,env as never)
  },
}
