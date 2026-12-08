// Serve the production build of the web app with the web Worker on https://etnos.test:8798 for scripts/visual/shoot.mjs.
// Like scripts/perf/local.mjs, but the seeded owner is the node steward and /__visual/session signs it in.
// Builds nothing: run `npm run build:ui` first. Needs the local .dev.vars described in docs/performance.md.
// Usage: node scripts/visual/serve.mjs [--port=8798] [--state=.wrangler/visual-state]
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {spawn} from 'node:child_process'
const flags=Object.fromEntries(process.argv.slice(2).filter(a=>a.startsWith('--')).map(a=>{const [k,v]=a.slice(2).split('=');return [k,v??'1']}))
const port=Number(flags.port??8798),state=flags.state??'.wrangler/visual-state',origin=`https://etnos.test:${port}`
if(!existsSync('.dev.vars'))throw Error('Write a local .dev.vars first (docs/performance.md).')
const config=JSON.parse(readFileSync('wrangler.web.jsonc','utf8').split('\n').filter(l=>!/^\s*\/\//.test(l)).join('\n'))
delete config.ai;delete config.r2_buckets;delete config.services;delete config.$schema
config.name='etnos-visual-local-only';config.main='../../scripts/visual/harness.ts';config.assets.directory='../../apps/web/dist'
config.durable_objects.bindings[0].class_name='VisualNode';config.migrations=[{tag:'v1',new_sqlite_classes:['VisualNode']}]
// No outside sources, so the news and previews are the same on every run.
Object.assign(config.vars,{ETNOS_ORIGIN:origin,ETNOS_NODE:'visual',ETNOS_STEWARD_DID:'did:web:perf-owner.example',ETNOS_SOURCE_ORIGINS:''})
mkdirSync('.wrangler/visual',{recursive:true});writeFileSync('.wrangler/visual/wrangler.jsonc',JSON.stringify(config,null,1))
const child=spawn('npx',['wrangler','dev','--config','.wrangler/visual/wrangler.jsonc','--env-file','.dev.vars','--local-protocol','https','--port',String(port),'--persist-to',state,'--show-interactive-dev-session=false'],{stdio:['ignore','pipe','inherit']})
let seeded=false
child.stdout.on('data',async chunk=>{
  process.stdout.write(chunk)
  if(!seeded&&/Ready on/.test(String(chunk))){
    seeded=true
    process.env.NODE_TLS_REJECT_UNAUTHORIZED='0'
    for(let i=0;i<20;i++){try{const r=await fetch(`https://localhost:${port}/__perf/seed`,{method:'POST'});console.log('[visual] seed',await r.text());break}catch{await new Promise(r=>setTimeout(r,1000))}}
  }
})
for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>{child.kill(s);process.exit(0)})
