import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Etnos} from '../src/core/store.ts'
import {Forum} from '../src/community/forum.ts'
import {api} from '../src/core/api.ts'
import {parseTranslation,TRANSLATE_INSTRUCTION,TRANSLATION_LIMITS} from '../src/posts/post-translation.ts'
import {guessLanguage,translationTarget} from '../apps/web/src/shared/post-language.ts'
import type {ChatRequest} from '../src/aksara/models.ts'

// Translating a public post (the internal note "english interface", part 2). People and posts carry "(data uji)".

test('the word guess knows Indonesian, Papuan Malay and English, and stays quiet on anything else',()=>{
 const id=[
  'Selamat pagi semua, hari ini kita kerja bakti di kampung (data uji).',
  'Pembangunan jalan ruas Wamena–Habema dilanjutkan tahun depan menurut dinas pekerjaan umum.',
 ]
 const papua=[
  'Tadi pagi sa pi pasar di Wamena, harga ubi su naik lagi. Tong harus bilang ke mama-mama dorang.',
  'Ko su makan ka? Sa tunggu ko di depan gereja e.',
  'Kam dong pu rumah di mana? Tong mo datang besok sore.',
 ]
 const en=[
  'The road to Habema reopened this week after the landslide was cleared.',
  'Does anyone know when the next boat leaves for Biak? I need to send a package to my family.',
 ]
 for(const t of [...id,...papua])assert.equal(guessLanguage(t),'id',t)
 for(const t of en)assert.equal(guessLanguage(t),'en',t)
 // Mixed, too short, or mostly words from a language of the land: no guess, so no button.
 assert.equal(guessLanguage('Tadi sa pergi ke market and bought some sagu for the family'),null)
 assert.equal(guessLanguage('Terima kasih!'),null)
 assert.equal(guessLanguage('https://etnos.space @aksara #papua 2026'),null)
 assert.equal(guessLanguage('Noukai deng wauwa ewaa piyawe tugi'),null)
 // Mee from the shipped Ekari seed (seed/kamus/ekari.json): windows of ten headwords, almost none guessed.
 const lemmas=(JSON.parse(readFileSync(new URL('../seed/kamus/ekari.json',import.meta.url),'utf8')).entries as {lemma:string}[]).map(e=>e.lemma).filter(w=>/^\p{L}+$/u.test(w))
 let guessed=0,windows=0
 for(let i=0;i+10<=lemmas.length;i+=5){windows++;if(guessLanguage(lemmas.slice(i,i+10).join(' ')))guessed++}
 assert.ok(windows>400&&guessed/windows<0.01,`${guessed} of ${windows} Mee windows were guessed`)
 assert.equal(guessLanguage(lemmas.slice(0,12).join(' ')),null)
})

test('the button shows only when the post is in the other interface language',()=>{
 const idPost='Selamat pagi semua, hari ini kita kerja bakti di kampung.',enPost='The road to Habema reopened this week after the landslide.'
 assert.equal(translationTarget(idPost,'en'),'en')
 assert.equal(translationTarget(idPost,'id'),null)
 assert.equal(translationTarget(enPost,'id'),'id')
 assert.equal(translationTarget(enPost,'en'),null)
 assert.equal(translationTarget('Noukai deng wauwa ewaa piyawe tugi','en'),null)
 assert.equal(translationTarget(idPost,'fr'),null)
})

test('the model reply is read back into title and text, and the instruction keeps what must stay',()=>{
 assert.deepEqual(parseTranslation('<title>Market day</title>\n<text>The price went up.</text>',true),{title:'Market day',text:'The price went up.'})
 assert.deepEqual(parseTranslation('The price went up.',false),{title:null,text:'The price went up.'})
 assert.equal(parseTranslation('<text> </text>',false),null)
 for(const need of ['faithfully','names','indigenous','@mentions','Add nothing'])assert.ok(TRANSLATE_INSTRUCTION.includes(need),need)
})

function fixture(withModel=true){
 const s=new Etnos(':memory:','https://forum.example')
 const requests:ChatRequest[]=[]
 const handler=api(s,{stewardDid:'did:web:owner.example',models:withModel?async()=>({chat:async(r:ChatRequest)=>{requests.push(r);return {text:'<text>Good morning everyone, today we work together in the village (test data).</text>',model:'uji',route:'keyless' as const,inputTokens:180,outputTokens:24}}}):undefined})
 const a=s.provision('did:web:owner.example','Pemilik (data uji)'),b=s.provision('did:web:b.example','Budi (data uji)')
 const pub=s.createCommunity(a.actor.id,'Ruang umum (data uji)','Uji','public',true)
 const priv=s.createCommunity(a.actor.id,'Ruang tertutup (data uji)','Uji','listed-private',true)
 for(const c of [pub,priv])s.setMember(a.actor.id,c.id,b.actor.id,true)
 const call=async(token:string|null,path:string,body?:unknown)=>{
  const r=await handler(new Request(s.base+path,{method:body===undefined?'GET':'POST',headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}))
  return {status:r.status,body:await r.json() as any}
 }
 const text='Selamat pagi semua, hari ini kita kerja bakti di kampung (data uji).'
 return {s,requests,call,a,b,pub:pub.id,priv:priv.id,text}
}

