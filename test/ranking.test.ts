import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Etnos} from '../src/core/store.ts'
import {Ranking,discussionRank,type RankCandidate} from '../src/posts/ranking.ts'
import {AgentAccess} from '../src/agents/agent-access.ts'
import {api} from '../src/core/api.ts'
const hour=3600000
const candidate=(patch:Partial<RankCandidate>={}):RankCandidate=>({id:'a',author_id:'a',community_id:'c',created:0,score:0,humanReplies:0,latestReply:0,activeAuthors:1,...patch})
test('transparent ranking favors freshness, caps votes/replies, and bounds activity resurrection',()=>{
 const now=100*hour
 assert.ok(discussionRank(candidate({created:99*hour}),'balanced',now)>discussionRank(candidate({created:0,score:50}),'balanced',now))
 assert.equal(discussionRank(candidate({score:50,humanReplies:8}),'active',now),discussionRank(candidate({score:10000,humanReplies:10000}),'active',now))
 assert.equal(discussionRank(candidate({latestReply:now}),'active',now),discussionRank(candidate({latestReply:48*hour}),'active',now))
 assert.ok(discussionRank(candidate({activeAuthors:1}),'balanced',now)>discussionRank(candidate({activeAuthors:100}),'balanced',now))
})
test('public discovery excludes hidden/private/deleted/warned roots, preserves newest order and softly diversifies',async()=>{
 let now=Date.now();const s=new Etnos(':memory:','https://rank.example.org',()=>now),a=s.provision('did:web:rank-owner.example','One'),b=s.provision('did:web:rank-other.example','Two'),c=s.createCommunity(a.actor.id,'Public','Public','public'),d=s.createCommunity(b.actor.id,'Other public','Public','public'),hidden=s.createCommunity(a.actor.id,'Hidden','Secret','hidden-private'),rank=new Ranking(s)
 try{
  const other=s.createPost(b.actor.id,d.id,'A different neighbor');now+=hour
  for(let i=0;i<5;i++){s.createPost(a.actor.id,c.id,'Public post '+i);now++}
  s.createPost(a.actor.id,c.id,'Warning body',undefined,undefined,{content:{format:'plain',warning:'Sensitive fixture'}})
  const secret=s.createPost(a.actor.id,hidden.id,'Protected language source title'),moderated=s.createPost(a.actor.id,c.id,'Hidden moderation wording'),deleted=s.createPost(a.actor.id,c.id,'Deleted wording')
  s.run('UPDATE posts SET hidden=1 WHERE id=?',moderated.id);s.run('UPDATE posts SET deleted=1 WHERE id=?',deleted.id)
  const balanced=rank.explore({limit:4});assert.equal(balanced.items.length,4);assert.ok(balanced.items.some(p=>p.id===other.id));assert.equal(balanced.personalized,false)
  const json=JSON.stringify(balanced);for(const value of [secret.id,'Protected language','Hidden moderation wording','Deleted wording'])assert.equal(json.includes(value),false)
  const newest=rank.explore({sort:'new',limit:5});assert.ok(newest.items.every((p,i)=>!i||p.created<=newest.items[i-1].created))
  assert.throws(()=>rank.explore({communityId:hidden.id}));assert.throws(()=>rank.explore({sort:'rage'}));assert.throws(()=>rank.explore({limit:25}))
  const res=await api(s)(new Request(s.base+'/v1/discovery/posts?sort=active&limit=4'));assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store')
  s.run("UPDATE communities SET visibility='hidden-private' WHERE id=?",c.id);assert.ok(rank.explore().items.every(p=>p.community_id!==c.id))
 }finally{s.close()}
})
test('reply features count distinct non-author humans and never agent chatter or hidden replies',()=>{
 const s=new Etnos(':memory:'),a=s.provision('did:web:rank-root.example','Author'),b=s.provision('did:web:rank-replier.example','Reply'),c=s.createCommunity(a.actor.id,'Public','Public','public',true,'open')
 try{
  s.join(b.actor.id,c.id);const root=s.createPost(a.actor.id,c.id,'Root')
  for(let i=0;i<5;i++)s.createPost(b.actor.id,c.id,'One human repeated '+i,root.id)
  s.createPost(a.actor.id,c.id,'Self reply',root.id)
  const access=new AgentAccess(s),agent=access.enroll(a.actor.id,{communityId:c.id,name:'Synthetic agent',family:'aksara',role:'worker'});access.admit(a.actor.id,agent.agent_id);const mandate=s.mandate(a.actor.id,agent.agent_id,c.id,'Synthetic replies',s.clock()+hour);s.createPost(agent.agent_id,c.id,'Agent chatter',root.id,mandate)
  const result=new Ranking(s).explore({sort:'active'});assert.equal(result.items.length,1);assert.equal(result.items[0].discovery.reason,'Percakapan aktif')
  s.run('UPDATE posts SET hidden=1 WHERE parent_id IS NOT NULL AND author_id!=?',agent.agent_id);assert.equal(new Ranking(s).explore({sort:'active'}).items[0].discovery.reason,'Baru dibagikan')
 }finally{s.close()}
})

