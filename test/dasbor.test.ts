import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {Etnos} from '../src/core/store.ts'
import {stewardDids} from '../src/core/env.ts'
import {Angka,ACTIVITY_KEEP_DAYS,requestCommunity,type CostReport} from '../src/ops/angka.ts'
import {dasborRoute} from '../src/ops/dasbor.ts'
import {PushCenter,pushInput,STEWARD_BATCH_MS} from '../src/accounts/push.ts'
import {b64u,vapidKeys,type VapidKeys} from '../src/accounts/web-push.ts'
import {exportNode,importNode} from '../src/ops/node-backup.ts'
import {FREE_TIER} from '../src/ops/usage.ts'
import {fixture,did,origin} from './oauth-fixture.ts'

// Dasbor (the internal note "dasbor"): one numbers service by scope, access checked at use, counts only.
const DAY=86400000
const pid=(c:string)=>'did:plc:'+c.repeat(24)
function node(start=Date.UTC(2026,11,6,9)){
 let now=start
 const s=new Etnos(':memory:',origin,()=>now)
 const operator=s.provision(pid('o'),'Pengelola (data uji)')
 const ana=s.provision(pid('a'),'Ana (data uji)'),budi=s.provision(pid('b'),'Budi (data uji)'),cici=s.provision(pid('c'),'Cici (data uji)'),dodi=s.provision(pid('d'),'Dodi (data uji)')
 // Ana looks after Kampung (public), Budi after Rahasia (hidden, private). Cici and Dodi are members.
 const kampung=s.createCommunity(ana.actor.id,'Kampung (data uji)','Uji','public',false,'open')
 const rahasia=s.createCommunity(budi.actor.id,'Rahasia (data uji)','Uji','hidden-private')
 for(const p of [cici,dodi])s.join(p.actor.id,kampung.id)
 s.setMember(budi.actor.id,rahasia.id,cici.actor.id,true)
 let cost:CostReport|null=null
 const angka=new Angka(s,{isOperator:id=>s.actor(id).did===operator.actor.did,cost:()=>cost})
 return {s,angka,operator,ana,budi,cici,dodi,kampung,rahasia,setNow:(t:number)=>{now=t},now:()=>now,setCost:(c:CostReport|null)=>{cost=c}}
}

test('a steward gets only their own community; the operator gets every community and the node',()=>{
 const n=node()
 try{
  assert.equal(n.angka.community(n.ana.actor.id,n.kampung.id).scope.id,n.kampung.id)
  assert.throws(()=>n.angka.community(n.ana.actor.id,n.rahasia.id),(e:{status:number})=>e.status===404,'a hidden community stays hidden')
  assert.throws(()=>n.angka.community(n.budi.actor.id,n.kampung.id),(e:{status:number})=>e.status===404||e.status===403)
  // A member who is not a steward gets nothing either.
  assert.throws(()=>n.angka.community(n.cici.actor.id,n.kampung.id),(e:{status:number})=>e.status===403)
  assert.deepEqual(n.angka.stewarded(n.ana.actor.id).map(c=>c.id),[n.kampung.id])
  assert.deepEqual(n.angka.stewarded(n.cici.actor.id),[])
  // The operator sees every community, without being in it.
  assert.equal(n.angka.community(n.operator.actor.id,n.rahasia.id).scope.id,n.rahasia.id)
  assert.equal(n.angka.node(n.operator.actor.id).scope.kind,'node')
 }finally{n.s.close()}
})

