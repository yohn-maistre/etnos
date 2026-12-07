import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Etnos} from '../src/core/store.ts'
import {Groups} from '../src/community/groups.ts'
import {registerFor,usesCasualPronouns,playfulMarkers,REGISTER_RULE} from '../src/aksara/aksara-register.ts'
import {gateAksaraPost,voiceFor} from '../src/aksara/aksara-voice.ts'
import {EVENT_LINES} from '../src/events/events.ts'
import {CARD_LINES} from '../src/kamus/kamus-card.ts'
import {residentPromptContext} from '../src/aksara/resident-prompt.ts'

// Aksara's register by context (the internal note "kamus card voice" §2). Every name here is test data.
function node(){
 const s=new Etnos(':memory:','https://etnos.example')
 const a=s.provision('did:web:owner.example','Pemilik (data uji)'),b=s.provision('did:web:b.example','Budi (data uji)')
 const g=new Groups(s,{stewardDid:'did:web:owner.example'})
 const ctx=(slug:string,facet='')=>g.createContext(a.actor.id,{slug,title:slug+' (data uji)',kind:'topic',facet,description:'Uji',language:'id',aliases:[]})
 const room=(title:string,...labels:{id:string}[])=>{const c=s.createCommunity(a.actor.id,title+' (data uji)','Uji','public');s.setMember(a.actor.id,c.id,b.actor.id,true);for(const l of labels)g.labelCommunity(a.actor.id,c.id,l.id);return c.id}
 return {s,g,a:a.actor.id,b:b.actor.id,ctx,room}
}
const reg=(n:ReturnType<typeof node>,communityId:string,postId?:string)=>registerFor(n.s,{communityId,postId})

test('the register is chosen in code for each kind of context',()=>{
 const n=node();try{
  assert.deepEqual(reg(n,n.room('Kampung')),{register:'santai',reason:'bawaan'},'everyday community talk is casual')
  const pemuda=n.ctx('pemuda'),musyawarah=n.ctx('komunitas-musyawarah','community-kind'),kerja=n.ctx('komunitas-kerja','community-kind'),minat=n.ctx('komunitas-minat','community-kind')
  const hak=n.ctx('hak-keadilan'),bencana=n.ctx('iklim-bencana'),pemerintahan=n.ctx('pemerintahan')
  assert.deepEqual(reg(n,n.room('Pemuda',pemuda,minat)),{register:'santai',reason:'pemuda'},'a youth group is casual')
  assert.deepEqual(reg(n,n.room('Forum',musyawarah)),{register:'tenang',reason:'jenis-komunitas'},'a forum for deliberation is calm')
  assert.equal(reg(n,n.room('Pemantau',kerja)).register,'tenang','a working group (monitoring, campaigns) is calm')
  assert.deepEqual(reg(n,n.room('Advokasi',hak)),{register:'tenang',reason:'label-komunitas'},'advocacy is calm')
  assert.equal(reg(n,n.room('Siaga',bencana)).register,'tenang','disaster is calm')
  assert.equal(reg(n,n.room('Dewan',pemerintahan)).register,'tenang','civic life is calm')
  assert.equal(reg(n,n.room('Pemuda advokasi',pemuda,hak)).register,'tenang','when signals disagree the calm register wins')
  // A space of a lembaga: the lembaga's kind decides.
  const pemerintah=n.ctx('pemerintah','institution-kind'),sekolah=n.ctx('sekolah-universitas','institution-kind')
  for(const [jenis,want] of [[pemerintah,'tenang'],[sekolah,'santai']] as const){
   const lembaga=n.g.create(n.a,'Lembaga '+jenis.slug,'Uji','institution','public'),space=n.room('Ruang '+jenis.slug)
   n.g.bind(n.a,lembaga.id,space);n.s.run("INSERT INTO record_contexts VALUES('group',?,?,?,?)",lembaga.id,jenis.id,n.a,n.s.clock())
   assert.equal(reg(n,space).register,want,jenis.slug)
  }
  const notices=n.room('Kabar & Diskusi');n.s.run("INSERT INTO starter_spaces VALUES('notices',?)",notices)
  assert.deepEqual(reg(n,notices),{register:'tenang',reason:'ruang-kabar'},'the news and policy space is calm')
  assert.deepEqual(registerFor(n.s,{communityId:n.room('Kampung 2'),ensiklopedia:true}),{register:'tenang',reason:'ensiklopedia'})
 }finally{n.s.close()}
})

