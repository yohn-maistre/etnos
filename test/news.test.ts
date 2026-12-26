import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
 publicNews,
 publicStory,
 publicNewsImage,
 newsQuery,
 isRegionRelevant,
 isRegionPlaceOption,
 scorePapuaRelevance,
 canonicalPublisher,
 clusterNewsItems,
 sqliteNewsSnapshotStore,
} from '../src/news/news.ts'
import {Etnos} from '../src/core/store.ts'
test('news projects only bounded published fields with same-origin image references',async()=>{
 let calls=0
 const fetcher:typeof fetch=async(url,options)=>{calls++;assert.equal(url,'https://westpapua.watch/api/current?limit=12');assert.equal(options?.redirect,'manual');assert.deepEqual(options?.headers,{accept:'application/json'});assert.ok(options?.signal);return Response.json({items:[{id:42,title:{id:'Kabar publik'},source_count:2,latest_report_at:'2026-11-01T10:00:00Z',image:{url:'https://tracking.example'},private_debug:'Never project'},{id:'../admin',title:{id:'Invalid'}},{id:42,title:{id:'Duplicate'}},{id:43,title:{en:'Public second'},image:{url:'https://img.antaranews.com/image.jpg',rights_status:'attributed_external',credit:'ANTARA'}}]})}
 const r=await publicNews(fetcher),d=await r.json();assert.equal(calls,1);assert.equal(r.status,200);assert.equal(d.items.length,2);assert.equal(d.items[0].url,'https://westpapua.watch/story/?id=42');assert.equal(JSON.stringify(d).includes('Never project'),false);assert.equal(JSON.stringify(d).includes('tracking.example'),false);assert.match(d.items[1].image,/^\/v1\/news\/43\/image\?asset=[a-f0-9]{24}$/);assert.match(r.headers.get('cache-control')!,/public/)
})
test('news failures, malformed responses and oversized streams fail small',async()=>{
 for(const fetcher of [async()=>{throw Error('secret upstream detail')},async()=>new Response('offline',{status:500}),async()=>Response.json({items:'wrong'}),async()=>Response.json({items:[],padding:'x'.repeat(530000)})]){
  const r=await publicNews(fetcher as typeof fetch),d=await r.json();assert.equal(r.status,503);assert.deepEqual(d.items,[]);assert.equal(d.available,false);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(JSON.stringify(d).includes('secret'),false)
 }
})
const detail=(image='https://img.antaranews.com/image.jpg')=>({development:{id:42,status:'published',title_id:'Judul',summary_id:'Ringkasan',editorial_dispatch_id:'never-project'},synthesis:{key_points:{id:['Poin']}},places:[{name:'Puncak',latitude:-3.6,longitude:137.5}],articles:[{title:'Sumber',publisher:'ANTARA',canonical_url:'https://www.antaranews.com/story',packet_summary:'Kutipan singkat',image_url:image,image_credit:'ANTARA'},{title:'unsafe',canonical_url:'javascript:alert(1)'}]})
test('native news detail excludes editorial internals, invalid sources and unpublished stories',async()=>{
 const response=await publicStory('42',async()=>Response.json(detail())),d=await response.json();assert.equal(d.title,'Judul');assert.equal(d.sources.length,1);assert.deepEqual(d.keyPoints,['Poin']);assert.equal(d.places[0].latitude,-3.6);assert.equal(JSON.stringify(d).includes('never-project'),false)
 assert.equal((await publicStory('../admin')).status,404)
 const unpublished=detail();unpublished.development.status='draft';assert.equal((await publicStory('42',async()=>Response.json(unpublished))).status,404)
 assert.equal((await publicStory('99',async()=>Response.json(detail()))).status,404)
})
test('news image port cannot proxy arbitrary hosts, redirects, HTML, oversized or mismatched bytes',async()=>{
 let calls=0
 const imageFetch:typeof fetch=async(url,options)=>{calls++;assert.equal(url,'https://img.antaranews.com/image.jpg');assert.equal(options?.redirect,'manual');assert.equal(options?.credentials,undefined);assert.equal(new Headers(options?.headers).has('cookie'),false);assert.equal(new Headers(options?.headers).has('authorization'),false);return new Response(new Uint8Array([255,216,255,1]),{headers:{'content-type':'image/jpeg'}})}
 const result=await publicNewsImage('42',async()=>Response.json(detail()),imageFetch);assert.equal(result.status,200);assert.equal(calls,1);assert.equal(result.headers.get('content-type'),'image/jpeg')
 for(const url of ['http://127.0.0.1/admin','https://localhost/private','https://img.antaranews.com.evil.example/x','https://user:pass@img.antaranews.com/x','https://img.antaranews.com:444/x']) assert.equal((await publicNewsImage('42',async()=>Response.json(detail(url)),imageFetch)).status,404)
 assert.equal(calls,1)
 for(const r of [new Response('<svg/>',{headers:{'content-type':'image/svg+xml'}}),new Response('<html>wrong</html>',{headers:{'content-type':'image/jpeg'}}),new Response(new Uint8Array([255,216]),{headers:{'content-type':'image/jpeg'}}),new Response(new Uint8Array(2097153),{headers:{'content-type':'image/jpeg'}})]){
  const failed=await publicNewsImage('42',async()=>Response.json(detail()),async()=>r)
  assert.equal(failed.status,404)
  assert.equal(failed.headers.get('cache-control'),'no-store')
 }
})
test('news listing forwards only bounded public filters and preserves real paging; photos pin their selected asset',async()=>{
 const params=new URLSearchParams('desk=land&place=mee&page=2&limit=6&privateQuery=never-forward')
 assert.equal(newsQuery(params).toString(),'limit=6&page=2&desk=land&place=mee')
 const response=await publicNews(async url=>{assert.equal(String(url).includes('never-forward'),false);return Response.json({items:[],selection:{total:26},pagination:{has_more:true},place_options:[{slug:'mee',name:'Mee'},{slug:'../private',name:'Bad'}]})},params),feed=await response.json()
 assert.equal(feed.selection.total,26);assert.equal(feed.pagination.nextPage,3);assert.deepEqual(feed.placeOptions,[{slug:'mee',name:'Mee'}])
 for(const q of ['desk=private','limit=1000','page=0','place=../private','limit=6&limit=24'])assert.equal((await publicNews(async()=>{throw Error('must not fetch')},new URLSearchParams(q))).status,400)
 const first='https://img.antaranews.com/first.jpg',chosen='https://suarapapua.com/chosen.jpg'
 const projected=await(await publicNews(async()=>Response.json({items:[{id:42,title:{id:'Story'},image:{url:chosen,credit:'Suara Papua',rights_status:'attributed_external'}}]}))).json()
 const asset=new URL(projected.items[0].image,'https://etnos.space').searchParams.get('asset')
 assert.equal(projected.items[0].imageCredit,'Suara Papua');let fetched=''
 const d=detail(first);d.articles.push({image_url:chosen} as never)
 const result=await publicNewsImage('42',async()=>Response.json(d),async url=>{fetched=String(url);return new Response(new Uint8Array([255,216,255,1]),{headers:{'content-type':'image/jpeg'}})},asset)
 assert.equal(result.status,200);assert.equal(fetched,chosen)
 assert.equal((await publicNewsImage('42',async()=>Response.json(detail(first)),fetch,asset)).status,404)
})
test('news retries one upstream failure and never retries a definite miss',async()=>{
 let calls=0
 const flaky:typeof fetch=async()=>{calls++;return calls===1?new Response('busy',{status:503}):Response.json({items:[{id:7,title:{id:'Pulih'}}]})}
 const ok=await publicNews(flaky);assert.equal(ok.status,200);assert.equal(calls,2);assert.equal((await ok.json()).items.length,1)
 calls=0
 const down:typeof fetch=async()=>{calls++;return new Response('busy',{status:503})}
 const failed=await publicNews(down);assert.equal(failed.status,503);assert.equal(calls,2)
})