test('the node section refuses everyone but the operator, through the route too',async()=>{
 const n=node()
 try{
  for(const p of [n.ana,n.budi,n.cici])assert.throws(()=>n.angka.node(p.actor.id),(e:{status:number})=>e.status===403)
  assert.throws(()=>n.angka.node(undefined),(e:{status:number})=>e.status===401)
  const byToken=(r:Request)=>{const t=r.headers.get('authorization')?.slice(7);return t?n.s.authenticate(t):undefined}
  const get=async(token:string|null,path:string)=>{const r=(await dasborRoute(new Request(origin+path,{headers:token?{authorization:'Bearer '+token}:{}}),new URL(origin+path),{angka:n.angka,principal:byToken}))!;return {status:r.status,body:await r.json() as Record<string,unknown>}}
  assert.equal((await get(n.ana.token,'/v1/dashboard/node')).status,403)
  assert.equal((await get(null,'/v1/dashboard/node')).status,401)
  assert.equal((await get(n.operator.token,'/v1/dashboard/node')).status,200)
  assert.deepEqual(await get(n.ana.token,'/v1/dashboard').then(r=>[r.status,r.body.operator]),[200,false])
  assert.deepEqual(await get(n.operator.token,'/v1/dashboard').then(r=>[r.status,r.body.operator]),[200,true])
  assert.equal((await get(n.ana.token,'/v1/dashboard/communities/'+n.rahasia.id)).status,404)
  assert.equal((await get(n.ana.token,'/v1/dashboard/communities/'+n.kampung.id+'/members')).status,200)
  assert.equal((await get(n.cici.token,'/v1/dashboard/communities/'+n.kampung.id+'/members')).status,403)
  // Only the steward DID is the operator. Anyone else who may sign in is not (auth.operatorAllowed says yes to them).
  const f=await fixture(n.s,{stewardDid:did})
  const steward=n.s.provision(did,'Steward (data uji)')
  n.s.run('INSERT INTO enrollment_allowlist VALUES(?,?)',n.ana.actor.did,steward.actor.id)
  assert.equal(f.auth.operatorAllowed(n.ana.actor.id),true)
  assert.equal(f.auth.isOperator(n.ana.actor.id),false)
  assert.equal(f.auth.isOperator(steward.actor.id),true)
 }finally{n.s.close()}
})

test('a former steward loses access at once',()=>{
 const n=node()
 try{
  n.s.setMember(n.ana.actor.id,n.kampung.id,n.cici.actor.id,true,'moderator')
  assert.equal(n.angka.community(n.cici.actor.id,n.kampung.id).scope.id,n.kampung.id)
  assert.equal(n.angka.stewarded(n.cici.actor.id).length,1)
  n.s.setMember(n.ana.actor.id,n.kampung.id,n.cici.actor.id,true,'member')
  assert.throws(()=>n.angka.community(n.cici.actor.id,n.kampung.id),(e:{status:number})=>e.status===403)
  assert.deepEqual(n.angka.stewarded(n.cici.actor.id),[])
  assert.throws(()=>n.angka.members(n.cici.actor.id,n.kampung.id),(e:{status:number})=>e.status===403)
  // Removed altogether.
  n.s.setMember(n.ana.actor.id,n.kampung.id,n.dodi.actor.id,true,'moderator')
  n.s.setMember(n.ana.actor.id,n.kampung.id,n.dodi.actor.id,false)
  assert.throws(()=>n.angka.community(n.dodi.actor.id,n.kampung.id),(e:{status:number})=>e.status===404)
 }finally{n.s.close()}
})

test('counts under 5 show as "<5" in a community scope; the node scope is exact',()=>{
 const n=node()
 try{
  for(let i=0;i<3;i++)n.s.createPost(n.cici.actor.id,n.kampung.id,'Posting '+i+' (data uji)')
  for(const p of [n.ana,n.cici,n.dodi])n.angka.touch(p.actor.id,n.kampung.id)
  const c=n.angka.community(n.ana.actor.id,n.kampung.id)
  assert.equal(c.week.posts,'<5');assert.equal(c.totals.members,'<5');assert.deepEqual(c.active.week,{low:'<5',high:'<5'})
  assert.equal(c.series.at(-1)!.people,'<5')
  assert.equal(c.week.reactions,'<5','zero is under five too')
  const whole=n.angka.node(n.operator.actor.id)
  assert.equal(whole.week.posts,3);assert.deepEqual(whole.active.week,{low:3,high:3})
  // Five or more show as they are.
  for(let i=0;i<2;i++)n.s.createPost(n.dodi.actor.id,n.kampung.id,'Lagi '+i+' (data uji)')
  assert.equal(n.angka.community(n.ana.actor.id,n.kampung.id).week.posts,5)
  // The card is masked the same way.
  assert.deepEqual(n.angka.stewarded(n.ana.actor.id)[0].activeWeek,{low:'<5',high:'<5'})
  // Nothing in a numbers answer names a person or carries text.
  const text=JSON.stringify([c,whole,n.angka.stewarded(n.ana.actor.id)])
  for(const word of ['Ana (data uji)','Cici','Posting 0',n.cici.actor.id,n.cici.actor.did])assert.equal(text.includes(word),false,word)
 }finally{n.s.close()}
})