test('the thread’s place can make a casual room calm: disaster, heavy news, labels and the Ensiklopedia',()=>{
 const n=node();try{
  const kampung=n.room('Kampung')
  const casual=n.s.createPost(n.b,kampung,'Sore ini tong main bola di lapangan (data uji).')
  assert.equal(reg(n,kampung,casual.id).register,'santai')
  const flood=n.s.createPost(n.b,kampung,'Banjir besar di kampung bawah (data uji).')
  const reply=n.s.createPost(n.b,kampung,'Sa pu keluarga aman (data uji).',flood.id)
  assert.deepEqual(reg(n,kampung,reply.id),{register:'tenang',reason:'bencana'},'a reply in a flood thread is calm')
  const heavy=n.s.createPost(n.b,kampung,'Dua orang ditangkap tadi malam (data uji).')
  assert.equal(reg(n,kampung,heavy.id).reason,'berita-berat')
  const labelled=n.s.createPost(n.b,kampung,'Soal dana kampung (data uji).')
  n.g.attach(n.b,'post',labelled.id,n.ctx('pemerintahan').id)
  assert.equal(reg(n,kampung,labelled.id).reason,'label-utas')
  const shared=n.s.createPost(n.b,kampung,'Lihat entri ini (data uji).',undefined,undefined,{content:{url:n.s.base+'/wiki/danau-uji'}})
  assert.equal(reg(n,kampung,n.s.createPost(n.b,kampung,'Sa tahu tempat itu (data uji).',shared.id).id).reason,'ensiklopedia','a thread that shares an Ensiklopedia page is calm')
 }finally{n.s.close()}
})

test('civic lines carry no casual pronouns and nothing playful; casual lines keep the texting voice',()=>{
 const calm=[
  EVENT_LINES.tenang.none(' minggu ini'),EVENT_LINES.tenang.some(3,''),EVENT_LINES.tenang.intro('Ana'),EVENT_LINES.tenang.ask('Tanggal','hari apa'),
  EVENT_LINES.tenang.published,EVENT_LINES.tenang.became,EVENT_LINES.tenang.followup('Ana'),EVENT_LINES.tenang.noted('Ana'),
  CARD_LINES.tenang.intro(1),CARD_LINES.tenang.intro(3),CARD_LINES.tenang.yes,CARD_LINES.tenang.sent,CARD_LINES.tenang.skip,
 ]
 for(const line of calm){
  assert.equal(usesCasualPronouns(line),false,line)
  assert.equal(playfulMarkers(line),false,line)
  assert.ok(!/—|–/.test(line),line)
 }
 for(const line of [EVENT_LINES.santai.none(''),CARD_LINES.santai.intro(2),CARD_LINES.santai.sent])assert.ok(usesCasualPronouns(line),line)
 assert.ok(playfulMarkers(EVENT_LINES.santai.none('')),'the casual set has its light tease')
 assert.ok(!/\bpunya\b/.test([CARD_LINES.santai.sent,CARD_LINES.santai.yes].join(' ')),'casual lines write pu, never punya')
 // The model rules: calm forbids the pronouns and jokes; casual allows a tease that never punches down.
 assert.match(REGISTER_RULE.tenang,/Jangan memakai kata ganti santai/)
 assert.match(REGISTER_RULE.santai,/jangan bercanda soal kemampuan berbahasa, suku, agama, duka atau konflik/)
 assert.doesNotMatch(voiceFor('tenang'),/"sa" untuk saya/)
 assert.match(voiceFor('santai'),/"sa" untuk saya/)
})

test('the calm gate refuses casual pronouns and playful marks that the casual gate allows',()=>{
 const text='Air di Danau Sentani naik lagi. Ko su lihat di sana ka?'
 assert.equal(gateAksaraPost(text,'Danau Sentani',[],420,'santai').ok,true)
 const calm=gateAksaraPost(text,'Danau Sentani',[],420,'tenang')
 assert.equal(calm.ok,false);assert.ok(calm.reasons.some(r=>/kata ganti santai/.test(r)))
 assert.ok(gateAksaraPost('Air di Danau Sentani naik lagi hehe, ada yang lihat?','Danau Sentani',[],420,'tenang').reasons.some(r=>/bercanda/.test(r)))
 assert.equal(gateAksaraPost('Air di Danau Sentani naik lagi. Kalau ada yang melihat, silakan tulis di sini.','Danau Sentani',[],420,'tenang').ok,true)
})

test('the resident runtime is handed the register; a knowledge draft is always calm',()=>{
 const base={community:'Kampung (data uji)',language:'id',evidence:[]}
 assert.equal(residentPromptContext({...base,skill:'thread-reply',register:'tenang'}).register,'tenang')
 assert.equal(residentPromptContext({...base,skill:'thread-reply'}).register,'santai')
 assert.equal(residentPromptContext({...base,skill:'knowledge-draft',register:'santai'}).register,'tenang')
})