test('K4 SQLite snapshot fallback serves last-good Kabar on 503, engine:false, network error or empty upstream',async()=>{
 const store=new Etnos(':memory:','https://kabar.example')
 try{
  const snap=sqliteNewsSnapshotStore(store)
  const liveFetcher:typeof fetch=async()=>Response.json({
   items:[
    {id:201,title:{id:'Pemprov Papua Tengah perbaiki jalan Nabire menuju Dogiyai'},latest_report_at:'2026-12-23T01:00:00Z',source_count:2,outlets:['ANTARA Papua','Jubi'],places:[{name:'Nabire',slug:'nabire',latitude:-3.36,longitude:135.49}]},
    {id:202,title:{id:'Festival Danau Sentani dibuka di Jayapura'},latest_report_at:'2026-12-23T02:00:00Z',source_count:1,outlets:['Suara Papua'],places:[{name:'Jayapura',slug:'jayapura',latitude:-2.53,longitude:140.71}]},
   ],
   selection:{total:2},
  })
  const liveRes=await publicNews(liveFetcher,new URLSearchParams('limit=12'),snap)
  assert.equal(liveRes.status,200)
  const liveFeed=await liveRes.json()
  assert.equal(liveFeed.items.length,2)
  assert.equal(liveFeed.stale,undefined)
  assert.ok(Number.isFinite(Date.parse(liveFeed.fetchedAt)))

  // Upstream failures and empty responses serve last-good snapshot with stale:true and fetchedAt.
  const failingFetchers:Array<typeof fetch>=[
   async()=>new Response('down',{status:503}),
   async()=>Response.json({engine:false,items:[]}),
   async()=>{throw Error('timeout')},
   async()=>Response.json({items:[]}),
  ]
  for(const fetcher of failingFetchers){
   const res=await publicNews(fetcher,new URLSearchParams('limit=6'),snap)
   assert.equal(res.status,200)
   assert.equal(res.headers.get('x-etnos-news-state'),'stale')
   const body=await res.json()
   assert.equal(body.available,true)
   assert.equal(body.stale,true)
   assert.ok(Number.isFinite(Date.parse(body.fetchedAt)))
   assert.equal(body.items.length,2)
   assert.equal(body.pagination.pageSize,6)
  }

  // An uncached scope (desk=land) still returns 503 when upstream is down.
  const miss=await publicNews(async()=>new Response('down',{status:503}),new URLSearchParams('desk=land'),snap)
  assert.equal(miss.status,503)
 }finally{store.close()}
})