test('a private community\'s counts appear only in its own scope and in the node total',()=>{
 const n=node()
 try{
  // Make Kampung big enough that its counts show, then put activity into Rahasia only.
  const more=Array.from({length:5},(_,i)=>n.s.provision(pid(String.fromCharCode(101+i)),'Orang '+i+' (data uji)'))
  for(const p of more){n.s.join(p.actor.id,n.kampung.id);n.angka.touch(p.actor.id,n.kampung.id);n.s.createPost(p.actor.id,n.kampung.id,'Kampung (data uji)')}
  const before=n.angka.community(n.ana.actor.id,n.kampung.id)
  for(const p of more)n.s.setMember(n.budi.actor.id,n.rahasia.id,p.actor.id,true)
  for(const p of more){n.angka.touch(p.actor.id,n.rahasia.id);const post=n.s.createPost(p.actor.id,n.rahasia.id,'Rahasia (data uji)');n.s.createPost(n.cici.actor.id,n.rahasia.id,'Balas (data uji)',post.id)}
  const after=n.angka.community(n.ana.actor.id,n.kampung.id)
  assert.deepEqual(after.week,before.week);assert.deepEqual(after.active,before.active)
  const secret=n.angka.community(n.budi.actor.id,n.rahasia.id)
  assert.equal(secret.week.posts,5);assert.equal(secret.week.replies,5);assert.deepEqual(secret.active.week,{low:5,high:5})
  const whole=n.angka.node(n.operator.actor.id)
  assert.equal(whole.week.posts,10);assert.equal(whole.week.replies,5);assert.deepEqual(whole.active.week,{low:5,high:5},'the node counts each person once')
  // The hashes for the two scopes cannot be matched with each other.
  const k=n.s.all<{hash:string}>("SELECT hash FROM activity_seen WHERE scope=?",'c:'+n.kampung.id).map(r=>r.hash),r=n.s.all<{hash:string}>("SELECT hash FROM activity_seen WHERE scope=?",'c:'+n.rahasia.id).map(r=>r.hash)
  assert.equal(k.filter(h=>r.includes(h)).length,0)
  // Requests are counted for a community only when they are about it.
  assert.equal(requestCommunity(n.s,'GET','/v1/communities/'+n.rahasia.id+'/kamus'),n.rahasia.id)
  const post=n.s.createPost(n.budi.actor.id,n.rahasia.id,'Satu lagi (data uji)')
  assert.equal(requestCommunity(n.s,'GET','/v1/posts/'+post.id),n.rahasia.id)
  assert.equal(requestCommunity(n.s,'POST','/v1/posts/'+post.id+'/vote'),n.rahasia.id)
  assert.equal(requestCommunity(n.s,'GET','/v1/feed'),null)
 }finally{n.s.close()}
})

test('the activity key changes each month and keys older than 31 days are deleted; only daily counts stay',()=>{
 const n=node(Date.UTC(2026,10,28,10))
 try{
  n.angka.touch(n.cici.actor.id)
  const nov=n.s.all<{month:string;secret:string}>('SELECT month,secret FROM activity_keys')
  assert.deepEqual(nov.map(k=>k.month),['2026-11'])
  const novHash=n.s.get<{hash:string}>("SELECT hash FROM activity_seen WHERE scope='node'")!.hash
  assert.equal(novHash.includes(n.cici.actor.id),false)
  n.setNow(Date.UTC(2026,11,2,10));n.angka.touch(n.cici.actor.id)
  const keys=n.s.all<{month:string;secret:string}>('SELECT month,secret FROM activity_keys ORDER BY month')
  assert.deepEqual(keys.map(k=>k.month),['2026-11','2026-12']);assert.notEqual(keys[0].secret,keys[1].secret)
  const decHash=n.s.get<{hash:string}>("SELECT hash FROM activity_seen WHERE scope='node' AND day='2026-12-02'")!.hash
  assert.notEqual(novHash,decHash,'the same person hashes differently in another month')
  // Across the month boundary the 7-day count is a range: one or two people.
  assert.deepEqual(n.angka.node(n.operator.actor.id).active.week,{low:1,high:2})
  // 31 days after the November key was made, it is gone; so are hashes older than 31 days.
  n.setNow(Date.UTC(2026,10,28,10)+ACTIVITY_KEEP_DAYS*DAY+1000);n.angka.touch(n.dodi.actor.id)
  assert.deepEqual(n.s.all<{month:string}>('SELECT month FROM activity_keys ORDER BY month').map(k=>k.month),['2026-12'])
  assert.equal(n.s.get("SELECT 1 FROM activity_seen WHERE day='2026-11-28'"),undefined)
  assert.equal(n.s.get<{people:number}>("SELECT people FROM activity_days WHERE scope='node' AND day='2026-11-28'")!.people,1,'the daily count stays')
  const series=n.angka.node(n.operator.actor.id).series
  assert.equal(series.find(d=>d.day==='2026-12-02')!.people,1)
  // Keys and hashes stay on this node: a backup carries only the daily counts.
  const backup=exportNode(n.s,n.now())
  assert.equal('activity_keys' in backup.tables,false);assert.equal('activity_seen' in backup.tables,false);assert.equal('activity_days' in backup.tables,true)
 }finally{n.s.close()}
})

