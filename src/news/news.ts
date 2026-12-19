/** Optional, bounded public-news port. Forum credentials and queries never cross it. */
import tanahPapua from '../catalogues/tanah-papua.json' with {type:'json'}

export type NewsPlace={name:string;slug:string;latitude:number|null;longitude:number|null}
export type NewsItem={id:string;title:string;url:string;publishedAt:string|null;sourceCount:number;summary:string;image:string|null;imageCredit:string;places:NewsPlace[];outlets?:string[]}
export type NewsFeed={source:{name:string;url:string};items:NewsItem[];available:boolean;selection?:{desk:string;place:string;total:number|null};pagination?:{page:number;pageSize:number;hasMore:boolean;nextPage:number|null};placeOptions?:{slug:string;name:string}[]}
export type NewsStory=NewsItem & {keyPoints:string[];sources:{title:string;url:string;publisher:string;summary:string}[]}
// The upstream desk is an internal supplier; readers see ETNOS's own news pages and the original publishers.
const source={name:'ETNOS',url:'/news'}
const headers={'cache-control':'public, max-age=300, s-maxage=1800','x-content-type-options':'nosniff'}
const unavailable=(state='unavailable',status=503)=>Response.json({source,items:[],available:false},{status,headers:{...headers,'cache-control':'no-store','x-etnos-news-state':state}})
const text=(x:unknown,max=300)=>typeof x==='string'?x.trim().slice(0,max):''
const date=(x:unknown)=>typeof x==='string'&&Number.isFinite(Date.parse(x))?new Date(x).toISOString():null
const idOK=(id:string)=>/^\d{1,12}$/.test(id)
function https(x:unknown){try{const u=new URL(String(x));return u.protocol==='https:'&&!u.username&&!u.password&&!u.port?u.href:null}catch{return null}}
// Fixed publisher CDNs, not a general URL proxy. No cookies, redirects, SVG or HTML.
const imageHosts=new Set(['img.antaranews.com','cdn.antaranews.com','video.antaranews.com','jubi.id','suarapapua.com','westpapua.watch'])
function imageURL(x:unknown){const url=https(x);return url&&imageHosts.has(new URL(url).hostname)?url:null}
const desks=new Set(['focus','rights','land','politics','regional','all'])

