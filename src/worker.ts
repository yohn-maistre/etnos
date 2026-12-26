import { DurableObject,WorkerEntrypoint } from 'cloudflare:workers'
import { CloudflareDatabase } from './core/cloudflare-database.ts'
import { Meter, routeShape } from './ops/usage.ts'
import { EtnosCore, Fault } from './core/core.ts'
import { api, json,body } from './core/api.ts'
import {bootstrap,BOOTSTRAP_PATH,exploreBootstrap,EXPLORE_BOOTSTRAP_PATH} from './core/bootstrap.ts'
import {workerDecisions,workerDesk} from './aksara/worker-decisions.ts'
import {AgentAccess} from './agents/agent-access.ts'
import {agentRoutes} from './agents/agent-mcp.ts'
import {BrowserAuth} from './accounts/oauth.ts'
import {Discovery,sourceFetcher} from './news/discovery.ts'
import {Resident,parseResidentWork,residentBudget,type ResidentWork} from './aksara/resident.ts'
import {piResidentProvider} from './aksara/resident-provider.ts'
import {defaultModel,effectiveEnv,keyedProvider,listingEnv,modelGateway,modelRoute,nodeModels,providerModels,validKeyInput,validModelChoice,type ModelChoice,type ModelEnv,type StoredKey} from './aksara/models.ts'
import {etnosEnv,etnosMode,etnosTimezone,stewardDids,type EtnosEnv} from './core/env.ts'
import {SERVICES,service,serviceStatus,storageName,validServiceKey,effectiveServiceKey,type ServiceKey} from './ops/service-keys.ts'
import {PushCenter,type BrokeKind} from './accounts/push.ts'
import {Angka,requestCommunity} from './ops/angka.ts'
import {dasborRoute,type NodeSystem,type Broken} from './ops/dasbor.ts'
import {ModelError,type Models} from './aksara/models.ts'
import {Events} from './events/events.ts'
import {vapidKeys} from './accounts/web-push.ts'
import {BACKUP_EVERY_MS,BACKUP_KEEP_DAYS,backupFileName,backupId,backupKey,backupRows,decodeBackup,encodeBackup,exportNode,importNode,nodeIsEmpty,moveTokenMatches} from './ops/node-backup.ts'
import {cloudflareSaas} from './situs/situs-domains.ts'
import {DomainEvents,type DomainEventVisibility} from './core/domain-events.ts'
import {ModelBudget,budgetLimitsFromEnv} from './aksara/budget.ts'
import {PostTranslations,type PreparedTranslation} from './posts/post-translation.ts'
import {Saluran,type PlantNetSpecies} from './knowledge/saluran.ts'
import {sqliteNewsSnapshotStore,type NewsFeed,type NewsImageCacheRecord,type NewsSnapshotRecord} from './news/news.ts'
import {listKabarSources,sqliteNewsImageCache,type KabarPackSource} from './news/kabar-pack.ts'

/** Settings by their ETNOS_ names (env.ts), plus the optional ones the generated Env type does not list. */
type Settings=EtnosEnv<Cloudflare.Env>&{ETNOS_VAPID_PUBLIC_KEY?:string;ETNOS_VAPID_PRIVATE_KEY?:string;ETNOS_VAPID_SUBJECT?:string;ETNOS_ACCOUNT_HOST?:string;ETNOS_RESIDENT_DAILY_CALLS?:string;ETNOS_DAILY_TOKEN_CAP?:string;ETNOS_USER_TOKEN_CAP?:string;ETNOS_DAILY_USD_CAP_CENTS?:string;ETNOS_MODEL_KEY?:string;ETNOS_GIF_KEY?:string;ETNOS_RESTORE_TOKEN?:string;ETNOS_MOVE_TOKEN_SHA256?:string;ETNOS_CF_ZONE_ID?:string;ETNOS_CF_CUSTOM_HOSTNAMES_TOKEN?:string;ETNOS_SITUS_CNAME_TARGET?:string;NODE_BACKUPS?:R2Bucket}
export type RpcAuthMeta={url:string;method:string;cookie?:string;authorization?:string;origin?:string;secFetchSite?:string}
type BackupInfo={id:string;size:number;created:number;rows:number}