test('K6 canonical publisher alias map collapses ANTARA variants and major Papua outlets without duplicate pills',async()=>{
 for(const variant of ['ANTARA','ANTARA News','Antara Papua','ANTARA Papua Tengah','ANTARA FOTO/Indrayadi','antaranews.com','papua.antaranews.com','https://papua.antaranews.com/berita/1']){
  assert.equal(canonicalPublisher(variant),'ANTARA',`expected ANTARA for ${variant}`)
 }
 assert.equal(canonicalPublisher('Tabloid Jubi'),'Jubi')
 assert.equal(canonicalPublisher('https://jubi.id/berita/1'),'Jubi')
 assert.equal(canonicalPublisher('suarapapua.com'),'Suara Papua')
 assert.equal(canonicalPublisher('ceposonline.com'),'Cenderawasih Pos')
 assert.equal(canonicalPublisher('Papua 60 Detik'),'Papua60detik')
 assert.equal(canonicalPublisher('kabarmapegaa.com'),'Kabar Mapegaa')
 assert.equal(canonicalPublisher('odiyaiwuu.com'),'Odiyaiwuu')
 assert.equal(canonicalPublisher('wagadei.id'),'Wagadei')
 assert.equal(canonicalPublisher('Kompas.com'),'Kompas')
 assert.equal(canonicalPublisher('tempo.co'),'Tempo')
 assert.equal(canonicalPublisher('CNNIndonesia.com'),'CNN Indonesia')
 assert.equal(canonicalPublisher('RRI Jayapura'),'RRI')

 const clustered=clusterNewsItems([
  {id:'1',title:'Pemkab Nabire buka perbaikan jalur trans Papua Tengah',url:'https://x.test/1',publishedAt:'2026-12-23T01:00:00Z',sourceCount:1,summary:'A',image:null,imageCredit:'',places:[],outlets:['ANTARA News','papua.antaranews.com','Jubi']},
  {id:'2',title:'Pemkab Nabire mulai perbaikan jalur trans Papua Tengah minggu ini',url:'https://x.test/2',publishedAt:'2026-12-23T02:00:00Z',sourceCount:1,summary:'B',image:null,imageCredit:'',places:[],outlets:['Antara Papua Tengah','ANTARA','jubi.id']},
 ])
 assert.equal(clustered.length,1)
 assert.deepEqual(clustered[0].outlets,['ANTARA','Jubi'])

 const storyRes=await publicStory('42',async()=>Response.json({
  development:{id:42,status:'published',title_id:'Judul',summary_id:'Ringkasan'},
  places:[],
  articles:[
   {title:'A',publisher:'ANTARA Papua',canonical_url:'https://papua.antaranews.com/a',summary:'s1'},
   {title:'B',publisher:'ANTARA News',canonical_url:'https://www.antaranews.com/b',summary:'s2'},
   {title:'C',publisher:'Tabloid Jubi',canonical_url:'https://jubi.id/c',summary:'s3'},
  ],
 }))
 const story=await storyRes.json()
 assert.deepEqual(story.outlets,['ANTARA','Jubi'])
 assert.equal(story.sourceCount,2)
})

