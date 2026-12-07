import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Etnos} from '../src/core/store.ts'
import {Groups} from '../src/community/groups.ts'
import {Kamus,type KamusLexicon} from '../src/kamus/kamus.ts'
import {KamusAsk,type ConceptList} from '../src/kamus/kamus-ask.ts'
import {KamusCards,CARD_LINES,unstretched,shownGloss} from '../src/kamus/kamus-card.ts'
import {Periksa} from '../src/knowledge/periksa.ts'
import {Resident} from '../src/aksara/resident.ts'
import {api} from '../src/core/api.ts'

// The Kamus card in a thread (the internal note "kamus card voice" §1). The seed below is written for these
// tests and is not dictionary data; names carry "(data uji)".
const lexicon:KamusLexicon={
 contact:new Set(['sa','pu','deng','ada','di','ini','mama','bapa','bagus','kam','ke','dan','tadi','pergi']),
 seeds:{ekar1243:{language:{name:'Mee',glottocode:'ekar1243'},sources:{uji:{licence:'CC BY-NC 3.0',citation:'Kamus uji 1969'},tng:{licence:'CC BY 4.0'}},entries:[
  {lemma:'noukai',gloss_id:'ibuku (zie/see/',gloss_en:'my mother',source:'uji',page:184},
  {lemma:'wauwa',gloss_id:'bapakku',source:'uji',page:260,variants:[{form:'naitai'}]},
  {lemma:'owaa',gloss_id:'rumah',source:'uji',page:9},
  {lemma:'tugi',gloss_en:'corn',source:'tng'},
  {lemma:'bagus',gloss_id:'nama burung uji',source:'uji'},
 ]}},
}
const concepts:ConceptList={list:'uji',title:'uji',source:'uji',url:'',licence:'CC BY 4.0',concepts:[]}

function fixture(visibility:'public'|'listed-private'='public'){
 let opId=''
 const s=new Etnos(':memory:','https://forum.example'),k=new Kamus(s,lexicon,{operator:id=>id===opId}),ask=new KamusAsk(s,k,lexicon,concepts,[])
 const cards=new KamusCards(s,k,ask,lexicon),p=new Periksa(s)
 const a=s.provision('did:web:owner.example','Pemilik (data uji)');opId=a.actor.id
 const b=s.provision('did:web:b.example','Budi (data uji)'),c=s.provision('did:web:c.example','Citra (data uji)'),o=s.provision('did:web:o.example','Orang luar (data uji)')
 const agent=s.provision('did:web:aksara.example','Aksara (data uji)',a.actor.id)
 const room=s.createCommunity(a.actor.id,'Mee (data uji)','Ruang bahasa',visibility,true)
 for(const m of [b,c,agent])s.setMember(a.actor.id,room.id,m.actor.id,true)
 const plain=s.createCommunity(a.actor.id,'Ruang biasa (data uji)','Tanpa bahasa',visibility,true)
 for(const m of [b,c])s.setMember(a.actor.id,plain.id,m.actor.id,true)
 k.setSettings(a.actor.id,room.id,{language:'ekar1243'})
 return {s,k,ask,cards,p,a:a.actor.id,b:b.actor.id,c:c.actor.id,o:o.actor.id,agent:agent.actor.id,room:room.id,plain:plain.id}
}

test('stretched spellings fold to the word; ordinary double letters stay',()=>{
 assert.deepEqual(unstretched('noukaiii'),['noukai','noukaii'])
 assert.deepEqual(unstretched('owaa'),[],'a double letter is not a stretch')
 assert.deepEqual(unstretched('owaaaa'),['owa','owaa'])
 assert.equal(shownGloss('ibuku (zie/see/'),'ibuku')
 assert.equal(shownGloss('bapakku'),'bapakku')
})

test('no card outside linked communities, for visitors, for non-members or for agents',()=>{
 const f=fixture();try{
  const root=f.s.createPost(f.b,f.room,'Sa pu noukaiii deng wauwa ada di owaa (data uji).')
  assert.equal(f.cards.thread(f.c,root.id).cards.length,1,'a member sees the card')
  assert.equal(f.cards.thread(undefined,root.id).cards.length,0,'a visitor of a public community sees none')
  assert.equal(f.cards.thread(f.o,root.id).cards.length,0,'a signed-in non-member sees none')
  assert.equal(f.cards.thread(f.agent,root.id).cards.length,0,'an agent sees none')
  const other=f.s.createPost(f.b,f.plain,'Sa pu noukaiii deng wauwa ada di owaa (data uji).')
  assert.equal(f.cards.thread(f.c,other.id).cards.length,0,'a community without a language gets no card')
  assert.equal(f.cards.language(f.plain),null)
  const key=f.cards.thread(f.c,root.id).cards[0].words[0].key
  assert.throws(()=>f.cards.answer(f.o,f.room,{key,answer:'yes',postId:root.id}),/member|Not found|403/i,'a non-member cannot answer')
  assert.throws(()=>f.cards.answer(f.c,f.plain,{key,answer:'yes'}),/no Kamus card/,'nor answer in a community without one')
 }finally{f.s.close()}
})

