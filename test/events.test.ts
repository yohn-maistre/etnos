import test from 'node:test'
import assert from 'node:assert/strict'
import {Etnos} from '../src/core/store.ts'
import {Groups} from '../src/community/groups.ts'
import {api} from '../src/core/api.ts'
import {Events,icsText,fold} from '../src/events/events.ts'
import {PushCenter,pushInput} from '../src/accounts/push.ts'
import {b64u,vapidKeys,type VapidKeys} from '../src/accounts/web-push.ts'

// Acara from a thread (the internal note "events"). Every name and place here is test data.
const did=(c:string)=>'did:plc:'+c.repeat(24)
// Friday 4 December 2026, 10:00 WIT.
const FRI=Date.parse('2026-12-04T01:00:00Z'),HOUR=3600000

function node(){
 const clock={now:FRI}
 const s=new Etnos(':memory:','https://etnos.example',()=>clock.now)
 const ana=s.provision(did('a'),'Ana (data uji)'),budi=s.provision(did('b'),'Budi (data uji)'),cici=s.provision(did('c'),'Cici (data uji)'),dodi=s.provision(did('d'),'Dodi (data uji)'),bot=s.provision(did('e'),'Bot (data uji)')
 const g=new Groups(s,{stewardDid:ana.actor.did})
 const baseG=g.createContext(ana.actor.id,{slug:'fixture-base-g',title:'Base-G',kind:'place',description:'Tempat uji',language:'id',aliases:[]})
 const square=s.createCommunity(ana.actor.id,'Alun-Alun (data uji)','Uji','public')
 s.run("INSERT INTO starter_spaces VALUES('square',?)",square.id)
 const open=s.createCommunity(ana.actor.id,'Kampung (data uji)','Uji','public')
 const secret=s.createCommunity(cici.actor.id,'Rahasia (data uji)','Uji','listed-private')
 for(const p of [budi,dodi,bot,cici])s.join(p.actor.id,open.id)
 const invite=s.inviteMember(cici.actor.id,secret.id,ana.actor.id,FRI+HOUR);s.acceptInvitation(ana.actor.id,invite.token)
 const app=api(s)
 const call=async(who:{token:string}|null,path:string,body?:unknown)=>{
  const r=await app(new Request(s.base+path,{method:body===undefined?'GET':'POST',headers:{...(who?{authorization:'Bearer '+who.token}:{}),...(body!==undefined?{'content-type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body)}))
  const type=r.headers.get('content-type')??''
  return {status:r.status,type,body:type.includes('json')?await r.json() as any:await r.text() as any}
 }
 const post=async(who:{token:string},communityId:string,text:string,parentId?:string,extra:Record<string,unknown>={})=>{
  clock.now+=60000
  const r=await call(who,'/v1/posts',{communityId,text,...(parentId?{parentId}:{}),...extra});assert.equal(r.status,200,JSON.stringify(r.body));return r.body.id as string
 }
 return {s,clock,ana,budi,cici,dodi,bot,g,baseG,square,open,secret,call,post,events:new Events(s,g)}
}

test('drafting: Aksara reads only this thread, each field cites its reply, the thread author edits and publishes, also to Alun-Alun',async()=>{
 const n=node()
 try{
  const root=await n.post(n.ana,n.open.id,'Gimana kalau tong bakar-bakar di Base-G?')
  const r1=await n.post(n.budi,n.open.id,'Besok sore bisa',root)
  // Another thread with other details is never read.
  const other=await n.post(n.dodi,n.open.id,'Rapat lain di Pantai Hamadi lusa jam 9 pagi');await n.post(n.dodi,n.open.id,'jam 10 saja',other)
  await n.post(n.dodi,n.open.id,'jam 4 atau jam 5?',root)
  const r3=await n.post(n.ana,n.open.id,'Jam 5 saja',root)
  const ask=await n.post(n.budi,n.open.id,'[@Aksara](/people/x) tolong bikin acaranya',r3,{requestKey:crypto.randomUUID(),agentMention:{actorId:'x',choiceKey:'0'.repeat(64)}})
  assert.equal(n.s.get<{n:number}>('SELECT count(*) n FROM resident_jobs')!.n,0,'no resident job is queued for an event request')
  const seen=await n.call(n.budi,`/v1/posts/${root}/events`)
  assert.equal(seen.status,200)
  const d=seen.body.draft
  assert.equal(d.title.value,'Bakar-bakar di Base-G');assert.equal(d.title.source.id,root)
  assert.equal(d.date.value,'2026-12-05');assert.equal(d.date.source.id,r1)
  assert.equal(d.start.value,'17:00');assert.equal(d.start.source.id,r3)
  assert.equal(d.end.state,'none')
  assert.equal(d.place.value,'Base-G');assert.equal(d.place.link.slug,'fixture-base-g','an exact place name links to its page')
  assert.equal(d.canEdit,false,'only the thread author edits');assert.equal(d.canShareSquare,true)
  assert.equal(seen.body.answers.length,1);assert.equal(seen.body.answers[0].postId,ask)
  assert.match(seen.body.answers[0].text,/^Sa su siapkan draf acara/)
  const mine=(await n.call(n.ana,`/v1/posts/${root}/events`)).body.draft
  assert.equal(mine.canEdit,true)

  // Nobody else publishes: not a member who asked, not an agent.
  assert.equal((await n.call(n.budi,`/v1/event-drafts/${d.id}/publish`,{revision:d.revision})).status,403)
  assert.equal((await n.call(n.ana,`/v1/event-drafts/${d.id}/publish`,{revision:d.revision+5})).status,409)
  const edited=await n.call(n.ana,`/v1/event-drafts/${d.id}`,{revision:d.revision,end:'21:00',title:'Bakar-bakar (data uji)'})
  assert.equal(edited.status,200);assert.equal(edited.body.end.state,'edited');assert.equal(edited.body.title.value,'Bakar-bakar (data uji)')
  assert.equal((await n.call(n.ana,`/v1/event-drafts/${d.id}`,{revision:edited.body.revision,date:'2026-02-30'})).status,400)
  // Asking again re-reads the thread but keeps what the author edited.
  await n.post(n.dodi,n.open.id,'Sampai jam 22.00 boleh',root)
  await n.post(n.dodi,n.open.id,'@aksara bikin acaranya lagi',root)
  const again=(await n.call(n.ana,`/v1/posts/${root}/events`)).body.draft
  assert.equal(again.end.value,'21:00');assert.equal(again.title.value,'Bakar-bakar (data uji)');assert.equal(again.start.value,'17:00')

  const published=await n.call(n.ana,`/v1/event-drafts/${d.id}/publish`,{revision:again.revision,square:true})
  assert.equal(published.status,200,JSON.stringify(published.body))
  const event=n.s.getPost(n.ana.actor.id,published.body.postId)
  assert.equal(event.author_id,n.ana.actor.id,'published under the author’s own name');assert.equal(event.community_id,n.open.id)
  assert.equal(event.event!.startsAt,Date.parse('2026-12-05T08:00:00Z'),'17.00 WIT');assert.equal(event.event!.endsAt,Date.parse('2026-12-05T12:00:00Z'))
  assert.equal(event.event!.location,'Base-G');assert.equal(event.content.title,'Bakar-bakar (data uji)')
  const copy=n.s.getPost(undefined,published.body.squarePostId)
  assert.equal(copy.community_id,n.square.id);assert.equal(copy.author_id,n.ana.actor.id);assert.equal(copy.event!.startsAt,event.event!.startsAt)
  // A second publish is refused; the draft card now says it is published.
  assert.equal((await n.call(n.ana,`/v1/event-drafts/${d.id}/publish`,{revision:again.revision+1})).status,409)
  assert.equal((await n.call(n.budi,`/v1/posts/${root}/events`)).body.draft.state,'published')
  // Lists: the public original once, the copy only in Alun-Alun; the place page lists it.
  assert.deepEqual((await n.call(null,'/v1/events?public=1')).body.items.map((e:{id:string})=>e.id),[event.id])
  assert.deepEqual((await n.call(null,`/v1/events?community=${n.square.id}`)).body.items.map((e:{id:string})=>e.id),[copy.id])
  const entry=await n.call(null,'/v1/entri/fixture-base-g')
  assert.equal(entry.status,200);assert.deepEqual(entry.body.events.map((e:{id:string})=>e.id),[event.id])
  assert.deepEqual(n.events.list(undefined,{placeId:n.baseG.id}).map(e=>e.id),[event.id])
 }finally{n.s.close()}
})

test('an agent can never publish, ask, or own a draft that it can publish',async()=>{
 const n=node()
 try{
  // The bot writes a thread while it is still a person (test fixture), then becomes an agent.
  const root=await n.post(n.bot,n.open.id,'Latihan suling hari Sabtu di Base-G jam 4 sore')
  n.s.run("UPDATE actors SET kind='agent' WHERE id=?",n.bot.actor.id)
  await n.post(n.ana,n.open.id,'@aksara bikin acaranya',root)
  const d=(await n.call(n.ana,`/v1/posts/${root}/events`)).body.draft
  assert.equal(d.date.value,'2026-12-05');assert.equal(d.start.value,'16:00');assert.equal(d.canEdit,false)
  for(const path of [`/v1/event-drafts/${d.id}/publish`,`/v1/event-drafts/${d.id}`,`/v1/event-drafts/${d.id}/dismiss`])
   assert.equal((await n.call(n.bot,path,{revision:d.revision,square:false})).status,403,path)
  assert.throws(()=>n.events.publish(n.bot.actor.id,d.id,{revision:d.revision}),/dapat menerbitkan/)
  assert.equal(n.s.get<{n:number}>("SELECT count(*) n FROM event_drafts WHERE state='published'")!.n,0)
  // An agent's own "bikin acara" post is never answered.
  const p=n.s.createPost(n.ana.actor.id,n.open.id,'Rencana kumpul');n.s.run("UPDATE posts SET author_id=?,text=? WHERE id=?",n.bot.actor.id,'@aksara bikin acaranya',p.id)
  assert.equal(n.events.respond(n.bot.actor.id,p.id),false)
 }finally{n.s.close()}
})

test('private communities: drafts, lists, Alun-Alun copies, .ics and place pages never reach outsiders',async()=>{
 const n=node()
 try{
  const root=await n.post(n.cici,n.secret.id,'Rapat RAHASIA di Base-G besok jam 7 malam')
  await n.post(n.cici,n.secret.id,'@aksara bikin acara',root)
  // Outsiders and visitors cannot see the thread, its draft or its answers.
  assert.equal((await n.call(n.dodi,`/v1/posts/${root}/events`)).status,404)
  assert.equal((await n.call(null,`/v1/posts/${root}/events`)).status,404)
  const d=(await n.call(n.cici,`/v1/posts/${root}/events`)).body.draft
  assert.equal(d.start.value,'19:00');assert.equal(d.canShareSquare,false)
  // An outsider cannot touch the draft either; it answers like a missing one.
  assert.equal((await n.call(n.dodi,`/v1/event-drafts/${d.id}`,{revision:d.revision,title:'x'})).status,404)
  // The copy to Alun-Alun is refused, and nothing is published by the refused request.
  const refused=await n.call(n.cici,`/v1/event-drafts/${d.id}/publish`,{revision:d.revision,square:true})
  assert.equal(refused.status,403);assert.match(refused.body.error,/komunitas privat/)
  assert.equal(n.s.get<{n:number}>(`SELECT count(*) n FROM posts WHERE json_type(content,'$.event')='object'`)!.n,0)
  const ok=await n.call(n.cici,`/v1/event-drafts/${d.id}/publish`,{revision:d.revision,square:false})
  assert.equal(ok.status,200);assert.equal(ok.body.squarePostId,null)
  const id=ok.body.postId
  assert.equal(n.s.get<{n:number}>("SELECT count(*) n FROM record_contexts WHERE record_id=?",id)!.n,0,'a private event is never linked to a public place page')
  // .ics only for members.
  assert.equal((await n.call(n.dodi,`/v1/posts/${id}/event.ics`)).status,404)
  assert.equal((await n.call(null,`/v1/posts/${id}/event.ics`)).status,404)
  const ics=await n.call(n.ana,`/v1/posts/${id}/event.ics`)
  assert.equal(ics.status,200);assert.match(ics.type,/text\/calendar/);assert.match(ics.body,/DTSTART:20261205T100000Z\r\n/)
  // Lists: outsiders never see it; members see it in their own lists.
  for(const who of [null,n.dodi])assert.doesNotMatch(JSON.stringify((await n.call(who,'/v1/events')).body),/RAHASIA/)
  assert.equal((await n.call(n.dodi,`/v1/events?community=${n.secret.id}`)).status,404)
  assert.match(JSON.stringify((await n.call(n.ana,'/v1/events')).body),/RAHASIA/)
  assert.doesNotMatch(JSON.stringify((await n.call(n.ana,'/v1/events?public=1')).body),/RAHASIA/)
  // A public event, for contrast.
  const pub=await n.post(n.ana,n.open.id,'Ibadah (data uji)',undefined,{content:{title:'Ibadah syukur (data uji)',event:{startsAt:FRI+30*HOUR,location:'Gereja'}}})
  // Asked in a public thread, even by a member of the private community, the answer lists only what every reader of that thread may see.
  const thread=await n.post(n.dodi,n.open.id,'Tong kumpul kapan?')
  await n.post(n.dodi,n.open.id,'@aksara minggu ini ada acara apa?',thread)
  await n.post(n.ana,n.open.id,'@aksara ada acara apa besok?',thread)
  const answers=(await n.call(null,`/v1/posts/${thread}/events`)).body.answers
  assert.equal(answers.length,2)
  for(const a of answers){assert.deepEqual(a.items.map((e:{id:string})=>e.id),[pub]);assert.doesNotMatch(JSON.stringify(a),/RAHASIA/)}
  assert.match(answers[1].text,/besok/)
  // Asked inside the private community, the answer includes its own event, and only members see that answer.
  const inside=await n.post(n.ana,n.secret.id,'@aksara besok ada acara apa?')
  const own=(await n.call(n.cici,`/v1/posts/${inside}/events`)).body.answers[0]
  assert.deepEqual(own.items.map((e:{id:string})=>e.id).sort(),[id,pub].sort())
  assert.equal((await n.call(n.dodi,`/v1/posts/${inside}/events`)).status,404)
  // Even a stored place link on a private event (written by hand here) never shows on the place page.
  n.s.run("INSERT INTO record_contexts VALUES('post',?,?,?,?)",id,n.baseG.id,n.cici.actor.id,FRI)
  assert.deepEqual(n.events.list(undefined,{placeId:n.baseG.id}),[])
  assert.deepEqual(n.events.list(n.ana.actor.id,{placeId:n.baseG.id}),[])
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

test('reminders: one hour before, once, only to people still going who can still see the event',async()=>{
 const n=node(),k=await keys()
 try{
  const sent:string[]=[]
  const push=new PushCenter(n.s,()=>k,(async(url:string)=>{sent.push(url);return new Response(null,{status:201})}) as unknown as typeof fetch)
  for(const [who,name] of [[n.ana,'ana'],[n.cici,'cici'],[n.budi,'budi'],[n.dodi,'dodi']] as const)push.subscribe({actorId:who.actor.id},await subscription('https://fcm.googleapis.com/fcm/send/'+name+'-fixture'))
  const start=FRI+5*HOUR
  const secret=await n.post(n.cici,n.secret.id,'Rapat (data uji)',undefined,{content:{title:'Rapat (data uji)',event:{startsAt:start,location:'Balai'}}})
  const open=await n.post(n.ana,n.open.id,'Latihan (data uji)',undefined,{content:{title:'Latihan (data uji)',event:{startsAt:start,location:'Lapangan'}}})
  for(const who of [n.ana,n.cici])assert.equal((await n.call(who,`/v1/posts/${secret}/rsvp`,{response:'going'})).status,200)
  assert.equal((await n.call(n.budi,`/v1/posts/${open}/rsvp`,{response:'going'})).status,200)
  assert.equal((await n.call(n.dodi,`/v1/posts/${open}/rsvp`,{response:'interested'})).status,200)
  assert.equal((await n.call(n.dodi,`/v1/posts/${secret}/rsvp`,{response:'going'})).status,404,'an outsider cannot answer a private event')
  assert.equal(n.events.nextWake(),start-HOUR)
  // Too early: nothing.
  assert.deepEqual(n.events.tick(),{reminders:0,followups:0})
  // Ana loses access to the private community before the reminder window.
  n.s.setMember(n.cici.actor.id,n.secret.id,n.ana.actor.id,false)
  n.clock.now=start-40*60000
  assert.deepEqual(n.events.tick(),{reminders:2,followups:0},'Cici and Budi; not Ana, who lost access; not Dodi, who is only interested')
  assert.deepEqual(n.events.tick(),{reminders:0,followups:0},'never queued twice')
  assert.equal(n.s.get<{n:number}>("SELECT count(*) n FROM event_reminders")!.n,3,'Ana is marked too, so she is not reminded if she comes back')
  // Budi changes his mind before the queue is sent; Cici is sent hers.
  assert.equal((await n.call(n.budi,`/v1/posts/${open}/rsvp`,{response:null})).status,200)
  const flushed=await push.flush()
  assert.deepEqual(flushed,{sent:1,dropped:1})
  assert.deepEqual(sent,['https://fcm.googleapis.com/fcm/send/cici-fixture'])
  assert.deepEqual(await push.flush(),{sent:0,dropped:0},'nothing is sent twice')
  // Access is checked again when sending: a reminder queued before Cici is removed is dropped.
  const later=await n.post(n.cici,n.secret.id,'Rapat dua (data uji)',undefined,{content:{title:'Rapat dua',event:{startsAt:n.clock.now+50*60000,location:'Balai'}}})
  assert.equal((await n.call(n.cici,`/v1/posts/${later}/rsvp`,{response:'going'})).status,200)
  n.s.run("INSERT INTO memberships VALUES(?,?,'member',1) ON CONFLICT(community_id,actor_id) DO UPDATE SET active=1",n.secret.id,n.budi.actor.id)
  assert.equal((await n.call(n.budi,`/v1/posts/${later}/rsvp`,{response:'going'})).status,200)
  assert.equal(n.events.tick().reminders,2)
  n.s.setMember(n.cici.actor.id,n.secret.id,n.budi.actor.id,false)
  sent.length=0
  assert.deepEqual(await push.flush(),{sent:1,dropped:1});assert.deepEqual(sent,['https://fcm.googleapis.com/fcm/send/cici-fixture'])
  // Once an event has started, no reminder is queued for someone who answers late.
  n.clock.now=start+60000
  assert.equal((await n.call(n.dodi,`/v1/posts/${open}/rsvp`,{response:'going'})).status,200)
  assert.equal(n.events.tick().reminders,0)
 }finally{n.s.close()}
})

test('afterwards: one question to the author after the event, the author’s reply becomes the note, shown on the place page only from a public community',async()=>{
 const n=node()
 try{
  const start=FRI+2*HOUR
  const root=await n.post(n.ana,n.open.id,'Bakar-bakar di Base-G hari ini jam 12 siang')
  await n.post(n.ana,n.open.id,'@aksara bikin acaranya',root)
  const d=(await n.call(n.ana,`/v1/posts/${root}/events`)).body.draft
  assert.equal(d.start.value,'12:00')
  const pub=(await n.call(n.ana,`/v1/event-drafts/${d.id}/publish`,{revision:d.revision})).body.postId
  const secret=await n.post(n.cici,n.secret.id,'Rapat (data uji)',undefined,{content:{title:'Rapat',event:{startsAt:start,endsAt:start+HOUR,location:'Balai'}}})
  // No end time: three hours after the start.
  assert.equal(n.events.nextWake(),start+HOUR)
  n.clock.now=start+HOUR+1000
  assert.deepEqual(n.events.tick(),{reminders:0,followups:1})
  n.clock.now=Date.parse('2026-12-04T03:00:00Z')+3*HOUR+1000
  assert.deepEqual(n.events.tick(),{reminders:0,followups:1})
  assert.deepEqual(n.events.tick(),{reminders:0,followups:0},'once per event')
  const thread=(await n.call(n.ana,`/v1/posts/${pub}/events`)).body
  assert.match(thread.followup.text,/foto atau catatan pendek/);assert.equal(thread.followup.canNote,true)
  assert.equal((await n.call(n.budi,`/v1/posts/${pub}/events`)).body.followup.canNote,false)
  // Someone else's reply is not the note; the author's first direct reply is.
  await n.post(n.budi,n.open.id,'Seru sekali',pub)
  const note=await n.post(n.ana,n.open.id,'Ramai, ikan habis jam 3 (data uji)',pub)
  await n.post(n.ana,n.open.id,'Terima kasih semua',pub)
  const after=(await n.call(null,`/v1/posts/${pub}/events`)).body.followup
  assert.equal(after.note.id,note);assert.equal(after.canNote,false)
  // The note shows on the place page; a private event's note never does.
  const secretNote=await n.post(n.cici,n.secret.id,'Catatan RAHASIA',secret)
  assert.equal(n.s.get<{note_post_id:string}>('SELECT note_post_id FROM event_followups WHERE post_id=?',secret)!.note_post_id,secretNote)
  n.s.run("INSERT INTO record_contexts VALUES('post',?,?,?,?)",secret,n.baseG.id,n.cici.actor.id,FRI)
  assert.deepEqual(n.events.placeNotes(n.baseG.id).map(x=>x.id),[note])
  // Hidden by a steward: gone from the place page.
  n.s.hidePost(n.ana.actor.id,note)
  assert.deepEqual(n.events.placeNotes(n.baseG.id),[])
 }finally{n.s.close()}
})

test('.ics: RFC 5545 text escaping, UTC times, a stable UID and folded lines',async()=>{
 const n=node()
 try{
  const id=await n.post(n.ana,n.open.id,'Bawa piring; gelas, dan\nair',undefined,{content:{title:'Makan bersama, malam; ramai \\ (data uji) dengan judul yang cukup panjang untuk dilipat ke baris berikutnya',event:{startsAt:Date.parse('2026-12-05T08:00:00Z'),endsAt:Date.parse('2026-12-05T12:30:00Z'),location:'Base-G, Waena'}}})
  const a=(await n.call(null,`/v1/posts/${id}/event.ics`)).body as string,b=(await n.call(null,`/v1/posts/${id}/event.ics`)).body as string
  assert.equal(a,b,'the same event gives the same file')
  assert.match(a,/^BEGIN:VCALENDAR\r\nVERSION:2.0\r\n/);assert.match(a,/END:VCALENDAR\r\n$/)
  assert.match(a,new RegExp(`UID:${id}@etnos.example\\r\\n`))
  assert.match(a,/DTSTART:20261205T080000Z\r\nDTEND:20261205T123000Z\r\n/)
  assert.match(a,/LOCATION:Base-G\\, Waena\r\n/)
  assert.match(a,/DESCRIPTION:Bawa piring\\; gelas\\, dan\\nair\r\n/)
  const unfolded=a.replace(/\r\n /g,'')
  assert.match(unfolded,/SUMMARY:Makan bersama\\, malam\\; ramai \\\\ \(data uji\)/)
  for(const line of a.split('\r\n'))assert.ok(new TextEncoder().encode(line).length<=75,line)
  assert.equal(icsText('a,b;c\\d\ne'),'a\\,b\\;c\\\\d\\ne')
  const long='SUMMARY:'+'é'.repeat(60)
  for(const line of fold(long).split('\r\n'))assert.ok(new TextEncoder().encode(line).length<=75)
  assert.equal(fold(long).replace(/\r\n /g,''),long)
  // Not an event: not found.
  const plain=await n.post(n.ana,n.open.id,'Biasa saja')
  assert.equal((await n.call(null,`/v1/posts/${plain}/event.ics`)).status,404)
 }finally{n.s.close()}
})
