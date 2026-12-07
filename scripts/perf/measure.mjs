// First-visit cost of ETNOS pages on a throttled mid-range Android phone (docs/performance.md).
// Usage: node scripts/perf/measure.mjs <origin> [paths=/,/explore] [--runs=3] [--json] [--log=<file>]
// --log: the stdout of scripts/perf/local.mjs. Its `etnos.request` lines (src/ops/usage.ts) give the Durable Object
// requests and SQL rows read of each visit.
// Each run starts with an empty cache and no stored state (a signed-out first visit). Read-only: GET requests only.
// Playwright and Chromium come from the environment (PLAYWRIGHT_MODULE, default 'playwright').
import {createRequire} from 'node:module'
import {gzipSync} from 'node:zlib'
import {readFileSync,statSync} from 'node:fs'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.PLAYWRIGHT_MODULE??'playwright')
const args=process.argv.slice(2),flags=Object.fromEntries(args.filter(a=>a.startsWith('--')).map(a=>{const [k,v]=a.slice(2).split('=');return [k,v??'1']}))
const [origin,pathList='/,/explore']=args.filter(a=>!a.startsWith('--'))
if(!origin)throw Error('Usage: node scripts/perf/measure.mjs <origin> [paths] [--runs=3] [--json]')
const runs=Number(flags.runs??3)
// About a mid-range Android phone on a slow mobile connection.
const NETWORK={offline:false,latency:150,downloadThroughput:1.6e6/8,uploadThroughput:750e3/8}
const CPU=4
const QUIET=3000,LIMIT=90000