test('S8 scored Papua geo-filter rejects Malut/Sulut/NTT/Ambon and tangential national leads while passing Tanah Papua stories',async()=>{
 // Off-region false positives must be rejected even if Papua is mentioned tangentially.
 const rejected=[
  {title:'Banjir bandang melanda Kabupaten Lembata, Flores Timur, NTT',summary:'Penduduk mengungsi di lereng Ile Lewotolok.',places:[{name:'Lembata',slug:'lembata',latitude:-8.38,longitude:123.51}]},
  {title:'Erupsi gunung membuat penduduk mengungsi',summary:'Tim penyelamat turun ke lokasi.',places:[{name:'Flores Timur',slug:'flores-timur',latitude:-8.35,longitude:122.97}]},
  {title:'Pemprov Malut siapkan rute tol laut Ternate dan Tidore hingga Papua',summary:'Ternate - Pemerintah Maluku Utara menargetkan pelayaran kawasan timur.',places:[]},
  {title:'Gubernur Maluku Utara lantik pejabat baru di Sofifi',summary:'Pejabat tersebut sebelumnya pernah bertugas di Papua.',places:[{name:'Ternate',slug:'ternate',latitude:0.79,longitude:127.38}]},
  {title:'Sulut genjot ekspor perikanan dari Manado',summary:'Manado - Pemprov Sulawesi Utara memperluas pengiriman ke Maluku dan Papua.',places:[{name:'Manado',slug:'manado',latitude:1.47,longitude:124.84}]},
  {title:'Harga pangan di Kupang NTT melonjak jelang akhir tahun',summary:'Kupang - Dinas perdagangan NTT memantau pasokan.',places:[{name:'Kupang',slug:'kupang',latitude:-10.17,longitude:123.60}]},
  {title:'Gempa bermagnitudo 5,1 mengguncang Ambon',summary:'Ambon - BMKG menyatakan gempa di Maluku tidak berpotensi tsunami.',places:[{name:'Ambon',slug:'ambon',latitude:-3.70,longitude:128.18}]},
  {title:'Kemenhub evaluasi operasional pelabuhan nasional',summary:'Jakarta - Menteri Perhubungan mengevaluasi pelabuhan nasional, termasuk satu catatan singkat soal Papua.',places:[]},
 ]
 for(const item of rejected){
  assert.equal(isRegionRelevant(item),false,`should reject: ${item.title} (score=${scorePapuaRelevance(item)})`)
 }

 // Genuine Tanah Papua stories across provinces and regencies must pass cleanly.
 const accepted=[
  {title:'Pemprov Papua Tengah siapkan perbaikan jalan Nabire menuju Dogiyai',summary:'Akses darat diperbaiki bulan ini.',places:[{name:'Nabire',slug:'nabire',latitude:-3.36,longitude:135.49}]},
  {title:'Mahasiswa Papua di Jayapura galang solidaritas untuk penyintas Flores',summary:'Aksi solidaritas berlangsung di Waena.',places:[{name:'Jayapura',slug:'jayapura',latitude:-2.53,longitude:140.71}]},
  {title:'Bupati Deiyai resmikan puskesmas baru di Waghete',summary:'Layanan kesehatan diperluas menuju Paniai dan Intan Jaya.',places:[]},
  {title:'Pelabuhan Timika dan Mimika tambah jadwal kapal menuju Asmat dan Mappi',summary:'Distribusi logistik menuju Agats lancar.',places:[]},
  {title:'DPR di Jakarta bahas dana Otsus Papua Pegunungan untuk Wamena dan Yahukimo',summary:'Jakarta - Rapat membahas pembangunan Nduga, Lanny Jaya, Tolikara, Puncak dan Yalimo.',places:[]},
  {title:'Nelayan Raja Ampat, Sorong, Maybrat dan Tambrauw gelar festival bahari',summary:'Kegiatan berlangsung di Papua Barat Daya.',places:[]},
  {title:'Pemkab Fakfak, Kaimana, Teluk Bintuni dan Teluk Wondama bahas jalur laut Manokwari',summary:'Koordinasi wilayah Papua Barat.',places:[]},
  {title:'Boven Digoel dan Merauke perluas akses pangan Papua Selatan',summary:'Distribusi dari Tanah Merah berjalan.',places:[]},
  {title:'Biak, Yapen, Waropen, Keerom dan Sarmi perkuat jaringan kesehatan',summary:'Pemprov Papua memantau layanan distrik.',places:[]},
  {title:'Pegunungan Bintang terima pasokan obat untuk Oksibil',summary:'Penerbangan perintis mendarat pagi tadi.',places:[]},
 ]
 for(const item of accepted){
  assert.equal(isRegionRelevant(item),true,`should accept: ${item.title} (score=${scorePapuaRelevance(item)})`)
 }

 assert.equal(isRegionPlaceOption({slug:'nabire',name:'Nabire'}),true)
 assert.equal(isRegionPlaceOption({slug:'maluku-utara',name:'Maluku Utara'}),false)
 assert.equal(isRegionPlaceOption({slug:'ternate',name:'Ternate'}),false)
 assert.equal(isRegionPlaceOption({slug:'manado',name:'Manado'}),false)
 assert.equal(isRegionPlaceOption({slug:'kupang',name:'Kupang'}),false)
 assert.equal(isRegionPlaceOption({slug:'ambon',name:'Ambon'}),false)

 const fetcher:typeof fetch=async()=>Response.json({
  items:[
   {id:101,title:{id:'Banjir melanda Lembata dan Flores Timur di NTT'},latest_report_at:'2026-12-10T01:00:00Z',places:[{name:'Lembata',slug:'lembata',latitude:-8.38,longitude:123.51}]},
   {id:104,title:{id:'Pemprov Malut bahas pelabuhan Ternate ke Papua'},latest_report_at:'2026-12-10T01:30:00Z',places:[]},
   {id:102,title:{id:'Pemkab Nabire buka perbaikan jalur trans Papua Tengah'},latest_report_at:'2026-12-10T02:00:00Z',source_count:1,outlets:['Jubi'],places:[{name:'Nabire',slug:'nabire',latitude:-3.36,longitude:135.49}]},
   {id:103,title:{id:'Pemkab Nabire mulai perbaikan jalur trans Papua Tengah minggu ini'},latest_report_at:'2026-12-10T03:00:00Z',source_count:1,outlets:['ANTARA Papua'],image:{url:'https://img.antaranews.com/nabire.jpg',rights_status:'attributed_external',credit:'ANTARA News'},places:[{name:'Nabire',slug:'nabire',latitude:-3.36,longitude:135.49}]},
  ],
  place_options:[{slug:'nabire',name:'Nabire'},{slug:'lembata',name:'Lembata'},{slug:'ternate',name:'Ternate'},{slug:'flores-timur',name:'Flores Timur'}],
 })
 const res=await publicNews(fetcher),feed=await res.json()
 assert.equal(res.status,200)
 assert.equal(feed.items.length,1,'off-region dropped and duplicate Nabire stories collapsed into one cluster')
 assert.equal(feed.items[0].id,'102')
 assert.ok(feed.items[0].image,'merged cluster preserves photo from duplicate article')
 assert.equal(feed.items[0].sourceCount,2)
 assert.deepEqual(feed.items[0].outlets,['Jubi','ANTARA'])
 assert.deepEqual(feed.placeOptions,[{slug:'nabire',name:'Nabire'}])
  const single=clusterNewsItems([{id:'1',title:'Festival Danau Sentani dibuka',url:'https://x.test/1',publishedAt:'2026-12-10T01:00:00Z',sourceCount:1,summary:'A',image:null,imageCredit:'',places:[],outlets:['Jubi']},{id:'2',title:'Harga sagu di pasar Merauke stabil',url:'https://x.test/2',publishedAt:'2026-12-10T02:00:00Z',sourceCount:1,summary:'B',image:null,imageCredit:'',places:[],outlets:['Suara Papua']}])
  assert.equal(single.length,2,'distinct stories stay separate')
})

