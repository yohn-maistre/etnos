/** Optional, bounded public-news port. Forum credentials and queries never cross it. */
import tanahPapua from '../catalogues/tanah-papua.json' with {type:'json'}
import type {Binding} from '../core/database.ts'

export type NewsPlace={name:string;slug:string;latitude:number|null;longitude:number|null}
export type NewsItem={id:string;title:string;url:string;publishedAt:string|null;sourceCount:number;summary:string;image:string|null;imageCredit:string;places:NewsPlace[];outlets?:string[];stateMedia?:boolean}
export type NewsFeed={source:{name:string;url:string};items:NewsItem[];available:boolean;stale?:boolean;fetchedAt?:string;selection?:{desk:string;place:string;total:number|null};pagination?:{page:number;pageSize:number;hasMore:boolean;nextPage:number|null};placeOptions?:{slug:string;name:string}[]}
export type NewsStory=NewsItem & {keyPoints:string[];sources:{title:string;url:string;publisher:string;summary:string}[]}
export type NewsSnapshotRecord={payload:NewsFeed;fetchedAt:string}
export type NewsSnapshotStore={
 read(scopeKey:string):Promise<NewsSnapshotRecord|null>|NewsSnapshotRecord|null
 write(scopeKey:string,payload:NewsFeed,fetchedAt:string):Promise<void>|void
 findStory?(id:string):Promise<NewsItem|null>|NewsItem|null
}
export type NewsImageCacheRecord={contentType:string;bytes:Uint8Array}
export type NewsImageCacheStore={
 read(cacheKey:string):Promise<NewsImageCacheRecord|null>|NewsImageCacheRecord|null
 write(cacheKey:string,record:NewsImageCacheRecord):Promise<void>|void
}
export type PublicNewsOptions={
 directPack?:()=>Promise<NewsItem[]>
 standalone?:boolean
}
type SqliteSnapshotTarget={
 get<T>(sql:string,...args:Binding[]):T|undefined
 all?<T>(sql:string,...args:Binding[]):T[]
 run(sql:string,...args:Binding[]):void
}
// The upstream desk is an internal supplier; readers see ETNOS's own news pages and the original publishers.
const source={name:'ETNOS',url:'/news'}
const headers={'cache-control':'public, max-age=300, s-maxage=1800','x-content-type-options':'nosniff'}
const staleHeaders={'cache-control':'public, max-age=60, s-maxage=60','x-content-type-options':'nosniff','x-etnos-news-state':'stale'}
const unavailable=(state='unavailable',status=503)=>Response.json({source,items:[],available:false},{status,headers:{...headers,'cache-control':'no-store','x-etnos-news-state':state}})
const text=(x:unknown,max=300)=>typeof x==='string'?x.trim().slice(0,max):''
const date=(x:unknown)=>typeof x==='string'&&Number.isFinite(Date.parse(x))?new Date(x).toISOString():null
const idOK=(id:string)=>/^\d{1,12}$/.test(id)
function https(x:unknown){try{const u=new URL(String(x));return u.protocol==='https:'&&!u.username&&!u.password&&!u.port?u.href:null}catch{return null}}
// Fixed publisher CDNs, not a general URL proxy. No cookies, redirects, SVG or HTML.
const imageHosts=new Set([
 'img.antaranews.com','cdn.antaranews.com','video.antaranews.com',
 'jubi.id','suarapapua.com','ceposonline.com','papua60detik.com',
 'kabarmapegaa.com','odiyaiwuu.com','wagadei.id','westpapua.watch',
])
const STATE_MEDIA_OUTLETS=new Set(['ANTARA'])
function isStateMediaOnly(item:Pick<NewsItem,'outlets'|'stateMedia'>):boolean{
 if(item.stateMedia===true&&(!item.outlets||!item.outlets.length))return true
 if(!item.outlets||!item.outlets.length)return false
 return item.outlets.every(o=>STATE_MEDIA_OUTLETS.has(canonicalPublisher(o)||o))
}
/** Marks state-media-only clusters and caps them at <= 1 in 4 slots whenever independent items exist. */
export function enforcePluralKabarCap(items:readonly NewsItem[],limit:number):NewsItem[]{
 const annotated=items.map(item=>isStateMediaOnly(item)?{...item,stateMedia:true}:{...item,stateMedia:false})
 const independent=annotated.filter(x=>!x.stateMedia)
 const stateOnly=annotated.filter(x=>x.stateMedia)
 if(!independent.length)return stateOnly.slice(0,limit)
 const cap=Math.max(1,Math.floor(limit/4))
 const keptState=stateOnly.slice(0,cap)
 const picked:NewsItem[]=[]
 const usedState=new Set<string>()
 const usedInd=new Set<string>()
 for(const item of annotated){
  if(picked.length>=limit)break
  if(!item.stateMedia){picked.push(item);usedInd.add(item.id)}
  else if(usedState.size<cap&&keptState.some(s=>s.id===item.id)){picked.push(item);usedState.add(item.id)}
 }
 // Fill any remaining slots with remaining independent items first, then remaining state items only if exhausted.
 if(picked.length<limit){
  for(const item of independent){
   if(picked.length>=limit)break
   if(!usedInd.has(item.id)){picked.push(item);usedInd.add(item.id)}
  }
 }
 if(picked.length<limit){
  for(const item of stateOnly){
   if(picked.length>=limit)break
   if(!usedState.has(item.id)){picked.push(item);usedState.add(item.id)}
  }
 }
 return picked.slice(0,limit)
}
function imageURL(x:unknown){const url=https(x);return url&&imageHosts.has(new URL(url).hostname)?url:null}
const desks=new Set(['focus','rights','land','politics','regional','all'])

/** Canonical cache key shared across limits for the same desk, place and page. */
export function newsSnapshotScopeKey(query:URLSearchParams):string{
 const desk=query.get('desk')??'focus'
 const place=query.get('place')??''
 const page=query.get('page')??'1'
 return `desk=${desk}&place=${place}&page=${page}`
}