// Active Bioregional Pack gazetteer (Tanah Papua): bounds, place/region titles, slugs, and regional terms.
const BOUNDS=tanahPapua.bounds
const PAPUA_SLUGS=new Set<string>()
const PAPUA_TERMS=new Set<string>([
 'papua','jayapura','sentani','timika','wamena','sorong','manokwari','nabire','merauke','biak','fakfak','kaimana',
 'paniai','mimika','asmat','jayawijaya','raja ampat','yapen','serui','dogiyai','deiyai','intan jaya','yahukimo',
 'nduga','puncak','sarmi','keerom','mamberamo','maybrat','tambrauw','arfak','bintuni','wondama','supiori','waropen',
 'mappi','boven digoel','lanny jaya','tolikara','yalimo','pegunungan bintang','mee pago','meepago','la pago','lapago',
 'ha anim','anim ha','saireri','domberai','bomberai','mamta','tabi','cenderawasih','grasberg','freeport','otsus',
 'mrp','dprp','uncen','unipa','persipura','west papua','tanah papua','noken','enagotadi','enarotali','sugapa','ilaga',
 'dekai','oxibil','oksibil','kenyam','agats','tanah merah','kepi','teminabuan','aimas','waisai','fefa','ransiki',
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
 'flores','lembata','ntt','nusa tenggara timur','kupang','ende','maumere','sikka','manggarai','labuan bajo',
 'alor','rote','sabu','sumba','belu','atambua','larantuka','adonara','solor','ntb','nusa tenggara barat',
 'lombok','sumbawa','bima','mataram','bali','denpasar','aceh','banda aceh','medan','sumatera','sumatra',
 'riau','jambi','bengkulu','lampung','palembang','padang','batam','bangka belitung','jawa barat','jawa tengah',
 'jawa timur','bandung','surabaya','semarang','yogyakarta','surakarta','malang','banten','kalimantan',
 'balikpapan','samarinda','banjarmasin','pontianak','palangkaraya','sulawesi','makassar','manado','palu',
 'kendari','gorontalo','mamuju','maluku utara','ternate','tidore','halmahera','ambon','maluku tengah','buru','seram',
]
const escapeRegex=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
const PAPUA_RE=new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...PAPUA_TERMS].sort((a,b)=>b.length-a.length).map(escapeRegex).join('|')})(?![\\p{L}\\p{N}])`,'iu')
const OFF_REGION_RE=new RegExp(`(?<![\\p{L}\\p{N}])(?:${OFF_REGION_TERMS.map(escapeRegex).join('|')})(?![\\p{L}\\p{N}])`,'iu')

function inPapuaBounds(lat:number|null,lng:number|null):boolean{
 return lat!==null&&lng!==null&&lat>=BOUNDS.south&&lat<=BOUNDS.north&&lng>=BOUNDS.west&&lng<=BOUNDS.east
}

/** True when an item belongs to Tanah Papua (explicit Papua place/term/bounds) or carries no off-region signal.
 * Excludes off-region provinces/islands (e.g. Flores, Lembata, NTT) unless explicitly cross-tagged to Papua. */
export function isRegionRelevant(item:{title:string;summary?:string;places?:NewsPlace[]}):boolean{
 const hay=`${item.title} ${item.summary??''} ${(item.places??[]).map(p=>`${p.name} ${p.slug.replace(/-/g,' ')}`).join(' ')}`
 const hasPapuaPlace=(item.places??[]).some(p=>PAPUA_SLUGS.has(p.slug.toLowerCase())||inPapuaBounds(p.latitude,p.longitude))
 if(hasPapuaPlace||PAPUA_RE.test(hay))return true
 const hasCoords=(item.places??[]).some(p=>p.latitude!==null&&p.longitude!==null)
 if(hasCoords)return false
 if(OFF_REGION_RE.test(hay))return false
 return true
}

export function isRegionPlaceOption(option:{slug:string;name:string}):boolean{
 const slug=option.slug.toLowerCase(),hay=`${option.name} ${slug.replace(/-/g,' ')}`
 if(PAPUA_SLUGS.has(slug)||PAPUA_RE.test(hay))return true
 return !OFF_REGION_RE.test(hay)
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
 const out=new Set<string>()
 const push=(v:unknown)=>{
  const s=text(v,60).replace(/^(?:foto|dok\.?|sumber|ilustrasi)\s*[:/-]\s*/i,'').trim()
  if(s&&s.length>=2&&!/^https?:\/\//i.test(s))out.add(s)
 }
 if(Array.isArray(r.outlets))for(const o of r.outlets.slice(0,8))push(o)
 if(Array.isArray(r.publishers))for(const o of r.publishers.slice(0,8))push(o)
 if(Array.isArray(r.sources))for(const o of r.sources.slice(0,8))push(typeof o==='string'?o:(o as Record<string,unknown>)?.publisher)
 if(credit)push(credit)
 return [...out].slice(0,6)
}
/** Collapses duplicate/overlapping items covering the same story into 1 lead card with merged outlet pills. */
export function clusterNewsItems(items:readonly NewsItem[]):NewsItem[]{
 const clusters:Array<{lead:NewsItem;tokens:Set<string>;outlets:Set<string>;places:Map<string,NewsPlace>}>=[]
 for(const item of items){
  const tokens=storyTokens(item.title)
  const hit=clusters.find(c=>sameStory(c.lead,item,c.tokens,tokens))
  if(!hit){
   const places=new Map<string,NewsPlace>()
   for(const p of item.places)places.set(p.slug||p.name.toLowerCase(),p)
   clusters.push({lead:{...item},tokens,outlets:new Set(item.outlets??[]),places})
   continue
  }
  for(const o of item.outlets??[])hit.outlets.add(o)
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
  ...(c.outlets.size?{outlets:[...c.outlets].slice(0,6)}:{}),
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
export async function publicNews(fetcher:typeof fetch=fetch,input=new URLSearchParams()){
 let query:URLSearchParams
 try{query=newsQuery(input)}catch{return unavailable('invalid',400)}
 try{
  const data=await read('current?'+query,fetcher)
  if(!Array.isArray(data.items))return unavailable('shape')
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
  const items=clusterNewsItems(rawItems).slice(0,Number(query.get('limit')))
  const page=Number(query.get('page')??1),hasMore=data.pagination?.has_more===true
  const placeOptions=Array.isArray(data.place_options)
   ?data.place_options.slice(0,64)
     .flatMap((p:Record<string,unknown>)=>typeof p?.slug==='string'&&/^[-a-z0-9]{1,100}$/.test(p.slug)&&text(p.name)?[{slug:p.slug,name:text(p.name,100)}]:[])
     .filter(isRegionPlaceOption)
   :[]
  return Response.json({source,items,available:true,selection:{desk:query.get('desk')??'focus',place:query.get('place')??'',total:Number.isSafeInteger(data.selection?.total)&&data.selection.total>=0?data.selection.total:null},pagination:{page,pageSize:Number(query.get('limit')),hasMore,nextPage:hasMore&&page<10000?page+1:null},placeOptions} satisfies NewsFeed,{headers})
 }catch{return unavailable()}
}
export async function publicStory(id:string,fetcher:typeof fetch=fetch){
 if(!idOK(id))return unavailable('invalid',404)
 try{
  const data=await read('development/'+id,fetcher),d=data.development
  if(!d||String(d.id)!==id||d.status!=='published')return unavailable('missing',404)
  const articles=Array.isArray(data.articles)?data.articles.slice(0,24):[]
  const sources:NewsStory['sources']=articles.flatMap((a:Record<string,unknown>)=>{const url=https(a.canonical_url);return url?[{title:text(a.title),url,publisher:text(a.publisher,120),summary:text(a.packet_summary||a.summary,1000)}]:[]})
  const image=articles.find((a:Record<string,unknown>)=>imageURL(a.image_url))
  const points=data.synthesis?.key_points?.id||data.synthesis?.key_points?.en
  const outlets=[...new Set(sources.map(s=>s.publisher).filter(Boolean))].slice(0,6)
  const story:NewsStory={id,title:text(d.title_id||d.title_en),summary:text(d.summary_id||d.summary_en,12000),url:'https://westpapua.watch/story/?id='+id,publishedAt:date(articles[0]?.published_at)||date(d.updated_at),sourceCount:new Set(sources.map(s=>s.publisher)).size,image:image?await imageRef(id,imageURL(image.image_url)!):null,imageCredit:image?text(image.image_credit,150):'',places:places(data.places),...(outlets.length?{outlets}:{}),keyPoints:Array.isArray(points)?points.slice(0,8).map(p=>text(p,800)).filter(Boolean):[],sources}
  return Response.json(story,{headers})
 }catch{return unavailable()}
}
export async function publicNewsImage(id:string,fetcher:typeof fetch=fetch,imageFetcher:typeof fetch=fetch,asset:string|null=null){
 if(!idOK(id)||(asset!==null&&!/^[a-f0-9]{24}$/.test(asset)))return unavailable('invalid',404)
 try{
  const data=await read('development/'+id,fetcher)
  if(String(data.development?.id)!==id||data.development?.status!=='published')return unavailable('missing',404)
  const articles=Array.isArray(data.articles)?data.articles.slice(0,24):[]
  let url:string|null=null
  for(const article of articles){const candidate=imageURL(article.image_url);if(candidate&&(!asset||(await imageRef(id,candidate)).endsWith('='+asset))){url=candidate;break}}
  if(!url)return unavailable('image',404)
  const response=await imageFetcher(url,{redirect:'manual',headers:{accept:'image/jpeg,image/png,image/webp'},signal:AbortSignal.timeout(8000)})
  const type=response.headers.get('content-type')?.split(';')[0].trim()
  if(!response.ok||!['image/jpeg','image/png','image/webp'].includes(type??''))return unavailable('image',404)
  const bytes=await bounded(response,2097152)
  const valid=type==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:type==='image/png'?bytes.slice(0,8).join(',')==='137,80,78,71,13,10,26,10':new TextDecoder().decode(bytes.slice(0,4))==='RIFF'&&new TextDecoder().decode(bytes.slice(8,12))==='WEBP'
  if(!valid)return unavailable('image',404)
  return new Response(bytes,{headers:{...headers,'content-type':type!,'cache-control':'public, max-age=3600, s-maxage=86400','content-security-policy':"default-src 'none'",'referrer-policy':'no-referrer'}})
 }catch{return unavailable('image',404)}
}