test('a restore keeps the backup\'s daily counts, not ones the triggers make again',()=>{
 const n=node()
 try{
  n.s.createPost(n.cici.actor.id,n.kampung.id,'Satu (data uji)')
  const backup=JSON.parse(JSON.stringify(exportNode(n.s,n.now())))
  const fresh=new Etnos(':memory:',origin)
  try{
   importNode(fresh,backup)
   assert.deepEqual(fresh.all('SELECT * FROM metric_days ORDER BY scope,metric,day'),n.s.all('SELECT * FROM metric_days ORDER BY scope,metric,day'))
  }finally{fresh.close()}
 }finally{n.s.close()}
})

test('capacity: "belum cukup data" before 7 full days, then a range from the measured days',()=>{
 const n=node(Date.UTC(2026,11,1,9))
 try{
  const days=(k:number)=>Array.from({length:k},(_,i)=>{const day=new Date(Date.UTC(2026,11,9)-(i+1)*DAY).toISOString().slice(0,10);return {day,requests:1000+i*100,alarms:0,rowsRead:200000,rowsWritten:2000,errors:0,percent:{requests:0,rowsRead:0,rowsWritten:0}}})
  for(let d=0;d<8;d++){n.setNow(Date.UTC(2026,11,1,9)+d*DAY);for(const p of [n.ana,n.budi,n.cici,n.dodi])n.angka.touch(p.actor.id)}
  n.setNow(Date.UTC(2026,11,9,9))
  n.setCost({limits:FREE_TIER,note:'',days:days(5)})
  assert.deepEqual(n.angka.node(n.operator.actor.id).capacity,{ready:false,days:5})
  n.setCost(null)
  assert.deepEqual(n.angka.node(n.operator.actor.id).capacity,{ready:false,days:0})
  n.setCost({limits:FREE_TIER,note:'',days:days(9)})
  const c=n.angka.node(n.operator.actor.id).capacity
  assert.equal(c.ready,true)
  if(c.ready){
   // 4 people a day: 250 to 400 requests, 50,000 rows read and 500 written per person. Rows read run out first.
   assert.equal(c.free.limitedBy,'rowsRead');assert.deepEqual(c.free.visitors,[100,100])
   assert.ok(c.paid.visitors[0]>0&&c.paid.extraPer1000[0]>0)
   assert.ok(c.free.members[0]>=c.free.visitors[0])
  }
 }finally{n.s.close()}
})

async function keys():Promise<VapidKeys>{
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']) as CryptoKeyPair
 const publicKey=b64u(new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey))),privateKey=(await crypto.subtle.exportKey('jwk',pair.privateKey)).d!
 return vapidKeys({ETNOS_VAPID_PUBLIC_KEY:publicKey,ETNOS_VAPID_PRIVATE_KEY:privateKey,ETNOS_ORIGIN:'https://etnos.example'})!
}
async function subscription(endpoint:string){
 const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']) as CryptoKeyPair
 return pushInput({endpoint,expirationTime:null,keys:{p256dh:b64u(new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey))),auth:b64u(crypto.getRandomValues(new Uint8Array(16)))}})
}