test('standalone direct-first Kabar normalizes ANTARA handles, extracts Papua places, caps state media, filters by place, and resolves stories without upstream',async()=>{
 for(const variant of ['@antaranews','ANTARA News Papua','ANTARA News Agency','ANTARA Foto','ANTARA TV','LKBN ANTARA','antaranews.com','antarafoto.com']){
  assert.equal(canonicalPublisher(variant),'ANTARA',`expected ANTARA for ${variant}`)
 }

 const store=new Etnos(':memory:','https://kabar.example')
 try{
  const snap=sqliteNewsSnapshotStore(store)
  let upstreamCalls=0
  const forbidUpstream:typeof fetch=async()=>{upstreamCalls++;throw Error('upstream must not be called in standalone mode')}
  const directItems=[
   {id:'7001',title:'Pemkab Nabire buka jalur pasar baru di Papua Tengah',url:'https://jubi.id/nabire-pasar',publishedAt:'2026-12-24T05:00:00Z',sourceCount:1,summary:'Pasar pagi Nabire diperluas bagi mama-mama Papua.',image:null,imageCredit:'',places:[],outlets:['Jubi']},
   {id:'7002',title:'Nelayan Raja Ampat pantau perairan Waisai bersama kampung',url:'https://suarapapua.com/raja-ampat-waisai',publishedAt:'2026-12-24T04:00:00Z',sourceCount:1,summary:'Pengawasan laut berjalan di Raja Ampat, Papua Barat Daya.',image:null,imageCredit:'',places:[],outlets:['Suara Papua']},
   {id:'7003',title:'Sekolah dasar di Wamena tambah jam baca bahasa daerah',url:'https://wagadei.id/wamena-baca',publishedAt:'2026-12-24T03:00:00Z',sourceCount:1,summary:'Guru di Jayawijaya menyusun bahan bacaan lokal.',image:null,imageCredit:'',places:[],outlets:['Wagadei']},
   {id:'7004',title:'Berita singkat dari Biak soal pelabuhan rakyat',url:'https://papua.antaranews.com/biak-1',publishedAt:'2026-12-24T02:30:00Z',sourceCount:1,summary:'Jadwal kapal perintis Biak Numfor.',image:null,imageCredit:'',places:[],outlets:['@antaranews']},
   {id:'7005',title:'Laporan kedua dari Merauke soal panen padi',url:'https://papua.antaranews.com/merauke-2',publishedAt:'2026-12-24T02:00:00Z',sourceCount:1,summary:'Petani Merauke di Papua Selatan.',image:null,imageCredit:'',places:[],outlets:['ANTARA News Papua']},
   {id:'7006',title:'Laporan ketiga dari Sorong soal dermaga penumpang',url:'https://papua.antaranews.com/sorong-3',publishedAt:'2026-12-24T01:30:00Z',sourceCount:1,summary:'Pelabuhan Kota Sorong ramai penumpang.',image:null,imageCredit:'',places:[],outlets:['ANTARA News Agency']},
   {id:'7007',title:'Komunitas kopi Dogiyai panen perdana di Moanemani',url:'https://odiyaiwuu.com/dogiyai-kopi',publishedAt:'2026-12-24T01:00:00Z',sourceCount:1,summary:'Petani kopi di Dogiyai menyiapkan kirim ke Nabire.',image:null,imageCredit:'',places:[],outlets:['Odiyaiwuu']},
   {id:'7008',title:'Timika tambah jadwal pelayaran rakyat ke pesisir Mimika',url:'https://papua60detik.com/timika-pelayaran',publishedAt:'2026-12-24T00:30:00Z',sourceCount:1,summary:'Angkutan laut di Kabupaten Mimika melayani kampung pesisir.',image:null,imageCredit:'',places:[],outlets:['Papua60detik']},
  ]
  const res=await publicNews(forbidUpstream,new URLSearchParams('limit=6'),snap,{standalone:true,directPack:async()=>directItems})
  assert.equal(res.status,200)
  assert.equal(upstreamCalls,0)
  const feed=await res.json()
  assert.equal(feed.available,true)
  assert.equal(feed.stale,undefined)
  assert.ok(feed.items.length>=4)
  const stateCount=feed.items.filter((i:{stateMedia?:boolean})=>i.stateMedia===true).length
  assert.ok(stateCount<=1,`state media must be capped at <= 1 in 6, got ${stateCount}`)
  const nabireItem=feed.items.find((i:{id:string})=>i.id==='7001')
  assert.ok(nabireItem.places.some((p:{slug:string})=>p.slug==='nabire'),'direct items populate Papua places')
  assert.ok(feed.placeOptions.some((p:{slug:string})=>p.slug==='nabire'),'placeOptions populated from direct items')

  // Filter by ?place=nabire locally without touching upstream.
  const filteredRes=await publicNews(forbidUpstream,new URLSearchParams('limit=6&place=nabire'),snap,{standalone:true,directPack:async()=>directItems})
  assert.equal(filteredRes.status,200)
  const filteredFeed=await filteredRes.json()
  assert.ok(filteredFeed.items.length>=1)
  assert.ok(filteredFeed.items.every((i:{places:Array<{slug:string}>})=>i.places.some(p=>p.slug==='nabire')))
  assert.equal(upstreamCalls,0)

  // Resolve story detail standalone from snapshotStore without touching upstream.
  const storyRes=await publicStory('7001',forbidUpstream,snap,{standalone:true})
  assert.equal(storyRes.status,200)
  const story=await storyRes.json()
  assert.equal(story.id,'7001')
  assert.equal(story.url,'https://jubi.id/nabire-pasar')
  assert.equal(story.sources.length,1)
  assert.equal(story.sources[0].publisher,'Jubi')
  assert.equal(upstreamCalls,0)

  // Empty directPack falls back to stale snapshot, still never calling upstream.
  const staleRes=await publicNews(forbidUpstream,new URLSearchParams('limit=6'),snap,{standalone:true,directPack:async()=>[]})
  assert.equal(staleRes.status,200)
  assert.equal(staleRes.headers.get('x-etnos-news-state'),'stale')
  const staleFeed=await staleRes.json()
  assert.equal(staleFeed.stale,true)
  assert.ok(staleFeed.items.length>0)
  assert.equal(upstreamCalls,0)
 }finally{store.close()}
})