/** SQLite-backed last-good Kabar snapshot store (news_snapshot_cache). */
export function sqliteNewsSnapshotStore(db:SqliteSnapshotTarget):NewsSnapshotStore{
 return {
  read(scopeKey:string):NewsSnapshotRecord|null{
   const row=db.get<{payload:string;fetched_at:number}>('SELECT payload,fetched_at FROM news_snapshot_cache WHERE scope_key=?',scopeKey)
   if(!row)return null
   try{
    const parsed=JSON.parse(row.payload) as NewsFeed
    if(!parsed||!Array.isArray(parsed.items)||!parsed.items.length)return null
    const fetchedAt=typeof parsed.fetchedAt==='string'&&Number.isFinite(Date.parse(parsed.fetchedAt))
     ?parsed.fetchedAt
     :new Date(row.fetched_at).toISOString()
    return {payload:parsed,fetchedAt}
   }catch{return null}
  },
  write(scopeKey:string,payload:NewsFeed,fetchedAt:string):void{
   if(!payload.items.length)return
   const ts=Date.parse(fetchedAt)
   const fetchedMs=Number.isFinite(ts)?ts:Date.now()
   db.run(
    'INSERT INTO news_snapshot_cache(scope_key,payload,fetched_at) VALUES(?,?,?) ON CONFLICT(scope_key) DO UPDATE SET payload=excluded.payload, fetched_at=excluded.fetched_at',
    scopeKey,
    JSON.stringify({...payload,fetchedAt}),
    fetchedMs,
   )
  },
  findStory(id:string):NewsItem|null{
   const rows=db.all
    ?db.all<{payload:string}>('SELECT payload FROM news_snapshot_cache ORDER BY fetched_at DESC LIMIT 20')
    :[db.get<{payload:string}>('SELECT payload FROM news_snapshot_cache WHERE scope_key=?','desk=focus&place=&page=1')].filter((r):r is {payload:string}=>Boolean(r))
   for(const row of rows){
    try{
     const parsed=JSON.parse(row.payload) as NewsFeed
     const hit=parsed?.items?.find(it=>it.id===id)
     if(hit)return hit
    }catch{/* ignore corrupt cached row */}
   }
   return null
  },
 }
}

// Canonical publisher alias map collapsing regional bureau names, domains and photo credits into one pill.
const PUBLISHER_RULES:Array<[RegExp,string]>=[
 [/^(?:lkbn\s+)?antara(?:\s+(?:news(?:\s+(?:agency|papua(?:\s+(?:tengah|barat(?:\s+daya)?|selatan|pegunungan))?))?|foto|tv|papua(?:\s+(?:tengah|barat(?:\s+daya)?|selatan|pegunungan))?))?$|^@?antaranews(?:\.com)?$|(?:^|\.)antaranews\.com$|(?:^|\.)antarafoto\.com$|^antarafoto(?:\.com)?$|^antara\s*[/|-]/i,'ANTARA'],
 [/^(?:tabloid\s+)?jubi(?:\s+papua|\s+tv)?$|(?:^|\.)jubi\.(?:id|co\.id)$|^tabloidjubi(?:\.com)?$/i,'Jubi'],
 [/^suara\s*papua$|(?:^|\.)suarapapua\.com$/i,'Suara Papua'],
 [/^(?:cenderawasih\s*pos|cepos(?:\s*online)?)$|(?:^|\.)(?:ceposonline|cenderawasihpos)(?:\.jawapos)?\.com$/i,'Cenderawasih Pos'],
 [/^papua\s*60\s*detik$|(?:^|\.)papua60detik\.com$/i,'Papua60detik'],
 [/^kabar\s*mapegaa?$|(?:^|\.)kabarmapegaa?\.com$/i,'Kabar Mapegaa'],
 [/^odiyaiwuu$|(?:^|\.)odiyaiwuu\.com$/i,'Odiyaiwuu'],
 [/^wagadei$|(?:^|\.)wagadei\.(?:id|com)$/i,'Wagadei'],
 [/^(?:harian\s+)?kompas(?:\s*tv)?$|(?:^|\.)kompas\.(?:com|id|tv)$/i,'Kompas'],
 [/^(?:majalah\s+|koran\s+)?tempo$|(?:^|\.)tempo\.co$/i,'Tempo'],
 [/^cnn\s*indonesia$|(?:^|\.)cnnindonesia\.com$/i,'CNN Indonesia'],
 [/^(?:rri(?:\s+.+)?|radio\s+republik\s+indonesia)$|(?:^|\.)rri\.co\.id$/i,'RRI'],
 [/^kabar\s*papua$|(?:^|\.)kabarpapua\.(?:co|net|com)$/i,'Kabar Papua'],
 [/^seputar\s*papua$|(?:^|\.)seputarpapua\.com$/i,'Seputar Papua'],
 [/^papua\s*selatan\s*pos$|(?:^|\.)papuaselatanpos\.com$/i,'Papua Selatan Pos'],
 [/^pasific\s*pos$|(?:^|\.)pasificpos\.com$/i,'Pasific Pos'],
 [/^tribun\s*papua$|(?:^|\.)tribunpapua\.com$|^papua\.tribunnews\.com$/i,'Tribun Papua'],
 [/^bbc(?:\s+news)?\s+indonesia$/i,'BBC Indonesia'],
]