test('steward pushes go only to current stewards and the operator, batched to one per ten minutes',async()=>{
 const n=node(),k=await keys()
 try{
  const sent:string[]=[]
  const push=new PushCenter(n.s,()=>k,(async(url:string)=>{sent.push(new URL(url).pathname.split('/').pop()!);return new Response(null,{status:201})}) as unknown as typeof fetch)
  push.isOperator=id=>n.s.actor(id).did===n.operator.actor.did
  for(const [who,name] of [[n.operator,'operator'],[n.ana,'ana'],[n.budi,'budi'],[n.cici,'cici'],[n.dodi,'dodi']] as const)push.subscribe({actorId:who.actor.id},await subscription('https://fcm.googleapis.com/fcm/send/'+name))
  n.s.setMember(n.ana.actor.id,n.kampung.id,n.dodi.actor.id,true,'moderator')
  const post=n.s.createPost(n.cici.actor.id,n.kampung.id,'Dilaporkan (data uji)')
  n.s.run("INSERT INTO reports(id,post_id,reporter_id,reason,state,created) VALUES('r1',?,?,'Alasan (data uji)','open',?)",post.id,n.cici.actor.id,n.now())
  n.s.run("INSERT INTO reports(id,post_id,reporter_id,reason,state,created) VALUES('r2',?,?,'Alasan (data uji)','open',?)",post.id,n.budi.actor.id,n.now())
  // Queued for Kampung's owner and moderator only; not for the reporter, a member, or Budi who steward elsewhere.
  assert.deepEqual(n.s.all<{actor_id:string}>('SELECT DISTINCT actor_id FROM steward_alerts ORDER BY actor_id').map(r=>r.actor_id).sort(),[n.ana.actor.id,n.dodi.actor.id].sort())
  // Dodi stops being a moderator before the alarm: nothing goes to Dodi.
  n.s.setMember(n.ana.actor.id,n.kampung.id,n.dodi.actor.id,true,'member')
  // An invitation request for the operator, and one wrongly queued for a member, which is checked again at send.
  n.s.run("INSERT INTO invite_requests(id,name,contact,reason,created) VALUES('11111111-1111-4111-8111-111111111111','Eka (data uji)','0812 0000 0000','',?)",n.now())
  push.queueSteward(n.operator.actor.id,'invite','11111111-1111-4111-8111-111111111111')
  push.queueSteward(n.cici.actor.id,'invite','11111111-1111-4111-8111-111111111111')
  const messages=push.stewardMessages()
  assert.deepEqual(messages.map(m=>m.actorId).sort(),[n.operator.actor.id,n.ana.actor.id].sort())
  const ana=messages.find(m=>m.actorId===n.ana.actor.id)!.message
  assert.equal(ana.body,'Ada 2 laporan baru di komunitas yang kamu kelola.')
  assert.equal(ana.url,'/communities/'+n.kampung.id+'?tab=kelola')
  assert.equal(messages.find(m=>m.actorId===n.operator.actor.id)!.message.body,'Ada 1 permintaan undangan baru.')
  for(const m of messages)for(const word of ['Kampung','Eka','0812','Dilaporkan','Alasan'])assert.equal(JSON.stringify(m.message).includes(word),false,word)
  // Within ten minutes a new report waits; after them it goes, as one message.
  n.s.run("INSERT INTO reports(id,post_id,reporter_id,reason,state,created) VALUES('r3',?,?,'x','open',?)",post.id,n.dodi.actor.id,n.now())
  assert.equal(push.stewardMessages().length,0)
  assert.equal(push.stewardWake(),n.now()+STEWARD_BATCH_MS-0)
  n.setNow(n.now()+STEWARD_BATCH_MS)
  await push.flush()
  assert.deepEqual(sent,['ana'])
  // A report closed before the alarm is not announced.
  n.setNow(n.now()+STEWARD_BATCH_MS)
  n.s.run("INSERT INTO reports(id,post_id,reporter_id,reason,state,created) VALUES('r4',?,?,'x','open',?)",post.id,n.operator.actor.id,n.now())
  n.s.run("UPDATE reports SET state='dismissed' WHERE id='r4'")
  sent.length=0;await push.flush();assert.deepEqual(sent,[])
 }finally{n.s.close()}
})

test('"something broke" reaches the operator at most once a day for each kind',async()=>{
 const n=node()
 try{
  const push=new PushCenter(n.s,()=>null)
  push.isOperator=id=>n.s.actor(id).did===n.operator.actor.did
  push.subscribe({actorId:n.operator.actor.id},await subscription('https://fcm.googleapis.com/fcm/send/operator'))
  assert.equal(push.queueBroke(n.operator.actor.id,'backup'),true)
  assert.equal(push.queueBroke(n.operator.actor.id,'backup'),false)
  assert.equal(push.queueBroke(n.operator.actor.id,'free-plan'),true)
  const first=push.stewardMessages()
  assert.equal(first.length,1);assert.equal(first[0].message.url,'/dashboard/sistem')
  assert.equal(first[0].message.body,'Cadangan harian belum berhasil. Pemakaian paket gratis hari ini sudah lewat 80%.')
  n.setNow(n.now()+DAY)
  assert.equal(push.queueBroke(n.operator.actor.id,'backup'),true,'again the next day')
  // A breakage queued for someone who is not the operator never goes out.
  push.queueSteward(n.ana.actor.id,'broke','backup:x')
  assert.deepEqual(push.stewardMessages().map(m=>m.actorId),[n.operator.actor.id])
 }finally{n.s.close()}
})

