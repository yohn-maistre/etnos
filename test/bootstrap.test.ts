import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {Etnos} from '../src/core/store.ts'
import {api} from '../src/core/api.ts'
import {Social} from '../src/accounts/social.ts'
import {Wiki} from '../src/knowledge/wiki.ts'
import {bootstrap,exploreBootstrap,type Bootstrap,type ExploreBootstrap} from '../src/core/bootstrap.ts'
import {fixture,did,origin} from './oauth-fixture.ts'

// GET /v1/bootstrap must say exactly what the separate first-load routes say, for every kind of reader, and nothing
// a reader could not read from them (src/core/bootstrap.ts).
async function node(){
  const s=new Etnos(':memory:',origin),f=await fixture(s,{})
  const operator=s.provision(did,'Operator (data uji)'),member=s.provision('did:plc:'+'m'.repeat(24),'Anggota (data uji)'),outsider=s.provision('did:plc:'+'o'.repeat(24),'Orang luar (data uji)')
  const square=s.createCommunity(operator.actor.id,'Alun-alun (data uji)','Publik','public')
  const listed=s.createCommunity(operator.actor.id,'Terdaftar (data uji)','Terdaftar','listed-private')
  const hidden=s.createCommunity(operator.actor.id,'Lingkar rahasia (data uji)','Tertutup','hidden-private')
  s.join(member.actor.id,square.id)
  for(const c of [listed,hidden])s.run("INSERT INTO memberships VALUES(?,?,'member',1)",c.id,member.actor.id)
  s.join(outsider.actor.id,square.id)
  const open=s.createPost(member.actor.id,square.id,'Posting umum (data uji)')
  s.createPost(outsider.actor.id,square.id,'Balasan untuk anggota (data uji)',open.id)
  const secret=s.createPost(member.actor.id,hidden.id,'Isi lingkar rahasia (data uji) TIDAK-UNTUK-UMUM')
  s.createPost(operator.actor.id,hidden.id,'Balasan rahasia (data uji) TIDAK-UNTUK-UMUM',secret.id)
  s.createPost(member.actor.id,listed.id,'Isi terdaftar (data uji) TIDAK-UNTUK-UMUM')
  const wiki=new Wiki(s);wiki.setLive(operator.actor.id,square.id,true)
  wiki.createDraft(operator.actor.id,square.id,'Halaman umum (data uji)',{text:'Teks umum (data uji).',citations:['https://example.org/umum'],language:'id',perspective:'Ringkasan'})
  new Social(s).follow(member.actor.id,outsider.actor.id,true)
  for(const a of [member,outsider])s.run('INSERT INTO enrollment_allowlist VALUES(?,?)',a.actor.did,operator.actor.id)
  const session=(actorId:string,sid:string)=>{s.run('INSERT INTO browser_sessions VALUES(?,?,?,?,?,0)',createHash('sha256').update(sid).digest('hex'),actorId,'csrf-'+sid.slice(0,4),s.clock(),s.clock()+86400000);return '__Host-strata='+sid}
  const cookies={visitor:'',member:session(member.actor.id,'m'.repeat(43)),outsider:session(outsider.actor.id,'o'.repeat(43)),operator:session(operator.actor.id,'p'.repeat(43))}
  const handler=api(s,{authMode:'atproto',stewardDid:did,principal:r=>f.auth.principal(r),writeGuard:r=>f.auth.writeGuard(r)})
  const handle=async(r:Request)=>(await f.auth.route(r))??handler(r)
  const get=(path:string,cookie:string)=>new Request(origin+path,{headers:{origin,accept:'application/json',...(cookie?{cookie}:{})}})
  return {s,handle,get,cookies,square,listed,hidden,secret}
}

const FEED='?roots=true&limit=30'

test('the bootstrap holds exactly what the separate routes return, for a visitor, a member, an outsider and the operator',async()=>{
  const n=await node()
  try{
    for(const [who,cookie] of Object.entries(n.cookies)){
      const response=await bootstrap(n.get('/v1/bootstrap'+FEED,cookie),n.handle)
      assert.equal(response.status,200,who)
      assert.equal(response.headers.get('cache-control'),'no-store')
      const body=await response.json() as Bootstrap
      const read=async(path:string)=>{const r=await n.handle(n.get(path,cookie));assert.equal(r.status,200,who+' '+path);return r.json()}
      const me=await read('/auth/me') as {actor:unknown}
      assert.equal(!!me.actor,who!=='visitor',who+' is signed in as expected')
      assert.deepEqual(body.me,me,who+' me')
      assert.deepEqual(body.communities,await read('/v1/communities'),who+' communities')
      assert.deepEqual(body.wiki,await read('/v1/wiki'),who+' wiki')
      assert.deepEqual(body.capabilities,await read('/v1/capabilities'),who+' capabilities')
      assert.deepEqual(body.feed,await read('/v1/feed/page'+FEED),who+' feed')
      if(me.actor){
        assert.deepEqual(body.memberships,await read('/v1/memberships'),who+' memberships')
        assert.deepEqual(body.following,await read('/v1/following'),who+' following')
        assert.equal(body.unread,(await read('/v1/notifications') as {unread:number}).unread,who+' unread')
      }else assert.deepEqual([body.memberships,body.following,body.unread],[[],[],0])
    }
    // The fixture gives these readers something to compare: the member follows someone and has an unread reply.
    const member=await (await bootstrap(n.get('/v1/bootstrap'+FEED,n.cookies.member),n.handle)).json() as Bootstrap
    assert.equal((member.following as unknown[]).length,1);assert.ok(member.unread>0)
    assert.equal((member.memberships as unknown[]).length,3)
    // The operator flag is the one /auth/me gives: true for the node's steward only.
    const operator=await (await bootstrap(n.get('/v1/bootstrap'+FEED,n.cookies.operator),n.handle)).json() as Bootstrap
    assert.equal((operator.me as {steward:boolean}).steward,true);assert.equal((member.me as {steward:boolean}).steward,false)
  }finally{n.s.close()}
})