/** Normalizes publisher names, photo credits and domains into a single canonical outlet label. */
export function canonicalPublisher(raw:unknown):string{
 let s=text(raw,120)
 if(!s)return ''
 s=s.replace(/^(?:foto|dok\.?|dokumentasi|sumber|ilustrasi|istimewa|ho)\s*[:/-]\s*/i,'').trim()
 if(!s)return ''
 // Extract host if a full URL or bare domain was supplied.
 if(/^https?:\/\//i.test(s)){
  try{s=new URL(s).hostname.toLowerCase()}catch{return ''}
 }
 const strippedHost=s.toLowerCase().replace(/^www\./,'').replace(/^m\./,'')
 for(const [re,label] of PUBLISHER_RULES){
  if(re.test(s)||re.test(strippedHost))return label
 }
 // Handle photo credit pattern "Outlet / Photographer Name" (e.g. "ANTARA/Evarukdijati" or "Jubi / Victor Mambor").
 const slashHead=s.split(/\s*[/|]\s*/)[0]?.trim()??''
 if(slashHead&&slashHead!==s){
  for(const [re,label] of PUBLISHER_RULES){
   if(re.test(slashHead))return label
  }
 }
 // Drop bare unknown domains/URLs that did not map to a known publisher.
 if(/^https?:\/\//i.test(s))return ''
 const cleaned=s.replace(/\s+/g,' ').trim()
 return cleaned.length>=2?cleaned.slice(0,60):''
}

function dedupeOutlets(values:Iterable<unknown>):string[]{
 const seen=new Map<string,string>()
 for(const v of values){
  const label=canonicalPublisher(v)
  if(!label)continue
  const key=label.toLowerCase()
  if(!seen.has(key))seen.set(key,label)
 }
 return [...seen.values()].slice(0,6)
}

// Active Bioregional Pack gazetteer (Tanah Papua): bounds, all 6 provinces, regencies/cities and regional terms.
const BOUNDS=tanahPapua.bounds
const PAPUA_SLUGS=new Set<string>()
const PAPUA_TERMS=new Set<string>([
 'papua','papua barat','papua barat daya','papua tengah','papua pegunungan','papua selatan','tanah papua','west papua',
 'jayapura','sentani','abepura','waena','timika','mimika','wamena','jayawijaya','merauke','sorong','sorong selatan',
 'manokwari','manokwari selatan','biak','biak numfor','nabire','fakfak','kaimana','paniai','enarotali','enagotadi',
 'dogiyai','moanemani','deiyai','waghete','intan jaya','sugapa','raja ampat','waisai','yapen','kepulauan yapen','serui',
 'waropen','botawa','keerom','arso','waris','sarmi','tolikara','karubaga','lanny jaya','tiom','puncak','ilaga',
 'puncak jaya','mulia','yalimo','elelim','yahukimo','dekai','nduga','kenyam','pegunungan bintang','oksibil','oxibil',
 'boven digoel','tanah merah','asmat','agats','mappi','kepi','maybrat','kumurkek','tambrauw','fefa','teluk bintuni',
 'bintuni','teluk wondama','wondama','rasiei','wasior','supiori','sorendiweri','mamberamo','mamberamo raya',
 'mamberamo tengah','kobakma','burmeso','pegunungan arfak','arfak','anggi','ransiki','teminabuan','aimas',
 'mee pago','meepago','la pago','lapago','ha anim','anim ha','saireri','domberai','bomberai','mamta','tabi',
 'cenderawasih','grasberg','freeport','otsus','mrp','dprp','dpr papua','uncen','unipa','persipura','noken',
 'danau tigi','danau paniai','danau sentani','lembah baliem','baliem','carstensz',
])
for(const entry of tanahPapua.entries){
 if(!['region','place'].includes(entry.kind))continue
 PAPUA_SLUGS.add(entry.slug.toLowerCase())
 const title=entry.title.toLowerCase().replace(/\s*\([^)]*\)/g,'').trim()
 if(title.length>=4)PAPUA_TERMS.add(title)
 for(const alias of entry.aliases??[]){
  if(alias.startsWith('kabar:')){
   const slug=alias.slice(6).toLowerCase()
   PAPUA_SLUGS.add(slug)
   PAPUA_TERMS.add(slug.replace(/-/g,' '))
  }else if(alias.length>=4){
   PAPUA_TERMS.add(alias.toLowerCase())
  }
 }
}
const OFF_REGION_TERMS=[
 'maluku utara','malut','ternate','tidore','halmahera','sofifi','tobelo','morotai','bacan','kepulauan sula',
 'maluku','ambon','maluku tengah','maluku tenggara','maluku barat daya','buru','seram','tual','masohi','saumlaki','tanimbar','dobo',
 'sulawesi utara','sulut','manado','bitung','tomohon','kotamobagu','minahasa','bolaang mongondow','sangihe','talaud',
 'sulawesi','sulsel','sulteng','sultra','sulbar','makassar','palu','kendari','gorontalo','mamuju','parepare','baubau',
 'flores','lembata','ntt','nusa tenggara timur','kupang','ende','maumere','sikka','manggarai','labuan bajo',
 'alor','rote','sabu','sumba','belu','atambua','larantuka','adonara','solor','waingapu','ruteng','bajawa','kefamenanu',
 'ntb','nusa tenggara barat','lombok','sumbawa','bima','mataram','bali','denpasar',
 'aceh','banda aceh','medan','sumatera','sumatra','sumut','sumbar','sumsel','riau','kepri','jambi','bengkulu','lampung','palembang','padang','batam','bangka belitung',
 'jawa barat','jabar','jawa tengah','jateng','jawa timur','jatim','bandung','surabaya','semarang','yogyakarta','surakarta','malang','banten',
 'kalimantan','kaltim','kalsel','kalbar','kalteng','kalut','balikpapan','samarinda','banjarmasin','pontianak','palangkaraya',
]
const NATIONAL_DATELINE_TERMS=[
 'jakarta','bogor','depok','tangerang','bekasi','jabodetabek','ikn','nusantara',
]
const escapeRegex=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
const papuaPattern=`(?<![\\p{L}\\p{N}])(?:${[...PAPUA_TERMS].sort((a,b)=>b.length-a.length).map(escapeRegex).join('|')})(?![\\p{L}\\p{N}])`
const offRegionPattern=`(?<![\\p{L}\\p{N}])(?:${[...OFF_REGION_TERMS].sort((a,b)=>b.length-a.length).map(escapeRegex).join('|')})(?![\\p{L}\\p{N}])`
const PAPUA_RE=new RegExp(papuaPattern,'iu')
const PAPUA_RE_G=new RegExp(papuaPattern,'giu')
const OFF_REGION_RE=new RegExp(offRegionPattern,'iu')
const OFF_REGION_RE_G=new RegExp(offRegionPattern,'giu')
const OFF_DATELINE_RE=new RegExp(`^[\\s"'([]*(?:${[...OFF_REGION_TERMS].sort((a,b)=>b.length-a.length).map(escapeRegex).join('|')})(?:\\s*\\([^)]{1,32}\\))?\\s*(?:[-:/|,]|antara\\b)`,'iu')
const NATIONAL_DATELINE_RE=new RegExp(`^[\\s"'([]*(?:${NATIONAL_DATELINE_TERMS.map(escapeRegex).join('|')})(?:\\s*\\([^)]{1,32}\\))?\\s*(?:[-:/|,]|antara\\b)`,'iu')