test('invite requests: the operator is told by push, approves many at once, and each approved request keeps its link',async()=>{
 const s=new Etnos(':memory:',origin),owner=s.provision(did,'Steward (data uji)')
 const f=await fixture(s,{enrollmentMode:'invite',pushEnabled:true})
 try{
  const sid='s'.repeat(43),csrf='fixture-csrf'
  s.run('INSERT INTO browser_sessions VALUES(?,?,?,?,?,0)',createHash('sha256').update(sid).digest('hex'),owner.actor.id,csrf,s.clock(),s.clock()+86400000)
  s.run("INSERT INTO push_subscriptions(id,actor_id,request_id,endpoint,p256dh,auth,created,expires) VALUES('p1',?,NULL,'https://fcm.googleapis.com/fcm/send/op','x','y',0,?)",owner.actor.id,s.clock()+DAY)
  const req=(path:string,body?:unknown,cookie='',ip='')=>new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{origin,...(cookie?{cookie,'x-etnos-csrf':csrf}:{}),...(ip?{'cf-connecting-ip':ip}:{}),...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})})
  for(const [i,name] of ['Dina (data uji)','Eli (data uji)','Fani (data uji)'].entries())
   assert.equal((await f.auth.route(req('/auth/invite-requests',{name,contact:'0812-000'+i,reason:''},'','203.0.113.1'+i)))!.status,200)
  assert.equal(s.all("SELECT 1 FROM steward_alerts WHERE kind='invite' AND actor_id=?",owner.actor.id).length,3)
  const cookie='__Host-strata='+sid
  const list=async()=>(await (await f.auth.route(req('/auth/invite-requests',undefined,cookie)))!.json() as {requests:{id:string;name:string;state:string;url:string|null}[]}).requests
  const ids=(await list()).map(r=>r.id)
  assert.equal((await f.auth.route(req('/auth/invite-requests/approve',{ids:ids.slice(0,2)})))!.status,401,'a session is required')
  const r=(await f.auth.route(req('/auth/invite-requests/approve',{ids:[...ids.slice(0,2),'00000000-0000-4000-8000-000000000000']},cookie)))!
  assert.equal(r.status,200)
  const approved=(await r.json() as {approved:{requestId:string;name:string;url:string}[]}).approved
  assert.equal(approved.length,2);assert.ok(approved.every(a=>a.url.startsWith(origin+'/gabung?kode=')))
  // The link is kept sealed, never in the clear, and shown again to the steward while it works.
  const code=new URL(approved[0].url).searchParams.get('kode')!
  assert.equal(JSON.stringify(s.all('SELECT * FROM invite_requests')).includes(code),false)
  const again=await list()
  assert.equal(again.find(x=>x.id===approved[0].requestId)!.url,approved[0].url)
  assert.equal(again.find(x=>x.state==='pending')!.url,null)
  // Approving the same ones again does nothing.
  const twice=(await (await f.auth.route(req('/auth/invite-requests/approve',{ids:ids.slice(0,2)},cookie)))!.json() as {approved:unknown[]}).approved
  assert.equal(twice.length,0)
  assert.equal((await f.auth.route(req('/auth/invite-requests/approve',{ids:[]},cookie)))!.status,400)
  // A revoked link is no longer shown.
  s.run('UPDATE enrollment_invitations SET revoked=1')
  assert.equal((await list()).find(x=>x.id===approved[0].requestId)!.url,null)
 }finally{s.close()}
})

