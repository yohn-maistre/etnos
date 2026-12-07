// Serve the production build of the web app with the web Worker on https://etnos.test:8799 (127.0.0.1), the way
// docs/performance.md measures it. Builds nothing: run `npm run build:ui` first.
// Usage: node scripts/perf/local.mjs [--port=8799] [--state=.wrangler/perf-state]
// Needs a .dev.vars with STRATA_OAUTH_JWK and STRATA_AUTH_SEAL_KEY (local values only; see docs/performance.md).
// The Workers AI binding, the R2 backups bucket and the service bindings are left out: they need a Cloudflare account.
// The node is seeded once with test data (scripts/perf/harness.ts). Each request's SQL rows are logged by the
// usage meter (src/ops/usage.ts) as `etnos.request` lines on stdout.
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {spawn} from 'node:child_process'
const flags=Object.fromEntries(process.argv.slice(2).filter(a=>a.startsWith('--')).map(a=>{const [k,v]=a.slice(2).split('=');return [k,v??'1']}))
// Sign-in refuses a client id on localhost, so the node's origin is etnos.test, which measure.mjs maps to 127.0.0.1.
const port=Number(flags.port??8799),state=flags.state??'.wrangler/perf-state',origin=`https://etnos.test:${port}`
if(!existsSync('.dev.vars'))throw Error('Write a local .dev.vars first (docs/performance.md).')
const config=JSON.parse(readFileSync('wrangler.web.jsonc','utf8').split('\n').filter(l=>!/^\s*\/\//.test(l)).join('\n'))
delete config.ai;delete config.r2_buckets;delete config.services;delete config.$schema
config.name='etnos-perf-local-only';config.main='../../scripts/perf/harness.ts';config.assets.directory='../../apps/web/dist'
config.durable_objects.bindings[0].class_name='PerfNode';config.migrations=[{tag:'v1',new_sqlite_classes:['PerfNode']}]
config.vars.ETNOS_ORIGIN=origin;config.vars.ETNOS_NODE='perf'
mkdirSync('.wrangler/perf',{recursive:true});writeFileSync('.wrangler/perf/wrangler.jsonc',JSON.stringify(config,null,1))
const child=spawn('npx',['wrangler','dev','--config','.wrangler/perf/wrangler.jsonc','--env-file','.dev.vars','--local-protocol','https','--port',String(port),'--persist-to',state,'--show-interactive-dev-session=false'],{stdio:['ignore','pipe','inherit']})
let seeded=false
child.stdout.on('data',async chunk=>{
  process.stdout.write(chunk)
  if(!seeded&&/Ready on/.test(String(chunk))){
    seeded=true
    process.env.NODE_TLS_REJECT_UNAUTHORIZED='0'
    for(let i=0;i<20;i++){try{const r=await fetch(`https://localhost:${port}/__perf/seed`,{method:'POST'});console.log('[perf] seed',await r.text());break}catch{await new Promise(r=>setTimeout(r,1000))}}
  }
})
for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>{child.kill(s);process.exit(0)})
