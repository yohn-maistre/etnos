// Local measurement entry only (scripts/perf/local.mjs). Never deploy it: /__perf/seed provisions data.
import worker,{StrataNode} from '../../src/web-worker.ts'
import {EtnosCore} from '../../src/core/core.ts'
import {CloudflareDatabase} from '../../src/core/cloudflare-database.ts'
import {Wiki} from '../../src/knowledge/wiki.ts'
export {ResidentAuthority,ModelGateway} from '../../src/web-worker.ts'

export class PerfNode extends StrataNode{
  /** A small public node, with one private community, all marked as test data. Runs once. */
  seedPerf(){
    const s=new EtnosCore(new CloudflareDatabase(this.ctx.storage),this.config.ETNOS_ORIGIN)
    if(s.get('SELECT 1 FROM communities LIMIT 1'))return JSON.stringify({seeded:false})
    const wiki=new Wiki(s),owner=s.provision('did:web:perf-owner.example','Pengelola (data uji)')
    const rooms=['Beranda (data uji)','Tanya & bantu (data uji)','Budaya & bahasa (data uji)','Kabar komunitas (data uji)'].map(t=>s.createCommunity(owner.actor.id,t,'Komunitas untuk uji kecepatan (data uji).','public',false,'open'))
    const hidden=s.createCommunity(owner.actor.id,'Lingkar tertutup (data uji)','Tidak untuk umum (data uji).','hidden-private')
    const people=Array.from({length:12},(_,i)=>s.provision(`did:web:perf-${i}.example`,`Peserta ${i+1} (data uji)`))
    for(const p of people)for(const r of rooms)s.join(p.actor.id,r.id)
    for(const r of rooms)wiki.setLive(owner.actor.id,r.id,true)
    for(let i=0;i<24;i++)wiki.createDraft(owner.actor.id,rooms[i%rooms.length].id,'Halaman uji '+(i+1)+' (data uji)',{text:'Teks halaman untuk uji kecepatan (data uji). '.repeat(30),citations:['https://example.org/sumber/'+i],language:'id',perspective:'Ringkasan umum'})
    const roots:{id:string;room:string}[]=[]
    for(let i=0;i<160;i++){
      const u=people[i%people.length],parent=i%3===0||!roots.length?undefined:roots[(i*7)%roots.length]
      const room=parent?.room??rooms[i%rooms.length].id
      const p=s.createPost(u.actor.id,room,'Posting uji nomor '+(i+1)+' (data uji). '+'Isi percakapan untuk uji kecepatan. '.repeat(1+i%6),parent?.id)
      if(!parent)roots.push({id:p.id,room})
    }
    s.createPost(owner.actor.id,hidden.id,'Isi tertutup (data uji), tidak boleh tampil di halaman umum.')
    return JSON.stringify({seeded:true,posts:160,rooms:rooms.length})
  }
}
export default {
  async fetch(request:Request,env:Cloudflare.Env&{STRATA:DurableObjectNamespace<PerfNode>}){
    const url=new URL(request.url)
    if(url.pathname==='/__perf/seed'&&request.method==='POST')return new Response(await env.STRATA.getByName((env as unknown as {ETNOS_NODE:string}).ETNOS_NODE).seedPerf())
    return worker.fetch(request,env as never)
  },
}