async function visit(browser,path){
  const context=await browser.newContext({viewport:{width:412,height:915},deviceScaleFactor:2.625,isMobile:true,hasTouch:true,ignoreHTTPSErrors:true,serviceWorkers:'block',
    userAgent:'Mozilla/5.0 (Linux; Android 13; Pixel 6a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'})
  const page=await context.newPage(),cdp=await context.newCDPSession(page)
  await cdp.send('Network.enable');await cdp.send('Network.setCacheDisabled',{cacheDisabled:false})
  await cdp.send('Network.emulateNetworkConditions',NETWORK);await cdp.send('Emulation.setCPUThrottlingRate',{rate:CPU})
  const requests=new Map();let last=Date.now()
  cdp.on('Network.requestWillBeSent',e=>{requests.set(e.requestId,{url:e.request.url,method:e.request.method,type:e.type,bytes:0});last=Date.now()})
  cdp.on('Network.responseReceived',e=>{const r=requests.get(e.requestId);if(r){r.type=e.type;r.status=e.response.status;r.mime=e.response.mimeType}})
  cdp.on('Network.loadingFinished',e=>{const r=requests.get(e.requestId);if(r){r.bytes=e.encodedDataLength;r.done=true};last=Date.now()})
  cdp.on('Network.loadingFailed',e=>{const r=requests.get(e.requestId);if(r)r.failed=true;last=Date.now()})
  const scripts=[]
  page.on('response',async res=>{try{if(res.request().resourceType()==='script'&&res.ok())scripts.push(res.body().then(b=>({url:res.url(),raw:b.length,gzip:gzipSync(b,{level:9}).length})))}catch{}})
  await page.addInitScript(()=>{
    window.__perf={fcp:0,lcp:0}
    new PerformanceObserver(l=>{for(const e of l.getEntries())if(e.name==='first-contentful-paint')window.__perf.fcp=e.startTime}).observe({type:'paint',buffered:true})
    new PerformanceObserver(l=>{for(const e of l.getEntries())window.__perf.lcp=e.startTime}).observe({type:'largest-contentful-paint',buffered:true})
  })
  const logStart=flags.log?statSync(flags.log).size:0
  const t0=Date.now()
  await page.goto(origin+path,{waitUntil:'load',timeout:LIMIT})
  while(Date.now()-last<QUIET&&Date.now()-t0<LIMIT)await page.waitForTimeout(250)
  // LCP is final once the page is interacted with or hidden; read it after the network is quiet.
  const perf=await page.evaluate(()=>window.__perf)
  const js=await Promise.all(scripts)
  const all=[...requests.values()].filter(r=>!r.url.startsWith('data:')&&!r.url.startsWith('blob:'))
  const own=all.filter(r=>r.url.startsWith(origin))
  const api=own.filter(r=>/^\/(v1|auth)\//.test(new URL(r.url).pathname))
  await context.close()
  // The meter logs after each request; give the last lines a moment to reach the file.
  let durable={requests:0,rowsRead:0}
  if(flags.log){
    await new Promise(r=>setTimeout(r,500))
    const lines=readFileSync(flags.log).subarray(logStart).toString('utf8').split('\n').filter(l=>l.startsWith('{"event":"etnos.request"')).map(l=>JSON.parse(l)).filter(l=>l.method!=='ALARM')
    durable={requests:lines.length,rowsRead:lines.reduce((a,l)=>a+l.rowsRead,0)}
  }
  return {doRequests:durable.requests,doRowsRead:durable.rowsRead,path,requests:all.length,bytes:all.reduce((a,r)=>a+(r.bytes||0),0),jsRaw:js.reduce((a,s)=>a+s.raw,0),jsGzip:js.reduce((a,s)=>a+s.gzip,0),jsFiles:js.length,
    api:api.length,apiPaths:api.map(r=>new URL(r.url).pathname+new URL(r.url).search),fcp:Math.round(perf.fcp),lcp:Math.round(perf.lcp)}
}
const median=xs=>{const s=[...xs].sort((a,b)=>a-b);return s[Math.floor(s.length/2)]}
// A local run (scripts/perf/local.mjs) serves etnos.test from this machine.
const host=new URL(origin).hostname
// Chromium would send it through an HTTPS proxy named in the environment, so a local run drops those settings.
const local=host.endsWith('.test'),env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!local||!/proxy/i.test(k)))
const browser=await chromium.launch(local?{args:[`--host-resolver-rules=MAP ${host} 127.0.0.1`],env}:{})
const results=[]
try{
  for(const path of pathList.split(',')){
    const samples=[];for(let i=0;i<runs;i++)samples.push(await visit(browser,path))
    const m=k=>median(samples.map(s=>s[k]))
    results.push({path,requests:m('requests'),bytes:m('bytes'),jsRaw:m('jsRaw'),jsGzip:m('jsGzip'),jsFiles:m('jsFiles'),api:m('api'),fcp:m('fcp'),lcp:m('lcp'),doRequests:m('doRequests'),doRowsRead:m('doRowsRead'),apiPaths:samples[0].apiPaths})
  }
}finally{await browser.close()}
if(flags.json)console.log(JSON.stringify(results,null,1))
else{
  const kb=n=>(n/1024).toFixed(0)+' kB'
  console.log(`${origin}, ${runs} runs each (median), 1.6 Mbps down, 750 kbps up, 150 ms RTT, 4x CPU slowdown`)
  console.log('page'.padEnd(10),'requests'.padStart(9),'transfer'.padStart(10),'JS gzip'.padStart(9),'JS raw'.padStart(9),'API'.padStart(5),'FCP ms'.padStart(8),'LCP ms'.padStart(8),...(flags.log?['DO req'.padStart(7),'DO rows'.padStart(8)]:[]))
  for(const r of results)console.log(r.path.padEnd(10),String(r.requests).padStart(9),kb(r.bytes).padStart(10),kb(r.jsGzip).padStart(9),kb(r.jsRaw).padStart(9),String(r.api).padStart(5),String(r.fcp).padStart(8),String(r.lcp).padStart(8),...(flags.log?[String(r.doRequests).padStart(7),String(r.doRowsRead).padStart(8)]:[]))
  for(const r of results)console.log('\nAPI calls on',r.path+':\n  '+r.apiPaths.join('\n  '))
}
