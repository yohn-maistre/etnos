import {randomUUID,randomBytes,timingSafeEqual} from 'node:crypto'
import {Buffer} from 'node:buffer'
import {EtnosCore,Fault} from '../core/core.ts'
import { postState, visiblePosts, VISITOR } from '../posts/visibility.ts'
import {AgentAccess} from '../agents/agent-access.ts'
import {Wiki} from '../knowledge/wiki.ts'
import {Discovery} from '../news/discovery.ts'
import {Knowledge} from '../knowledge/knowledge.ts'
import {Forum} from '../community/forum.ts'
import {Groups} from '../community/groups.ts'
import {ResidentRouting} from './resident-routing.ts'
import {ResidentQuestions,classifyReplyStyle} from './resident-question.ts'
import {recentCommunityMemory} from './sleep-consolidation.ts'
import {residentFailureCode,ResidentFailure} from './resident-failure.ts'
import {JadwalRunner,defaultJadwal,localTime,slotRequestKey,jadwalSkills,type Jadwal} from './jadwal.ts'
import {text,key,transition,expected,emit,hash,publicSteward,contextEpoch} from '../core/commons.ts'
import {isAutonomousSkill,legacySkillOf,runAutonomousSkill,type AutoDeps} from './aksara-auto.ts'
import type {ResidentSkill,ResidentEvidence,ResidentWork,ResidentInput,ResidentOutput} from './resident-contract.ts'
import {registerFor} from './aksara-register.ts'
export type {ResidentSkill,ResidentEvidence,ResidentWork,ResidentInput,ResidentOutput} from './resident-contract.ts'
export type ResidentConfig={community_id:string;agent_id:string;operator_id:string;posting_mandate_id:string|null;editorial_mandate_id:string|null;enabled:number;revision:number;daily_limit:number;interval_minutes:number;next_run:number|null;updated:number;mentions_enabled:number;announce_knowledge:number}
export type ResidentJob={work_kind?:'editorial'|'thread-reply';program?:string|null;id:string;community_id:string;agent_id:string;operator_id:string;config_revision:number;skill:ResidentSkill;request_key:string;state:'queued'|'running'|'succeeded'|'abstained'|'failed'|'cancelled';generation:number;lease_until:number|null;checkpoint:string;evidence:string;result_kind:string|null;result_id:string|null;error:string|null;created:number;updated:number;model:string|null;input_tokens:number;output_tokens:number;runtime_ticket_hash:string|null;context_epoch:number;trigger_post_id:string|null;requester_id:string|null}
export function parseResidentWork(value:unknown):ResidentWork{
 if(!value||typeof value!=='object')throw new Fault(400,'Runtime work envelope required')
 const b=value as Record<string,unknown>
 if(!Number.isSafeInteger(b.generation)||Number(b.generation)<1||!Number.isSafeInteger(b.contextEpoch)||Number(b.contextEpoch)<0)throw new Fault(400,'Invalid runtime generation')
 return {jobId:text(b.jobId,100),generation:Number(b.generation),ticket:text(b.ticket,100),communityId:text(b.communityId,100),agentId:text(b.agentId,100),contextEpoch:Number(b.contextEpoch),sessionKey:text(b.sessionKey,100)}
}
/** `researchTools`: the runtime can look for evidence itself (reviewed Wiki,
 * and for thread replies the web) through this authority, so a thread question
 * without configured-source evidence may still reach the model. */
export type ResidentProvider={label:string;researchTools?:boolean;draft:(input:ResidentInput,signal:AbortSignal)=>Promise<ResidentOutput>}
const skills:ResidentSkill[]=[...jadwalSkills]
/** Fixed, model-free copy for an honest thread abstention. It never quotes or
 * answers the question; it only asks the community for sources. */
export const residentAbstentionText='Sa belum menemukan sumber yang bisa sa pakai untuk menjawab ini. Ada yang tahu, atau punya tulisan, rekaman, atau orang yang bisa ditanya? Ceritakan di sini.\n\n— Aksara (AI) · catatan otomatis: belum ada sumber'
const noEvidence='No current public source evidence; resident abstained'
/** Per-job and daily tool ceilings, enforced here rather than in the runtime. */
const toolLimits={job:6,search_reviewed_wiki:3,ontology_topology:2,specialist_subagent:4,web_search:3,web_fetch:4} as const
/** Sitewide daily ceilings for the built-in resident. The keyless route stays small (the free Workers AI
 * allowance); a node with its own model key may raise them with ETNOS_RESIDENT_DAILY_CALLS. */