test('comma-separated operator DIDs grant Dasbor, OAuth and push access to every listed operator and refuse others',async()=>{
 assert.deepEqual(stewardDids(undefined),[])
 assert.deepEqual(stewardDids(' ,  , '),[])
 assert.deepEqual(stewardDids(pid('a')),[pid('a')])
 assert.deepEqual(stewardDids(`  ${pid('a')} , , ${pid('b')} , ${pid('a')}  `),[pid('a'),pid('b')])

 const s=new Etnos(':memory:',origin)
 const op1=s.provision(pid('x'),'Operator 1 (data uji)')
 const op2=s.provision(pid('y'),'Operator 2 (data uji)')
 const other=s.provision(pid('z'),'Anggota (data uji)')
 const rawDids=` ${op1.actor.did} , , ${op2.actor.did} , ${op1.actor.did} `
 const f=await fixture(s,{stewardDid:rawDids,enrollmentMode:'invite',pushEnabled:true})
 try{
  s.run('INSERT INTO enrollment_allowlist VALUES(?,?)',other.actor.did,op1.actor.id)
  assert.equal(f.auth.isOperator(op1.actor.id),true)
  assert.equal(f.auth.isOperator(op2.actor.id),true)
  assert.equal(f.auth.operatorAllowed(other.actor.id),true)
  assert.equal(f.auth.isOperator(other.actor.id),false)

  // Both operators get steward: true on /auth/me and can read /auth/invite-requests; non-operator is refused.
  const sess=(actorId:string,ch:string)=>{
   const sid=ch.repeat(43)
   s.run('INSERT INTO browser_sessions VALUES(?,?,?,?,?,0)',createHash('sha256').update(sid).digest('hex'),actorId,'csrf-'+ch,s.clock(),s.clock()+86400000)
   return {cookie:'__Host-strata='+sid,csrf:'csrf-'+ch}
  }
  const s1=sess(op1.actor.id,'a'),s2=sess(op2.actor.id,'b'),sOther=sess(other.actor.id,'c')
  const authGet=async(cookie:string,path:string)=>{
   const r=(await f.auth.route(new Request(origin+path,{headers:{origin,cookie}})))!
   return {status:r.status,body:await r.json() as Record<string,unknown>}
  }
  assert.equal((await authGet(s1.cookie,'/auth/me')).body.steward,true)
  assert.equal((await authGet(s2.cookie,'/auth/me')).body.steward,true)
  assert.equal((await authGet(sOther.cookie,'/auth/me')).body.steward,false)
  assert.equal((await authGet(s1.cookie,'/auth/invite-requests')).status,200)
  assert.equal((await authGet(s2.cookie,'/auth/invite-requests')).status,200)
  assert.equal((await authGet(sOther.cookie,'/auth/invite-requests')).status,403)

  // Invite request notifies every subscribed operator; breakage alert also reaches every operator.
  const push=new PushCenter(s,()=>null)
  push.isOperator=id=>f.auth.isOperator(id)
  push.subscribe({actorId:op1.actor.id},await subscription('https://fcm.googleapis.com/fcm/send/op1'))
  push.subscribe({actorId:op2.actor.id},await subscription('https://fcm.googleapis.com/fcm/send/op2'))
  push.subscribe({actorId:other.actor.id},await subscription('https://fcm.googleapis.com/fcm/send/other'))
  const reqRes=(await f.auth.route(new Request(origin+'/auth/invite-requests',{method:'POST',headers:{origin,'content-type':'application/json','cf-connecting-ip':'203.0.113.99'},body:JSON.stringify({name:'Tamu (data uji)',contact:'0812-111',reason:''})})))!
  assert.equal(reqRes.status,200)
  assert.deepEqual(s.all<{actor_id:string}>("SELECT actor_id FROM steward_alerts WHERE kind='invite' ORDER BY actor_id").map(r=>r.actor_id),[op1.actor.id,op2.actor.id].sort())
  assert.equal(push.queueBroke([op1.actor.id,op2.actor.id],'backup'),true)
  assert.equal(push.queueBroke([op1.actor.id,op2.actor.id],'backup'),false)
  assert.deepEqual(push.stewardMessages().map(m=>m.actorId).sort(),[op1.actor.id,op2.actor.id].sort())

  // Dasbor route grants /v1/dashboard/node to both operators and refuses the non-operator.
  const angka=new Angka(s,{isOperator:id=>f.auth.isOperator(id)})
  const byToken=(r:Request)=>{const t=r.headers.get('authorization')?.slice(7);return t?s.authenticate(t):undefined}
  const dash=async(token:string,path:string)=>{
   const r=(await dasborRoute(new Request(origin+path,{headers:{authorization:'Bearer '+token}}),new URL(origin+path),{angka,principal:byToken}))!
   return {status:r.status,body:await r.json() as Record<string,unknown>}
  }
  assert.equal((await dash(op1.token,'/v1/dashboard/node')).status,200)
  assert.equal((await dash(op2.token,'/v1/dashboard/node')).status,200)
  assert.equal((await dash(other.token,'/v1/dashboard/node')).status,403)
  assert.equal((await dash(op2.token,'/v1/dashboard')).body.operator,true)
  assert.equal((await dash(other.token,'/v1/dashboard')).body.operator,false)
 }finally{s.close()}
})