test('a lembaga with a language label links its spaces; one without does not',()=>{
 const f=fixture();try{
  const g=new Groups(f.s,{stewardDid:'did:web:owner.example'})
  const ekari=g.createContext(f.a,{slug:'bahasa-ekari-uji',title:'Ekari (data uji)',kind:'language',description:'Bahasa uji',language:'id',aliases:['glottocode:ekar1243']})
  const lembaga=g.create(f.a,'Ikatan pelajar (data uji)','Lembaga uji','institution','public')
  g.bind(f.a,lembaga.id,f.plain)
  const post=f.s.createPost(f.b,f.plain,'Noukaiii kam (data uji).')
  assert.equal(f.cards.thread(f.c,post.id).cards.length,0,'the lembaga carries no language yet')
  g.attach(f.a,'group',lembaga.id,ekari.id)
  const lang=f.cards.language(f.plain)
  assert.equal(lang?.code,'ekar1243');assert.equal(lang?.via,'lembaga');assert.equal(lang?.lembaga?.id,lembaga.id)
  const seen=f.cards.thread(f.c,post.id)
  assert.equal(seen.cards.length,1);assert.equal(seen.cards[0].words[0].lemma,'noukai')
 }finally{f.s.close()}
})

test('one card for several words in a post, stretched spellings included, each word once per thread',()=>{
 const f=fixture();try{
  const root=f.s.createPost(f.b,f.room,'Sa pu noukaiii deng naitai ada di owaa. Tugi bagus (data uji).')
  const reply=f.s.createPost(f.c,f.room,'Noukai tadi pergi ke owaa (data uji).',root.id)
  const quiet=f.s.createPost(f.c,f.room,'Bagus sekali (data uji).',root.id)
  const seen=f.cards.thread(f.c,reply.id)
  assert.equal(seen.rootId,root.id)
  assert.equal(seen.cards.length,1,'one card in the thread, not one per word or per reply')
  const card=seen.cards[0]
  assert.equal(card.postId,root.id)
  assert.deepEqual(card.words.map(w=>[w.form,w.lemma,w.gloss]),[['noukaiii','noukai','ibuku'],['naitai','wauwa','bapakku'],['owaa','owaa','rumah']],'a written spelling, a stretched one and another spelling; an English-only meaning and an Indonesian word are left out')
  assert.equal(card.words[0].citation,'uji');assert.equal(card.words[0].page,184);assert.equal(card.words[0].nonCommercial,true)
  assert.match(card.text,/3 kata/)
  assert.ok(!seen.cards.some(c=>c.postId===quiet.id))
  // Answering a word takes it off this member's card; another member still sees it.
  f.cards.answer(f.c,f.room,{key:card.words[0].key,answer:'yes',postId:root.id})
  assert.deepEqual(f.cards.thread(f.c,root.id).cards[0].words.map(w=>w.lemma),['wauwa','owaa'])
  assert.equal(f.cards.thread(f.b,root.id).cards[0].words.length,3)
  f.cards.answer(f.c,f.room,{key:card.words[1].key,answer:'skip',postId:root.id})
  f.cards.answer(f.c,f.room,{key:card.words[2].key,answer:'skip',postId:root.id})
  assert.equal(f.cards.thread(f.c,root.id).cards.length,0,'a card with nothing left to ask is not shown')
 }finally{f.s.close()}
})

test('Bukan puts today’s meaning into Periksa beside the citation; the source meaning is unchanged',()=>{
 const f=fixture();try{
  const root=f.s.createPost(f.b,f.room,'Wauwaaa su pulang (data uji).')
  const word=f.cards.thread(f.c,root.id).cards[0].words[0]
  assert.equal(word.lemma,'wauwa')
  assert.throws(()=>f.cards.answer(f.c,f.room,{key:'seed:uji:wauwa:zzz',answer:'no',text:'x'}),/Not found/,'a key must name a real source meaning')
  const r=f.cards.answer(f.c,f.room,{key:word.key,answer:'no',text:'teman dekat (data uji)',postId:root.id})
  assert.ok(r.claimId&&r.meaningClaimId)
  const source=f.s.get<{lemma:string;gloss:string;source:string;licence:string;page:number;claim_id:string}>("SELECT lemma,gloss,source,licence,page,claim_id FROM kamus_entries WHERE community_id=? AND norm='wauwa' AND source='seed:uji'",f.room)!
  assert.deepEqual([source.gloss,source.licence,source.page],['bapakku','CC BY-NC 3.0',260],'the source entry keeps its meaning, licence and page')
  assert.equal(source.claim_id,r.claimId)
  const claims=f.p.list(f.b,f.room,'open'),old=claims.find(c=>c.id===r.claimId)!,today=claims.find(c=>c.id===r.meaningClaimId)!
  assert.equal(old.statement,'"wauwa" artinya "bapakku".');assert.equal(old.origin,'source');assert.equal(old.no,1)
  assert.match(old.evidence[0].text,/uji, hlm\. 260/)
  assert.equal(today.parentId,r.claimId,'today’s meaning sits beside the old one')
  assert.equal(today.statement,'"wauwa" sekarang dipakai dengan arti "teman dekat (data uji)".')
  assert.match(today.evidence[0].text,/^Arti dalam uji, hlm\. 260: "wauwa" artinya "bapakku"\./,'the citation travels with the new meaning')
  assert.match(today.evidence[0].source??'',/CC BY-NC 3\.0/)
  assert.equal(today.evidence[1].postId,root.id)
  assert.ok(f.p.queue(f.b,f.room).claims.some(c=>c.id===r.meaningClaimId),'other members find it in their Periksa queue')
  // The same meaning sent again by another member counts as agreeing.
  const again=f.cards.answer(f.b,f.room,{key:word.key,answer:'no',text:'teman dekat (data uji)',postId:root.id})
  assert.equal(again.meaningClaimId,r.meaningClaimId)
  assert.equal(f.s.get<{n:number}>("SELECT count(*) n FROM kamus_entries WHERE community_id=? AND norm='wauwa' AND source='seed:uji'",f.room)!.n,1,'answering never duplicates the source entry')
 }finally{f.s.close()}
})