export type ResidentBudget={modelCalls:number;toolCalls:number}
export const keylessBudget:ResidentBudget={modelCalls:10,toolCalls:60}
export function residentBudget(env:{ETNOS_RESIDENT_DAILY_CALLS?:string},keyed:boolean):ResidentBudget{
 if(!keyed)return keylessBudget
 const n=Number(env.ETNOS_RESIDENT_DAILY_CALLS??200)
 const calls=Number.isInteger(n)&&n>=10&&n<=2000?n:200
 return {modelCalls:calls,toolCalls:calls*6}
}
/** How long the built-in resident's posting and editorial mandates last when a steward sets it up or renews it. */
export const MANDATE_DAYS=[1,7,30] as const
function mandateDays(raw:unknown){
 const days=raw===undefined?30:Number(raw)
 if(!(MANDATE_DAYS as readonly number[]).includes(days))throw new Fault(400,'Pilih masa izin 1, 7 atau 30 hari')
 return days
}
type ResidentTool='search_reviewed_wiki'|'ontology_topology'|'specialist_subagent'|'web_search'|'web_fetch'
/** Canonical form for comparing a cited URL with one a tool returned. */
export function citationUrl(raw:unknown){
 if(typeof raw!=='string'||raw.length>2000)return null
 try{const u=new URL(raw.replace(/[.,;:!?'"”’]+$/,''));if((u.protocol!=='https:'&&u.protocol!=='http:')||u.username||u.password)return null;u.hash='';return u.href}catch{return null}
}
export class Resident{
 readonly store:EtnosCore;readonly access:AgentAccess;readonly provider?:ResidentProvider;readonly auto?:AutoDeps;readonly routing:ResidentRouting;readonly questions:ResidentQuestions;readonly slots:JadwalRunner;budget:ResidentBudget=keylessBudget
 constructor(store:EtnosCore,access=new AgentAccess(store),provider?:ResidentProvider,jadwal:Jadwal=defaultJadwal,auto?:AutoDeps){this.store=store;this.access=access;this.provider=provider;this.auto=auto;this.slots=new JadwalRunner(store,(c,skill)=>this.current(c,skill),jadwal);this.routing=new ResidentRouting(store,access);this.questions=new ResidentQuestions(store,this.routing)}
 /** The public question, scoped work and media/context receipt commit together. */
 createMentionPost(actorId:string,b:Record<string,unknown>,groups=new Groups(this.store)){
  return this.store.tx(()=>{
   const s=this.store;this.access.assertHumanCurrent(actorId)
   if(b.agentMention===undefined)throw new Fault(400,'Choose an Aksara identity')
   const communityId=text(b.communityId,100),room=s.community(communityId)
   if(room.visibility!=='public'||room.publication!=='local')throw new Fault(404,'Not found')
   const post=new Forum(s).create(actorId,b,groups),mention=b.agentMention as {actorId:string;choiceKey:string}
   const prior=s.get<{agent_id:string}>('SELECT j.agent_id FROM resident_job_inputs i JOIN resident_jobs j ON j.id=i.job_id WHERE i.target_post_id=?',post.id)
   if(prior){if(prior.agent_id!==mention.actorId)throw new Fault(409,'This question already addressed another identity');return post}
   const route=this.routing.resolve(mention.actorId,communityId),config=route.config
   if(route.choiceKey!==mention.choiceKey)throw new Fault(409,'Pilihan Aksara berubah. Pilih kembali sebelum mengirim.')
   const question=this.questions.snapshot(actorId,post.id)
   // A reply under an Aksara post asks implicitly; when a budget is spent it stays a plain reply.
   const implicit=(b.agentMention as {implicit?:unknown}).implicit===true&&typeof b.parentId==='string'
   const day=s.clock()-86400000,limit=s.get<{n:number}>('SELECT count(*) n FROM resident_jobs WHERE requester_id=? AND created>?',actorId,day)!.n>=3?'Batas tiga pertanyaan Aksara per orang per hari tercapai.'
    :s.get<{n:number}>('SELECT count(*) n FROM resident_jobs WHERE agent_id=? AND created>?',config.agent_id,day)!.n>=config.daily_limit?'Anggaran tugas Aksara hari ini sudah terpakai. Kirim tanpa meminta balasan atau coba nanti.'
    // Questions wait their turn; the alarm runs queued jobs one after another.
    :s.get<{n:number}>("SELECT count(*) n FROM resident_jobs WHERE agent_id=? AND work_kind='thread-reply' AND state IN ('queued','running')",config.agent_id)!.n>=5?'Antrean pertanyaan untuk Aksara sedang penuh. Coba lagi sebentar.':''
   if(limit){if(implicit)return post;throw new Fault(429,limit)}
   const id=randomUUID(),now=s.clock()
   // work_kind is the canonical effect; legacy skill retains persisted CHECK compatibility.
   s.run("INSERT INTO resident_jobs(id,community_id,agent_id,operator_id,config_revision,skill,request_key,state,generation,checkpoint,evidence,created,updated,trigger_post_id,requester_id,work_kind) VALUES(?,?,?,?,?,'source-digest',?,'queued',0,'question-queued','[]',?,?,?,?,'thread-reply')",id,communityId,config.agent_id,config.operator_id,config.revision,hash({actorId,postId:post.id,requestKey:b.requestKey}),now,now,post.id,actorId)
   s.run('INSERT INTO resident_job_inputs VALUES(?,?,?,?,?,?,?,?,?,?,?)',id,config.community_id,post.id,question.revision,hash(question),JSON.stringify(question),route.postingMandateId,route.globalRevision,route.routeRevision,JSON.stringify(route.coverage),now)
   emit(s,actorId,'resident.question',{kind:'agent-job',id,revision:1,communityId})
   return post
  })
 }
 private thread(job:ResidentJob){return job.work_kind==='thread-reply'?this.questions.check(job):undefined}
 private effectiveSkill(job:ResidentJob):ResidentSkill{return job.work_kind==='thread-reply'?'thread-reply':(job.program as ResidentSkill|null)??job.skill}
 private config(communityId:string){const c=this.store.get<ResidentConfig>('SELECT * FROM resident_configs WHERE community_id=?',communityId);if(!c)throw new Fault(404,'Resident is not configured');return c}
 private current(c:ResidentConfig,skill?:ResidentSkill){
  const s=this.store;this.routing.assertBase(c)
  if(skill==='knowledge-draft'||skill==='riset-ensiklopedia'){new Wiki(s).checkProposalAuthority(c.agent_id,c.community_id,c.editorial_mandate_id??'');if(skill==='knowledge-draft'&&c.announce_knowledge)s.checkWrite(c.agent_id,c.community_id,c.posting_mandate_id,false)}
  else if(skill)s.checkWrite(c.agent_id,c.community_id,c.posting_mandate_id,false)
 }
 get(actorId:string,communityId:string){publicSteward(this.store,actorId,communityId);const config=this.store.get<ResidentConfig>('SELECT * FROM resident_configs WHERE community_id=?',communityId)??null;let ready=false,reason:string|null=null;if(config)try{this.current(config);ready=true}catch(error){reason=error instanceof Fault?error.message:'Resident unavailable'}return {config,ready,reason,provider:this.provider?.label??(this.auto?.models?'ETNOS node models':'source-linked, model-free'),skills}}
 /** Native installation uses the same registration, admission and grant checks
  * as external agents. No deployment key, private source or review authority. */
 setup(actorId:string,b:Record<string,unknown>){
  const communityId=text(b.communityId,100),includeSource=b.includeSource===true,enableAutomation=b.enableAutomation===true,mentionsEnabled=b.mentionsEnabled!==false,days=mandateDays(b.days)
  if(b.consent!==true)throw new Fault(400,'Explicit resident setup consent required')
  return transition(this.store,actorId,b.requestKey,'resident.setup',{communityId,includeSource,enableAutomation,mentionsEnabled,days},()=>{
   publicSteward(this.store,actorId,communityId)
   if(!this.provider&&!this.auto?.models)throw new Fault(503,'The built-in resident runtime is not configured')
   if(enableAutomation&&this.store.requireSteward(actorId,communityId).role!=='owner')throw new Fault(403,'Only the community owner can enable agent participation')
   if(!this.store.community(communityId).automation&&!enableAutomation)throw new Fault(409,'Community owner consent is required to enable agent participation')
  },()=>{
   const s=this.store
   if(s.get('SELECT 1 FROM resident_configs WHERE community_id=?',communityId))throw new Fault(409,'A resident is already configured; manage its current identity and grants')
   if(!s.community(communityId).automation){s.run('UPDATE communities SET automation=1 WHERE id=?',communityId);s.invalidatePublicContext(communityId);s.audit(actorId,'community.automation.enable',communityId)}
   const agent=this.access.enroll(actorId,{communityId,name:'Aksara',family:'aksara',role:'steward'}),expires=s.clock()+days*86400000
   this.access.admit(actorId,agent.agent_id)
   const posting=this.access.grant(actorId,agent.agent_id,{kind:'posting',purpose:'Built-in resident: source-linked public conversation',expires,hourlyLimit:3}),editorial=this.access.grant(actorId,agent.agent_id,{kind:'editorial',purpose:'Built-in resident: working knowledge proposals; human review remains required',expires,hourlyLimit:3})
   let sourceId:string|null=null
   if(includeSource){
    const d=new Discovery(s),url='https://papua.antaranews.com/rss/terkini.xml',prior=s.get<{id:string}>('SELECT id FROM discovery_sources WHERE community_id=? AND url=? AND state!=?',communityId,url,'withdrawn')
    sourceId=prior?.id??d.add(actorId,{communityId,title:'ANTARA Papua',url,rights:'link-only',mode:'news',kind:'news',requestKey:hash(key(b.requestKey))+':source'}).id
   }
   const configured=this.configure(actorId,{communityId,agentId:agent.agent_id,enabled:true,dailyLimit:8,intervalMinutes:120,mentionsEnabled,postingMandateId:posting.id,editorialMandateId:editorial.id,requestKey:hash(key(b.requestKey))+':config'})
   emit(s,actorId,'resident.setup',{kind:'agent-job',id:communityId,revision:configured.config!.revision,communityId})
   return {agentId:agent.agent_id,expires,sourceId,...configured}
  })
 }
 /** Grants fresh posting and editorial mandates to the configured resident and points the configuration at
  * them. The old grants stay until they expire or are revoked; nothing is extended in place. */
 /** Every public community the operator stewards, with Aksara's state there. One screen for the on/off switch. */
 overview(actorId:string){
  const s=this.store,day=s.clock()-86400000,wiki=new Wiki(s)
  const rooms=s.all<{id:string;title:string;automation:number;role:string}>("SELECT c.id,c.title,c.automation,m.role FROM communities c JOIN memberships m ON m.community_id=c.id WHERE m.actor_id=? AND m.role IN ('owner','moderator') AND c.visibility='public' ORDER BY c.title",actorId)
  return {budget:this.budget,provider:this.provider?.label??(this.auto?.models?'ETNOS node models':null),communities:rooms.map(r=>{
   const c=s.get<ResidentConfig>('SELECT * FROM resident_configs WHERE community_id=?',r.id)
   let ready=false,reason:string|null=null
   if(c?.enabled)try{this.current(c);ready=true}catch(error){reason=error instanceof Fault?error.message:'Aksara belum dapat bekerja'}
   const expires=c?.posting_mandate_id?s.get<{expires:number}>('SELECT expires FROM mandates WHERE id=?',c.posting_mandate_id)?.expires??null:null
   const jobs=c?s.get<{n:number}>('SELECT count(*) n FROM resident_jobs WHERE community_id=? AND created>?',r.id,day)!.n:0
   return {id:r.id,title:r.title,owner:r.role==='owner',automation:!!r.automation,configured:!!c,enabled:!!c?.enabled,ready,reason,expires,mine:!!c&&c.operator_id===actorId,jobsToday:jobs,dailyLimit:c?.daily_limit??null,wikiLive:wiki.isLive(r.id)}
  })}
 }
 /** Turns Aksara on or off in every public community the operator stewards. On sets it up where it is new (30-day
  * mandates, mentions on, the daily schedule), renews spent mandates, and re-enables a paused resident with its
  * settings. Off pauses each resident the operator runs. A room the operator cannot act in is listed with the reason. */
 switchAll(actorId:string,b:Record<string,unknown>){
  if(typeof b.enabled!=='boolean')throw new Fault(400,'enabled required')
  const base=hash(key(b.requestKey)),results:{id:string;title:string;state:'aktif'|'dijeda'|'dilewati';reason?:string}[]=[]
  for(const room of this.overview(actorId).communities){
   const k=base+':'+room.id.slice(0,12)
   try{
    if(!b.enabled){
     if(room.configured&&room.enabled&&room.mine){const c=this.store.get<ResidentConfig>('SELECT * FROM resident_configs WHERE community_id=?',room.id)!;this.configure(actorId,{communityId:room.id,agentId:c.agent_id,enabled:false,dailyLimit:c.daily_limit,intervalMinutes:c.interval_minutes,postingMandateId:c.posting_mandate_id,editorialMandateId:c.editorial_mandate_id,mentionsEnabled:!!c.mentions_enabled,announceKnowledge:!!c.announce_knowledge,revision:c.revision,requestKey:k+':off'})}
     results.push({id:room.id,title:room.title,state:room.configured&&!room.mine&&room.enabled?'dilewati':'dijeda',...(room.configured&&!room.mine&&room.enabled?{reason:'Dijalankan operator lain'}:{})})
     continue
    }
    if(!room.configured){
     if(!room.automation&&!room.owner){results.push({id:room.id,title:room.title,state:'dilewati',reason:'Pemilik komunitas perlu mengizinkan agen'});continue}
     this.setup(actorId,{communityId:room.id,consent:true,enableAutomation:!room.automation,days:30,requestKey:k+':setup'})
    }else if(!room.mine){results.push({id:room.id,title:room.title,state:'dilewati',reason:'Dijalankan operator lain'});continue}
    else if(!room.expires||room.expires<this.store.clock()+3*86400000)this.renew(actorId,{communityId:room.id,days:30,requestKey:k+':renew'})
    else if(!room.enabled){const c=this.store.get<ResidentConfig>('SELECT * FROM resident_configs WHERE community_id=?',room.id)!;this.configure(actorId,{communityId:room.id,agentId:c.agent_id,enabled:true,dailyLimit:c.daily_limit,intervalMinutes:c.interval_minutes,postingMandateId:c.posting_mandate_id,editorialMandateId:c.editorial_mandate_id,mentionsEnabled:!!c.mentions_enabled,announceKnowledge:!!c.announce_knowledge,revision:c.revision,requestKey:k+':on'})}
    results.push({id:room.id,title:room.title,state:'aktif'})
   }catch(error){results.push({id:room.id,title:room.title,state:'dilewati',reason:error instanceof Fault?error.message:'Belum dapat diubah'})}
  }
  return {results}
 }
 /** While a resident is on, its mandates are renewed for 30 days when fewer than three days remain, in the name of
  * the operator who runs it. Renewal re-checks that the operator still stewards the community; pausing stops it,
  * and a revoked mandate is never renewed: revocation stays a human decision until a human turns Aksara on again. */
 private renewDue(){
  const s=this.store,soon=s.clock()+3*86400000
  const due=s.all<ResidentConfig>("SELECT r.* FROM resident_configs r JOIN mandates m ON m.id=r.posting_mandate_id WHERE r.enabled=1 AND m.revoked=0 AND m.expires<? AND NOT EXISTS(SELECT 1 FROM editorial_mandates e WHERE e.id=r.editorial_mandate_id AND e.revoked=1) AND NOT EXISTS(SELECT 1 FROM resident_jobs j WHERE j.agent_id=r.agent_id AND j.state IN ('queued','running')) LIMIT 3",soon)
  for(const c of due)try{this.renew(c.operator_id,{communityId:c.community_id,days:30,requestKey:'auto-renew:'+c.community_id+':'+Math.floor(s.clock()/86400000)})}catch{/* A refused renewal leaves the resident to expire; the operator sees why in Studio. */}
 }
 renew(actorId:string,b:Record<string,unknown>){
  const communityId=text(b.communityId,100),days=mandateDays(b.days)
  return transition(this.store,actorId,b.requestKey,'resident.renew',{communityId,days},()=>{
   publicSteward(this.store,actorId,communityId)
   const c=this.store.get<ResidentConfig>('SELECT * FROM resident_configs WHERE community_id=?',communityId)
   if(!c)throw new Fault(404,'Aksara belum disiapkan di komunitas ini')
   if(this.store.actor(c.agent_id).operator_id!==actorId)throw new Fault(403,'Hanya operator Aksara yang dapat memperpanjang izinnya')
  },()=>{
   const s=this.store,c=s.get<ResidentConfig>('SELECT * FROM resident_configs WHERE community_id=?',communityId)!,expires=s.clock()+days*86400000
   const posting=this.access.grant(actorId,c.agent_id,{kind:'posting',purpose:'Built-in resident: source-linked public conversation',expires,hourlyLimit:3}),editorial=this.access.grant(actorId,c.agent_id,{kind:'editorial',purpose:'Built-in resident: working knowledge proposals; human review remains required',expires,hourlyLimit:3})
   const configured=this.configure(actorId,{communityId,agentId:c.agent_id,enabled:true,dailyLimit:c.daily_limit,intervalMinutes:c.interval_minutes,postingMandateId:posting.id,editorialMandateId:editorial.id,mentionsEnabled:!!c.mentions_enabled,announceKnowledge:!!c.announce_knowledge,revision:c.revision,requestKey:hash(key(b.requestKey))+':renew'})
   emit(s,actorId,'resident.renew',{kind:'agent-job',id:communityId,revision:configured.config!.revision,communityId})
   return {expires,...configured}
  })
 }
 configure(actorId:string,b:Record<string,unknown>){
  const communityId=text(b.communityId,100),agentId=text(b.agentId,100),dailyLimit=Number(b.dailyLimit??8),interval=Number(b.intervalMinutes??120)
  if(typeof b.enabled!=='boolean'||!Number.isInteger(dailyLimit)||dailyLimit<1||dailyLimit>24||!Number.isInteger(interval)||interval<15||interval>10080)throw new Fault(400,'Pilih 1–24 tugas per hari dan jarak tinjauan minimal 15 menit.')
  const input={communityId,agentId,enabled:b.enabled,dailyLimit,interval,postingMandateId:b.postingMandateId??null,editorialMandateId:b.editorialMandateId??null,revision:b.revision??0,mentionsEnabled:b.mentionsEnabled===true,announceKnowledge:b.announceKnowledge===true}
  return transition(this.store,actorId,b.requestKey,'resident.configure',input,()=>{publicSteward(this.store,actorId,communityId);const a=this.store.actor(agentId);if(a.operator_id!==actorId||a.kind!=='agent')throw new Fault(403,'Resident agent operator required');if(b.enabled)this.access.assertCurrent(agentId)},()=>{
   const s=this.store,prior=s.get<ResidentConfig>('SELECT * FROM resident_configs WHERE community_id=?',communityId);expected(input.revision,prior?.revision??0)
   const config:ResidentConfig={community_id:communityId,agent_id:agentId,operator_id:actorId,posting_mandate_id:input.postingMandateId?text(input.postingMandateId,100):null,editorial_mandate_id:input.editorialMandateId?text(input.editorialMandateId,100):null,enabled:Number(b.enabled),revision:(prior?.revision??0)+1,daily_limit:dailyLimit,interval_minutes:interval,next_run:b.enabled?s.clock()+interval*60000:null,updated:s.clock(),mentions_enabled:Number(input.mentionsEnabled),announce_knowledge:Number(input.announceKnowledge)}
   if(b.enabled)this.current(config)
   s.run('INSERT INTO resident_configs(community_id,agent_id,operator_id,posting_mandate_id,editorial_mandate_id,enabled,revision,daily_limit,interval_minutes,next_run,updated,mentions_enabled,announce_knowledge) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(community_id) DO UPDATE SET agent_id=excluded.agent_id,operator_id=excluded.operator_id,posting_mandate_id=excluded.posting_mandate_id,editorial_mandate_id=excluded.editorial_mandate_id,enabled=excluded.enabled,revision=excluded.revision,daily_limit=excluded.daily_limit,interval_minutes=excluded.interval_minutes,next_run=excluded.next_run,updated=excluded.updated,mentions_enabled=excluded.mentions_enabled,announce_knowledge=excluded.announce_knowledge',config.community_id,config.agent_id,config.operator_id,config.posting_mandate_id,config.editorial_mandate_id,config.enabled,config.revision,config.daily_limit,config.interval_minutes,config.next_run,config.updated,config.mentions_enabled,config.announce_knowledge)
   s.run("UPDATE resident_jobs SET state='cancelled',generation=generation+1,lease_until=NULL,error='Resident configuration changed',updated=? WHERE (community_id=? OR agent_id=? OR agent_id=?) AND state IN ('queued','running')",s.clock(),communityId,prior?.agent_id??agentId,agentId)
   emit(s,actorId,'resident.configure',{kind:'agent-job',id:communityId,revision:config.revision,communityId});return this.get(actorId,communityId)
  })
 }
 enqueue(actorId:string,communityId:string,skill:ResidentSkill,requestKey:string){
  if(!skills.includes(skill))throw new Fault(400,'Unknown resident skill')
  return transition(this.store,actorId,requestKey,'resident.enqueue',{communityId,skill},()=>{publicSteward(this.store,actorId,communityId);this.current(this.config(communityId),skill)},()=>{
   const s=this.store,c=this.config(communityId)
   if(s.get<{n:number}>('SELECT count(*) n FROM resident_jobs WHERE agent_id=? AND created>?',c.agent_id,s.clock()-86400000)!.n>=c.daily_limit)throw new Fault(429,'Resident daily budget reached')
   if(s.get("SELECT 1 FROM resident_jobs WHERE agent_id=? AND state IN ('queued','running')",c.agent_id))throw new Fault(409,'A resident job is already pending')
   const id=randomUUID(),now=s.clock(),storedSkill=isAutonomousSkill(skill)?legacySkillOf(skill):skill,program=isAutonomousSkill(skill)?skill:null
   s.run("INSERT INTO resident_jobs(id,community_id,agent_id,operator_id,config_revision,skill,program,request_key,state,generation,checkpoint,evidence,created,updated) VALUES(?,?,?,?,?,?,?,?,'queued',0,'queued','[]',?,?)",id,communityId,c.agent_id,c.operator_id,c.revision,storedSkill,program,key(actorId+':'+requestKey),now,now)
   emit(s,actorId,'resident.enqueue',{kind:'agent-job',id,revision:1,communityId});return this.job(actorId,id)
  })
 }
 job(actorId:string,id:string){const j=this.store.get<ResidentJob>('SELECT * FROM resident_jobs WHERE id=?',id);if(!j)throw new Fault(404,'Not found');publicSteward(this.store,actorId,j.community_id);const {runtime_ticket_hash:_ticket,...visible}=j;return {...visible,skill:this.effectiveSkill(j),evidence:JSON.parse(j.evidence) as ResidentEvidence[],artifact:{kind:'agent-job' as const,id:j.id,revision:j.generation,communityId:j.community_id}}}
 jobs(actorId:string,communityId:string){publicSteward(this.store,actorId,communityId);return this.store.all<ResidentJob>('SELECT * FROM resident_jobs WHERE community_id=? ORDER BY created DESC,id DESC LIMIT 50',communityId).map(j=>this.job(actorId,j.id))}
 cancel(actorId:string,id:string){return this.store.tx(()=>{const j=this.job(actorId,id);if(j.state==='queued'||j.state==='running'){this.store.run("UPDATE resident_jobs SET state='cancelled',generation=generation+1,lease_until=NULL,error='Cancelled by steward',updated=? WHERE id=?",this.store.clock(),id);emit(this.store,actorId,'resident.cancel',{kind:'agent-job',id,revision:j.generation+1,communityId:j.community_id})}return this.job(actorId,id)})}
 private evidence(communityId:string,coverage=[communityId]):ResidentEvidence[]{
  const d=new Discovery(this.store),result:ResidentEvidence[]=[]
  const candidates=this.store.all<{id:string}>("SELECT i.id FROM discovery_items i JOIN communities c ON c.id=i.community_id WHERE i.state='published' AND c.visibility='public' AND i.community_id IN(SELECT value FROM json_each(?)) ORDER BY i.updated DESC,i.id DESC LIMIT 20",JSON.stringify(coverage))
  for(const candidate of candidates){try{
   const i=d.item(candidate.id),sources=i.evidence.filter(e=>e.state==='active'&&e.sourceRevision===e.currentRevision)
   if(!sources.length||result.some(e=>e.url===i.url))continue
   // Never carry an excerpt whose contributing evidence is stale or no longer permits excerpts.
   const excerpt=i.evidence.every(e=>e.state==='active'&&e.sourceRevision===e.currentRevision&&['open','excerpt-permitted'].includes(e.rights))
   result.push({id:i.id,revision:i.revision,title:i.title,url:i.url,summary:excerpt?i.summary:'',sources:sources.map(e=>({id:e.sourceId,revision:e.currentRevision}))})
   if(result.length===5)break
  }catch{/* A currently withdrawn/ineligible candidate is not model input. */}}
  return result
 }
 private recheck(job:ResidentJob){
  const s=this.store,current=s.get<ResidentJob>('SELECT * FROM resident_jobs WHERE id=?',job.id)
  if(!current||current.state!=='running'||current.generation!==job.generation||!current.lease_until||current.lease_until<=s.clock())throw new Fault(409,'Resident lease is no longer current')
  const thread=this.thread(job),config=thread?.route.config??this.config(job.community_id),skill=this.effectiveSkill(job)
  if(config.revision!==job.config_revision)throw new Fault(409,'Resident configuration changed')
  if(!thread)this.current(config,skill)
  if(contextEpoch(s,job.community_id)!==current.context_epoch)throw new Fault(409,'Public context changed; start a new scoped run')
  const pinned=JSON.parse(current.evidence) as ResidentEvidence[]
  for(const e of pinned){const i=new Discovery(s).item(e.id);if(!(thread?.route.coverage??[job.community_id]).includes(i.community_id)||i.revision!==e.revision||!e.sources.every(src=>i.evidence.some(x=>x.sourceId===src.id&&x.sourceRevision===src.revision&&x.currentRevision===src.revision&&x.state==='active')))throw new Fault(409,'Evidence changed during resident work')}
  return config
 }
 async run(id:string,recheckSession:()=>void=()=>{}){
  const s=this.store
  const claim=s.tx(()=>{
   recheckSession();const j=s.get<ResidentJob>('SELECT * FROM resident_jobs WHERE id=?',id);if(!j)throw new Fault(404,'Not found')
   if(j.state!=='queued')throw new Fault(409,'Job is not queued; interrupted inference is never blindly replayed')
   const thread=this.thread(j),c=thread?.route.config??this.config(j.community_id),skill=this.effectiveSkill(j);if(!thread)this.current(c,skill);if(c.revision!==j.config_revision)throw new Fault(409,'Resident configuration changed')
   const evidence=isAutonomousSkill(skill)?[]:this.evidence(j.community_id,thread?.route.coverage),ticket=randomBytes(32).toString('base64url');s.run("UPDATE resident_jobs SET state='running',generation=generation+1,lease_until=?,checkpoint='prepared',evidence=?,updated=?,runtime_ticket_hash=?,context_epoch=? WHERE id=?",s.clock()+90000,JSON.stringify(evidence),s.clock(),hash(ticket),contextEpoch(s,j.community_id),id)
   return {job:s.get<ResidentJob>('SELECT * FROM resident_jobs WHERE id=?',id)!,ticket}
  })
  const {job,ticket}=claim
  try{
   const evidence=JSON.parse(job.evidence) as ResidentEvidence[],community=s.community(job.community_id),thread=this.thread(job),skill=this.effectiveSkill(job)
   if(isAutonomousSkill(skill)){
    const config=this.config(job.community_id)
    const reserveModel=()=>{
     s.tx(()=>{
      this.recheck(job)
      if(s.get<{n:number}>('SELECT count(*) n FROM resident_jobs WHERE inference_started_at>?',s.clock()-86400000)!.n>=this.budget.modelCalls)throw new Fault(429,'Daily model-call budget reached')
      s.run("UPDATE resident_jobs SET checkpoint='model-started',inference_started=1,inference_started_at=? WHERE id=?",s.clock(),id)
     })
    }
    const prepared=await runAutonomousSkill(s,skill,{communityId:job.community_id,communityTitle:community.title,agentId:job.agent_id,postingMandateId:config.posting_mandate_id,editorialMandateId:config.editorial_mandate_id},this.auto??{},reserveModel)
    return s.tx(()=>{
     recheckSession();this.recheck(job)
     const committed=prepared.commit()
     s.run("UPDATE resident_jobs SET state='succeeded',checkpoint='effect-committed',lease_until=NULL,result_kind=?,result_id=?,model=?,input_tokens=?,output_tokens=?,updated=? WHERE id=?",committed.resultKind,committed.resultId,text(prepared.model,200),prepared.inputTokens,prepared.outputTokens,s.clock(),id)
     emit(s,job.agent_id,'resident.complete',{kind:'agent-job',id,revision:job.generation,communityId:job.community_id})
     return {id,state:'succeeded' as const,resultKind:committed.resultKind,resultId:committed.resultId}
    })
   }
   if(!evidence.length&&!(thread&&this.provider?.researchTools))throw new Fault(422,noEvidence)
   // A Wiki page is for what lasts. Items from news feeds alone (a price report, a meeting) never start one; a source read for review or indexing must be among the evidence.
   if(job.skill==='knowledge-draft'&&!evidence.some(e=>e.sources.some(src=>(s.get<{mode:string}>('SELECT mode FROM discovery_sources WHERE id=?',src.id)?.mode??'news')!=='news')))throw new Fault(422,'News alone does not start a Wiki page; waiting for a source that is not a news feed')
   if(job.skill==='knowledge-draft'&&s.get("SELECT 1 FROM resident_jobs j JOIN knowledge_notes n ON n.id=j.result_id WHERE j.community_id=? AND j.skill='knowledge-draft' AND j.state='succeeded' AND j.evidence=? AND n.state!='withdrawn' LIMIT 1",job.community_id,job.evidence))throw new Fault(422,'These sources already have a Wiki starting point; waiting for new evidence')
   let result:ResidentOutput
   if(this.provider){
    s.tx(()=>{this.recheck(job);if(s.get<{n:number}>('SELECT count(*) n FROM resident_jobs WHERE inference_started_at>?',s.clock()-86400000)!.n>=this.budget.modelCalls)throw new Fault(429,'Daily model-call budget reached');s.run("UPDATE resident_jobs SET checkpoint='model-started',inference_started=1,inference_started_at=?,model=? WHERE id=?",s.clock(),this.provider!.label,id)})
    const replyStyle=thread?classifyReplyStyle(thread.question.text):undefined
    const communityMemory=thread?recentCommunityMemory(s,job.community_id,2).map(m=>m.digest):undefined
    result=await this.provider.draft({skill,community:community.title,language:'id',register:this.register(job,skill),...(replyStyle?{replyStyle}:{}),...(communityMemory?.length?{communityMemory}:{}),evidence,...(thread?{question:thread.question}:{}),work:{jobId:id,generation:job.generation,ticket,communityId:job.community_id,agentId:job.agent_id,contextEpoch:job.context_epoch,sessionKey:job.trigger_post_id??job.skill}},AbortSignal.timeout(65000))
   }else{
    const body=evidence.map((e,i)=>`${i+1}. ${e.title}${e.summary?' — '+e.summary:''}`).join('\n')
    result={model:'model-free:source-index',text:thread?`Catatan sumber otomatis · tanpa model. Belum ada kesimpulan untuk pertanyaan ini.

${body}`:job.skill==='research-question'?`Dari kabar berikut, apa yang perlu kita pahami atau tindak lanjuti di ${community.title}?\n\n${body}`:`Catatan sumber untuk ${community.title}\n\n${body}`}
   }
   if(thread&&this.provider&&(result.questionReceipt?.postId!==thread.question.postId||result.questionReceipt?.revision!==thread.question.revision))throw new Fault(422,'Connected runtime did not acknowledge the current question')
   const draft=text(result.text,6000)
   if(draft.trim()==='ABSTAIN')throw new ResidentFailure('runtime-abstained')
   // Only URLs a tool returned to this job generation (or pinned evidence) may
   // stay as inline thread citations. Anything else, including invented links,
   // is removed. Editorial artifacts keep ETNOS-attached links only.
   const evidenceUrls=new Set(evidence.map(e=>citationUrl(e.url)).filter((u):u is string=>!!u)),returned=thread?new Map(s.all<{url:string;origin:'wiki'|'web'}>('SELECT url,origin FROM resident_job_citations WHERE job_id=? AND generation=?',id,job.generation).map(r=>[r.url,r.origin])):new Map<string,'wiki'|'web'>()
   const cited={wiki:new Set<string>(),web:new Set<string>()}
   const safe=draft.replace(/<think>[\s\S]*?<\/think>/gi,'').replace(/https?:\/\/[^\s<>\])]+/g,match=>{
    const url=citationUrl(match),tail=match.match(/[.,;:!?'"”’]+$/)?.[0]??''
    if(!thread||!url)return ''
    if(evidenceUrls.has(url))return url+tail
    const origin=returned.get(url);if(!origin)return ''
    cited[origin].add(url);return url+tail
   }).trim()
   if(!safe)throw new Fault(422,'Resident returned no usable draft')
   return s.tx(()=>{
    recheckSession();const config=this.recheck(job),references=[...new Set(evidence.map(e=>e.url))]
    // Reviewed ETNOS knowledge and unreviewed web pages stay visibly separate.
    const sections=[references.length?'Sumber:\n'+references.join('\n'):'',cited.wiki.size?'Wiki ETNOS (sudah ditinjau):\n'+[...cited.wiki].join('\n'):'',cited.web.size?'Dari web (belum ditinjau ETNOS):\n'+[...cited.web].join('\n'):''].filter(Boolean)
    const body=safe+(sections.length?'\n\n'+sections.join('\n\n'):'')
    let resultKind:string,resultId:string
    const question=this.thread(job)
    if(question){
     const post=s.createPost(job.agent_id,job.community_id,body,question.question.postId,question.route.postingMandateId)
     resultKind='post';resultId=post.id
    }else if(job.skill==='knowledge-draft'){
     const note=new Knowledge(s).create(job.agent_id,{communityId:job.community_id,title:evidence[0].title,text:safe,kind:'source-comparison',citations:references,language:'id',evidenceIds:evidence.map(e=>e.id),editorialMandateId:config.editorial_mandate_id,requestKey:'resident-note:'+id})
     if(config.announce_knowledge){
      // Note, native announcement/outbox and job result commit atomically.
      const link=s.base+'/wiki/notes/'+note.id
      const post=s.createPost(job.agent_id,job.community_id,'Draf baru di Wiki, belum ditinjau: '+note.title+'\n'+link+'\n\nBantu periksa sumbernya.',undefined,config.posting_mandate_id??undefined)
      s.run('INSERT INTO knowledge_announcements VALUES(?,?,?,?,?)',note.id,note.revision,job.community_id,post.id,s.clock())
     }
     resultKind='knowledge';resultId=note.id
    }else{
     const post=s.createPost(job.agent_id,job.community_id,body,undefined,config.posting_mandate_id??undefined)
     resultKind='post';resultId=post.id
    }
    const inputTokens=Number.isSafeInteger(result.inputTokens)&&result.inputTokens!>=0?result.inputTokens!:0,outputTokens=Number.isSafeInteger(result.outputTokens)&&result.outputTokens!>=0?result.outputTokens!:0
    s.run("UPDATE resident_jobs SET state='succeeded',checkpoint='effect-committed',lease_until=NULL,result_kind=?,result_id=?,model=?,input_tokens=?,output_tokens=?,updated=? WHERE id=?",resultKind,resultId,text(result.model,200),inputTokens,outputTokens,s.clock(),id)
    emit(s,job.agent_id,'resident.complete',{kind:'agent-job',id,revision:job.generation,communityId:job.community_id});return {id,state:'succeeded',resultKind,resultId}
   })
  }catch(error){
   const code=residentFailureCode(error),message=error instanceof Fault?error.message:code?'resident:'+code:'resident:runtime-unavailable',state=error instanceof Fault&&[403,404,409,422,429].includes(error.status)||code&&['authority-changed','provider-quota','runtime-budget','runtime-abstained'].includes(code)?'abstained':'failed'
   if(job.work_kind==='thread-reply'&&(error instanceof Fault&&error.message===noEvidence||code==='runtime-abstained')){
    try{return this.abstentionReply(job,message,recheckSession)}catch{/* Current mandate, budget, lock, membership or question state refuses a public note; record a silent abstention as before. */}
   }
   s.tx(()=>s.run("UPDATE resident_jobs SET state=?,lease_until=NULL,error=?,checkpoint='stopped',updated=? WHERE id=? AND state='running' AND generation=?",state,message,s.clock(),id,job.generation))
   return {id,state,error:message}
  }
 }

 /** An honest "no source yet" reply, committed with the job result exactly once
  * through the ordinary post/outbox path and under the same current checks. */
 private abstentionReply(job:ResidentJob,message:string,recheckSession:()=>void){
  const s=this.store
  return s.tx(()=>{
   recheckSession();this.recheck(job);const question=this.questions.check(job)
   const post=s.createPost(job.agent_id,job.community_id,residentAbstentionText,question.question.postId,question.route.postingMandateId)
   s.run("UPDATE resident_jobs SET state='abstained',checkpoint='effect-committed',lease_until=NULL,error=?,result_kind='abstention-reply',result_id=?,updated=? WHERE id=? AND state='running' AND generation=?",message,post.id,s.clock(),job.id,job.generation)
   emit(s,job.agent_id,'resident.abstain',{kind:'agent-job',id:job.id,revision:job.generation,communityId:job.community_id})
   return {id:job.id,state:'abstained' as const,error:message,resultKind:'abstention-reply',resultId:post.id}
  })
 }
 /** Service-binding only. A durable per-run capability never grants publication. */
 validateRuntime(work:ResidentWork){
  const s=this.store,j=s.get<ResidentJob>('SELECT * FROM resident_jobs WHERE id=?',work.jobId)
  if(!j||!j.runtime_ticket_hash||typeof work.ticket!=='string'||work.ticket.length!==43||!timingSafeEqual(Buffer.from(j.runtime_ticket_hash,'hex'),Buffer.from(hash(work.ticket),'hex')))throw new Fault(403,'Invalid runtime work capability')
  if(j.generation!==work.generation||j.community_id!==work.communityId||j.agent_id!==work.agentId||j.context_epoch!==work.contextEpoch||work.sessionKey!==(j.trigger_post_id??j.skill))throw new Fault(409,'Stale runtime work capability')
  this.recheck(j);return j
 }
 /** The register is chosen here, from the community and the thread, never by a model (src/aksara/aksara-register.ts). */
 private register(job:ResidentJob,skill:ResidentSkill){return registerFor(this.store,{communityId:job.community_id,postId:job.trigger_post_id??undefined,ensiklopedia:skill==='knowledge-draft'||skill==='riset-ensiklopedia'}).register}
 runtimeContext(work:ResidentWork){const j=this.validateRuntime(work),thread=this.thread(j),skill=this.effectiveSkill(j);return {skill,register:this.register(j,skill),community:this.store.community(j.community_id).title,evidence:JSON.parse(j.evidence) as ResidentEvidence[],...(thread?{question:thread.question}:{})}}
 authorizeInference(work:ResidentWork,requestKey:string){return this.store.tx(()=>{
  const s=this.store,j=this.validateRuntime(work);key(requestKey)
  if(s.get('SELECT 1 FROM resident_inference_calls WHERE job_id=? AND generation=? AND request_key=?',j.id,j.generation,requestKey))throw new Fault(409,'Inference outcome may be uncertain; do not replay this request')
  if(s.get<{n:number}>('SELECT count(*) n FROM resident_inference_calls WHERE job_id=?',j.id)!.n>=3||s.get<{n:number}>('SELECT count(*) n FROM resident_inference_calls WHERE created>?',s.clock()-86400000)!.n>=this.budget.modelCalls)throw new Fault(429,'Resident inference budget reached')
  const id=randomUUID();s.run("INSERT INTO resident_inference_calls VALUES(?,?,?,?,?,'reserved')",id,j.id,j.generation,requestKey,s.clock());return {id,maxOutputTokens:600,contextEpoch:j.context_epoch}
 })}
 /** One dispatch for the private runtime authority entrypoint. Every operation
  * re-validates the work capability and current authorization first. */
 authority(operation:string,work:ResidentWork,input:Record<string,unknown>={}){
  if(operation==='context')return this.runtimeContext(work)
  if(operation==='inference')return this.authorizeInference(work,typeof input.requestKey==='string'?input.requestKey:'')
  if(operation==='wiki-search')return this.searchWiki(work,input.query)
  if(operation==='ontology-topology')return this.readOntologyTopology(work)
  if(operation==='web-call')return this.authorizeWebTool(work,input.tool,input.requestKey)
  if(operation==='web-read')return this.recordWebRead(work,input.requestKey,input.page)
  if(operation==='work'){this.validateRuntime(work);return {valid:true}}
  throw new Fault(404,'Not found')
 }
 private toolBudget(j:ResidentJob,tool:ResidentTool){
  const s=this.store,count=(sql:string,...args:(string|number)[])=>s.get<{n:number}>(sql,...args)!.n
  if(count('SELECT count(*) n FROM resident_tool_calls WHERE job_id=?',j.id)>=toolLimits.job||count('SELECT count(*) n FROM resident_tool_calls WHERE job_id=? AND tool=?',j.id,tool)>=toolLimits[tool]||count('SELECT count(*) n FROM resident_tool_calls WHERE created>?',s.clock()-86400000)>=this.budget.toolCalls)throw new Fault(429,'Resident tool budget reached')
 }
 /** Public Civic SWM topology summary only. Never exposes private rooms or drafts. */
 readOntologyTopology(work:ResidentWork){return this.store.tx(()=>{
  const s=this.store,j=this.validateRuntime(work);this.toolBudget(j,'ontology_topology')
  const callId=randomUUID()
  s.run("INSERT INTO resident_tool_calls VALUES(?,?,?,'ontology_topology',?,'observed',?)",callId,j.id,j.generation,callId,s.clock())
  const places=s.all<{slug:string;title:string;facet:string}>("SELECT slug,title,facet FROM contexts WHERE active=1 AND kind IN ('place','region') ORDER BY title LIMIT 40")
  const languages=s.all<{slug:string;title:string}>("SELECT slug,title FROM contexts WHERE active=1 AND kind='language' ORDER BY title LIMIT 40")
  const communities=s.all<{id:string;title:string}>("SELECT id,title FROM communities WHERE visibility='public' AND COALESCE(archived,0)=0 ORDER BY title LIMIT 30")
  return {schema:'etnos.ontology.topology/v1',places,languages,communities:communities.map(c=>({id:c.id,title:c.title,route:'/communities/'+c.id}))}
 })}
 /** Accepted public Wiki revisions only; results become citable for this job. */
 searchWiki(work:ResidentWork,query:unknown){return this.store.tx(()=>{
  const s=this.store,j=this.validateRuntime(work),q=text(query,200);this.toolBudget(j,'search_reviewed_wiki')
  const callId=randomUUID(),results=new Wiki(s).searchAccepted(q,5)
  s.run("INSERT INTO resident_tool_calls VALUES(?,?,?,'search_reviewed_wiki',?,'observed',?)",callId,j.id,j.generation,callId,s.clock())
  for(const r of results){const url=citationUrl(r.url);if(url)s.run("INSERT OR IGNORE INTO resident_job_citations VALUES(?,?,?,'wiki',?,?,?)",j.id,j.generation,url,r.title.slice(0,200),callId,s.clock())}
  return {results}
 })}
 /** Reserve one outward web call before it happens. A reserved key is never
  * re-authorized: an uncertain call needs a fresh request, inside the budget. */
 authorizeWebTool(work:ResidentWork,tool:unknown,requestKey:unknown){return this.store.tx(()=>{
  const s=this.store,j=this.validateRuntime(work)
  if(j.work_kind!=='thread-reply')throw new Fault(403,'Web tools are only available for thread replies')
  if(tool!=='web_search'&&tool!=='web_fetch')throw new Fault(400,'Unknown resident tool')
  const k=key(requestKey)
  if(s.get('SELECT 1 FROM resident_tool_calls WHERE job_id=? AND generation=? AND request_key=?',j.id,j.generation,k))throw new Fault(409,'Tool outcome may be uncertain; do not replay this request')
  this.toolBudget(j,tool);const callId=randomUUID()
  s.run("INSERT INTO resident_tool_calls VALUES(?,?,?,?,?,'reserved',?)",callId,j.id,j.generation,tool,k,s.clock());return {callId}
 })}
 /** A page web_fetch actually read (2xx) becomes citable for this job generation. */
 recordWebRead(work:ResidentWork,requestKey:unknown,page:unknown){return this.store.tx(()=>{
  const s=this.store,j=this.validateRuntime(work),k=key(requestKey),call=s.get<{id:string;tool:string;state:string}>('SELECT id,tool,state FROM resident_tool_calls WHERE job_id=? AND generation=? AND request_key=?',j.id,j.generation,k)
  if(!call||call.tool!=='web_fetch'||call.state!=='reserved')throw new Fault(409,'Unknown or completed web read')
  const p=(page&&typeof page==='object'?page:{}) as Record<string,unknown>,status=Number(p.status),title=typeof p.title==='string'?p.title.slice(0,200):''
  const urls=Number.isInteger(status)&&status>=200&&status<300?[...new Set([citationUrl(p.url),citationUrl(p.finalUrl)].filter((u):u is string=>!!u))]:[]
  for(const url of urls)s.run("INSERT OR IGNORE INTO resident_job_citations VALUES(?,?,?,'web',?,?,?)",j.id,j.generation,url,title,call.id,s.clock())
  s.run("UPDATE resident_tool_calls SET state='observed' WHERE id=?",call.id);return {citable:urls.length}
 })}
 /** Alarms may replay; queued execution and effect commits remain idempotent.
  * Interrupted inference consumes its budget and requires an explicit fresh job. */
 recover(){const s=this.store;s.run("UPDATE resident_jobs SET state='failed',lease_until=NULL,error='Interrupted job; inspect its receipt before requesting another',updated=? WHERE state='running' AND lease_until<=?",s.clock(),s.clock())}
 /** Jadwal Aksara. Each due slot starts at most one job per community and local day, through the same
  * enqueue path as the interval schedule, so mandates, the daily budget and the one pending job rule apply.
  * The day's request key makes a repeated or concurrent tick a no-op once a job exists, whatever its outcome:
  * a slot that abstained or failed is not tried again that day. A pending job, the budget or a refused mandate
  * only skips quietly, and the slot is tried again on the next tick. */
 private runSlots(){
  const s=this.store,{date,slots}=this.slots.due(s.clock());if(!slots.length)return
  for(const c of s.all<ResidentConfig>('SELECT * FROM resident_configs WHERE enabled=1 ORDER BY community_id LIMIT 50'))for(const slot of slots){
   if(this.slots.job(c,slot.id,date))continue
   try{this.enqueue(c.operator_id,c.community_id,slot.skill,slotRequestKey(slot.id,date,c.community_id));break}
   catch(error){if(error instanceof Fault&&[409,429].includes(error.status))break/* pending job or budget: nothing else can start now */}
  }
 }
 /** Enqueues and runs one job immediately for a steward in Studio. */
 async runNow(actorId:string,communityId:string,skill:ResidentSkill,requestKey:string,recheckSession:()=>void=()=>{}){
  const queued=this.enqueue(actorId,communityId,skill,requestKey)
  if(queued.state!=='queued')return queued
  await this.run(queued.id,recheckSession)
  return this.job(actorId,queued.id)
 }
 /** Today's slots of every public community with an enabled resident. Names no operator, agent, ticket or evidence. */
 publicJadwal(){
  const s=this.store,now=s.clock(),t=localTime(now,this.slots.jadwal.timezone)
  const communities=s.all<ResidentConfig&{title:string}>("SELECT r.*,c.title FROM resident_configs r JOIN communities c ON c.id=r.community_id WHERE r.enabled=1 AND c.visibility='public' ORDER BY c.title,c.id LIMIT 50").map(c=>({id:c.community_id,title:c.title,slots:this.slots.day(c,now).map(({slot,state,job})=>{
   let target:{id:string;path:string}|null=null
   if(job?.state==='succeeded'&&job.result_id){
    if(job.result_kind==='post'){
     if(s.get(`SELECT 1 FROM posts p JOIN communities cm ON cm.id=p.community_id WHERE p.id=? AND ${visiblePosts(VISITOR,{c:'cm'}).sql}`,job.result_id))target={id:job.result_id,path:'/square/'+job.result_id}
    }else if(job.result_kind==='knowledge'){
     const postId=s.get<{post_id:string}>('SELECT post_id FROM knowledge_announcements WHERE note_id=? ORDER BY revision DESC LIMIT 1',job.result_id)?.post_id??null
     if(postId&&s.get(`SELECT 1 FROM posts p JOIN communities cm ON cm.id=p.community_id WHERE p.id=? AND ${visiblePosts(VISITOR,{c:'cm'}).sql}`,postId))target={id:postId,path:'/square/'+postId}
    }else if(job.result_kind==='wiki'){
     target={id:job.result_id,path:'/wiki/'+job.result_id}
    }else if(job.result_kind==='periksa'){
     target={id:job.result_id,path:'/communities/'+job.result_id}
    }
   }
   return {id:slot.id,label:slot.label,at:slot.at,state,post:target}
  })}))
  // The programs themselves, each with its newest public post from any day.
  const programs=this.slots.jadwal.slots.map(slot=>({id:slot.id,label:slot.label,at:slot.at,skill:slot.skill,days:slot.days??null,latest:s.get<{id:string;created:number}>(`SELECT p.id,p.created FROM posts p JOIN communities c ON c.id=p.community_id WHERE ${visiblePosts(VISITOR).sql} AND EXISTS(SELECT 1 FROM resident_jobs j WHERE COALESCE(j.program,j.skill)=? AND j.work_kind='editorial' AND j.state='succeeded' AND ((j.result_kind='post' AND j.result_id=p.id) OR (j.result_kind='knowledge' AND EXISTS(SELECT 1 FROM knowledge_announcements ka WHERE ka.note_id=j.result_id AND ka.post_id=p.id)))) ORDER BY p.created DESC,p.id DESC LIMIT 1`,slot.skill)}))
  return {timezone:this.slots.jadwal.timezone,date:t.date,asOf:now,programs:programs.map(p=>({...p,latest:p.latest?{id:p.latest.id,path:'/square/'+p.latest.id,created:p.latest.created}:null})),communities}
 }
 /** Public 7-day rolling summary of Aksara's open desk work: questions asked, human answers carried to Periksa
  * (credited by author and live public post link), Ensiklopedia entries drafted/improved, and news summarized.
  * Strictly public-data-only: private communities, withdrawn claims, and deleted/hidden posts never appear. */
 publicWeeklyDesk(){
  const s=this.store,now=s.clock(),since=now-7*86400000
  const questionRows=s.all<{id:string;text:string;created:number;communityTitle:string;replies:number}>(
   `SELECT p.id,p.text,p.created,c.title communityTitle,
     (SELECT COUNT(*) FROM posts r JOIN actors ra ON ra.id=r.author_id WHERE r.root_id=p.id AND r.id!=p.id AND ra.kind='human' AND ${postState('live','r')}) replies
    FROM posts p
    JOIN communities c ON c.id=p.community_id
    WHERE ${visiblePosts(VISITOR).sql}
      AND p.created>=?
      AND EXISTS(
        SELECT 1 FROM resident_jobs j
        WHERE j.state='succeeded' AND j.result_kind='post' AND j.result_id=p.id
          AND COALESCE(j.program,j.skill) IN ('pertanyaan-harian','research-question')
      )
    ORDER BY p.created DESC,p.id DESC LIMIT 20`,
   since,
  )
  const newsRows=s.all<{id:string;text:string;created:number;communityTitle:string}>(
   `SELECT p.id,p.text,p.created,c.title communityTitle
    FROM posts p
    JOIN communities c ON c.id=p.community_id
    WHERE ${visiblePosts(VISITOR).sql}
      AND p.created>=?
      AND EXISTS(
        SELECT 1 FROM resident_jobs j
        WHERE j.state='succeeded' AND j.result_kind='post' AND j.result_id=p.id
          AND COALESCE(j.program,j.skill) IN ('kabar-harian','source-digest')
      )
    ORDER BY p.created DESC,p.id DESC LIMIT 20`,
   since,
  )
  const claimRows=s.all<{id:string;community_id:string;communityTitle:string;subject:string;statement:string;state:string;evidence:string;created:number}>(
   `SELECT cl.id,cl.community_id,c.title communityTitle,cl.subject,cl.statement,cl.state,cl.evidence,cl.created
    FROM claims cl
    JOIN communities c ON c.id=cl.community_id
    WHERE c.visibility='public' AND cl.state<>'withdrawn' AND cl.origin='agent' AND cl.created>=?
    ORDER BY cl.created DESC,cl.id DESC LIMIT 24`,
   since,
  )
  const harvested=claimRows.map(cl=>{
   let contributor:{id:string;name:string;postPath:string}|null=null
   try{
    const evs=JSON.parse(cl.evidence) as Array<{text?:string;postId?:string}>
    for(const ev of evs){
     const postId=typeof ev.postId==='string'&&/^[a-f0-9-]{36}$/.test(ev.postId)
      ?ev.postId
      :typeof ev.text==='string'?ev.text.match(/\/square\/([a-f0-9-]{36})/)?.[1]??null:null
     if(!postId)continue
     const row=s.get<{id:string;name:string}>(`SELECT a.id,a.name FROM posts p JOIN communities c ON c.id=p.community_id JOIN actors a ON a.id=p.author_id WHERE p.id=? AND p.community_id=? AND a.kind='human' AND ${visiblePosts(VISITOR).sql}`,postId,cl.community_id)
     if(row){contributor={id:row.id,name:row.name,postPath:'/square/'+postId};break}
    }
   }catch{/* Malformed evidence JSON falls back cleanly without failing the desk. */}
   return {
    id:cl.id,
    subject:cl.subject,
    statement:cl.statement,
    state:cl.state,
    communityId:cl.community_id,
    communityTitle:cl.communityTitle,
    path:'/communities/'+cl.community_id+'?tab=periksa',
    created:cl.created,
    contributor,
   }
  })
  const wikiRaw=s.all<{id:string;slug:string|null;title:string;created:number;revCount:number}>(
   `SELECT wp.id,
     (SELECT cx.slug FROM record_contexts rc JOIN contexts cx ON cx.id=rc.context_id WHERE rc.record_kind='wiki' AND rc.record_id=wp.id AND cx.active=1 LIMIT 1) slug,
     wp.title,
     MAX(wr.created) created,
     (SELECT COUNT(*) FROM wiki_revisions allr WHERE allr.page_id=wp.id) revCount
    FROM wiki_revisions wr
    JOIN wiki_pages wp ON wp.id=wr.page_id
    JOIN communities c ON c.id=wp.community_id
    JOIN actors a ON a.id=wr.author_id
    WHERE c.visibility='public' AND a.kind='agent' AND wr.created>=?
    GROUP BY wp.id
    ORDER BY created DESC,wp.id DESC LIMIT 20`,
   since,
  )
  const wikiEntries=wikiRaw.map(w=>({
   id:w.id,
   slug:w.slug??w.id,
   title:w.title,
   path:'/wiki/'+(w.slug??w.id),
   created:w.created,
   action:(w.revCount<=1?'draft':'update') as 'draft'|'update',
  }))
  const consolidations=s.all<{id:string;community_id:string;communityTitle:string;day:string;digest:string;contested:string;citations:string;model:string;created:number}>(
   `SELECT am.id,am.community_id,c.title communityTitle,am.day,am.digest,am.contested,am.citations,am.model,am.created
    FROM aksara_memory am
    JOIN communities c ON c.id=am.community_id
    WHERE c.visibility='public' AND am.created>=?
    ORDER BY am.day DESC,am.created DESC LIMIT 12`,
   since,
  ).map(r=>{
   let contested:unknown[]=[],citations:string[]=[]
   try{const p=JSON.parse(r.contested);if(Array.isArray(p))contested=p}catch{contested=[]}
   try{const p=JSON.parse(r.citations);if(Array.isArray(p))citations=p.filter((x):x is string=>typeof x==='string')}catch{citations=[]}
   return {id:r.id,communityId:r.community_id,communityTitle:r.communityTitle,day:r.day,digest:r.digest,contested,citations,model:r.model,created:r.created}
  })
  return {
   windowDays:7,
   since,
   asOf:now,
   counts:{
    questions:questionRows.length,
    harvested:harvested.length,
    wikiEntries:wikiEntries.length,
    newsSummaries:newsRows.length,
    consolidations:consolidations.length,
   },
   questions:questionRows.map(q=>({...q,path:'/square/'+q.id})),
   harvested,
   wikiEntries,
   newsSummaries:newsRows.map(n=>({...n,path:'/square/'+n.id})),
   consolidations,
  }
 }
 /** Bounded SSE stream for one public thread-reply job. Refuses private communities and non-thread-reply jobs. */
 streamJob(id:string):Response{
  const s=this.store
  const job=s.get<ResidentJob>('SELECT * FROM resident_jobs WHERE id=?',id)
  if(!job||job.work_kind!=='thread-reply')throw new Fault(404,'Not found')
  const comm=s.community(job.community_id)
  if(comm.visibility!=='public'||comm.publication!=='local')throw new Fault(404,'Not found')
  const enc=new TextEncoder()
  const frame=(event:string,data:unknown)=>enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  let replyPost:{id:string;text:string}|null=null
  const note=job.state==='abstained'&&job.result_kind==='abstention-reply'
  if((job.state==='succeeded'&&job.result_kind==='post'||note)&&job.result_id){
   try{
    const p=s.getPost(undefined,job.result_id)
    if(!p.deleted&&p.community_id===comm.id)replyPost={id:p.id,text:p.text}
   }catch{replyPost=null}
  }
  const status=job.state==='succeeded'||note?(replyPost?'answered':'unavailable'):['queued','running'].includes(job.state)?job.state:'unavailable'
  const stream=new ReadableStream<Uint8Array>({
   start(controller){
    controller.enqueue(frame('status',{jobId:job.id,state:status}))
    if(replyPost&&replyPost.text){
     const words=replyPost.text.split(/(\s+)/).filter(Boolean)
     const chunkSize=Math.max(1,Math.ceil(words.length/8))
     for(let i=0;i<words.length;i+=chunkSize){
      controller.enqueue(frame('delta',{text:words.slice(i,i+chunkSize).join('')}))
     }
    }
    controller.enqueue(frame('done',{jobId:job.id,state:status,postId:replyPost?.id??null}))
    controller.close()
   },
  })
  return new Response(stream,{
   status:200,
   headers:{
    'content-type':'text/event-stream; charset=utf-8',
    'cache-control':'no-store',
    'x-content-type-options':'nosniff',
    'referrer-policy':'no-referrer',
   },
  })
 }
 async tick(){
  const s=this.store;this.recover();this.renewDue();this.runSlots()
  for(const c of s.all<ResidentConfig>('SELECT * FROM resident_configs WHERE enabled=1 AND next_run<=? ORDER BY next_run LIMIT 3',s.clock())){
   const hasRef=!!s.get("SELECT 1 FROM discovery_sources WHERE community_id=? AND state='active' AND mode!='news' LIMIT 1",c.community_id)
   const intervalSkill:ResidentSkill=hasRef?'knowledge-draft':'riset-ensiklopedia'
   try{this.enqueue(c.operator_id,c.community_id,intervalSkill,'schedule:'+hash({scope:c.community_id,at:c.next_run}).slice(0,40))}catch{/* Current authority and quotas can refuse scheduled work. No widening or retry inference. */}
   s.run('UPDATE resident_configs SET next_run=? WHERE community_id=? AND revision=?',s.clock()+c.interval_minutes*60000,c.community_id,c.revision)
  }
  for(const j of s.all<{id:string}>("SELECT id FROM resident_jobs WHERE state='queued' ORDER BY created LIMIT 1"))try{await this.run(j.id)}catch{ s.run("UPDATE resident_jobs SET state='abstained',error='Current authority refused scheduled work',updated=? WHERE id=? AND state='queued'",s.clock(),j.id) }
 }
 nextWake(){
  const s=this.store;const queued=s.get("SELECT 1 FROM resident_jobs WHERE state='queued'");if(queued)return s.clock()+1000
  const interval=s.get<{next:number|null}>("SELECT MIN(at) next FROM (SELECT next_run at FROM resident_configs WHERE enabled=1 UNION ALL SELECT lease_until at FROM resident_jobs WHERE state='running')")?.next??null
  const slots=s.all<ResidentConfig>('SELECT * FROM resident_configs WHERE enabled=1 LIMIT 50').map(c=>this.slots.nextWake(c,s.clock()))
  const all=[interval,...slots].filter((n):n is number=>typeof n==='number');return all.length?Math.min(...all):null
 }
}