test('a private post is refused before the cache and the model, also after its community turns private',async()=>{
 const f=fixture();try{
  const secret=f.s.createPost(f.b.actor.id,f.priv,f.text)
  for(const [token,body] of [[f.b.token,{to:'en'}],[f.a.token,{to:'en'}]] as const){
   assert.equal((await f.call(token,`/v1/posts/${secret.id}/translation`,body)).status,404)
  }
  assert.equal((await f.call(f.b.token,`/v1/posts/${secret.id}/translation?to=en`)).status,404)
  assert.equal(f.requests.length,0,'a private post never reaches a model')
  // A public post is translated once, then its community turns private: the kept translation is no longer shown.
  const open=f.s.createPost(f.b.actor.id,f.pub,f.text)
  const made=await f.call(f.b.token,`/v1/posts/${open.id}/translation`,{to:'en'})
  assert.equal(made.status,200,JSON.stringify(made.body))
  assert.equal(f.requests.length,1)
  assert.ok(String(f.requests[0].messages[1].content).includes('(data uji)'))
  f.s.run("UPDATE communities SET visibility='listed-private' WHERE id=?",f.pub)
  assert.equal((await f.call(null,`/v1/posts/${open.id}/translation?to=en`)).status,404)
  assert.equal((await f.call(f.b.token,`/v1/posts/${open.id}/translation?to=en`)).status,404)
  assert.equal((await f.call(f.a.token,`/v1/posts/${open.id}/translation`,{to:'en'})).status,404)
  assert.equal(f.requests.length,1,'no model call after the community turned private')
  // Hidden and deleted posts are refused the same way.
  f.s.run("UPDATE communities SET visibility='public' WHERE id=?",f.pub)
  const hidden=f.s.createPost(f.b.actor.id,f.pub,f.text);f.s.hidePost(f.a.actor.id,hidden.id)
  assert.equal((await f.call(f.b.token,`/v1/posts/${hidden.id}/translation`,{to:'en'})).status,404)
  assert.equal(f.requests.length,1)
 }finally{f.s.close()}
})

test('one translation is kept and shared; visitors may read it but not make one',async()=>{
 const f=fixture();try{
  const post=f.s.createPost(f.b.actor.id,f.pub,f.text)
  assert.deepEqual((await f.call(null,`/v1/posts/${post.id}/translation?to=en`)).body,{translation:null})
  assert.equal((await f.call(null,`/v1/posts/${post.id}/translation`,{to:'en'})).status,401)
  const first=await f.call(f.b.token,`/v1/posts/${post.id}/translation`,{to:'en'})
  assert.equal(first.body.fresh,true)
  assert.equal(first.body.translation.source,'id')
  assert.match(first.body.translation.text,/Good morning/)
  const again=await f.call(f.a.token,`/v1/posts/${post.id}/translation`,{to:'en'})
  assert.equal(again.body.fresh,false)
  assert.equal(f.requests.length,1,'the second person reuses the kept translation')
  const visitor=await f.call(null,`/v1/posts/${post.id}/translation?to=en`)
  assert.equal(visitor.body.translation.text,first.body.translation.text)
  // The post's own language and an unknown target are refused without a model call.
  assert.equal((await f.call(f.b.token,`/v1/posts/${post.id}/translation`,{to:'id'})).status,409)
  assert.equal((await f.call(f.b.token,`/v1/posts/${post.id}/translation`,{to:'fr'})).status,400)
  const mee=f.s.createPost(f.b.actor.id,f.pub,'Noukai deng wauwa ewaa piyawe tugi')
  assert.equal((await f.call(f.b.token,`/v1/posts/${mee.id}/translation`,{to:'en'})).status,409)
  assert.equal(f.requests.length,1)
 }finally{f.s.close()}
})