test('populated /v1/dashboard/node aggregates many communities cleanly and respects write-invalidated caching',async()=>{
 let now=Date.UTC(2026,11,8,9),writeVersion=0
 const s=new Etnos(':memory:',origin,()=>now)
 try{
  const op=s.provision(pid('o'),'Pengelola (data uji)')
  const members=Array.from({length:8},(_,i)=>s.provision(pid(String.fromCharCode(97+i)),'Anggota '+i+' (data uji)'))
  const angka=new Angka(s,{isOperator:id=>s.actor(id).did===op.actor.did,cache:{ttlMs:15000,version:()=>writeVersion}})
  const rooms:{id:string;visibility:string}[]=[]
  for(let i=0;i<40;i++){
   const vis=i%5===0?'hidden-private':'public'
   const c=s.createCommunity(op.actor.id,`Komunitas ${String(i).padStart(2,'0')} (data uji)`,'Uji',vis,false,vis==='public'?'open':'invite')
   rooms.push({id:c.id,visibility:vis})
   if(i<3){
    for(const m of members){
     if(vis==='public')s.join(m.actor.id,c.id)
     else s.setMember(op.actor.id,c.id,m.actor.id,true)
     angka.touch(m.actor.id,c.id)
     s.createPost(m.actor.id,c.id,'Tulisan '+i+' (data uji)')
    }
   }else if(i<10){
    if(vis==='public')s.join(members[0].actor.id,c.id)
    else s.setMember(op.actor.id,c.id,members[0].actor.id,true)
    angka.touch(members[0].actor.id,c.id)
    s.createPost(members[0].actor.id,c.id,'Sedikit '+i+' (data uji)')
   }
  }
  const byToken=(r:Request)=>{const t=r.headers.get('authorization')?.slice(7);return t?s.authenticate(t):undefined}
  const t0=Date.now()
  const res=(await dasborRoute(new Request(origin+'/v1/dashboard/node',{headers:{authorization:'Bearer '+op.token}}),new URL(origin+'/v1/dashboard/node'),{angka,principal:byToken}))!
  const elapsed=Date.now()-t0
  assert.equal(res.status,200)
  assert.ok(elapsed<2000,`expected fast node aggregation, took ${elapsed}ms`)
  const body=await res.json() as {communities:{id:string;activeWeek:{low:number|'<5';high:number|'<5'};postsWeek:number|'<5'}[];week:{posts:number};active:{week:{low:number;high:number}}}
  assert.equal(body.communities.length,40)
  const big=body.communities.find(c=>c.id===rooms[0].id)!
  assert.deepEqual(big.activeWeek,{low:8,high:8})
  assert.equal(big.postsWeek,8)
  const small=body.communities.find(c=>c.id===rooms[4].id)!
  assert.deepEqual(small.activeWeek,{low:'<5',high:'<5'})
  assert.equal(small.postsWeek,'<5')
  assert.equal(body.week.posts,3*8+7)
  assert.deepEqual(body.active.week,{low:8,high:8})

  // Batched stewarded cards match the same counts for all 40 communities.
  const cards=angka.stewarded(op.actor.id)
  assert.equal(cards.length,40)
  assert.deepEqual(cards.find(c=>c.id===rooms[0].id)!.activeWeek,{low:8,high:8})
  assert.deepEqual(cards.find(c=>c.id===rooms[4].id)!.activeWeek,{low:'<5',high:'<5'})

  // Warm cache still refuses non-operators, and invalidates as soon as writeVersion bumps.
  assert.throws(()=>angka.node(members[0].actor.id),(e:{status:number})=>e.status===403)
  s.createPost(members[0].actor.id,rooms[0].id,'Tambahan (data uji)')
  assert.equal(angka.node(op.actor.id).week.posts,3*8+7,'cached until write version advances')
  writeVersion++
  assert.equal(angka.node(op.actor.id).week.posts,3*8+8,'recomputes immediately after write version advances')
 }finally{s.close()}
})