test('agents cannot vote in Periksa or answer a card',()=>{
 const f=fixture();try{
  const root=f.s.createPost(f.b,f.room,'Noukai (data uji).')
  const word=f.cards.thread(f.c,root.id).cards[0].words[0]
  assert.throws(()=>f.cards.answer(f.agent,f.room,{key:word.key,answer:'yes',postId:root.id}),/Human participant required/)
  const r=f.cards.answer(f.c,f.room,{key:word.key,answer:'yes',postId:root.id})
  assert.throws(()=>f.p.answer(f.agent,r.claimId!,{answer:'yes'}),/Human participant required/)
  assert.equal(f.s.get<{n:number}>('SELECT count(*) n FROM claim_answers WHERE actor_id=?',f.agent)!.n,0)
 }finally{f.s.close()}
})

test('the card’s lines follow the thread’s register; a private community works with no model at all',async()=>{
 const s=new Etnos(':memory:','https://forum.example')
 try{
  let calls=0
  const handler=api(s,{stewardDid:'did:web:owner.example',models:async()=>({chat:async()=>{calls++;return {text:'',model:'m',route:'keyless',inputTokens:0,outputTokens:0}}})})
  const a=s.provision('did:web:owner.example','Pemilik (data uji)'),b=s.provision('did:web:b.example','Budi (data uji)')
  const call=async(token:string,path:string,body?:unknown)=>{const r=await handler(new Request(s.base+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+token,...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}));return {status:r.status,body:await r.json() as any}}
  const room=s.createCommunity(a.actor.id,'Mee tertutup (data uji)','Ruang bahasa','listed-private',true)
  s.setMember(a.actor.id,room.id,b.actor.id,true)
  assert.equal((await call(a.token,`/v1/communities/${room.id}/kamus/settings`,{language:'ekar1243'})).status,200)
  // Real seed words from the shipped Ekari source; the sentence is test data.
  const root=s.createPost(b.actor.id,room.id,'Noukaiii deng wauwa su datang (data uji).')
  const seen=await call(a.token,`/v1/posts/${root.id}/kamus-cards`)
  assert.equal(seen.status,200)
  assert.equal(seen.body.cards.length,1)
  assert.deepEqual(seen.body.cards[0].words.map((w:any)=>w.lemma),['noukai','wauwa'])
  assert.equal(seen.body.cards[0].words[1].citation,'Steltenpool 1969')
  assert.equal(seen.body.register,'santai');assert.equal(seen.body.cards[0].text,CARD_LINES.santai.intro(2))
  const sent=await call(a.token,`/v1/communities/${room.id}/kamus/card`,{key:seen.body.cards[0].words[1].key,answer:'no',text:'teman (data uji)',postId:root.id})
  assert.equal(sent.status,200,JSON.stringify(sent.body))
  assert.equal(calls,0,'the card and its answers never call a model')
  assert.throws(()=>new Resident(s).createMentionPost(b.actor.id,{communityId:room.id,text:'@aksara arti noukai?',agentMention:{actorId:'x',choiceKey:'x'}}),/Not found/,'a private community never reaches the hosted resident')
  // A disaster thread is calm and gets no vocabulary question at all, even with a dictionary word in it.
  const calm=s.createPost(b.actor.id,room.id,'Banjir di kampung, noukai su mengungsi (data uji).')
  const quiet=await call(a.token,`/v1/posts/${calm.id}/kamus-cards`)
  assert.equal(quiet.status,200)
  assert.equal(quiet.body.register,'tenang')
  assert.equal(quiet.body.cards.length,0)
 }finally{s.close()}
})