function inPapuaBounds(lat:number|null,lng:number|null):boolean{
 return lat!==null&&lng!==null&&lat>=BOUNDS.south&&lat<=BOUNDS.north&&lng>=BOUNDS.west&&lng<=BOUNDS.east
}

function uniqueMatches(input:string,re:RegExp):{count:number;firstIndex:number}{
 if(!input)return {count:0,firstIndex:-1}
 const seen=new Set<string>()
 let firstIndex=-1
 for(const m of input.matchAll(re)){
  const tok=m[0].toLowerCase()
  if(firstIndex<0&&typeof m.index==='number')firstIndex=m.index
  seen.add(tok)
 }
 return {count:seen.size,firstIndex}
}

/** Scored Tanah Papua relevance over headline, lead, dateline and structured places.
 * Positive or zero passes; negative excludes off-region-led stories (Malut, Sulut, NTT, Ambon,
 * or national datelines that only mention Papua tangentially). */
export function scorePapuaRelevance(item:{title:string;summary?:string;places?:NewsPlace[]}):number{
 const title=item.title??''
 const summary=item.summary??''
 const lead=summary.slice(0,260)
 const tail=summary.slice(260)

 const titlePapua=uniqueMatches(title,PAPUA_RE_G)
 const titleOff=uniqueMatches(title,OFF_REGION_RE_G)
 const leadPapua=uniqueMatches(lead,PAPUA_RE_G)
 const leadOff=uniqueMatches(lead,OFF_REGION_RE_G)
 const tailPapua=uniqueMatches(tail,PAPUA_RE_G)
 const tailOff=uniqueMatches(tail,OFF_REGION_RE_G)

 let papuaPlaces=0
 let offPlaces=0
 for(const p of item.places??[]){
  const slug=p.slug.toLowerCase()
  const placeHay=`${p.name} ${slug.replace(/-/g,' ')}`
  const isPapua=PAPUA_SLUGS.has(slug)||inPapuaBounds(p.latitude,p.longitude)||PAPUA_RE.test(placeHay)
  if(isPapua){
   papuaPlaces++
   continue
  }
  const hasCoords=p.latitude!==null&&p.longitude!==null
  if(hasCoords||OFF_REGION_RE.test(placeHay))offPlaces++
 }

 let score=0
 // Headline terms carry the highest weight.
 score+=Math.min(10,titlePapua.count*5)
 score-=Math.min(12,titleOff.count*6)
 if(titlePapua.count>0&&titleOff.count>0){
  if(titleOff.firstIndex>=0&&titlePapua.firstIndex>=0&&titleOff.firstIndex<titlePapua.firstIndex)score-=4
  else score+=3
 }

 // Dateline checks at the opening of the headline or lead.
 if(OFF_DATELINE_RE.test(title)||OFF_DATELINE_RE.test(lead))score-=6
 if((NATIONAL_DATELINE_RE.test(title)||NATIONAL_DATELINE_RE.test(lead))&&titlePapua.count===0&&papuaPlaces===0)score-=4

 // Lead paragraph signals.
 score+=Math.min(4,leadPapua.count*2)
 score-=Math.min(6,leadOff.count*3)

 // Tail signals stay bounded so a tangential late mention cannot rescue an off-region story.
 score+=Math.min(1,tailPapua.count)
 score-=Math.min(2,tailOff.count)

 // Structured place coordinates and slugs.
 if(papuaPlaces>0&&offPlaces===0)score+=4
 else if(papuaPlaces>0&&offPlaces>0)score+=papuaPlaces>=offPlaces?2:-2
 else if(offPlaces>0)score-=6

 return score
}

/** True when an item belongs to Tanah Papua or is a neutral undated/unplaced item with no off-region lead. */
export function isRegionRelevant(item:{title:string;summary?:string;places?:NewsPlace[]}):boolean{
 return scorePapuaRelevance(item)>=0
}

export function isRegionPlaceOption(option:{slug:string;name:string}):boolean{
 const slug=option.slug.toLowerCase(),hay=`${option.name} ${slug.replace(/-/g,' ')}`
 if(PAPUA_SLUGS.has(slug)||PAPUA_RE.test(hay))return true
 return !OFF_REGION_RE.test(hay)
}

