import test from 'node:test'
import assert from 'node:assert/strict'
import {cachedPublicApi,publicCacheTtl,purgeAfterWrite,FIRST_LOAD_KEYS,type CacheStore} from '../src/core/edge-cache.ts'

const ORIGIN='https://etnos.space'

function memCache():CacheStore & {size:()=>number}{
 const map=new Map<string,Response>()
 return {
  async match(key:Request){
   const hit=map.get(key.url)
   return hit?hit.clone():undefined
  },
  async put(key:Request,res:Response){
   map.set(key.url,res.clone())
  },
  async delete(key:Request){return map.delete(key.url)},
  size:()=>map.size,
 }
}

test('edge cache: caches anonymous allowlisted GET reads and serves HIT on repeat',async()=>{
 const cache=memCache()
 let calls=0
 const upstream=async()=>Response.json({ok:true,n:++calls})

 const r1=await cachedPublicApi(new Request(ORIGIN+'/v1/entri/danau-tigi'),cache,upstream)
 assert.equal(r1.status,200)
 assert.equal(r1.headers.get('x-etnos-edge-cache'),'MISS')
 // The edge copy carries the TTL; the browser is told not to store anything.
 assert.equal(r1.headers.get('cache-control'),'no-store')
 assert.match((await cache.match(new Request(ORIGIN+'/v1/entri/danau-tigi')))?.headers.get('cache-control')??'',/s-maxage=90/)
 assert.deepEqual(await r1.json(),{ok:true,n:1})
 assert.equal(calls,1)
 assert.equal(cache.size(),1)

 const r2=await cachedPublicApi(new Request(ORIGIN+'/v1/entri/danau-tigi'),cache,upstream)
 assert.equal(r2.status,200)
 assert.equal(r2.headers.get('x-etnos-edge-cache'),'HIT')
 assert.equal(r2.headers.get('cache-control'),'no-store')
 assert.deepEqual(await r2.json(),{ok:true,n:1})
 assert.equal(calls,1)
})

test('edge cache: authenticated requests (Cookie or Authorization) NEVER hit or populate cache',async()=>{
 const cache=memCache()
 let calls=0
 const upstream=async(req:Request)=>{
  calls++
  const authed=req.headers.has('cookie')||req.headers.has('authorization')
  return Response.json({authed,calls})
 }

 // Seed anonymous entry first
 const anon=await cachedPublicApi(new Request(ORIGIN+'/v1/feed/page'),cache,upstream)
 assert.deepEqual(await anon.json(),{authed:false,calls:1})

 // Authenticated with Cookie bypasses cached anonymous entry completely
 const withCookie=await cachedPublicApi(new Request(ORIGIN+'/v1/feed/page',{headers:{cookie:'etnos_session=secret'}}),cache,upstream)
 assert.equal(withCookie.headers.get('x-etnos-edge-cache'),null)
 assert.deepEqual(await withCookie.json(),{authed:true,calls:2})

 // Authenticated with Bearer Authorization bypasses cached anonymous entry completely
 const withAuth=await cachedPublicApi(new Request(ORIGIN+'/v1/feed/page',{headers:{authorization:'Bearer tok'}}),cache,upstream)
 assert.equal(withAuth.headers.get('x-etnos-edge-cache'),null)
 assert.deepEqual(await withAuth.json(),{authed:true,calls:3})

 // Authenticated request to an uncached URL NEVER populates the cache
 const withAuthNew=await cachedPublicApi(new Request(ORIGIN+'/v1/peta-kata?concept=air',{headers:{cookie:'etnos_session=secret'}}),cache,upstream)
 assert.deepEqual(await withAuthNew.json(),{authed:true,calls:4})
 assert.equal(cache.size(),1)
})

test('edge cache: non-allowlisted routes, POSTs, errors, and Set-Cookie responses are never cached',async()=>{
 const cache=memCache()
 assert.equal(publicCacheTtl(new Request(ORIGIN+'/v1/me')),null)
 assert.equal(publicCacheTtl(new Request(ORIGIN+'/v1/dm/threads')),null)
 assert.equal(publicCacheTtl(new Request(ORIGIN+'/v1/communities/abc/posts')),null)
 assert.equal(publicCacheTtl(new Request(ORIGIN+'/v1/entri',{method:'POST'})),null)
 assert.equal(publicCacheTtl(new Request(ORIGIN+'/v1/peta-kata/bahasa/west2594')),90)
 assert.equal(publicCacheTtl(new Request(ORIGIN+'/v1/peta-kata/bahasa/../me')),null)

 const errRes=await cachedPublicApi(new Request(ORIGIN+'/v1/aksara/jadwal'),cache,async()=>new Response('err',{status:500}))
 assert.equal(errRes.status,500)
 assert.equal(cache.size(),0)

 const cookieRes=await cachedPublicApi(new Request(ORIGIN+'/v1/aksara/jadwal'),cache,async()=>new Response('{"ok":true}',{status:200,headers:{'set-cookie':'a=b'}}))
 assert.equal(cookieRes.status,200)
 assert.equal(cache.size(),0)
})

