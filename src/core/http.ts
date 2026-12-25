import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { api, json } from './api.ts'
import {AgentAccess} from '../agents/agent-access.ts'
import {agentRoutes} from '../agents/agent-mcp.ts'
import type { EtnosCore } from './core.ts'
import type { EtnosMode } from './env.ts'

/** Loopback HTTP transport; the application handler is shared with Workers. */
export function server(
  store: EtnosCore,
  options: {
    custodyFixture?: boolean
    catalogue?: string
    timezone?: string
    nodeMode?: EtnosMode
    handoffSecret?: string
    gifKey?: () => Promise<string | undefined> | string | undefined
  } = {},
) {
  const access=new AgentAccess(store),routes=agentRoutes(store,access),app=api(store,{...options,agentAccess:access})
  const handle=async(req:Request)=>(await routes(req))??app(req)
  return createServer(async(req,res)=>{
    try {
      if (!req.url || req.headers.host !== new URL(store.base).host) {
        res.writeHead(400,{'content-type':'application/json','cache-control':'no-store'})
        res.end(JSON.stringify({error:'Unexpected host'})); return
      }
      const headers=new Headers()
      for (const [key,value] of Object.entries(req.headers)) if(value) headers.set(key,Array.isArray(value)?value.join(','):value)
      const init: RequestInit & {duplex:'half'} = {method:req.method,headers,duplex:'half'}
      if (!['GET','HEAD'].includes(req.method ?? 'GET')) init.body=Readable.toWeb(req) as ReadableStream<Uint8Array>
      const response=await handle(new Request(new URL(req.url,store.base),init))
      res.writeHead(response.status,Object.fromEntries(response.headers))
      res.end(Buffer.from(await response.arrayBuffer()))
    } catch {
      if (res.headersSent) { res.destroy(); return }
      const response=json(500,{error:'Internal error'})
      res.writeHead(response.status,Object.fromEntries(response.headers));res.end(await response.text())
    }
  })
}