const TOWN_TO_PLACE_SLUG:Record<string,string>={
 timika:'mimika',wamena:'jayawijaya',sentani:'kabupaten-jayapura',biak:'biak-numfor',
 waghete:'deiyai',moanemani:'dogiyai',enarotali:'paniai',enagotadi:'paniai',
 sugapa:'intan-jaya',serui:'kepulauan-yapen',yapen:'kepulauan-yapen',agats:'asmat',
 oksibil:'pegunungan-bintang',oxibil:'pegunungan-bintang',dekai:'yahukimo',
 'tanah merah':'boven-digoel',ilaga:'puncak',mulia:'puncak-jaya',tiom:'lanny-jaya',
 karubaga:'tolikara',kenyam:'nduga',waisai:'raja-ampat',teminabuan:'sorong-selatan',
 bintuni:'teluk-bintuni',wasior:'teluk-wondama',rasiei:'teluk-wondama',arfak:'pegunungan-arfak',
 anggi:'pegunungan-arfak',kepi:'mappi',arso:'keerom',abepura:'jayapura',waena:'jayapura',
}
type DirectPlaceRule={place:NewsPlace;re:RegExp;specific:boolean}
const DIRECT_PLACE_RULES:DirectPlaceRule[]=(()=>{
 const rules:DirectPlaceRule[]=[]
 const bySlug=new Map<string,{place:NewsPlace;terms:Set<string>;specific:boolean}>()
 for(const entry of tanahPapua.entries){
  if(!['region','place'].includes(entry.kind))continue
  const kabarAlias=(entry.aliases??[]).find(a=>a.startsWith('kabar:'))
  const slug=(kabarAlias?kabarAlias.slice(6):entry.slug).toLowerCase()
  const name=entry.title.replace(/\s*\([^)]*\)/g,'').trim()
  const terms=new Set<string>()
  const cleanTitle=name.toLowerCase()
  if(cleanTitle.length>=4)terms.add(cleanTitle)
  const bareSlug=slug.replace(/-/g,' ')
  if(bareSlug.length>=4)terms.add(bareSlug)
  for(const alias of entry.aliases??[]){
   if(alias.startsWith('kabar:')){
    const s=alias.slice(6).replace(/-/g,' ').toLowerCase()
    if(s.length>=4)terms.add(s)
   }else if(alias.length>=4){
    terms.add(alias.toLowerCase())
   }
  }
  const specific=entry.facet==='regency'||entry.facet==='city'||entry.kind==='place'
  if(!bySlug.has(slug))bySlug.set(slug,{place:{name,slug,latitude:null,longitude:null},terms,specific})
  else for(const t of terms)bySlug.get(slug)!.terms.add(t)
 }
 for(const [town,targetSlug] of Object.entries(TOWN_TO_PLACE_SLUG)){
  const hit=bySlug.get(targetSlug)
  if(hit)hit.terms.add(town)
 }
 for(const {place,terms,specific} of bySlug.values()){
  if(!terms.size)continue
  const pat=`(?<![\\p{L}\\p{N}])(?:${[...terms].sort((a,b)=>b.length-a.length).map(escapeRegex).join('|')})(?![\\p{L}\\p{N}])`
  rules.push({place,re:new RegExp(pat,'iu'),specific})
 }
 return rules
})()

/** Extracts structured Tanah Papua places from headline and summary using the tanahPapua gazetteer. */
export function extractDirectPlaces(input:{title:string;summary?:string}):NewsPlace[]{
 const hay=`${input.title??''}\n${(input.summary??'').slice(0,400)}`
 if(!hay.trim())return []
 const specific:NewsPlace[]=[]
 const broad:NewsPlace[]=[]
 const seen=new Set<string>()
 for(const rule of DIRECT_PLACE_RULES){
  if(seen.has(rule.place.slug))continue
  if(!rule.re.test(hay))continue
  seen.add(rule.place.slug)
  if(rule.specific)specific.push(rule.place)
  else if(rule.place.slug!=='papua')broad.push(rule.place)
 }
 const combined=[...specific,...broad]
 if(!combined.length&&seen.has('papua')){
  const papuaRule=DIRECT_PLACE_RULES.find(r=>r.place.slug==='papua')
  if(papuaRule)combined.push(papuaRule.place)
 }
 return combined.slice(0,6)
}

const STOPWORDS=new Set([
 'di','ke','dari','dan','yang','untuk','dengan','pada','ini','itu','oleh','dalam','akan','telah','sudah','belum',
 'tidak','bukan','atau','juga','atas','para','saat','usai','soal','warga','papua','indonesia','berita','kabar',
 'the','in','of','to','for','on','and','with','from','over','after','amid','into','new','says',
])
function storyTokens(title:string):Set<string>{
 const words=title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^\p{L}\p{N}\s]/gu,' ').split(/\s+/)
 return new Set(words.filter(w=>w.length>=3&&!STOPWORDS.has(w)))
}
function sameStory(a:NewsItem,b:NewsItem,ta:Set<string>,tb:Set<string>):boolean{
 const na=a.title.toLowerCase().replace(/\s+/g,' ').trim()
 const nb=b.title.toLowerCase().replace(/\s+/g,' ').trim()
 if(na===nb)return true
 if(a.publishedAt&&b.publishedAt){
  const diff=Math.abs(Date.parse(a.publishedAt)-Date.parse(b.publishedAt))
  if(diff>72*3600000)return false
 }
 if(ta.size<3||tb.size<3)return false
 let shared=0
 for(const tok of ta)if(tb.has(tok))shared++
 if(shared<3)return false
 const union=ta.size+tb.size-shared
 const minSize=Math.min(ta.size,tb.size)
 return shared/union>=0.52||shared/minSize>=0.68
}
function extractOutlets(r:Record<string,unknown>,credit:string):string[]{
 const raw:unknown[]=[]
 if(Array.isArray(r.outlets))raw.push(...r.outlets.slice(0,8))
 if(Array.isArray(r.publishers))raw.push(...r.publishers.slice(0,8))
 if(Array.isArray(r.sources)){
  for(const o of r.sources.slice(0,8)){
   if(typeof o==='string')raw.push(o)
   else if(o&&typeof o==='object'){
    const rec=o as Record<string,unknown>
    raw.push(rec.publisher??rec.canonical_url??rec.url)
   }
  }
 }
 if(credit)raw.push(credit)
 return dedupeOutlets(raw)
}
/** Collapses duplicate/overlapping items covering the same story into 1 lead card with merged canonical outlet pills. */
export function clusterNewsItems(items:readonly NewsItem[]):NewsItem[]{
 const clusters:Array<{lead:NewsItem;tokens:Set<string>;outlets:Map<string,string>;places:Map<string,NewsPlace>}>=[]
 const addOutlets=(target:Map<string,string>,list:readonly string[]|undefined)=>{
  for(const o of list??[]){
   const label=canonicalPublisher(o)
   if(!label)continue
   const key=label.toLowerCase()
   if(!target.has(key))target.set(key,label)
  }
 }
 for(const item of items){
  const tokens=storyTokens(item.title)
  const hit=clusters.find(c=>sameStory(c.lead,item,c.tokens,tokens))
  if(!hit){
   const places=new Map<string,NewsPlace>()
   for(const p of item.places)places.set(p.slug||p.name.toLowerCase(),p)
   const outlets=new Map<string,string>()
   addOutlets(outlets,item.outlets)
   clusters.push({lead:{...item},tokens,outlets,places})
   continue
  }
  addOutlets(hit.outlets,item.outlets)
  for(const p of item.places)hit.places.set(p.slug||p.name.toLowerCase(),p)
  const lead=hit.lead
  if(!lead.image&&item.image){lead.image=item.image;lead.imageCredit=item.imageCredit}
  if(item.summary.length>lead.summary.length)lead.summary=item.summary
  if(item.publishedAt&&(!lead.publishedAt||Date.parse(item.publishedAt)>Date.parse(lead.publishedAt)))lead.publishedAt=item.publishedAt
  lead.sourceCount=Math.max(lead.sourceCount+Math.max(1,item.sourceCount),hit.outlets.size)
  for(const t of tokens)hit.tokens.add(t)
 }
 return clusters.map(c=>({
  ...c.lead,
  places:[...c.places.values()].slice(0,12),
  ...(c.outlets.size?{outlets:[...c.outlets.values()].slice(0,6)}:{}),
 }))
}