test('edge cache: the first-load reads are cached for visitors with short lifetimes; reader-specific routes are not',async()=>{
 const ttl=(path:string)=>publicCacheTtl(new Request(ORIGIN+path))
 assert.equal(ttl('/v1/bootstrap?roots=true&limit=30'),30)
 assert.equal(ttl('/v1/bootstrap/explore'),60)
 assert.equal(ttl('/v1/bootstrap/explore?shell=1'),60)
 assert.equal(ttl('/v1/kamus/annotate?posts=a,b'),30)
 assert.equal(ttl('/v1/communities'),60)
 assert.equal(ttl('/v1/wiki'),60)
 assert.equal(ttl('/v1/wiki/0f1e2d3c-4b5a-4968-8776-655443322110'),60)
 assert.equal(ttl('/v1/wiki/0f1e2d3c-4b5a-4968-8776-655443322110/proposals'),null)
 assert.equal(ttl('/v1/capabilities'),300)
 assert.equal(ttl('/auth/me'),300)
 assert.equal(ttl('/v1/media/0f1e2d3c-4b5a-4968-8776-655443322110'),60)
 assert.equal(ttl('/v1/media'),null)
 for(const path of ['/auth/logout','/auth/options','/auth/start'])assert.equal(ttl(path),null,path)
 assert.equal(ttl('/v1/contexts/talked?days=7'),120)
 assert.equal(ttl('/v1/events?public=1&limit=6'),60)
 for(const path of ['/v1/memberships','/v1/following','/v1/notifications','/v1/bookmarks','/v1/ops/usage'])assert.equal(ttl(path),null,path)
 // A signed-in reader's first load never reads or fills the visitors' copy.
 const cache=memCache()
 const upstream=async(req:Request)=>Response.json({signedIn:req.headers.has('cookie')})
 await cachedPublicApi(new Request(ORIGIN+'/v1/bootstrap?roots=true&limit=30'),cache,upstream)
 const member=await cachedPublicApi(new Request(ORIGIN+'/v1/bootstrap?roots=true&limit=30',{headers:{cookie:'__Host-strata=x'}}),cache,upstream)
 assert.deepEqual(await member.json(),{signedIn:true})
 assert.equal(member.headers.get('x-etnos-edge-cache'),null)
 // An image is kept for visitors as its bytes; a member's read of it never touches that copy.
 const image=async()=>new Response(new Uint8Array([82,73,70,70]),{headers:{'content-type':'image/webp'}})
 const path=ORIGIN+'/v1/media/0f1e2d3c-4b5a-4968-8776-655443322110'
 await cachedPublicApi(new Request(path),cache,image)
 const again=await cachedPublicApi(new Request(path),cache,async()=>new Response('upstream',{status:500}))
 assert.equal(again.headers.get('x-etnos-edge-cache'),'HIT');assert.equal(again.headers.get('content-type'),'image/webp')
 assert.deepEqual([...new Uint8Array(await again.arrayBuffer())],[82,73,70,70])
 const signedIn=await cachedPublicApi(new Request(path,{headers:{cookie:'__Host-strata=x'}}),cache,async()=>new Response(null,{status:404}))
 assert.equal(signedIn.status,404)
})

test('edge cache: a write that worked empties this location\'s first-load copies; reads and failed writes do not',async()=>{
 const cache=memCache()
 const fill=async()=>{for(const path of FIRST_LOAD_KEYS)await cachedPublicApi(new Request(ORIGIN+path),cache,async()=>Response.json({path}))}
 await fill();assert.equal(cache.size(),FIRST_LOAD_KEYS.length)
 const post=new Request(ORIGIN+'/v1/posts',{method:'POST'})
 await purgeAfterWrite(new Request(ORIGIN+'/v1/feed/page'),new Response('{}'),cache)
 await purgeAfterWrite(post,new Response('{}',{status:403}),cache)
 assert.equal(cache.size(),FIRST_LOAD_KEYS.length)
 await purgeAfterWrite(post,Response.json({id:'new'}),cache)
 assert.equal(cache.size(),0)
})