export class StrataNode extends DurableObject<Cloudflare.Env> {
  protected config:Settings
  private handle!: (request: Request) => Promise<Response>
  private resident?:Resident
  private discovery?:Discovery
  private sourceOperatorAllowed:(id:string)=>boolean=()=>false
  private operatorOf:(request:Request)=>boolean=()=>false
  private writeGuard:(request:Request)=>void=()=>{throw new Fault(403,'Not allowed')}
  /** Shared by both resident instances, so a key added in Studio raises the ceiling without a restart. */
  private budget={modelCalls:10,toolCalls:60}
  private meter:Meter
  private llmBudget:ModelBudget
  protected database:CloudflareDatabase
  private nodeCore?:EtnosCore
  private push?:PushCenter
  private events?:Events
  private principalOf:(request:Request)=>{id:string}|undefined=()=>undefined
  /** The node's operator: the steward DID (auth.isOperator). In local mode, anyone. */
  private isOperator:(actorId:string)=>boolean=()=>false
  private angka?:Angka
  /** Session cookie → actor id, only to count active people without a session read on every request. */
  private activeCache=new Map<string,{id:string|null;at:number}>()
  private usageAlerted=''
  constructor(ctx: DurableObjectState, rawEnv: Cloudflare.Env) {
    super(ctx,rawEnv)
    const env=this.config=etnosEnv(rawEnv) as Settings
    const database=this.database=new CloudflareDatabase(ctx.storage)
    this.meter=new Meter(database.usage,ctx.storage.kv,()=>Date.now())
    this.llmBudget=new ModelBudget(ctx.storage.kv,()=>Date.now(),budgetLimitsFromEnv(env))
    ctx.blockConcurrencyWhile(async()=>{
      const core=this.nodeCore=new EtnosCore(database,env.ETNOS_ORIGIN,()=>Date.now(),{collection:env.ETNOS_COLLECTION})
      this.push=new PushCenter(core,()=>vapidKeys(env))
      this.push.isOperator=id=>this.isOperator(id)
      this.angka=new Angka(core,{isOperator:id=>this.isOperator(id),cost:()=>this.meter.report(),cache:{ttlMs:15000,version:()=>database.usage.rowsWritten}})
      this.events=new Events(core)
      const sourceOrigins=(env.ETNOS_SOURCE_ORIGINS??'').split(',').map(x=>x.trim()).filter(Boolean)
      const acquire=sourceOrigins.length?sourceFetcher(sourceOrigins):undefined
      const residentProvider=env.RESIDENT_PI?piResidentProvider(env.RESIDENT_PI,env.ETNOS_RESIDENT_RESEARCH==='on'):undefined
      // A node with its own model key may let Aksara do more each day; the keyless route keeps the small default.
      const stored=await ctx.storage.get<StoredKey>('model-key')
      const budget=this.budget;Object.assign(budget,residentBudget(env as {ETNOS_RESIDENT_DAILY_CALLS?:string},!!keyedProvider(effectiveEnv(listingEnv(env as unknown as ModelEnv),stored,null))))
      core.recoverInterrupted()
      const newsFetcher:typeof fetch=async(input,init)=>{
        const watch=(rawEnv as unknown as {WATCH_NEWS?:Fetcher}).WATCH_NEWS
        if(watch){
          try{
            const target=new URL(String(input))
            const r=await watch.fetch(new Request('https://watch.internal'+target.pathname.replace(/^\/api/,'')+target.search,{headers:{accept:'application/json'},signal:init?.signal}))
            if(r.ok)return r
          }catch{/* fallback to public fetch */}
        }
        return fetch(input,init)
      }
      const models=async()=>this.watchModels(nodeModels((await this.modelState()).env))
      const openAlexKey=()=>this.serviceKey('openalex')
      const autoDeps={models,newsFetcher,fetcher:fetch,openAlexKey}
      const voiceBucket=(rawEnv as unknown as {VOICE_BUCKET?:import('./posts/voice.ts').VoiceBucket}).VOICE_BUCKET
      const splatWorkerUrl=(rawEnv as unknown as {ETNOS_SPLAT_WORKER_URL?:string}).ETNOS_SPLAT_WORKER_URL
      const splatSecret=(rawEnv as unknown as {ETNOS_SPLAT_SECRET?:string}).ETNOS_SPLAT_SECRET
      const aiBinding=(rawEnv as unknown as {AI?:{run:(m:string,input:unknown)=>Promise<unknown>}}).AI
      const transcribeVoice=aiBinding?async(bytes:Uint8Array)=>{
        const res=await aiBinding.run('@cf/openai/whisper',{audio:[...bytes]}) as {text?:string}|null
        return typeof res?.text==='string'?res.text.trim():''
      }:undefined
      const embedTexts=aiBinding?async(texts:string[])=>{
        const out:number[][]=[]
        for(let i=0;i<texts.length;i+=50){
          const res=await aiBinding.run('@cf/baai/bge-m3',{text:texts.slice(i,i+50)}) as {data?:number[][]}|null
          if(!res?.data||!Array.isArray(res.data))return null
          out.push(...res.data)
        }
        return out
      }:undefined
      const gifKey=()=>this.serviceKey('gif')
      const nodeTimezone=etnosTimezone(env as unknown as Record<string,unknown>)
      const nodeMode=etnosMode(env as unknown as Record<string,unknown>)
      const handoffSecret=(env as unknown as {ETNOS_HANDOFF_SECRET?:string}).ETNOS_HANDOFF_SECRET
      if(env.ETNOS_AUTH_MODE==='atproto'){
        if(!env.ETNOS_OAUTH_JWK || !env.ETNOS_AUTH_SEAL_KEY){
          const publicApi=api(core,{gifKey,embedTexts,runtime:'cloudflare-durable-object',catalogue:env.ETNOS_CATALOGUE,timezone:nodeTimezone,nodeMode,handoffSecret,principal:()=>undefined,writeGuard:()=>{throw new Fault(503,'Enrollment unavailable')}})
          const routes=agentRoutes(core,new AgentAccess(core,{operatorAllowed:()=>false}))
          this.handle=async request=>(await routes(request))??(new URL(request.url).pathname.startsWith('/auth/')?json(503,{error:'Sign-in is being configured'}):publicApi(request))
        }else{
          const enrollmentMode=env.ETNOS_ENROLLMENT_MODE==='open'?'open':env.ETNOS_ENROLLMENT_MODE==='closed'?'closed':'invite'
          const auth=await BrowserAuth.create(core,{origin:env.ETNOS_ORIGIN,privateJwk:env.ETNOS_OAUTH_JWK,sealKey:env.ETNOS_AUTH_SEAL_KEY,
            stewardDid:env.ETNOS_STEWARD_DID,allowedHosts:env.ETNOS_OAUTH_HOSTS.split(',').map(x=>x.trim()).filter(Boolean),
            collection:env.ETNOS_COLLECTION,publishingEnabled:env.ETNOS_PUBLISHING_ENABLED==='true',
            enrollmentMode,clientName:env.ETNOS_CLIENT_NAME,accountHost:(env as {ETNOS_ACCOUNT_HOST?:string}).ETNOS_ACCOUNT_HOST||undefined,
            hostLinkKey:(env as {ETNOS_IDENTITY_HOST_LINK_KEY?:string}).ETNOS_IDENTITY_HOST_LINK_KEY||undefined,pushEnabled:!!vapidKeys(env)})
          const access=new AgentAccess(core,{stewardDid:env.ETNOS_STEWARD_DID,operatorAllowed:id=>auth.operatorAllowed(id)}),routes=agentRoutes(core,access,{desk:workerDesk(env)})
          this.resident=new Resident(core,access,residentProvider,undefined,autoDeps);this.resident.budget=budget
          this.discovery=acquire?new Discovery(core,acquire):undefined
          this.sourceOperatorAllowed=id=>auth.operatorAllowed(id)
          // The operator routes need the node's steward. auth.operatorAllowed is true for anyone who may sign in.
          this.isOperator=id=>auth.isOperator(id)
          this.operatorOf=r=>{const p=auth.principal(r);return !!p&&auth.isOperator(p.id)}
          this.writeGuard=r=>auth.writeGuard(r)
          this.principalOf=r=>auth.principal(r)
          const plantNetKey=()=>this.serviceKey('plantnet')
          const cfZoneId=env.ETNOS_CF_ZONE_ID?.trim()||''
          const cfToken=env.ETNOS_CF_CUSTOM_HOSTNAMES_TOKEN?.trim()||''
          const situsSaas=cfZoneId&&cfToken?cloudflareSaas({zoneId:cfZoneId,apiToken:cfToken}):undefined
          const situsCnameTarget=env.ETNOS_SITUS_CNAME_TARGET?.trim()||undefined
          const accountHost=(env as {ETNOS_ACCOUNT_HOST?:string}).ETNOS_ACCOUNT_HOST?.trim().replace(/\/+$/,'')||''
          const handleTaken=accountHost?async(label:string):Promise<boolean|null>=>{
            try{
              const r=await fetch(`${accountHost}/host/handle-available?handle=${encodeURIComponent(label)}`,{headers:{accept:'application/json'},signal:AbortSignal.timeout(3000)})
              if(r.ok){const d=await r.json().catch(()=>null) as {available?:unknown}|null;return typeof d?.available==='boolean'?!d.available:null}
              if(r.status===404){
                const zone=new URL(env.ETNOS_ORIGIN).hostname
                const legacy=await fetch(`${accountHost}/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(label+'.'+zone)}`,{headers:{accept:'application/json'},signal:AbortSignal.timeout(3000)})
                if(legacy.status===200)return true
                if(legacy.status===400)return false
              }
              return null
            }catch{return null}
          }:undefined
          const handler=api(core,{models,newsFetcher,researchFetcher:fetch,openAlexKey,gifKey,voiceBucket,transcribeVoice,embedTexts,splatWorkerUrl,splatSecret,plantNetKey,handleTaken,situsSaas,situsCnameTarget,sourceFetcher:acquire,residentProvider,residentBudget:budget,modelRoute:modelRoute(env as unknown as ModelEnv),sources:sourceOrigins,agentAccess:access,decisions:workerDecisions(env),runtime:'cloudflare-durable-object',catalogue:env.ETNOS_CATALOGUE,timezone:nodeTimezone,nodeMode,handoffSecret,authMode:'atproto',enrollmentMode,stewardDid:env.ETNOS_STEWARD_DID,principal:r=>auth.principal(r),writeGuard:r=>auth.writeGuard(r)})
          this.handle=async request=>(await routes(request))??(await auth.route(request))??handler(request)
        }
      }else {const plantNetKey=()=>this.serviceKey('plantnet'),access=new AgentAccess(core),routes=agentRoutes(core,access),handler=api(core,{models,newsFetcher,researchFetcher:fetch,openAlexKey,gifKey,voiceBucket,transcribeVoice,embedTexts,splatWorkerUrl,splatSecret,plantNetKey,sourceFetcher:acquire,residentProvider,residentBudget:budget,modelRoute:modelRoute(env as unknown as ModelEnv),sources:sourceOrigins,agentAccess:access,runtime:'cloudflare-durable-object',catalogue:env.ETNOS_CATALOGUE,timezone:nodeTimezone,nodeMode,handoffSecret});this.resident=new Resident(core,access,residentProvider,undefined,autoDeps);this.resident.budget=budget;this.discovery=acquire?new Discovery(core,acquire):undefined;this.sourceOperatorAllowed=()=>true;this.operatorOf=()=>true;this.isOperator=()=>true;this.writeGuard=()=>{};this.handle=async r=>(await routes(r))??handler(r)}
    })
  }
  private alarmUpdates:Promise<void>=Promise.resolve()
  /** The alarm time last written (null: none). Each setAlarm is a storage write,
   * so an unchanged schedule is not written again on every request. */
  private armed:number|null|undefined
  private arm(){
    const update=this.alarmUpdates.then(async()=>{
      const candidates=[this.resident?.nextWake(),this.discovery?.nextWake(),this.events?.nextWake(),this.nextBackup(),this.push?.nextWake()].filter((n):n is number=>typeof n==='number')
      const next=candidates.length?Math.min(...candidates):null
      if(next===null){if(this.armed!==null){await this.ctx.storage.deleteAlarm();this.armed=null}return}
      const at=Math.max(Date.now()+1000,next)
      // An alarm already due in the future, no later than needed, fires and re-arms itself.
      if(typeof this.armed==='number'&&this.armed>Date.now()&&this.armed<=at)return
      await this.ctx.storage.setAlarm(at);this.armed=at
    })
    this.alarmUpdates=update.catch(()=>{})
    return update
  }
  /** The daily backup: due a day after the last one, or five minutes after start when none exists yet. */
  private nextBackup(){
    if(!this.config.NODE_BACKUPS)return undefined
    const next=this.ctx.storage.kv.get<number>('backup-next')
    if(typeof next==='number')return next
    const last=this.ctx.storage.kv.get<BackupInfo>('backup-last')
    return last?last.created+BACKUP_EVERY_MS:Date.now()+300000
  }
  /** Export the node in one synchronous snapshot, compress it, and keep it in the private bucket for 14 days. */
  private async backup():Promise<BackupInfo>{
    const bucket=this.config.NODE_BACKUPS
    if(!bucket||!this.nodeCore)throw new Fault(503,'Penyimpanan cadangan belum dipasang.')
    const created=Date.now(),snapshot=exportNode(this.nodeCore,created,this.ctx.storage.kv.list())
    const bytes=await encodeBackup(snapshot),key=backupKey(created),rows=backupRows(snapshot)
    await bucket.put(key,bytes,{httpMetadata:{contentType:'application/gzip'},customMetadata:{rows:String(rows),schema:String(snapshot.schemaVersion)}})
    const info={id:backupId(key)!,size:bytes.byteLength,created,rows}
    this.ctx.storage.kv.put('backup-last',info);this.ctx.storage.kv.put('backup-next',created+BACKUP_EVERY_MS);this.ctx.storage.kv.delete('backup-error')
    const cutoff=created-BACKUP_KEEP_DAYS*86400000,old:string[]=[]
    let cursor:string|undefined
    do{const listed=await bucket.list({prefix:'node/',cursor});for(const o of listed.objects)if(o.uploaded.getTime()<cutoff)old.push(o.key);cursor=listed.truncated?listed.cursor:undefined}while(cursor)
    if(old.length)await bucket.delete(old)
    return info
  }
  private async backups(){
    const bucket=this.config.NODE_BACKUPS
    if(!bucket)return []
    const listed=await bucket.list({prefix:'node/',limit:100,include:['customMetadata']})
    return listed.objects.map(o=>({id:backupId(o.key),size:o.size,created:o.uploaded.getTime(),rows:Number(o.customMetadata?.rows??0)})).filter(o=>o.id).sort((a,b)=>b.created-a.created)
  }
  /** Operator routes for backups. Never public: each answers 404 to anyone else. */
  private async backupRoute(request:Request,url:URL):Promise<Response|undefined>{
    const path=url.pathname
    if(path!=='/v1/ops/restore'&&!path.startsWith('/v1/ops/backups'))return undefined
    let operator=false
    try{operator=this.operatorOf(request)}catch{/* A bearer header is not a session: not the operator. */}
    if(path==='/v1/ops/restore'&&request.method==='POST'){
      // A fresh node has no operator session yet, so the move to a new account uses a one-time restore token.
      const token=this.config.ETNOS_RESTORE_TOKEN,header=request.headers.get('authorization')??''
      const byToken=(!!token&&token.length>=32&&header==='Bearer '+token)||await moveTokenMatches(header,this.config.ETNOS_MOVE_TOKEN_SHA256)
      if(!byToken){
        if(!operator)return json(404,{error:'Not found'})
        try{this.writeGuard(request)}catch(error){return json(error instanceof Fault?error.status:403,{error:error instanceof Fault?error.message:'Not allowed'})}
      }
      if(!this.nodeCore)return json(503,{error:'Node unavailable'})
      if(!nodeIsEmpty(this.nodeCore))return json(409,{error:'Node ini sudah berisi. Pemulihan hanya untuk node yang masih kosong.'})
      try{
        const result=importNode(this.nodeCore,await decodeBackup(new Uint8Array(await request.arrayBuffer())))
        // Start again from the restored rows: in-memory state built from the empty node is dropped. The restart waits
        // long enough for this answer to reach the caller (at 50 ms it was cut off on 5 December).
        setTimeout(()=>this.ctx.abort('restored from backup'),2000)
        return json(200,{restored:true,...result})
      }catch(error){return json(error instanceof Fault?error.status:400,{error:error instanceof Fault?error.message:'Pemulihan belum berhasil.'})}
    }
    if(!path.startsWith('/v1/ops/backups'))return undefined
    // The move token (moveTokenMatches) may take a fresh backup, and nothing else on these routes.
    const byMove=path==='/v1/ops/backups/download'&&request.method==='GET'&&url.searchParams.get('id')==='now'&&await moveTokenMatches(request.headers.get('authorization')??'',this.config.ETNOS_MOVE_TOKEN_SHA256)
    if(!operator&&!byMove)return json(404,{error:'Not found'})
    if(path==='/v1/ops/backups'&&request.method==='GET')
      return json(200,{configured:!!this.config.NODE_BACKUPS,keepDays:BACKUP_KEEP_DAYS,last:this.ctx.storage.kv.get<BackupInfo>('backup-last')??null,error:this.ctx.storage.kv.get<string>('backup-error')??null,backups:await this.backups()})
    if(path==='/v1/ops/backups'&&request.method==='POST'){
      try{this.writeGuard(request)}catch(error){return json(error instanceof Fault?error.status:403,{error:error instanceof Fault?error.message:'Not allowed'})}
      try{return json(200,await this.backup())}catch(error){return json(error instanceof Fault?error.status:500,{error:error instanceof Fault?error.message:'Cadangan belum berhasil dibuat.'})}
    }
    if(path==='/v1/ops/backups/download'&&request.method==='GET'){
      const id=url.searchParams.get('id')??''
      const headers=(name:string)=>({'content-type':'application/gzip','content-disposition':'attachment; filename="'+name+'"','cache-control':'no-store','x-content-type-options':'nosniff'})
      // "now": a fresh export straight to the operator, also where no bucket is bound.
      if(id==='now'){
        if(!this.nodeCore)return json(503,{error:'Node unavailable'})
        const created=Date.now(),bytes=await encodeBackup(exportNode(this.nodeCore,created,this.ctx.storage.kv.list()))
        return new Response(bytes,{headers:headers(backupFileName(backupId(backupKey(created))!))})
      }
      if(!/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z$/.test(id)||!this.config.NODE_BACKUPS)return json(404,{error:'Not found'})
      const object=await this.config.NODE_BACKUPS.get('node/'+id+'.json.gz')
      if(!object)return json(404,{error:'Not found'})
      return new Response(object.body,{headers:headers(backupFileName(id))})
    }
    return json(404,{error:'Not found'})
  }
  /** The operator's model choice, read by the model gateway before each call. */
  /** Binding-only: the key a service call uses. Never reachable over HTTP. */
  async serviceKey(id:string):Promise<string|undefined>{const s=service(id);return s?effectiveServiceKey(s,await this.ctx.storage.get<ServiceKey>(storageName(s.id)),this.config as unknown as Record<string,unknown>):undefined}
  async modelChoice():Promise<ModelChoice|null>{return validModelChoice(await this.ctx.storage.get('model-choice'))}
  /** For the model gateway (a binding, never a public route): the Studio key and the model choice. */
  async modelSettings():Promise<{stored:StoredKey|null;choice:ModelChoice|null}>{return {stored:(await this.ctx.storage.get<StoredKey>('model-key'))??null,choice:await this.modelChoice()}}
  private async modelState(){const {stored,choice}=await this.modelSettings();return {stored,choice,env:effectiveEnv(this.config as unknown as ModelEnv,stored,choice)}}
  /** The operators' actors, for pushes about the node. */
  private operatorIds(){
    const dids=stewardDids(this.config.ETNOS_STEWARD_DID)
    if(!dids.length||!this.nodeCore)return []
    const qs=dids.map(()=>'?').join(',')
    return this.nodeCore.all<{id:string}>(`SELECT id FROM actors WHERE kind='human' AND did IN (${qs})`,...dids).map(r=>r.id)
  }
  /** "Something broke": a push to every operator, at most once a day per kind (src/accounts/push.ts). Never breaks the caller. */
  private broke(kind:BrokeKind){try{this.push?.queueBroke(this.operatorIds(),kind)}catch{/* A failed alert must not fail what it reports on. */}}
  /** Counts model calls, enforces daily token/spend breakers, and notices refused keys (401/403). */
  private watchModels(models:Models|undefined):Models|undefined{
    if(!models)return undefined
    return {chat:async request=>{
      this.llmBudget.check()
      const t0=Date.now()
      try{this.angka?.countModelCall()}catch{/* counting never blocks a call */}
      try{
        const reply=await models.chat(request)
        try{this.llmBudget.record({route:reply.route,model:reply.model,inputTokens:reply.inputTokens,outputTokens:reply.outputTokens,ms:Date.now()-t0})}catch{/* accounting never fails a reply */}
        if(reply.route==='key'&&this.ctx.storage.kv.get('model-key-failing'))this.ctx.storage.kv.delete('model-key-failing')
        return reply
      }catch(error){
        const refused=error instanceof ModelError&&error.code==='model-config'&&/\((401|403)\)/.exec(error.message)
        if(refused){this.ctx.storage.kv.put('model-key-failing',{at:Date.now(),status:Number(refused[1])});this.broke('model-key')}
        throw error
      }
    }}
  }
  /** What the Sistem section and the red line in Ringkasan show. */
  private async nodeSystem():Promise<NodeSystem>{
    const kv=this.ctx.storage.kv,{env}=await this.modelState()
    const last=kv.get<BackupInfo>('backup-last')??null,error=kv.get<string>('backup-error')??null
    const keyFailing=kv.get<{at:number;status:number}>('model-key-failing')??null
    const broken:Broken[]=[]
    if(this.config.NODE_BACKUPS&&error)broken.push({kind:'backup',message:'Cadangan harian terakhir belum berhasil.',since:null})
    if(keyFailing)broken.push({kind:'model-key',message:'Penyedia model menolak kunci model ('+keyFailing.status+').',since:keyFailing.at})
    const peak=this.meter.peak()
    if(peak>=80)broken.push({kind:'free-plan',message:'Pemakaian paket gratis hari ini sudah '+Math.round(peak)+'% dari batas harian.',since:null})
    return {backups:{configured:!!this.config.NODE_BACKUPS,last:last?{created:last.created,size:last.size,rows:last.rows}:null,error},model:{keyed:!!modelRoute(env).keyed,keyFailing},broken}
  }
  /** The signed-in person behind a request, if any, for counting only. Anonymous requests cost no read. */
  private activeActor(request:Request){
    const cookie=(request.headers.get('cookie')??'').split(';').map(x=>x.trim()).find(x=>x.startsWith('__Host-strata='))
    if(!cookie&&!request.headers.has('authorization'))return null
    const key=cookie??'bearer:'+request.headers.get('authorization'),now=Date.now(),hit=this.activeCache.get(key)
    if(hit&&now-hit.at<600000)return hit.id
    let id:string|null=null
    try{const p=this.principalOf(request);id=p&&this.nodeCore?.actor(p.id).kind==='human'?p.id:null}catch{id=null}
    if(this.activeCache.size>2000)this.activeCache.clear()
    this.activeCache.set(key,{id,at:now})
    return id
  }
  /** After a request that worked: count the person as active, in the node and in the community it was about. */
  private async countActive(request:Request,url:URL,response:Response){
    if(!this.angka||!this.nodeCore||response.status>=400)return
    const actor=this.activeActor(request)
    if(!actor)return
    let community=requestCommunity(this.nodeCore,request.method,url.pathname)
    if(!community&&request.method==='POST'&&url.pathname==='/v1/posts'){
      try{const made=await response.clone().json() as {community_id?:unknown};if(typeof made?.community_id==='string')community=made.community_id}catch{/* no community */}
    }
    this.angka.touch(actor,community)
  }
  async request(request: Request): Promise<Response> {
    const url=new URL(request.url)
    const rawTrace=request.headers.get('x-etnos-trace')??''
    const traceId=/^[A-Za-z0-9_-]{8,32}$/.test(rawTrace)?rawTrace:crypto.randomUUID().replace(/-/g,'').slice(0,12)
    const withTrace=(res:Response)=>{const h=new Headers(res.headers);h.set('x-etnos-trace',traceId);return new Response(res.body,{status:res.status,headers:h})}
    if(url.pathname==='/v1/ops/rum'&&request.method==='POST'){
      try{
        const raw=await request.text()
        if(new TextEncoder().encode(raw).byteLength>512)return withTrace(json(413,{error:'Payload too large'}))
        const d=JSON.parse(raw) as {route?:unknown;lcpMs?:unknown;inpMs?:unknown;bootMs?:unknown}
        if(!d||typeof d!=='object'||Array.isArray(d))return withTrace(json(400,{error:'Invalid JSON'}))
        const num=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:undefined
        this.meter.recordRum({route:typeof d.route==='string'?d.route:'/',lcpMs:num(d.lcpMs),inpMs:num(d.inpMs),bootMs:num(d.bootMs)})
        return new Response(null,{status:204,headers:{'cache-control':'no-store','x-etnos-trace':traceId}})
      }catch{return withTrace(json(400,{error:'Invalid JSON'}))}
    }
    const backupResponse=await this.backupRoute(request,url)
    if(backupResponse)return withTrace(backupResponse)
    const pushResponse=await this.push?.route(request,url,r=>this.principalOf(r),r=>this.writeGuard(r))
    if(pushResponse)return withTrace(pushResponse)
    if(url.pathname==='/v1/ops/usage'&&request.method==='GET')return withTrace(this.operatorOf(request)?json(200,{...this.meter.report(),llmBudget:this.llmBudget.report(),models:modelRoute((await this.modelState()).env)}):json(404,{error:'Not found'}))
    if(url.pathname==='/v1/ops/events'&&request.method==='GET'){
      if(!this.operatorOf(request)||!this.nodeCore)return withTrace(json(404,{error:'Not found'}))
      const vis=url.searchParams.get('visibility')
      const events=new DomainEvents(this.nodeCore).list({
        afterSeq:url.searchParams.has('afterSeq')?Number(url.searchParams.get('afterSeq')):0,
        limit:url.searchParams.has('limit')?Number(url.searchParams.get('limit')):50,
        entityKind:url.searchParams.get('entityKind')??undefined,
        communityId:url.searchParams.get('communityId')??undefined,
        visibility:vis==='public'||vis==='private'||vis==='node'?vis as DomainEventVisibility:undefined,
      })
      return withTrace(json(200,events))
    }
    // The operator picks the keyed provider's model from its own list. Stored in this node's storage, not in a deploy.
    if(url.pathname==='/v1/ops/models'&&request.method==='GET'){
      if(!this.operatorOf(request))return withTrace(json(404,{error:'Not found'}))
      const {stored,choice,env}=await this.modelState()
      const key=stored?{source:'studio',last4:stored.key.slice(-4),added:stored.added}:(this.config as unknown as ModelEnv).ETNOS_MODEL_KEY?{source:'github',last4:null,added:null}:null
      return withTrace(json(200,{route:modelRoute(env),choice,key,available:key?await providerModels(listingEnv(env)):null}))
    }
    if(url.pathname==='/v1/ops/model'&&request.method==='POST'){
      if(!this.operatorOf(request))return withTrace(json(404,{error:'Not found'}))
      try{this.writeGuard(request)}catch(error){return withTrace(json(error instanceof Fault?error.status:403,{error:error instanceof Fault?error.message:'Not allowed'}))}
      const {env}=await this.modelState()
      if(!env.ETNOS_MODEL_KEY)return withTrace(json(409,{error:'Belum ada kunci model. Tambahkan kunci lebih dulu.'}))
      let body:unknown;try{body=await request.json()}catch{return withTrace(json(400,{error:'Invalid JSON'}))}
      if((body as {reset?:unknown})?.reset===true){await this.ctx.storage.delete('model-choice');return withTrace(json(200,{choice:null}))}
      const choice=validModelChoice(body);if(!choice)return withTrace(json(400,{error:'Nama model tidak valid'}))
      const available=await providerModels(listingEnv(env))
      if(available&&(!available.includes(choice.fast)||(choice.synthesis&&!available.includes(choice.synthesis))))return withTrace(json(400,{error:'Model ini tidak ada di daftar penyedia'}))
      await this.ctx.storage.put('model-choice',choice)
      return withTrace(json(200,{choice}))
    }
    // The operator adds the provider key here instead of in a deploy. It is checked against the provider first,
    // kept in this node's storage, and never returned; the browser sees only its last four characters.
    if(url.pathname==='/v1/ops/model-key'&&request.method==='POST'){
      if(!this.operatorOf(request))return withTrace(json(404,{error:'Not found'}))
      try{this.writeGuard(request)}catch(error){return withTrace(json(error instanceof Fault?error.status:403,{error:error instanceof Fault?error.message:'Not allowed'}))}
      let body:unknown;try{body=await request.json()}catch{return withTrace(json(400,{error:'Invalid JSON'}))}
      if((body as {remove?:unknown})?.remove===true){
        await this.ctx.storage.delete('model-key')
        Object.assign(this.budget,residentBudget(this.config as {ETNOS_RESIDENT_DAILY_CALLS?:string},!!(this.config as unknown as ModelEnv).ETNOS_MODEL_KEY))
        return withTrace(json(200,{removed:true}))
      }
      const input=validKeyInput(body);if(!input)return withTrace(json(400,{error:'Kunci atau alamat penyedia tidak valid'}))
      const stored:StoredKey={...input,added:Date.now()}
      const available=await providerModels(listingEnv(effectiveEnv(this.config as unknown as ModelEnv,stored,null)))
      if(!available)return withTrace(json(400,{error:'Penyedia menolak kunci ini atau tidak dapat dihubungi. Periksa kuncinya dan coba lagi.'}))
      await this.ctx.storage.put('model-key',stored)
      let choice=await this.modelChoice()
      if(!choice||!available.includes(choice.fast)){const first=defaultModel(available);choice=first?{fast:first}:null;if(choice)await this.ctx.storage.put('model-choice',choice);else await this.ctx.storage.delete('model-choice')}
      Object.assign(this.budget,residentBudget(this.config as {ETNOS_RESIDENT_DAILY_CALLS?:string},true))
      return withTrace(json(200,{last4:stored.key.slice(-4),choice,available:available.length}))
    }
    // Keys for other outside services, same rules as the model key.
    if(url.pathname==='/v1/ops/service-keys'){
      if(!this.operatorOf(request))return withTrace(json(404,{error:'Not found'}))
      const env=this.config as unknown as Record<string,unknown>
      if(request.method==='GET'){
        const rows=[];for(const s of SERVICES)rows.push(serviceStatus(s,await this.ctx.storage.get<ServiceKey>(storageName(s.id)),env))
        return withTrace(json(200,{services:rows}))
      }
      if(request.method!=='POST')return withTrace(json(405,{error:'Method not allowed'}))
      try{this.writeGuard(request)}catch(error){return withTrace(json(error instanceof Fault?error.status:403,{error:error instanceof Fault?error.message:'Not allowed'}))}
      let body:{service?:unknown;key?:unknown;remove?:unknown};try{body=await request.json()}catch{return withTrace(json(400,{error:'Invalid JSON'}))}
      const s=service(body?.service);if(!s)return withTrace(json(400,{error:'Layanan tidak dikenal'}))
      if(body.remove===true){await this.ctx.storage.delete(storageName(s.id));return withTrace(json(200,serviceStatus(s,null,env)))}
      const key=validServiceKey(body.key);if(!key)return withTrace(json(400,{error:'Kunci tidak valid'}))
      if(!await s.check(key,fetch))return withTrace(json(400,{error:s.label+' menolak kunci ini atau tidak dapat dihubungi. Periksa kuncinya dan coba lagi.'}))
      const stored:ServiceKey={key,added:Date.now()};await this.ctx.storage.put(storageName(s.id),stored)
      return withTrace(json(200,serviceStatus(s,stored,env)))
    }
    const mark=this.meter.start()
    let status=500
    try{
      const dasbor=this.angka?await dasborRoute(request,url,{angka:this.angka,principal:r=>this.principalOf(r),system:()=>this.nodeSystem()}):undefined
      // The first-visit bundles answer through this.handle, route by route, with the caller's headers (src/core/bootstrap.ts).
      const response=dasbor??(url.pathname===BOOTSTRAP_PATH?await bootstrap(request,r=>this.handle(r)):url.pathname===EXPLORE_BOOTSTRAP_PATH?await exploreBootstrap(request,r=>this.handle(r)):await this.handle(request));status=response.status
      try{await this.countActive(request,url,response)}catch{/* counting never fails a request */}
      await this.arm();return withTrace(response)
    }
    finally{this.meter.finish(mark,request.method,routeShape(url.pathname),status,traceId);this.watchUsage()}
  }
  private authFromMeta(meta:RpcAuthMeta):string{
    const headers=new Headers()
    if(meta.cookie)headers.set('cookie',meta.cookie)
    if(meta.authorization)headers.set('authorization',meta.authorization)
    if(meta.origin)headers.set('origin',meta.origin)
    if(meta.secFetchSite)headers.set('sec-fetch-site',meta.secFetchSite)
    const req=new Request(meta.url,{method:meta.method,headers})
    this.writeGuard(req)
    const actor=this.principalOf(req)
    if(!actor)throw new Fault(401,'Authentication required')
    return actor.id
  }
  /** Binding-only DO phase 1 for translation offload (stateless Worker runs the LLM call). */
  async prepareTranslationRpc(meta:RpcAuthMeta,postId:string,target:unknown){
    try{
      if(!this.nodeCore)return {ok:false as const,status:503,error:'Node unavailable'}
      const actorId=this.authFromMeta(meta)
      const tr=new PostTranslations(this.nodeCore)
      const prep=tr.prepare(actorId,postId,target)
      if('hit' in prep)return {ok:true as const,hit:prep.hit}
      this.llmBudget.check(actorId)
      const settings=await this.modelSettings()
      return {ok:true as const,pending:prep.pending,chatRequest:tr.messagesFor(prep.pending),modelSettings:settings}
    }catch(e){return {ok:false as const,status:e instanceof Fault?e.status:500,error:e instanceof Fault?e.message:'Translation prepare failed'}}
  }
  /** Binding-only DO phase 2 for translation offload. */
  async commitTranslationRpc(meta:RpcAuthMeta,pending:PreparedTranslation,reply:{text:string;model:string;route:'key'|'keyless';inputTokens:number;outputTokens:number},ms:number,traceId?:string){
    try{
      if(!this.nodeCore)return {ok:false as const,status:503,error:'Node unavailable'}
      const actorId=this.authFromMeta(meta)
      try{this.angka?.countModelCall()}catch{/* counting never blocks */}
      try{this.llmBudget.record({actorId,route:reply.route,model:reply.model,inputTokens:reply.inputTokens,outputTokens:reply.outputTokens,ms,traceId})}catch{/* accounting never blocks */}
      const out=new PostTranslations(this.nodeCore).commit(actorId,pending,reply)
      return {ok:true as const,...out}
    }catch(e){return {ok:false as const,status:e instanceof Fault?e.status:500,error:e instanceof Fault?e.message:'Translation commit failed'}}
  }
  /** Binding-only DO phase 1 for Pl@ntNet offload (stateless Worker runs the HTTP call). */
  async preparePlantIdRpc(meta:RpcAuthMeta,communityId:string,input:{mediaId?:unknown;organ?:unknown}){
    try{
      if(!this.nodeCore)return {ok:false as const,status:503,error:'Node unavailable'}
      const actorId=this.authFromMeta(meta)
      const prepared=new Saluran(this.nodeCore,{origin:this.nodeCore.base}).preparePlantId(actorId,communityId,input)
      const key=await this.serviceKey('plantnet')
      if(!key)return {ok:false as const,status:503,error:'Kunci API Pl@ntNet belum diatur di Studio'}
      let bin='';for(let i=0;i<prepared.bytes.length;i+=0x8000)bin+=String.fromCharCode(...prepared.bytes.subarray(i,i+0x8000))
      return {ok:true as const,prepared:{mediaId:prepared.mediaId,postId:prepared.postId,organ:prepared.organ},bytesB64:btoa(bin),key}
    }catch(e){return {ok:false as const,status:e instanceof Fault?e.status:500,error:e instanceof Fault?e.message:'Plant ID prepare failed'}}
  }
  /** Binding-only DO phase 2 for Pl@ntNet offload. */
  async commitPlantIdRpc(meta:RpcAuthMeta,communityId:string,prepared:{mediaId:string;postId:string|null},species:PlantNetSpecies[]){
    try{
      if(!this.nodeCore)return {ok:false as const,status:503,error:'Node unavailable'}
      const actorId=this.authFromMeta(meta)
      const out=new Saluran(this.nodeCore,{origin:this.nodeCore.base}).commitPlantId(actorId,communityId,prepared,species)
      return {ok:true as const,...out}
    }catch(e){return {ok:false as const,status:e instanceof Fault?e.status:500,error:e instanceof Fault?e.message:'Plant ID commit failed'}}
  }
  /** The free plan past 80% of any daily limit: one push a day to the operator. */
  private watchUsage(){
    const day=new Date().toISOString().slice(0,10)
    if(this.usageAlerted===day||this.meter.peak()<80)return
    this.usageAlerted=day;this.broke('free-plan')
  }
  /** Binding-only last-good Kabar snapshot cache in SQLite (K4). */
  async readNewsSnapshot(scopeKey:string):Promise<NewsSnapshotRecord|null>{
    if(!this.nodeCore)return null
    return sqliteNewsSnapshotStore(this.nodeCore).read(scopeKey)
  }
  async writeNewsSnapshot(scopeKey:string,payload:NewsFeed,fetchedAt:string):Promise<void>{
    if(!this.nodeCore)return
    sqliteNewsSnapshotStore(this.nodeCore).write(scopeKey,payload,fetchedAt)
  }
  async listEnabledKabarSources():Promise<KabarPackSource[]>{
    return this.nodeCore?listKabarSources(this.nodeCore):[]
  }
  async readNewsImageCache(cacheKey:string):Promise<NewsImageCacheRecord|null>{
    return this.nodeCore?sqliteNewsImageCache(this.nodeCore).read(cacheKey):null
  }
  async writeNewsImageCache(cacheKey:string,record:NewsImageCacheRecord):Promise<void>{
    if(!this.nodeCore)return
    sqliteNewsImageCache(this.nodeCore).write(cacheKey,record)
  }
  async residentAuthority(work:ResidentWork,operation:string,input:Record<string,unknown>={}){
    if(!this.resident)throw new Fault(503,'Resident authority is unavailable')
    return this.resident.authority(operation,work,input)
  }
  async alarm(){
    // Persist a recovery wake before network work; an exception cannot strand jobs.
    this.armed=Date.now()+60000
    await this.ctx.storage.setAlarm(this.armed)
    const mark=this.meter.start()
    try{
      const due=this.nextBackup()
      if(due!==undefined&&due<=Date.now()){
        // A failed backup is reported in Studio and tried again an hour later; it never blocks the rest of the alarm.
        try{await this.backup()}catch(error){this.ctx.storage.kv.put('backup-error',error instanceof Fault?error.message:'Cadangan harian belum berhasil.');this.ctx.storage.kv.put('backup-next',Date.now()+3600000);this.broke('backup')}
      }
      // Event reminders and follow-ups queue their notifications before the queue is sent (src/events/events.ts).
      try{this.events?.tick()}catch{/* Each row is marked before it is queued; a failure here never blocks the rest. */}
      // Notifications go first: they are small and waiting for them is what people notice.
      try{await this.push?.flush()}catch{/* The queue is at-most-once; a failure here never blocks the rest. */}
      await this.discovery?.tick(this.sourceOperatorAllowed);await this.resident?.tick()
    }finally{this.meter.finish(mark,'ALARM','alarm',200);this.watchUsage();await this.arm()}
  }
}

