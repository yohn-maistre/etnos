import backend,{StrataNode,ResidentAuthority,ModelGateway} from './worker.ts'
import {json} from './core/api.ts'
import {publicNews,publicStory,publicNewsImage,newsQuery,type NewsFeed,type NewsImageCacheRecord} from './news/news.ts'
import {fetchDirectKabarPack} from './news/kabar-pack.ts'
import {publicQuakes} from './knowledge/ambient.ts'
import {publicLiterature,literatureQuery} from './knowledge/literature.ts'
import {catalogue} from './knowledge/catalogue.ts'
import {etnosEnv} from './core/env.ts'
import {publicVideo} from './posts/video.ts'
import {publicLinkPreview,previewURL} from './posts/link-preview.ts'
import {resolveShare,shareTags,articleHTML,articleLD,escapeMeta} from './posts/share.ts'
import {dispatchSubdomain} from './situs/situs-dispatch.ts'
import {SITUS_CSS,SITUS_STYLE_VERSION} from './situs/situs-style.ts'
import {SITUS_STYLE_PATH} from './situs/situs-render.ts'
import {cachedPublicApi,purgeAfterWrite} from './core/edge-cache.ts'
import {effectiveEnv,nodeModels,type ModelEnv} from './aksara/models.ts'
import {callPlantNet} from './knowledge/saluran.ts'
import {Fault} from './core/core.ts'
import type {RpcAuthMeta} from './worker.ts'
export {StrataNode,ResidentAuthority,ModelGateway}
function rpcMeta(request:Request):RpcAuthMeta{
  return {
    url:request.url,
    method:request.method,
    ...(request.headers.has('cookie')?{cookie:request.headers.get('cookie')!}:{}),
    ...(request.headers.has('authorization')?{authorization:request.headers.get('authorization')!}:{}),
    ...(request.headers.has('origin')?{origin:request.headers.get('origin')!}:{}),
    ...(request.headers.has('sec-fetch-site')?{secFetchSite:request.headers.get('sec-fetch-site')!}:{}),
  }
}
type WebEnv=Cloudflare.Env & {ASSETS:Fetcher;WATCH_NEWS?:Fetcher;IDENTITY_HOST?:Fetcher;ETNOS_SITUS_SUBDOMAINS?:string;STRATA_SITUS_SUBDOMAINS?:string}
const legacyOrigin='https://strata-preview.giyaibo.workers.dev'
const edgeCache=()=> (caches as unknown as {default:Cache}).default
async function boundedJSON(response:Response){
  if(!response.ok||!response.body)throw Error('Unavailable public preview')
  const reader=response.body.getReader(),parts:Uint8Array[]=[];let size=0
  try{while(true){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>2097152)throw Error('Preview too large');parts.push(part.value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length}return JSON.parse(new TextDecoder().decode(bytes))
}
/** A Situs page has no script at all; images, fonts and its one stylesheet come from the same host. The editor
 * on the lembaga page shows the preview in a frame, so the page may be framed by its own origin only. */
const SITUS_CSP="default-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"
function situsHeaders(response:Response){
  const headers=new Headers(response.headers)
  headers.set('content-security-policy',SITUS_CSP);headers.set('x-content-type-options','nosniff');headers.set('permissions-policy','camera=(), microphone=(), geolocation=()')
  return new Response(response.body,{status:response.status,headers})
}
const situsMissing=()=>situsHeaders(new Response('<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Situs tidak ditemukan</title><link rel="stylesheet" href="'+SITUS_STYLE_PATH+'?v='+SITUS_STYLE_VERSION+'"><main class="wrap plain-title"><h1>Situs tidak ditemukan</h1><p class="meta">Alamat ini belum dipakai, atau situsnya belum diterbitkan.</p></main></html>',{status:404,headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}}))
const situsStyle=()=>situsHeaders(new Response(SITUS_CSS,{headers:{'content-type':'text/css; charset=utf-8','cache-control':'public, max-age=86400'}}))
export default {
  async fetch(request:Request,env:WebEnv):Promise<Response>{
    const url=new URL(request.url),config=etnosEnv(env)
    // Moving to a new Cloudflare account: the node is restored before DNS points at it, so the restore call may
    // arrive on the Worker's workers.dev name. It carries the one-time restore token, which the node checks.
    if(url.pathname==='/v1/ops/restore'&&request.method==='POST'&&request.headers.get('authorization')?.startsWith('Bearer ')&&url.origin!==config.ETNOS_ORIGIN&&url.hostname.endsWith('.workers.dev'))
      return backend.fetch(new Request(config.ETNOS_ORIGIN+'/v1/ops/restore',request),env)
    // <name>.etnos.space and custom domains for Situs and handles: off unless ETNOS_SITUS_SUBDOMAINS=on.
    if(url.origin!==config.ETNOS_ORIGIN){
      const anonymous=(path:string)=>backend.fetch(new Request(config.ETNOS_ORIGIN+path),env)
      const sub=await dispatchSubdomain(request,{
        enabled:config.ETNOS_SITUS_SUBDOMAINS==='on',zone:new URL(config.ETNOS_ORIGIN).hostname,origin:config.ETNOS_ORIGIN,
        identity:env.IDENTITY_HOST?r=>env.IDENTITY_HOST!.fetch(r):undefined,
        page:async (name,opts)=>{const q=new URLSearchParams({alamat:'sub'});if(opts?.subpath)q.set('sub',opts.subpath);if(opts?.lang==='en')q.set('lang','en');const r=await anonymous('/v1/situs/'+name+'/page?'+q.toString());return r.ok?situsHeaders(r):null},
        lembaga:async name=>{try{return (await boundedJSON(await anonymous('/v1/situs/'+name))).groupId as string}catch{return null}},
        customHost:{
          lookup:async host=>{try{return await boundedJSON(await anonymous('/v1/situs-host/'+encodeURIComponent(host))) as {groupId:string;published:boolean}}catch{return null}},
          page:async (host,opts)=>{const q=new URLSearchParams();if(opts?.subpath)q.set('sub',opts.subpath);if(opts?.lang==='en')q.set('lang','en');const qs=q.toString();const r=await anonymous('/v1/situs-host/'+encodeURIComponent(host)+'/page'+(qs?'?'+qs:''));return r.ok?situsHeaders(r):null},
        },
        css:situsStyle,
        asset:path=>env.ASSETS.fetch(new Request(config.ETNOS_ORIGIN+path)),
        image:path=>anonymous(path),
      })
      if(sub)return sub
    }
    if(url.origin!==config.ETNOS_ORIGIN){
      // The old origin remains a browser-local vault recovery surface only.
      // Never redirect writes or OAuth callbacks with transient credentials.
      if(url.origin!==legacyOrigin || config.ETNOS_ORIGIN!=='https://etnos.space')return json(400,{error:'Unexpected host'})
      if(request.method!=='GET' && request.method!=='HEAD')return json(405,{error:'Use the canonical origin'})
      const recovery=url.pathname==='/recover-messages' || /^\/assets\/[A-Za-z0-9_.-]+$/.test(url.pathname)
      if(!recovery){
        const location=/^\/(auth|oauth)(\/|$)/.test(url.pathname)?config.ETNOS_ORIGIN+'/login':config.ETNOS_ORIGIN+url.pathname+url.search
        return new Response(null,{status:302,headers:{location,'cache-control':'no-store','referrer-policy':'no-referrer'}})
      }
      const response=await env.ASSETS.fetch(request),headers=new Headers(response.headers)
      headers.set('cache-control','no-store');headers.set('referrer-policy','no-referrer');headers.set('x-content-type-options','nosniff')
      headers.set('content-security-policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'none'")
      return new Response(response.body,{status:response.status,headers})
    }
    if(['/mcp','/auth.md','/llms.txt','/agents/token','/.well-known/oauth-protected-resource/mcp','/.well-known/oauth-authorization-server/agents'].includes(url.pathname))return backend.fetch(request,env)
    if(['/v1/link-preview','/v1/link-preview/image'].includes(url.pathname)){
      if(request.method!=='GET')return json(405,{error:'Method not allowed'})
      let target:string;try{target=previewURL(url.searchParams.get('url')??'')}catch{return json(404,{error:'Preview unavailable'})}
      const key=new Request(url.origin+url.pathname+'?url='+encodeURIComponent(target)),cached=await edgeCache().match(key)
      if(cached)return cached
      const response=await publicLinkPreview(target,url.pathname.endsWith('/image'))
      if(response.ok)await edgeCache().put(key,response.clone())
      return response
    }
    const videoRoute=url.pathname.match(/^\/v1\/video-preview\/(youtube|vimeo)\/([A-Za-z0-9_-]{6,12})(\/image)?$/)
    if(videoRoute){
      if(request.method!=='GET')return json(405,{error:'Method not allowed'})
      const key=new Request(url.origin+url.pathname),cached=await edgeCache().match(key)
      if(cached)return cached
      const response=await publicVideo(videoRoute[1],videoRoute[2],Boolean(videoRoute[3]))
      if(response.ok)await edgeCache().put(key,response.clone())
      return response
    }
    if(url.pathname==='/v1/ambient/quakes'){
      if(request.method!=='GET')return json(405,{error:'Method not allowed'})
      const bounds=catalogue(config.ETNOS_CATALOGUE).catalogue.bounds
      if(!bounds)return json(404,{error:'Not found'})
      const key=new Request(url.origin+url.pathname),cached=await edgeCache().match(key)
      if(cached)return cached
      const response=await publicQuakes(bounds)
      if(response.ok)await edgeCache().put(key,response.clone())
      return response
    }
    const literatureRoute=url.pathname.match(/^\/v1\/literature\/([-a-z0-9]{1,100})$/)
    if(literatureRoute){
      if(request.method!=='GET')return json(405,{error:'Method not allowed'})
      const key=new Request(url.origin+url.pathname+'?v=2'),cached=await edgeCache().match(key)
      if(cached)return cached
      // An anonymous read: only a label the public can see gets a search.
      let label:{slug:string;title:string;kind:string;facet?:string}
      try{label=await boundedJSON(await backend.fetch(new Request(config.ETNOS_ORIGIN+'/v1/contexts/'+literatureRoute[1]),env))}catch{return json(404,{error:'Not found'})}
      const query=literatureQuery(label,catalogue(config.ETNOS_CATALOGUE).catalogue)
      if(!query)return json(404,{error:'Not found'})
      const apiKey=await env.STRATA.getByName(config.ETNOS_NODE).serviceKey('openalex').catch(()=>(env as {OPENALEX_API_KEY?:string}).OPENALEX_API_KEY)
      const response=await publicLiterature(query,apiKey)
      if(response.ok)await edgeCache().put(key,response.clone())
      return response
    }
    const newsRoute=url.pathname.match(/^\/v1\/news(?:\/(\d{1,12})(\/image)?)?$/)
    if(newsRoute){
      if(request.method!=='GET')return json(405,{error:'Method not allowed'})
      let query=''
      if(!newsRoute[1]){try{query='?'+newsQuery(url.searchParams)}catch{return json(400,{error:'Invalid news filters'})}}
      else if(newsRoute[2]&&url.searchParams.has('asset')){const asset=url.searchParams.get('asset')!;if(!/^[a-f0-9]{24}$/.test(asset))return json(404,{error:'Image unavailable'});query='?asset='+asset}
      const key=new Request(url.origin+url.pathname+query),cached=await edgeCache().match(key)
      if(cached)return cached
      const upstream:typeof fetch=async(input,options)=>{
        if(!env.WATCH_NEWS)return fetch(input,options)
        const target=new URL(String(input))
        try { const response=await env.WATCH_NEWS.fetch(new Request('https://watch.internal'+target.pathname.replace(/^\/api/,'')+target.search,{headers:{accept:'application/json'},signal:options?.signal}));if(response.ok)return response } catch { /* fixed public read fallback */ }
        return fetch(input,options)
      }
      const stub=env.STRATA.getByName(config.ETNOS_NODE)
      const snapshotStore={
        read:(scopeKey:string)=>stub.readNewsSnapshot(scopeKey).catch(()=>null),
        write:(scopeKey:string,payload:NewsFeed,fetchedAt:string)=>stub.writeNewsSnapshot(scopeKey,payload,fetchedAt).catch(()=>{}),
      }
      const imageCache={
        read:(cacheKey:string)=>stub.readNewsImageCache(cacheKey).catch(()=>null),
        write:(cacheKey:string,rec:NewsImageCacheRecord)=>stub.writeNewsImageCache(cacheKey,rec).catch(()=>{}),
      }
      const directPack=async()=>{
        const srcs=await stub.listEnabledKabarSources().catch(()=>[])
        return fetchDirectKabarPack(fetch,srcs.length?srcs:undefined,{imageCache})
      }
      const standalone=!env.WATCH_NEWS
      const response=newsRoute[2]
        ?await publicNewsImage(newsRoute[1],upstream,fetch,url.searchParams.get('asset'),imageCache,{standalone})
        :newsRoute[1]
          ?await publicStory(newsRoute[1],upstream,snapshotStore,{standalone})
          :await publicNews(upstream,url.searchParams,snapshotStore,{directPack,standalone})
      if(response.ok)await edgeCache().put(key,response.clone())
      return response
    }
    if(url.pathname==='/sitemap.xml'){
      // Public pages only: the fixed sections and every public wiki page.
      const key=new Request(url.origin+'/sitemap.xml'),cached=await edgeCache().match(key)
      if(cached)return cached
      let wiki:{id:string;revision_id:string|null;draft?:number}[]=[]
      try{wiki=await boundedJSON(await backend.fetch(new Request(config.ETNOS_ORIGIN+'/v1/wiki'),env))}catch{wiki=[]}
      const paths=['/','/explore','/wiki','/news','/communities','/lini-masa',...wiki.filter(w=>w.revision_id&&!w.draft).map(w=>'/wiki/'+w.id)]
      const xml='<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+paths.map(p=>`<url><loc>${escapeMeta(new URL(p,config.ETNOS_ORIGIN).href)}</loc></url>`).join('')+'</urlset>'
      const response=new Response(xml,{headers:{'content-type':'application/xml; charset=utf-8','cache-control':'public, max-age=3600'}})
      await edgeCache().put(key,response.clone())
      return response
    }
    // Situs: a lembaga's own website, server-rendered from its published snapshot (src/situs/situs.ts).
    if(url.pathname===SITUS_STYLE_PATH)return situsStyle()
    const situsRoute=url.pathname.match(/^\/situs\/([a-z0-9-]{3,20})(?:\/(karya|pustaka|kontak))?\/?$/)
    if(situsRoute){
      if(request.method!=='GET'&&request.method!=='HEAD')return json(405,{error:'Method not allowed'})
      const draft=url.searchParams.get('versi')==='draf',headers=new Headers()
      // Only the draft is read as the signed-in reader (stewards); the published page is always an anonymous read.
      if(draft)for(const h of ['cookie','authorization'])if(request.headers.has(h))headers.set(h,request.headers.get(h)!)
      const q=new URLSearchParams()
      if(draft)q.set('versi','draf')
      if(situsRoute[2])q.set('sub',situsRoute[2])
      if(url.searchParams.get('lang')==='en')q.set('lang','en')
      const qs=q.toString()
      const r=await backend.fetch(new Request(config.ETNOS_ORIGIN+'/v1/situs/'+situsRoute[1]+'/page'+(qs?'?'+qs:''),{headers}),env)
      return r.ok?situsHeaders(r):situsMissing()
    }
    if(url.pathname==='/auth/me')return cachedPublicApi(request,edgeCache(),r=>backend.fetch(r,env))
    if(url.pathname==='/health'||/^\/(auth|oauth)(\/|$)/.test(url.pathname))return backend.fetch(request,env)
    const translateMatch=request.method==='POST'?url.pathname.match(/^\/v1\/posts\/([a-f0-9-]{36})\/translation$/):null
    if(translateMatch){
      const rawTrace=request.headers.get('x-etnos-trace')??''
      const traceId=/^[A-Za-z0-9_-]{8,32}$/.test(rawTrace)?rawTrace:crypto.randomUUID().replace(/-/g,'').slice(0,12)
      const withTrace=(res:Response)=>{const h=new Headers(res.headers);h.set('x-etnos-trace',traceId);return new Response(res.body,{status:res.status,headers:h})}
      let payload:{to?:unknown};try{payload=await request.json() as {to?:unknown}}catch{return withTrace(json(400,{error:'Invalid JSON'}))}
      const stub=env.STRATA.getByName(config.ETNOS_NODE)
      const meta=rpcMeta(request)
      const prep=await stub.prepareTranslationRpc(meta,translateMatch[1],payload?.to)
      if(!prep.ok)return withTrace(json(prep.status,{error:prep.error}))
      if('hit' in prep)return withTrace(json(200,{translation:prep.hit,fresh:false}))
      const models=nodeModels(effectiveEnv(env as unknown as ModelEnv,prep.modelSettings.stored,prep.modelSettings.choice))
      if(!models)return withTrace(json(503,{error:'No model is available'}))
      const t0=Date.now()
      let reply;try{reply=await models.chat(prep.chatRequest)}catch{return withTrace(json(503,{error:'The model did not answer'}))}
      const done=await stub.commitTranslationRpc(meta,prep.pending,reply,Date.now()-t0,traceId)
      if(!done.ok)return withTrace(json(done.status,{error:done.error}))
      return withTrace(json(200,{translation:done.translation,fresh:done.fresh}))
    }
    const plantMatch=request.method==='POST'?url.pathname.match(/^\/v1\/communities\/([a-f0-9-]{36})\/saluran\/plant-id$/):null
    if(plantMatch){
      const rawTrace=request.headers.get('x-etnos-trace')??''
      const traceId=/^[A-Za-z0-9_-]{8,32}$/.test(rawTrace)?rawTrace:crypto.randomUUID().replace(/-/g,'').slice(0,12)
      const withTrace=(res:Response)=>{const h=new Headers(res.headers);h.set('x-etnos-trace',traceId);return new Response(res.body,{status:res.status,headers:h})}
      let payload:{mediaId?:unknown;organ?:unknown};try{payload=await request.json() as {mediaId?:unknown;organ?:unknown}}catch{return withTrace(json(400,{error:'Invalid JSON'}))}
      const stub=env.STRATA.getByName(config.ETNOS_NODE)
      const meta=rpcMeta(request)
      const prep=await stub.preparePlantIdRpc(meta,plantMatch[1],payload)
      if(!prep.ok)return withTrace(json(prep.status,{error:prep.error}))
      const bytes=Uint8Array.from(atob(prep.bytesB64),c=>c.charCodeAt(0))
      let species;try{species=await callPlantNet(prep.key,bytes,prep.prepared.organ,fetch)}catch(e){return withTrace(json(e instanceof Fault?e.status:502,{error:e instanceof Fault?e.message:'Pl@ntNet gagal'}))}
      const done=await stub.commitPlantIdRpc(meta,plantMatch[1],{mediaId:prep.prepared.mediaId,postId:prep.prepared.postId},species)
      if(!done.ok)return withTrace(json(done.status,{error:done.error}))
      return withTrace(json(200,{species:done.species,claim:done.claim}))
    }
    if(/^\/v1(\/|$)/.test(url.pathname)){const response=await cachedPublicApi(request,edgeCache(),r=>backend.fetch(r,env));await purgeAfterWrite(request,response,edgeCache());return response}
    if(request.method!=='GET'&&request.method!=='HEAD')return json(405,{error:'Method not allowed'})
    const response=await env.ASSETS.fetch(request),headers=new Headers(response.headers)
    headers.set('x-content-type-options','nosniff');headers.set('referrer-policy','no-referrer')
    headers.set('permissions-policy','camera=(), microphone=(self), geolocation=()')
    if(headers.get('content-type')?.includes('text/html')){
      headers.set('cache-control','no-store')
      headers.set('content-security-policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://tiles.maps.eox.at https://elevation-tiles-prod.s3.amazonaws.com https://*.giphy.com https://media.tenor.com https://c.tenor.com; font-src 'self' data:; connect-src 'self' https://cloudflareinsights.com https://tiles.maps.eox.at https://elevation-tiles-prod.s3.amazonaws.com; worker-src 'self' blob:; frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com; media-src 'self' blob: https:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'")
      if(request.method==='GET'&&response.ok){
        // Deliberately construct new anonymous requests: even signed-in readers
        // receive the same public-only sharing projection as an external crawler.
        // Keep local DO RPC requests free of AbortSignal: this compatibility
        // date cannot serialize signals across RPC. These reads only query local SQL.
        const read=async(path:string)=>boundedJSON(await backend.fetch(new Request(config.ETNOS_ORIGIN+path),env))
        const shareStub=env.STRATA.getByName(config.ETNOS_NODE)
        const shareSnapshot={
          read:(scopeKey:string)=>shareStub.readNewsSnapshot(scopeKey).catch(()=>null),
          write:()=>{},
        }
        const newsRead:typeof fetch=async(input,options)=>{const target=new URL(String(input));if(env.WATCH_NEWS){try{const r=await env.WATCH_NEWS.fetch(new Request('https://watch.internal'+target.pathname.replace(/^\/api/,'')+target.search,{signal:options?.signal,headers:{accept:'application/json'}}));if(r.ok)return r}catch{ /* public fallback */ }}return fetch(input,options)}
        const meta=await resolveShare(url.pathname,read,async id=>boundedJSON(await publicStory(id,newsRead,shareSnapshot,{standalone:!env.WATCH_NEWS})))
        headers.delete('etag');headers.delete('last-modified');headers.delete('content-length')
        if(!meta.index)headers.set('x-robots-tag','noindex, nofollow')
        const article=meta.article
        return new HTMLRewriter().on('#app',{element(e){if(article)e.append(articleHTML(article),{html:true})}}).on('title',{element(e){e.setInnerContent(meta.title==='etnos'||meta.title.endsWith(' · etnos')?meta.title:meta.title+' · etnos')}}).on('meta[name="description"],meta[property^="og:"],meta[name^="twitter:"],meta[name="robots"],link[rel="canonical"]',{element(e){e.remove()}}).on('head',{element(e){e.append(shareTags(meta,config.ETNOS_ORIGIN)+(article?articleLD(article,new URL(meta.path,config.ETNOS_ORIGIN).href):''),{html:true})}}).transform(new Response(response.body,{status:response.status,headers}))
      }
    }
    return new Response(response.body,{status:response.status,headers})
  },
} satisfies ExportedHandler<WebEnv>