test('balanced feed ranking: 5 fresh Aksara + 5 human posts -> human leads, never 2 Aksara adjacent, Aksara in top 4',()=>{
 let now=Date.parse('2026-12-10T06:00:00Z')
 const s=new Etnos(':memory:','https://rank-mix.example.org',()=>now)
 const owner=s.provision('did:web:mix-owner.example','Pemilik (data uji)')
 const h1=s.provision('did:web:mix-h1.example','Warga Satu (data uji)')
 const h2=s.provision('did:web:mix-h2.example','Anggota Dua (data uji)')
 const pub=s.createCommunity(owner.actor.id,'Ruang publik (data uji)','Uji','public',true,'open')
 const hidden=s.createCommunity(owner.actor.id,'Ruang tertutup (data uji)','Rahasia','hidden-private',true,'invite')
 s.join(h1.actor.id,pub.id);s.join(h2.actor.id,pub.id)
 const access=new AgentAccess(s)
 const aksara=access.enroll(owner.actor.id,{communityId:pub.id,name:'Aksara (data uji)',family:'aksara',role:'steward'})
 access.admit(owner.actor.id,aksara.agent_id)
 const grant=s.mandate(owner.actor.id,aksara.agent_id,pub.id,'Uji campuran',now+86400000,20)
 try{
  // Five human posts first (older by 2 hours), plus one private post that must never leak.
  for(let i=0;i<5;i++){
   now+=1000
   s.createPost(i%2===0?h1.actor.id:h2.actor.id,pub.id,`Cerita manusia ${i} tentang kampung, jalan raya, dan pasar pagi di wilayah kami (data uji).`)
  }
  const secret=s.createPost(owner.actor.id,hidden.id,'Catatan rahasia komunitas tertutup yang tidak boleh muncul (data uji).')
  // Two hours later, five fresh Aksara posts arrive in a row.
  now+=2*hour
  for(let i=0;i<5;i++){
   now+=1000
   s.createPost(aksara.agent_id,pub.id,`Ringkasan kabar ${i} dari sumber terbuka mengenai kegiatan daerah (data uji).`,undefined,grant)
  }
  const page=s.feedPage(undefined,{rootsOnly:true,limit:10})
  assert.equal(page.items.length,10)
  assert.equal(page.items.some(p=>p.id===secret.id),false,'private post must never enter public feed')
  assert.equal(page.items[0].actorKind,'human','human must lead slot 0')
  const kinds=page.items.map(p=>p.actorKind==='agent'?'A':'H').join('')
  assert.equal(/AA/.test(kinds),false,'never two Aksara posts back-to-back: '+kinds)
  assert.ok(kinds.slice(0,4).includes('A'),'Aksara must still appear in top 4 (not buried): '+kinds)
 }finally{s.close()}
})

test('balanced feed ranking boosts place affinity and rewards rich 12h human threads over empty 5m posts',()=>{
 let now=Date.parse('2026-12-10T12:00:00Z')
 const s=new Etnos(':memory:','https://rank-place.example.org',()=>now)
 const a=s.provision('did:web:place-a.example','Ana (data uji)')
 const b=s.provision('did:web:place-b.example','Budi (data uji)')
 const c=s.provision('did:web:place-c.example','Citra (data uji)')
 const d=s.provision('did:web:place-d.example','Dina (data uji)')
 const pub1=s.createCommunity(a.actor.id,'Komunitas Satu (data uji)','Uji','public',true,'open')
 const pub2=s.createCommunity(b.actor.id,'Komunitas Dua (data uji)','Uji','public',true,'open')
 s.join(b.actor.id,pub1.id);s.join(c.actor.id,pub1.id);s.join(d.actor.id,pub1.id)
 s.join(c.actor.id,pub2.id)
 try{
  const placeCtx=s.get<{id:string}>("SELECT id FROM contexts WHERE kind='place' AND active=1 LIMIT 1")
  // Rich human post created 12 hours ago with 3 distinct human repliers across communities.
  const rich=s.createPost(a.actor.id,pub1.id,'Laporan lengkap kondisi dermaga dan jadwal kapal rakyat minggu ini untuk warga pesisir (data uji).',undefined,undefined,{content:{format:'plain',poll:{options:['Pagi','Sore'],closesAt:now+48*hour}}})
  s.createPost(b.actor.id,pub1.id,'Setuju, jadwal pagi paling membantu penjual ikan (data uji).',rich.id)
  s.createPost(c.actor.id,pub1.id,'Di dermaga sebelah barat air surut jam 10 (data uji).',rich.id)
  s.createPost(d.actor.id,pub1.id,'Terima kasih catatannya sangat jelas (data uji).',rich.id)
  // 12 hours later, a tiny 5-minute empty post arrives.
  now+=12*hour
  const empty=s.createPost(d.actor.id,pub1.id,'tes')
  now+=5*60*1000
  const ranked=s.feedPage(undefined,{rootsOnly:true,limit:10})
  assert.equal(ranked.items[0].id,rich.id,'rich 12h human post with replies and poll should outrank empty 5m post')
  assert.ok(ranked.items.some(p=>p.id===empty.id))

  // Place affinity boost lifts matching place-tagged post above an otherwise identical un-tagged post.
  if(placeCtx){
   now+=hour
   const plain=s.createPost(b.actor.id,pub2.id,'Catatan lapangan singkat dari perjalanan hari ini di kampung sebelah (data uji).')
   const tagged=s.createPost(c.actor.id,pub2.id,'Catatan lapangan singkat dari perjalanan hari ini di kampung sebelah (data uji).')
   s.run("INSERT OR IGNORE INTO record_contexts(record_kind,record_id,context_id,created,actor_id) VALUES('post',?,?,?,?)",tagged.id,placeCtx.id,now,c.actor.id)
   const boosted=s.feedPage(undefined,{rootsOnly:true,limit:10,preferredContextIds:[placeCtx.id]})
   const idxTagged=boosted.items.findIndex(p=>p.id===tagged.id)
   const idxPlain=boosted.items.findIndex(p=>p.id===plain.id)
   assert.ok(idxTagged>=0&&idxPlain>=0&&idxTagged<idxPlain,'place-matched post should rank ahead of identical unmatched post')
  }
 }finally{s.close()}
})