test('pack-driven Kabar supports custom regional packs, live approved proposals, and catalogue town aliases without hardcoded regexes',async()=>{
 const {listKabarSources,proposeKabarSource,decideKabarSourceProposal}=await import('../src/news/kabar-pack.ts')
 const {enforcePluralKabarCap,extractDirectPlaces}=await import('../src/news/news.ts')
 // Custom non-Papua regional pack with its own state broadcaster and aliases works without code changes.
 const customPack=[
  {name:'Pacific News',stateMedia:false,domains:['pacificnews.example'],aliases:['@pacnews','Pacific News Desk']},
  {name:'State Radio',stateMedia:true,domains:['stateradio.example'],aliases:['@stateradio'],prefixes:['state radio ']},
 ]
 assert.equal(canonicalPublisher('@pacnews',customPack),'Pacific News')
 assert.equal(canonicalPublisher('State Radio Highlands',customPack),'State Radio')
 assert.equal(canonicalPublisher('https://www.stateradio.example/news/1',customPack),'State Radio')
 const capped=enforcePluralKabarCap([
  {id:'1',title:'A',url:'https://stateradio.example/1',publishedAt:null,sourceCount:1,summary:'',image:null,imageCredit:'',places:[],outlets:['@stateradio']},
  {id:'2',title:'B',url:'https://stateradio.example/2',publishedAt:null,sourceCount:1,summary:'',image:null,imageCredit:'',places:[],outlets:['State Radio Highlands']},
  {id:'3',title:'C',url:'https://pacificnews.example/3',publishedAt:null,sourceCount:1,summary:'',image:null,imageCredit:'',places:[],outlets:['@pacnews']},
  {id:'4',title:'D',url:'https://pacificnews.example/4',publishedAt:null,sourceCount:1,summary:'',image:null,imageCredit:'',places:[],outlets:['Pacific News']},
  {id:'5',title:'E',url:'https://pacificnews.example/5',publishedAt:null,sourceCount:1,summary:'',image:null,imageCredit:'',places:[],outlets:['Pacific News']},
 ],4,customPack)
 assert.equal(capped.filter(i=>i.stateMedia).length,1)

 // Even when 6 state-media burst items are newer than local independent items, at most 1 sits in the leading 4 rail slots.
 const burst=enforcePluralKabarCap([
  {id:'s1',title:'S1',url:'https://papua.antaranews.com/1',publishedAt:'2026-12-24T11:30:00Z',sourceCount:1,summary:'',image:null,imageCredit:'',places:[],outlets:['ANTARA']},
  {id:'s2',title:'S2',url:'https://papua.antaranews.com/2',publishedAt:'2026-12-24T11:25:00Z',sourceCount:1,summary:'',image:null,imageCredit:'',places:[],outlets:['ANTARA']},
  {id:'s3',title:'S3',url:'https://papua.antaranews.com/3',publishedAt:'2026-12-24T11:20:00Z',sourceCount:1,summary:'',image:null,imageCredit:'',places:[],outlets:['ANTARA']},
  {id:'s4',title:'S4',url:'https://papua.antaranews.com/4',publishedAt:'2026-12-24T11:15:00Z',sourceCount:1,summary:'',image:null,imageCredit:'',places:[],outlets:['ANTARA']},
  {id:'i1',title:'I1',url:'https://jubi.id/1',publishedAt:'2026-12-24T09:00:00Z',sourceCount:1,summary:'',image:null,imageCredit:'',places:[],outlets:['Jubi']},
  {id:'i2',title:'I2',url:'https://suarapapua.com/2',publishedAt:'2026-12-24T08:30:00Z',sourceCount:1,summary:'',image:null,imageCredit:'',places:[],outlets:['Suara Papua']},
  {id:'i3',title:'I3',url:'https://wagadei.id/3',publishedAt:'2026-12-24T08:00:00Z',sourceCount:1,summary:'',image:null,imageCredit:'',places:[],outlets:['Wagadei']},
  {id:'i4',title:'I4',url:'https://odiyaiwuu.com/4',publishedAt:'2026-12-24T07:30:00Z',sourceCount:1,summary:'',image:null,imageCredit:'',places:[],outlets:['Odiyaiwuu']},
 ],12)
 assert.equal(burst.slice(0,4).filter(i=>i.stateMedia).length,1,'at most 1 state-media item in the leading 4 rail slots')
 assert.equal(burst.slice(0,4).filter(i=>!i.stateMedia).length,3,'at least 3 independent local items in the leading 4 rail slots')

 // Town aliases come straight from tanah-papua.json catalogue entries.
 const places=extractDirectPlaces({title:'Pelayaran dari Timika menuju Waghete dan Wamena lancar'})
 const slugs=places.map(p=>p.slug)
 assert.ok(slugs.includes('mimika'))
 assert.ok(slugs.includes('deiyai'))
 assert.ok(slugs.includes('jayawijaya'))

 // Approving a Dasbor source proposal immediately activates it in listKabarSources with derived domains & imageHosts.
 const store=new Etnos(':memory:','https://kabar.example')
 try{
  const op=store.provision('did:web:op.example','Operator')
  const prop=proposeKabarSource(store,op.actor.id,{
   name:'Suara Lembah',
   feedUrl:'https://www.suaralembah.org/feed/',
   homepageUrl:'https://www.suaralembah.org',
   stateMedia:false,
   rationale:'Media independen lokal',
  })
  assert.equal(listKabarSources(store).some(s=>s.name==='Suara Lembah'),false)
  decideKabarSourceProposal(store,op.actor.id,prop.id,'approved')
  const live=listKabarSources(store).find(s=>s.name==='Suara Lembah')
  assert.ok(live,'approved proposal is immediately active in listKabarSources')
  assert.equal(live.enabled,true)
  assert.ok(live.domains?.includes('suaralembah.org'))
  assert.ok(live.imageHosts.includes('suaralembah.org'))
 }finally{store.close()}
})

