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
export const EXPLORE_BOOTSTRAP_PATH='/v1/bootstrap/explore'

export type Bootstrap={me:unknown;communities:unknown;wiki:unknown;capabilities:unknown;feed:unknown;memberships:unknown;following:unknown;unread:number}
export type ExploreBootstrap={
  contexts:unknown
  communities:unknown
  events:unknown
  talked:{days:number;items:unknown[]}
  shell?:{me:unknown;wiki:unknown;capabilities:unknown;memberships:unknown;following:unknown;unread:number}
}

class PartFailed extends Error{response:Response;constructor(response:Response){super('bootstrap part failed');this.response=response}}

function makeReader(request:Request,handle:(request:Request)=>Promise<Response>,cookies:string[]){
  const url=new URL(request.url)
  return async<T>(path:string):Promise<T>=>{
    const response=await handle(new Request(url.origin+path,{method:'GET',headers:request.headers}))
    for(const cookie of response.headers.getSetCookie())cookies.push(cookie)
    if(!response.ok)throw new PartFailed(response)
    return await response.json() as T
  }
}

function failResponse(error:unknown,cookies:string[]):Response{
  if(!(error instanceof PartFailed))throw error
  const headers=new Headers(error.response.headers)
  headers.delete('set-cookie');for(const cookie of cookies)headers.append('set-cookie',cookie)
  return new Response(error.response.body,{status:error.response.status,headers})
}

export async function bootstrap(request:Request,handle:(request:Request)=>Promise<Response>):Promise<Response>{
  if(request.method!=='GET')return json(405,{error:'Method not allowed'})
  const url=new URL(request.url),cookies:string[]=[]
  const read=makeReader(request,handle,cookies)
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
    return failResponse(error,cookies)
  }
}

/** GET /v1/bootstrap/explore: what Jelajah reads on load (and the shell too when ?shell=1), in one request. */
export async function exploreBootstrap(request:Request,handle:(request:Request)=>Promise<Response>):Promise<Response>{
  if(request.method!=='GET')return json(405,{error:'Method not allowed'})
  const url=new URL(request.url),cookies:string[]=[],withShell=url.searchParams.get('shell')==='1'
  const read=makeReader(request,handle,cookies)
  try{
    const contexts=await read('/v1/contexts')
    const communities=await read('/v1/communities')
    const events=await read('/v1/events?public=1&limit=6')
    const talked7=await read<{days:number;items:unknown[]}>('/v1/contexts/talked?days=7')
    const talked=Array.isArray(talked7?.items)&&talked7.items.length>=3?talked7:await read<{days:number;items:unknown[]}>('/v1/contexts/talked?days=30')
    const body:ExploreBootstrap={contexts,communities,events,talked}
    if(withShell){
      const me=await read<{actor:unknown}>('/auth/me'),signedIn=!!me?.actor
      const wiki=await read('/v1/wiki'),capabilities=await read('/v1/capabilities')
      const memberships=signedIn?await read('/v1/memberships'):[]
      const following=signedIn?await read('/v1/following'):[]
      const unread=signedIn?(await read<{unread:number}>('/v1/notifications')).unread:0
      body.shell={me,wiki,capabilities,memberships,following,unread}
    }
    const response=json(200,body)
    for(const cookie of cookies)response.headers.append('set-cookie',cookie)
    return response
  }catch(error){
    return failResponse(error,cookies)
  }
}