/** Named binding-only authority for the optional runtime. No public route. */
export class ResidentAuthority extends WorkerEntrypoint<Cloudflare.Env>{
 private get config(){return etnosEnv(this.env) as Settings}
 async fetch(request:Request){
  try{
   const path=new URL(request.url).pathname
   if(request.method!=='POST'||!['/work','/context','/inference','/wiki-search','/ontology-topology','/web-call','/web-read'].includes(path))return json(404,{error:'Not found'})
   const input=await body(request,8192),work=parseResidentWork(input.work)
   // Only these bounded fields cross the binding; the work capability is re-validated by the node.
   const fields={requestKey:input.requestKey,query:input.query,tool:input.tool,page:input.page}
   return json(200,await this.config.STRATA.getByName(this.config.ETNOS_NODE).residentAuthority(work,path.slice(1),fields))
  }catch(error){return json(error instanceof Fault?error.status:503,{error:error instanceof Fault?error.message:'Resident authority unavailable'})}
 }
}

/** Binding-only model endpoint for the resident runtime: Workers AI Gemma 4, or
 * the operator's keyed provider (see models.ts). No public route. */
export class ModelGateway extends WorkerEntrypoint<Cloudflare.Env>{
 private get config(){return etnosEnv(this.env) as Settings}
 async fetch(request:Request){
  // The Studio key and model choice live in the node; reading them costs one call to it.
  const settings=await this.config.STRATA.getByName(this.config.ETNOS_NODE).modelSettings().catch(()=>null)
  return modelGateway(request,nodeModels(effectiveEnv(this.config as unknown as ModelEnv,settings?.stored,settings?.choice)))
 }
}

export default {
  async fetch(request: Request, rawEnv: Cloudflare.Env): Promise<Response> {
    try {
      const env=etnosEnv(rawEnv)
      const expected=new URL(env.ETNOS_ORIGIN)
      if(new URL(request.url).origin!==expected.origin || expected.href!==expected.origin+'/') return json(400,{error:'Unexpected host'})
      // Fixed deployment-controlled node: untrusted host/path/query cannot select
      // another authority. A separate deployment has a separate DO namespace.
      return await env.STRATA.getByName(env.ETNOS_NODE).request(request)
    } catch (error) {
      const msg = error instanceof Error ? error.message.toLowerCase() : String(error ?? '').toLowerCase()
      const reason = /limit|quota|free tier|exceeded/.test(msg) ? 'quota' : /sqlite|migration|column|table|schema/.test(msg) ? 'migration' : 'unavailable'
      console.error(JSON.stringify({ event: 'etnos.node_unavailable', reason }))
      return new Response(JSON.stringify({ error: 'Node unavailable' }), {
        status: 503,
        headers: {
          'content-type': 'application/json',
          'cache-control': 'no-store',
          'x-etnos-node-status': reason,
        },
      })
    }
  },
} satisfies ExportedHandler<Cloudflare.Env>