test('fetchDirectKabarPack cleans aggregator titles, skips index pages, enforces Nasional relevance, and diversifies top slots',async()=>{
 const {fetchDirectKabarPack}=await import('../src/news/kabar-pack.ts')
 const now=new Date().toUTCString()
 const jubiRss=`<?xml version="1.0"?><rss version="2.0"><channel>
  <item><title>Berita Papua Terbaru Hari Ini - Jubi</title><link>https://jubi.id/indeks</link><pubDate>${now}</pubDate></item>
  <item><title>Page 2 - Jubi</title><link>https://jubi.id/page/2</link><pubDate>${now}</pubDate></item>
  <item><title>\u200bFoto : Tim fasilitator serahkan hasil Dialog Perdamaian Papua - Jubi.id</title><link>https://jubi.id/dialog-papua</link><pubDate>${now}</pubDate></item>
  <item><title>BBPOM Jayapura temukan ribuan produk kedaluwarsa di pasar - Jubi.id</title><link>https://jubi.id/bbpom-jayapura</link><pubDate>${now}</pubDate></item>
 </channel></rss>`
 const tempoRss=`<?xml version="1.0"?><rss version="2.0"><channel>
  <item><title>Esai Libur Akhir Tahun di Nusantara - Tempo.co</title><link>https://tempo.co/esai-akhir-tahun</link><pubDate>${now}</pubDate></item>
  <item><title>Karhutla di Papua Selatan ancam ketersediaan pangan dan air - Tempo.co</title><link>https://tempo.co/karhutla-papua-selatan</link><pubDate>${now}</pubDate></item>
 </channel></rss>`
 const mockFetch=(async(url:string|URL)=>{
  const u=String(url)
  const body=u.includes('jubi.id')?jubiRss:tempoRss
  return new Response(body,{status:200,headers:{'content-type':'application/rss+xml'}})
 }) as typeof fetch
 const items=await fetchDirectKabarPack(mockFetch,[
  {id:'jubi',name:'Jubi',homepage:'https://jubi.id',feedUrl:'https://news.google.com/rss/search?q=site:jubi.id+when:7d',region:'Tanah Papua',stateMedia:false,stateLabel:null,defaultEnabled:true,domains:['jubi.id'],aliases:['Jubi','Jubi.id'],imageHosts:['jubi.id'],enabled:true},
  {id:'tempo-papua',name:'Tempo',homepage:'https://www.tempo.co',feedUrl:'https://news.google.com/rss/search?q=site:tempo.co+Papua+when:7d',region:'Nasional',stateMedia:false,stateLabel:null,defaultEnabled:true,domains:['tempo.co'],aliases:['Tempo','Tempo.co'],imageHosts:[],enabled:true},
 ],{limit:6})
 assert.equal(items.length,3)
 assert.equal(items[0]!.outlets?.[0],'Jubi')
 assert.equal(items[0]!.title,'Tim fasilitator serahkan hasil Dialog Perdamaian Papua')
 assert.equal(items[1]!.outlets?.[0],'Tempo','top slots diversify across outlets before repeating Jubi')
 assert.ok(!items.some(i=>i.title.includes('Esai Libur Akhir Tahun')),'Nasional feed drops non-Papua items')
 assert.ok(!items.some(i=>i.title.includes('Page 2')||i.title.includes('Terbaru Hari Ini')),'skips bare index/section pages')
})