/** Only these public listing controls cross the service boundary. */
export function newsQuery(input=new URLSearchParams()){
 const out=new URLSearchParams(),number=(key:string,fallback:number,min:number,max:number)=>{
  const value=input.get(key);if(value===null)return fallback
  if(input.getAll(key).length!==1||!/^\d{1,5}$/.test(value)||Number(value)<min||Number(value)>max)throw Error('Invalid news '+key)
  return Number(value)
 }
 out.set('limit',String(number('limit',12,6,24)))
 const page=number('page',1,1,10000);if(page>1)out.set('page',String(page))
 for(const key of ['desk','place']){
  const value=input.get(key);if(value===null||value==='')continue
  if(input.getAll(key).length!==1||(key==='desk'?!desks.has(value):!/^[-a-z0-9]{1,100}$/.test(value)))throw Error('Invalid news '+key)
  if(key!=='desk'||value!=='focus')out.set(key,value)
 }
 return out
}
// Pin the image/credit chosen by the feed, rather than silently choosing another article.
async function imageRef(id:string,url:string){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url));return '/v1/news/'+id+'/image?asset='+Array.from(new Uint8Array(bytes).slice(0,12),x=>x.toString(16).padStart(2,'0')).join('')}
function places(x:unknown):NewsPlace[]{return Array.isArray(x)?x.slice(0,12).flatMap(p=>p&&typeof p==='object'&&text(p.name)?[{name:text(p.name,100),slug:text(p.slug,100),latitude:typeof p.latitude==='number'&&Number.isFinite(p.latitude)&&Math.abs(p.latitude)<=90?p.latitude:null,longitude:typeof p.longitude==='number'&&Number.isFinite(p.longitude)&&Math.abs(p.longitude)<=180?p.longitude:null}]:[]):[]}
async function bounded(response:Response,limit:number){
 if(!response.body)throw Error('empty')
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let size=0
 try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>limit){await reader.cancel();throw Error('size')}chunks.push(part.value)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}return bytes
}
// The upstream desk fails intermittently. One immediate retry, never for a definite 404.
async function read(path:string,fetcher:typeof fetch){
 try{return await readOnce(path,fetcher)}catch(error){if(error instanceof Error&&error.message==='missing')throw error;return readOnce(path,fetcher)}
}
async function readOnce(path:string,fetcher:typeof fetch){
 const response=await fetcher('https://westpapua.watch/api/'+path,{headers:{accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(8000)})
 if(!response.ok)throw Error(response.status===404?'missing':'upstream')
 if(!response.headers.get('content-type')?.includes('json'))throw Error('format')
 return JSON.parse(new TextDecoder().decode(await bounded(response,524288)))
}

async function fallbackSnapshotResponse(
 snapshotStore:NewsSnapshotStore|undefined,
 scopeKey:string,
 limit:number,
 page:number,
):Promise<Response|null>{
 if(!snapshotStore)return null
 try{
  const snap=await snapshotStore.read(scopeKey)
  if(!snap||!snap.payload.items.length)return null
  const feed:NewsFeed={
   ...snap.payload,
   source,
   items:snap.payload.items.slice(0,limit),
   available:true,
   stale:true,
   fetchedAt:snap.fetchedAt,
   pagination:snap.payload.pagination?{...snap.payload.pagination,page,pageSize:limit}:undefined,
  }
  return Response.json(feed,{headers:staleHeaders})
 }catch{return null}
}

function buildDirectPlaceOptions(items:readonly NewsItem[]):{slug:string;name:string}[]{
 const map=new Map<string,string>()
 for(const item of items){
  for(const p of item.places??[]){
   if(p.slug&&p.name&&!map.has(p.slug))map.set(p.slug,p.name)
  }
 }
 return [...map.entries()]
  .map(([slug,name])=>({slug,name}))
  .sort((a,b)=>a.name.localeCompare(b.name,'id'))
}

function directItemToStory(item:NewsItem):NewsStory{
 const publisher=item.outlets?.[0]||canonicalPublisher(item.url)||'Sumber'
 const validUrl=https(item.url)
 return {
  ...item,
  sourceCount:Math.max(1,item.sourceCount||item.outlets?.length||1),
  keyPoints:[],
  sources:validUrl?[{title:item.title,url:validUrl,publisher,summary:item.summary.slice(0,1000)}]:[],
 }
}

async function findCachedStory(snapshotStore:NewsSnapshotStore|undefined,id:string):Promise<NewsItem|null>{
 if(!snapshotStore)return null
 try{
  if(snapshotStore.findStory){
   const hit=await snapshotStore.findStory(id)
   if(hit)return hit
  }
  const snap=await snapshotStore.read('desk=focus&place=&page=1')
  return snap?.payload.items.find(it=>it.id===id)??null
 }catch{return null}
}

export async function publicNews(
 fetcher:typeof fetch=fetch,
 input=new URLSearchParams(),
 snapshotStore?:NewsSnapshotStore,
 options?:PublicNewsOptions,
){
 let query:URLSearchParams
 try{query=newsQuery(input)}catch{return unavailable('invalid',400)}
 const limit=Number(query.get('limit'))
 const page=Number(query.get('page')??1)
 const placeFilter=(query.get('place')??'').toLowerCase()
 const scopeKey=newsSnapshotScopeKey(query)
 const tryDirectPack=async():Promise<NewsItem[]>=>{
  if(!options?.directPack)return []
  try{return await options.directPack()}catch{return []}
 }
 const directFallbackResponse=async(fetchedAt:string):Promise<Response|null>=>{
  const rawDirect=await tryDirectPack()
  if(!rawDirect.length)return null
  const direct=rawDirect.map(item=>item.places?.length?item:{...item,places:extractDirectPlaces(item)})
  const placeOptions=buildDirectPlaceOptions(direct)
  const filtered=placeFilter
   ?direct.filter(item=>item.places.some(p=>p.slug.toLowerCase()===placeFilter||p.name.toLowerCase().replace(/\s+/g,'-')===placeFilter))
   :direct
  const capped=enforcePluralKabarCap(filtered,Math.max(limit,page*limit))
  const start=(page-1)*limit
  const items=capped.slice(start,start+limit)
  const hasMore=filtered.length>page*limit
  const feed:NewsFeed={
   source,items,available:true,fetchedAt,
   selection:{desk:query.get('desk')??'focus',place:query.get('place')??'',total:filtered.length},
   pagination:{page,pageSize:limit,hasMore,nextPage:hasMore&&page<10000?page+1:null},
   placeOptions,
  }
  if(snapshotStore){
   try{
    await snapshotStore.write(scopeKey,{...feed,items:filtered.length?filtered:direct},fetchedAt)
    if(scopeKey!=='desk=focus&place=&page=1'){
     await snapshotStore.write('desk=focus&place=&page=1',{...feed,items:direct},fetchedAt)
    }
   }catch{/* snapshot write never blocks live news */}
  }
  return Response.json(feed,{headers})
 }
 if(options?.standalone===true&&options?.directPack){
  const direct=await directFallbackResponse(new Date().toISOString())
  if(direct)return direct
  const cached=await fallbackSnapshotResponse(snapshotStore,scopeKey,limit,page)
  if(cached)return cached
  return unavailable()
 }
 try{
  const data=await read('current?'+query,fetcher)
  if(data?.engine===false||data?.available===false){
   const direct=await directFallbackResponse(new Date().toISOString())
   if(direct)return direct
   const cached=await fallbackSnapshotResponse(snapshotStore,scopeKey,limit,page)
   if(cached)return cached
   return unavailable('upstream')
  }
  if(!Array.isArray(data.items)){
   const direct=await directFallbackResponse(new Date().toISOString())
   if(direct)return direct
   const cached=await fallbackSnapshotResponse(snapshotStore,scopeKey,limit,page)
   if(cached)return cached
   return unavailable('shape')
  }
  const rawItems:NewsItem[]=[],seen=new Set<string>()
  for(const r of data.items.slice(0,24)){
   const id=String(r?.id??''),title=text(r?.title?.id||r?.title?.en)
   if(!idOK(id)||!title||seen.has(id))continue
   seen.add(id)
   const itemPlaces=places(r.places)
   const summary=text(r.summary?.id||r.summary?.en,2400)
   if(!isRegionRelevant({title,summary,places:itemPlaces}))continue
   const image=['approved','attributed_external'].includes(r.image?.rights_status)&&imageURL(r.image?.url)
   const imageCredit=image?text(r.image?.credit,150):''
   const outlets=extractOutlets(r as Record<string,unknown>,imageCredit)
   rawItems.push({
    id,title,url:'https://westpapua.watch/story/?id='+id,
    publishedAt:date(r.latest_report_at),
    sourceCount:Number.isSafeInteger(r.source_count)&&r.source_count>0?Math.min(r.source_count,10000):0,
    summary,image:image?await imageRef(id,image):null,imageCredit,places:itemPlaces,
    ...(outlets.length?{outlets}:{}),
   })
  }
  let clustered=clusterNewsItems(rawItems)
  // If upstream returned only state-media items (or empty), blend in direct plural pack stories.
  const onlyState=clustered.length>0&&clustered.every(isStateMediaOnly)
  if((!clustered.length||onlyState)&&options?.directPack){
   const direct=await tryDirectPack()
   if(direct.length){
    clustered=clusterNewsItems([...clustered,...direct])
   }
  }
  if(!clustered.length){
   const cached=await fallbackSnapshotResponse(snapshotStore,scopeKey,limit,page)
   if(cached)return cached
  }
  const items=enforcePluralKabarCap(clustered,limit)
  const hasMore=data.pagination?.has_more===true
  const placeOptions=Array.isArray(data.place_options)
   ?data.place_options.slice(0,64)
     .flatMap((p:Record<string,unknown>)=>typeof p?.slug==='string'&&/^[-a-z0-9]{1,100}$/.test(p.slug)&&text(p.name)?[{slug:p.slug,name:text(p.name,100)}]:[])
     .filter(isRegionPlaceOption)
   :[]
  const fetchedAt=new Date().toISOString()
  const feed:NewsFeed={
   source,
   items,
   available:true,
   fetchedAt,
   selection:{desk:query.get('desk')??'focus',place:query.get('place')??'',total:Number.isSafeInteger(data.selection?.total)&&data.selection.total>=0?data.selection.total:null},
   pagination:{page,pageSize:limit,hasMore,nextPage:hasMore&&page<10000?page+1:null},
   placeOptions,
  }
  if(clustered.length&&snapshotStore){
   try{await snapshotStore.write(scopeKey,{...feed,items:clustered},fetchedAt)}catch{/* snapshot write never blocks live news */}
  }
  return Response.json(feed,{headers})
 }catch{
  const direct=await directFallbackResponse(new Date().toISOString())
  if(direct)return direct
  const cached=await fallbackSnapshotResponse(snapshotStore,scopeKey,limit,page)
  if(cached)return cached
  return unavailable()
 }
}
export async function publicStory(
 id:string,
 fetcher:typeof fetch=fetch,
 snapshotStore?:NewsSnapshotStore,
 options?:{standalone?:boolean},
){
 if(!idOK(id))return unavailable('invalid',404)
 const cached=await findCachedStory(snapshotStore,id)
 if(options?.standalone){
  return cached?Response.json(directItemToStory(cached),{headers}):unavailable('missing',404)
 }
 if(cached&&!cached.url.startsWith('https://westpapua.watch/')){
  return Response.json(directItemToStory(cached),{headers})
 }
 try{
  const data=await read('development/'+id,fetcher),d=data.development
  if(!d||String(d.id)!==id||d.status!=='published')return unavailable('missing',404)
  const articles=Array.isArray(data.articles)?data.articles.slice(0,24):[]
  const sources:NewsStory['sources']=articles.flatMap((a:Record<string,unknown>)=>{
   const url=https(a.canonical_url)
   if(!url)return []
   const publisher=canonicalPublisher(a.publisher)||canonicalPublisher(url)||text(a.publisher,120)
   return [{title:text(a.title),url,publisher,summary:text(a.packet_summary||a.summary,1000)}]
  })
  const image=articles.find((a:Record<string,unknown>)=>imageURL(a.image_url))
  const points=data.synthesis?.key_points?.id||data.synthesis?.key_points?.en
  const outlets=dedupeOutlets(sources.map(s=>s.publisher))
  const story:NewsStory={id,title:text(d.title_id||d.title_en),summary:text(d.summary_id||d.summary_en,12000),url:'https://westpapua.watch/story/?id='+id,publishedAt:date(articles[0]?.published_at)||date(d.updated_at),sourceCount:outlets.length||new Set(sources.map(s=>s.publisher).filter(Boolean)).size,image:image?await imageRef(id,imageURL(image.image_url)!):null,imageCredit:image?text(image.image_credit,150):'',places:places(data.places),...(outlets.length?{outlets}:{}),keyPoints:Array.isArray(points)?points.slice(0,8).map(p=>text(p,800)).filter(Boolean):[],sources}
  return Response.json(story,{headers})
 }catch{
  if(cached)return Response.json(directItemToStory(cached),{headers:staleHeaders})
  return unavailable()
 }
}
export async function publicNewsImage(
 id:string,
 fetcher:typeof fetch=fetch,
 imageFetcher:typeof fetch=fetch,
 asset:string|null=null,
 imageCache?:NewsImageCacheStore,
 options?:{standalone?:boolean},
){
 if(!idOK(id)||(asset!==null&&!/^[a-f0-9]{24}$/.test(asset)))return unavailable('invalid',404)
 const cacheKey=asset?`${id}:${asset}`:id
 const cachedFallback=async():Promise<Response|null>=>{
  if(!imageCache)return null
  try{
   const hit=await imageCache.read(cacheKey)
   if(!hit)return null
   return new Response(hit.bytes as unknown as BodyInit,{headers:{...headers,'content-type':hit.contentType,'cache-control':'public, max-age=3600, s-maxage=86400','content-security-policy':"default-src 'none'",'referrer-policy':'no-referrer','x-etnos-image-cache':'hit'}})
  }catch{return null}
 }
 if(options?.standalone){
  return (await cachedFallback())??unavailable('image',404)
 }
 try{
  const data=await read('development/'+id,fetcher)
  if(String(data.development?.id)!==id||data.development?.status!=='published')return (await cachedFallback())??unavailable('missing',404)
  const articles=Array.isArray(data.articles)?data.articles.slice(0,24):[]
  let url:string|null=null
  for(const article of articles){const candidate=imageURL(article.image_url);if(candidate&&(!asset||(await imageRef(id,candidate)).endsWith('='+asset))){url=candidate;break}}
  if(!url)return (await cachedFallback())??unavailable('image',404)
  const response=await imageFetcher(url,{redirect:'manual',headers:{accept:'image/jpeg,image/png,image/webp'},signal:AbortSignal.timeout(8000)})
  const type=response.headers.get('content-type')?.split(';')[0].trim()
  if(!response.ok||!['image/jpeg','image/png','image/webp'].includes(type??''))return (await cachedFallback())??unavailable('image',404)
  const bytes=await bounded(response,2097152)
  const valid=type==='image/jpeg'
   ?bytes.byteLength>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255
   :type==='image/png'
    ?bytes.byteLength>=8&&bytes.slice(0,8).join(',')==='137,80,78,71,13,10,26,10'
    :bytes.byteLength>=12&&new TextDecoder().decode(bytes.slice(0,4))==='RIFF'&&new TextDecoder().decode(bytes.slice(8,12))==='WEBP'
  if(!valid)return (await cachedFallback())??unavailable('image',404)
  if(imageCache){
   try{await imageCache.write(cacheKey,{contentType:type!,bytes})}catch{/* image cache write never fails response */}
  }
  return new Response(bytes,{headers:{...headers,'content-type':type!,'cache-control':'public, max-age=3600, s-maxage=86400','content-security-policy':"default-src 'none'",'referrer-policy':'no-referrer'}})
 }catch{return (await cachedFallback())??unavailable('image',404)}
}