test('the bootstrap never carries private community content to someone who cannot read it',async()=>{
  const n=await node()
  try{
    for(const who of ['visitor','outsider'] as const){
      const text=await (await bootstrap(n.get('/v1/bootstrap'+FEED,n.cookies[who]),n.handle)).text()
      assert.equal(text.includes('TIDAK-UNTUK-UMUM'),false,who)
      assert.equal(text.includes(n.hidden.id),false,who+' hidden community id')
      assert.equal(text.includes(n.secret.id),false,who+' private post id')
    }
    // The member reads the private community, as /v1/feed/page shows it to them.
    const member=await (await bootstrap(n.get('/v1/bootstrap'+FEED,n.cookies.member),n.handle)).text()
    assert.ok(member.includes(n.hidden.id))
    // Asking for a private community's feed fails as the feed route fails, with no other part attached.
    const asked=await bootstrap(n.get('/v1/bootstrap'+FEED+'&community='+n.hidden.id,n.cookies.outsider),n.handle)
    const direct=await n.handle(n.get('/v1/feed/page'+FEED+'&community='+n.hidden.id,n.cookies.outsider))
    assert.equal(asked.status,direct.status);assert.notEqual(asked.status,200)
    assert.deepEqual(await asked.json(),await direct.json())
    assert.equal((await bootstrap(new Request(origin+'/v1/bootstrap',{method:'POST'}),n.handle)).status,405)
  }finally{n.s.close()}
})

test('exploreBootstrap matches separate Jelajah routes (bare and with ?shell=1) and isolates private rooms',async()=>{
  const n=await node()
  try{
    for(const [who,cookie] of Object.entries(n.cookies)){
      for(const withShell of [false,true]){
        const path=withShell?'/v1/bootstrap/explore?shell=1':'/v1/bootstrap/explore'
        const response=await exploreBootstrap(n.get(path,cookie),n.handle)
        assert.equal(response.status,200,who+' '+path)
        assert.equal(response.headers.get('cache-control'),'no-store')
        const body=await response.json() as ExploreBootstrap
        const read=async(p:string)=>{const r=await n.handle(n.get(p,cookie));assert.equal(r.status,200,who+' '+p);return r.json()}
        assert.deepEqual(body.contexts,await read('/v1/contexts'),who+' contexts')
        assert.deepEqual(body.communities,await read('/v1/communities'),who+' communities')
        assert.deepEqual(body.events,await read('/v1/events?public=1&limit=6'),who+' events')
        const t7=await read('/v1/contexts/talked?days=7') as {days:number;items:unknown[]}
        const expectedTalked=t7.items.length>=3?t7:await read('/v1/contexts/talked?days=30')
        assert.deepEqual(body.talked,expectedTalked,who+' talked')
        if(withShell){
          assert.ok(body.shell,who+' shell present')
          const me=await read('/auth/me') as {actor:unknown}
          assert.deepEqual(body.shell.me,me,who+' shell.me')
          assert.deepEqual(body.shell.wiki,await read('/v1/wiki'),who+' shell.wiki')
          assert.deepEqual(body.shell.capabilities,await read('/v1/capabilities'),who+' shell.capabilities')
          if(me.actor){
            assert.deepEqual(body.shell.memberships,await read('/v1/memberships'),who+' shell.memberships')
            assert.deepEqual(body.shell.following,await read('/v1/following'),who+' shell.following')
            assert.equal(body.shell.unread,(await read('/v1/notifications') as {unread:number}).unread,who+' shell.unread')
          }else assert.deepEqual([body.shell.memberships,body.shell.following,body.shell.unread],[[],[],0])
        }else{
          assert.equal(body.shell,undefined,who+' shell omitted')
        }
      }
    }
    for(const who of ['visitor','outsider'] as const){
      const text=await (await exploreBootstrap(n.get('/v1/bootstrap/explore?shell=1',n.cookies[who]),n.handle)).text()
      assert.equal(text.includes('TIDAK-UNTUK-UMUM'),false,who)
      assert.equal(text.includes(n.hidden.id),false,who+' hidden community id')
      assert.equal(text.includes(n.secret.id),false,who+' private post id')
    }
    assert.equal((await exploreBootstrap(new Request(origin+'/v1/bootstrap/explore',{method:'POST'}),n.handle)).status,405)
  }finally{n.s.close()}
})
