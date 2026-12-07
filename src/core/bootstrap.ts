import {json} from './api.ts'

/** GET /v1/bootstrap: what the web app's shell and home read on a first visit, in one request (docs/performance.md).
 *
 * Every part is the answer of the route the app would otherwise call, through the same handler and with the caller's
 * own headers: /auth/me, /v1/communities, /v1/wiki, /v1/capabilities and /v1/feed/page, and for a signed-in reader
 * also /v1/memberships, /v1/following and /v1/notifications (only its unread count is passed on). Nothing here reads
 * the database itself, so each visibility, membership, private-community and operator check is the one that route
 * makes. The query string is the feed's own. A part that fails fails the whole answer with that part's status, as
 * the separate calls would have failed the page. One Durable Object request instead of five to eight. */
export const BOOTSTRAP_PATH='/v1/bootstrap'

export type Bootstrap={me:unknown;communities:unknown;wiki:unknown;capabilities:unknown;feed:unknown;memberships:unknown;following:unknown;unread:number}

class PartFailed extends Error{response:Response;constructor(response:Response){super('bootstrap part failed');this.response=response}}

export async function bootstrap(request:Request,handle:(request:Request)=>Promise<Response>):Promise<Response>{
  if(request.method!=='GET')return json(405,{error:'Method not allowed'})
  const url=new URL(request.url),cookies:string[]=[]
  const read=async<T>(path:string):Promise<T>=>{
    const response=await handle(new Request(url.origin+path,{method:'GET',headers:request.headers}))
    for(const cookie of response.headers.getSetCookie())cookies.push(cookie)
    if(!response.ok)throw new PartFailed(response)
    return await response.json() as T
  }
  try{
    const me=await read<{actor:unknown}>('/auth/me'),signedIn=!!me?.actor
    const communities=await read('/v1/communities'),wiki=await read('/v1/wiki'),capabilities=await read('/v1/capabilities')
    const feed=await read('/v1/feed/page'+url.search)
    const memberships=signedIn?await read('/v1/memberships'):[]
    const following=signedIn?await read('/v1/following'):[]
    const unread=signedIn?(await read<{unread:number}>('/v1/notifications')).unread:0
    const body:Bootstrap={me,communities,wiki,capabilities,feed,memberships,following,unread}
    const response=json(200,body)
    for(const cookie of cookies)response.headers.append('set-cookie',cookie)
    return response
  }catch(error){
    if(!(error instanceof PartFailed))throw error
    const headers=new Headers(error.response.headers)
    headers.delete('set-cookie');for(const cookie of cookies)headers.append('set-cookie',cookie)
    return new Response(error.response.body,{status:error.response.status,headers})
  }
}