test('an edit drops the kept translation and deleting the post removes it',async()=>{
 const f=fixture();try{
  const post=f.s.createPost(f.b.actor.id,f.pub,f.text),forum=new Forum(f.s)
  await f.call(f.b.token,`/v1/posts/${post.id}/translation`,{to:'en'})
  forum.edit(f.b.actor.id,post.id,{text:'Selamat sore semua, besok kita kerja bakti lagi di kampung (data uji).',revision:1})
  assert.equal(f.s.get<{n:number}>('SELECT count(*) n FROM post_translations WHERE post_id=?',post.id)!.n,0)
  assert.deepEqual((await f.call(null,`/v1/posts/${post.id}/translation?to=en`)).body,{translation:null})
  assert.equal((await f.call(f.a.token,`/v1/posts/${post.id}/translation`,{to:'en'})).body.fresh,true)
  assert.equal(f.requests.length,2)
  assert.ok(String(f.requests[1].messages[1].content).includes('Selamat sore'))
  // A row kept from older text (for example written before an edit by another path) is not served.
  f.s.run("UPDATE post_translations SET text_hash='old' WHERE post_id=?",post.id)
  assert.deepEqual((await f.call(null,`/v1/posts/${post.id}/translation?to=en`)).body,{translation:null})
  await f.call(f.a.token,`/v1/posts/${post.id}/translation`,{to:'en'})
  forum.delete(f.b.actor.id,post.id,2)
  assert.equal(f.s.get<{n:number}>('SELECT count(*) n FROM post_translations WHERE post_id=?',post.id)!.n,0)
  assert.equal((await f.call(null,`/v1/posts/${post.id}/translation?to=en`)).status,404)
 }finally{f.s.close()}
})

test('each person and the node have a daily limit; no model means no button',async()=>{
 const f=fixture();try{
  const post=f.s.createPost(f.b.actor.id,f.pub,f.text),day=new Date().toISOString().slice(0,10)
  assert.deepEqual((await f.call(f.b.token,'/v1/translate')).body,{available:true,left:TRANSLATION_LIMITS.perPerson})
  for(let i=0;i<TRANSLATION_LIMITS.perPerson;i++)f.s.run("INSERT INTO post_translation_log(actor_id,post_id,target,day,created) VALUES(?,?,'en',?,0)",f.b.actor.id,'x'+i,day)
  assert.equal((await f.call(f.b.token,'/v1/translate')).body.left,0)
  assert.equal((await f.call(f.b.token,`/v1/posts/${post.id}/translation`,{to:'en'})).status,429)
  assert.equal(f.requests.length,0)
  // Someone else still may, until the node's own cap for the day.
  for(let i=TRANSLATION_LIMITS.perPerson;i<TRANSLATION_LIMITS.perNode;i++)f.s.run("INSERT INTO post_translation_log(actor_id,post_id,target,day,created) VALUES(?,?,'en',?,0)",f.b.actor.id,'x'+i,day)
  assert.equal((await f.call(f.a.token,`/v1/posts/${post.id}/translation`,{to:'en'})).status,429)
  assert.equal(f.requests.length,0)
  f.s.run('DELETE FROM post_translation_log')
  const made=await f.call(f.a.token,`/v1/posts/${post.id}/translation`,{to:'en'})
  assert.equal(made.status,200)
  assert.deepEqual({...f.s.get<object>('SELECT input_tokens,output_tokens FROM post_translation_log WHERE actor_id=?',f.a.actor.id)},{input_tokens:180,output_tokens:24})
 }finally{f.s.close()}
 const none=fixture(false);try{
  const post=none.s.createPost(none.b.actor.id,none.pub,none.text)
  assert.equal((await none.call(null,'/v1/translate')).body.available,false)
  assert.equal((await none.call(none.b.token,`/v1/posts/${post.id}/translation`,{to:'en'})).status,503)
 }finally{none.s.close()}
})

test('Aksara’s posts may be translated too; its card block and source list are not sent',async()=>{
 const f=fixture();try{
  const agent=f.s.provision('did:web:aksara.example','Aksara (data uji)',f.a.actor.id)
  f.s.setMember(f.a.actor.id,f.pub,agent.actor.id,true)
  const text='Hari ini ada kerja bakti di kampung, mama-mama dorang siapkan makan siang untuk semua (data uji).\n\n```openui\nroot = Card([])\n```\n\nSumber:\n- https://example.org/kabar'
  // Written as a person, then given to the agent: the mandate path is tested elsewhere.
  const post=f.s.createPost(f.b.actor.id,f.pub,text);f.s.run('UPDATE posts SET author_id=? WHERE id=?',agent.actor.id,post.id)
  const made=await f.call(f.b.token,`/v1/posts/${post.id}/translation`,{to:'en'})
  assert.equal(made.status,200,JSON.stringify(made.body))
  const sent=String(f.requests[0].messages[1].content)
  assert.ok(sent.includes('kerja bakti'))
  assert.ok(!sent.includes('openui')&&!sent.includes('example.org'),sent)
  // An agent itself does not ask for translations.
  assert.equal((await f.call(agent.token,`/v1/posts/${post.id}/translation`,{to:'en'})).status,403)
 }finally{f.s.close()}
})
