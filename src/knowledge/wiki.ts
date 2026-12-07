import {randomUUID,createHash} from 'node:crypto'
import {EtnosCore,Fault,MANDATE_MAX_MS} from '../core/core.ts'
import { visiblePosts, VISITOR } from '../posts/visibility.ts'
import {canonical} from '../core/transport.ts'
import {checkPage,type PageBasis} from '../news/desk.ts'

type Page={id:string;community_id:string;title:string;revision_id:string|null;created:number;draft:number}
type Proposal={id:string;page_id:string;author_id:string;base_revision_id:string|null;text:string;citations:string;language:string;perspective:string;digest:string;state:'pending'|'accepted'|'rejected';created:number;editorial_mandate_id:string|null;basis:string|null}
type Revision={id:string;page_id:string;parent_id:string|null;proposal_id:string;author_id:string;reviewer_id:string;text:string;citations:string;language:string;perspective:string;digest:string;created:number}
export type TrailStep={kind:'sources'|'note'|'announced'|'earlier'|'proposed'|'page'|'work';at:number|null;label:string;actor?:{id:string;name:string;kind:string};href?:string;detail?:string;state?:string;items?:{href:string;label:string;news:boolean}[];contexts?:{slug:string;title:string}[]}
/** A citation that names a news-desk story: this node's own /news/:id link or the desk's public story link. */
export function newsStoryId(url:string,base:string){
  try{const u=new URL(url),own=new URL(base)
    if(u.origin===own.origin){const m=u.pathname.match(/^\/news\/(\d{1,12})\/?$/);return m?m[1]:null}
    if(u.hostname==='westpapua.watch'&&/^\/story\/?$/.test(u.pathname)){const id=u.searchParams.get('id')??'';return /^\d{1,12}$/.test(id)?id:null}
  }catch{}
  return null
}
function text(value:string,max:number) {if(typeof value!=='string'||!value.trim()||value.length>max)throw new Fault(400,'Invalid input');return value.trim()}
function citations(values:string[]) {
  if(!Array.isArray(values)||values.length>20) throw new Fault(400,'At most 20 public citations')
  return values.map(value=>{
    try {
      const url=new URL(text(value,2000))
      if(url.protocol!=='https:'||url.username||url.password) throw Error()
      return url.href
    } catch { throw new Fault(400,'Citations must be HTTPS URLs intended for public disclosure') }
  })
}

/** Public editorial knowledge, not a private institutional Library.
 * Proposals are restricted; human acceptance creates a separate public revision.
 * No network fetch, automatic source ingestion, AT export or training consent.
 */
/** Markdown/HTML-stripped prose for public excerpts. */
function plainWikiText(text:string){return text.replace(/```[\s\S]*?```/g,' ').replace(/\s?\[\d+(?:\s*,\s*\d+)*\]/g,'').replace(/!\[[^\]]*\]\([^)]*\)/g,' ').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/<[^>]*>/g,' ').replace(/^\s{0,3}#{1,6}\s+.*$/gm,' ').replace(/[*_`~>|]/g,'').replace(/\s+/g,' ').trim()}
export class Wiki {
  private store:EtnosCore
  constructor(store:EtnosCore) {this.store=store}
  /** Who reviewed a revision: null while a live revision waits for review or after it was reverted. */
  private reviewerOf(revisionId:string,reviewerId:string){
    const r=this.store.get<{state:string;reviewer_id:string|null}>('SELECT state,reviewer_id FROM wiki_reviews WHERE revision_id=?',revisionId)
    if(!r)return this.attribution(reviewerId)
    return r.state==='reviewed'&&r.reviewer_id?this.attribution(r.reviewer_id):null
  }
  private reviewStateOf(revisionId:string){return this.store.get<{state:string}>('SELECT state FROM wiki_reviews WHERE revision_id=?',revisionId)?.state??'reviewed'}
  private attribution(actorId:string){const actor=this.store.actor(actorId);return {id:actor.id,name:actor.name,kind:actor.kind}}
  private human(actorId:string) {if(this.store.actor(actorId).kind!=='human')throw new Fault(403,'Human knowledge contributor required; posting mandates do not authorize Wiki changes')}
  private authorizeProposal(actorId:string,communityId:string,mandateId?:string|null,consume=true){
    const s=this.store,actor=s.actor(actorId);s.requireMember(actorId,communityId)
    const group=s.get<{contributor_group_id:string|null}>('SELECT contributor_group_id FROM wiki_policies WHERE community_id=?',communityId)?.contributor_group_id
    if(group&&!s.get('SELECT 1 FROM group_members WHERE group_id=? AND actor_id=? AND active=1',group,actorId))throw new Fault(403,'Current contributor group membership required')
    if(actor.kind==='human')return
    const grant=s.get<{agent_id:string;community_id:string;issuer_id:string;expires:number;revoked:number;hourly_limit:number}>('SELECT * FROM editorial_mandates WHERE id=?',mandateId??'')
    let current=!!grant&&!grant.revoked&&grant.agent_id===actorId&&grant.community_id===communityId&&grant.expires>s.clock()&&actor.operator_id===grant.issuer_id
    let lapsed:unknown=null
    if(current){try{s.requireSteward(grant!.issuer_id,communityId)}catch(e){current=false;lapsed=e}}
    if(!current){
      // The agent switch stands in for an editorial mandate, including at acceptance of a proposal whose mandate has since expired.
      const sw=s.activeSwitch(actorId,communityId,'wiki')
      if(!sw){if(lapsed)throw lapsed;throw new Fault(403,'Current editorial proposal mandate required; posting mandates alone do not authorize knowledge changes')}
      if(consume&&s.get<{n:number}>('SELECT count(*) AS n FROM wiki_proposals p JOIN wiki_pages w ON w.id=p.page_id WHERE p.author_id=? AND w.community_id=? AND p.created>?',actorId,communityId,s.clock()-86400000)!.n>=sw.dailyLimit)throw new Fault(429,'Editorial proposal budget exceeded')
      return
    }
    if(consume&&s.get<{n:number}>('SELECT count(*) AS n FROM wiki_proposals p JOIN wiki_pages w ON w.id=p.page_id WHERE p.author_id=? AND w.community_id=? AND p.created>?',actorId,communityId,s.clock()-3600000)!.n>=grant!.hourly_limit)throw new Fault(429,'Editorial proposal budget exceeded')
  }
  checkProposalAuthority(actorId:string,communityId:string,mandateId?:string|null){this.authorizeProposal(actorId,communityId,mandateId,false)}
  grant(operator:string,agentId:string,communityId:string,purpose:string,expires:number,hourlyLimit=3){return this.store.tx(()=>{
    const s=this.store;s.requireSteward(operator,communityId);s.requireMember(agentId,communityId)
    const agent=s.actor(agentId)
    if(agent.kind!=='agent'||agent.operator_id!==operator)throw new Fault(403,'Registered agent operator required')
    if(s.community(communityId).visibility!=='public')throw new Fault(400,'This editorial path is for public knowledge only')
    if(!Number.isSafeInteger(expires)||expires<=s.clock()||expires>s.clock()+MANDATE_MAX_MS||!Number.isInteger(hourlyLimit)||hourlyLimit<1||hourlyLimit>10)throw new Fault(400,'Invalid editorial mandate bounds')
    const id=randomUUID();s.run('INSERT INTO editorial_mandates VALUES(?,?,?,?,?,?,0,?)',id,agentId,communityId,operator,text(purpose,500),expires,hourlyLimit);s.audit(operator,'wiki.mandate.issue',communityId);return {id,expires}
  })}
  revoke(operator:string,mandateId:string){return this.store.tx(()=>{
    const s=this.store,m=s.get<{agent_id:string;community_id:string;issuer_id:string}>('SELECT * FROM editorial_mandates WHERE id=?',mandateId)
    if(!m)throw new Fault(404,'Not found');this.human(operator)
    if(s.actor(m.agent_id).operator_id!==operator)s.requireSteward(operator,m.community_id)
    s.run('UPDATE editorial_mandates SET revoked=1 WHERE id=?',mandateId);s.audit(operator,'wiki.mandate.revoke',m.community_id);return {ok:true}
  })}
  private page(pageId:string) {
    const p=this.store.get<Page>('SELECT * FROM wiki_pages WHERE id=?',pageId)
    if(!p || this.store.community(p.community_id).visibility!=='public') throw new Fault(404,'Not found')
    return p
  }
  create(actorId:string,communityId:string,title:string) {
    const s=this.store
    return s.tx(()=>{
      s.requireSteward(actorId,communityId);this.human(actorId)
      if(s.community(communityId).visibility!=='public')throw new Fault(400,'Protected knowledge stays in Aksara; this Wiki is public')
      const id=randomUUID()
      s.run('INSERT INTO wiki_pages(id,community_id,title,created) VALUES(?,?,?,?)',id,communityId,text(title,160),s.clock())
      s.audit(actorId,'wiki.create',id)
      return this.read(id)
    })
  }
  private draftAccess(page:Page,actorId?:string){
    if(!page.draft||page.revision_id)return
    if(!actorId)throw new Fault(404,'Not found')
    this.store.requireMember(actorId,page.community_id)
    if(this.store.get('SELECT 1 FROM wiki_proposals WHERE page_id=? AND author_id=?',page.id,actorId))return
    try{this.reviewer(actorId,page.community_id)}catch{throw new Fault(404,'Not found')}
  }
  createDraft(actorId:string,communityId:string,title:string,draft:{text:string;citations:string[];language:string;perspective:string},requestKey?:string){
    if(requestKey!==undefined&&!/^[-a-f0-9]{36}$/.test(requestKey))throw new Fault(400,'Invalid request key')
    const digest=createHash('sha256').update(canonical({communityId,title,draft})).digest('hex')
    return this.store.tx(()=>{const s=this.store;s.requireSteward(actorId,communityId);this.human(actorId)
      if(requestKey){const prior=s.get<{digest:string;page_id:string}>('SELECT digest,page_id FROM wiki_requests WHERE actor_id=? AND request_key=?',actorId,requestKey);if(prior){if(prior.digest!==digest)throw new Fault(409,'This request already contains another wiki draft');return this.read(prior.page_id,actorId)}}
      const page=this.create(actorId,communityId,title);s.run('UPDATE wiki_pages SET draft=1 WHERE id=?',page.id);this.propose(actorId,page.id,null,draft.text,draft.citations,draft.language,draft.perspective);if(requestKey)s.run('INSERT INTO wiki_requests VALUES(?,?,?,?)',actorId,requestKey,digest,page.id);return this.read(page.id,actorId)})
  }
  /** A contributor or a mandated agent proposes a page that does not exist yet.
   * The page stays a hidden draft until a reviewer accepts the proposal. `basis`
   * holds the source sentences the text rests on, for the reviewer to compare. */
  proposePage(actorId:string,communityId:string,title:string,draft:{text:string;citations:string[];language:string;perspective:string},editorialMandateId?:string,basis?:PageBasis[]){
    const s=this.store
    return s.tx(()=>{
      if(s.community(communityId).visibility!=='public')throw new Fault(404,'Not found')
      this.authorizeProposal(actorId,communityId,editorialMandateId,false)
      const name=text(title,160),sources=citations(draft.citations)
      if(s.get("SELECT 1 FROM wiki_pages w WHERE w.community_id=? AND lower(w.title)=lower(?) AND (w.revision_id IS NOT NULL OR w.draft=0 OR EXISTS(SELECT 1 FROM wiki_proposals p WHERE p.page_id=w.id AND p.state='pending'))",communityId,name))throw new Fault(409,'A page with this title exists or awaits review')
      if(s.get<{n:number}>("SELECT count(*) AS n FROM wiki_pages w JOIN wiki_proposals p ON p.page_id=w.id WHERE w.community_id=? AND w.draft=1 AND w.revision_id IS NULL AND p.author_id=? AND p.state='pending'",communityId,actorId)!.n>=60)throw new Fault(429,'Too many new pages await review')
      let stored:string|null=null
      if(basis!==undefined){
        if(!Array.isArray(basis)||basis.length<1||basis.length>80)throw new Fault(400,'Invalid basis')
        const quotes=basis.map(b=>{if(!b||!Number.isInteger(b.source)||b.source<1||b.source>sources.length)throw new Fault(400,'Basis must name a cited source');return {source:b.source,text:text(b.text,700)}})
        stored=JSON.stringify({quotes,checks:checkPage(draft.text,quotes,sources.length,sources)})
      }
      const id=randomUUID()
      s.run('INSERT INTO wiki_pages(id,community_id,title,created,draft) VALUES(?,?,?,?,1)',id,communityId,name,s.clock())
      const result=this.propose(actorId,id,null,draft.text,draft.citations,draft.language,draft.perspective,editorialMandateId)
      if(stored)s.run('UPDATE wiki_proposals SET basis=? WHERE id=?',stored,result.id)
      s.audit(actorId,'wiki.propose.page',id)
      return {...result,pageId:id,checks:stored?JSON.parse(stored).checks:null}
    })
  }
  policy(actorId:string,communityId:string){this.store.requireSteward(actorId,communityId);return this.store.get<{contributor_group_id:string|null;reviewer_group_id:string|null}>('SELECT contributor_group_id,reviewer_group_id FROM wiki_policies WHERE community_id=?',communityId)??{contributor_group_id:null,reviewer_group_id:null}}
  setPolicy(actorId:string,communityId:string,contributor:string|null,reviewer:string|null){
    return this.store.tx(()=>{const s=this.store;s.requireSteward(actorId,communityId);this.human(actorId)
      for(const group of [contributor,reviewer])if(group&&!s.get("SELECT 1 FROM group_members WHERE group_id=? AND actor_id=? AND active=1 AND role IN ('owner','steward')",group,actorId))throw new Fault(403,'Group steward required to bind an editorial group')
      s.run('INSERT INTO wiki_policies(community_id,contributor_group_id,reviewer_group_id) VALUES(?,?,?) ON CONFLICT(community_id) DO UPDATE SET contributor_group_id=excluded.contributor_group_id,reviewer_group_id=excluded.reviewer_group_id',communityId,contributor,reviewer);s.audit(actorId,'wiki.policy',communityId);return this.policy(actorId,communityId)})
  }
  private reviewer(actorId:string,communityId:string){const s=this.store;s.requireSteward(actorId,communityId);this.human(actorId);const group=this.policy(actorId,communityId).reviewer_group_id;if(group&&!s.get('SELECT 1 FROM group_members WHERE group_id=? AND actor_id=? AND active=1',group,actorId))throw new Fault(403,'Current reviewer group membership required')}
  /** The period a page is about, as years (negative is BCE). Not when it was written. */
  private timeOf(pageId:string){
    const t=this.store.get<{from_year:number;to_year:number;precision:string;note:string}>("SELECT from_year,to_year,precision,note FROM record_times WHERE record_kind='wiki' AND record_id=?",pageId)
    return t?{from:t.from_year,to:t.to_year,precision:t.precision,note:t.note}:null
  }
  setTime(actorId:string,pageId:string,when:{from:number;to:number;precision:string;note:string}|null){
    return this.store.tx(()=>{const s=this.store,page=this.page(pageId)
      try{this.reviewer(actorId,page.community_id)}catch{throw new Fault(404,'Not found')}
      if(when===null){s.run("DELETE FROM record_times WHERE record_kind='wiki' AND record_id=?",page.id);s.audit(actorId,'wiki.time.clear',page.id);return {time:null}}
      const limit=new Date(s.clock()).getUTCFullYear()
      if(!Number.isSafeInteger(when.from)||!Number.isSafeInteger(when.to)||when.from>when.to||when.from<-5_000_000_000||when.to>limit||!['year','decade','century','millennium','deep'].includes(when.precision)||typeof when.note!=='string'||when.note.length>200)throw new Fault(400,'Invalid period')
      s.run("INSERT INTO record_times VALUES('wiki',?,?,?,?,?,?,?) ON CONFLICT(record_kind,record_id) DO UPDATE SET from_year=excluded.from_year,to_year=excluded.to_year,precision=excluded.precision,note=excluded.note,issuer_id=excluded.issuer_id,created=excluded.created",page.id,when.from,when.to,when.precision,when.note.trim(),actorId,s.clock())
      s.audit(actorId,'wiki.time',page.id);return {time:this.timeOf(page.id)}})
  }
  /** Reviewed pages in public communities that carry a period, newest period first. */
  timeline(){
    return this.store.all<{id:string;community_id:string;title:string;text:string;from_year:number;to_year:number;precision:string;note:string}>("SELECT w.id,w.community_id,w.title,r.text,t.from_year,t.to_year,t.precision,t.note FROM record_times t JOIN wiki_pages w ON w.id=t.record_id JOIN communities c ON c.id=w.community_id JOIN wiki_revisions r ON r.id=w.revision_id AND r.page_id=w.id WHERE t.record_kind='wiki' AND c.visibility='public' AND w.draft=0 ORDER BY t.from_year DESC,t.to_year DESC,w.title LIMIT 500")
      .map(({text,from_year,to_year,...row})=>({...row,from:from_year,to:to_year,excerpt:plainWikiText(text).slice(0,200)}))
  }
  read(pageId:string,actorId?:string) {
    const page=this.page(pageId)
    this.draftAccess(page,actorId)
    const revision=page.revision_id?this.store.get<Revision>('SELECT * FROM wiki_revisions WHERE id=?',page.revision_id):null
    if(!revision)return {...page,revision:null,time:this.timeOf(page.id)}
    const {proposal_id:_privateProposal,...accepted}=revision
    const review=this.store.get<{state:string;reviewer_id:string|null}>('SELECT state,reviewer_id FROM wiki_reviews WHERE revision_id=?',revision.id)
    // A live revision names no reviewer until a person has reviewed it.
    const reviewer=review?(review.reviewer_id&&review.state==='reviewed'?this.attribution(review.reviewer_id):null):this.attribution(revision.reviewer_id)
    return {...page,time:this.timeOf(page.id),revision:{...accepted,reviewer_id:reviewer?.id??null,review:review?.state??'reviewed',authorKind:this.store.actor(revision.author_id).kind,author:this.attribution(revision.author_id),reviewer,citations:JSON.parse(revision.citations) as string[]}}
  }
  list(communityId:string,actorId?:string) {
    const s=this.store
    if(s.community(communityId).visibility!=='public')throw new Fault(404,'Not found')
    return this.all(actorId,communityId)
  }
  /** Public discovery is built only from accepted revisions. Never include a
   * draft snippet, private room, proposal identity or inferred popularity. */
  discover(){
    return this.store.all<{id:string;community_id:string;title:string;revision_id:string;text:string;created:number;language:string;citations:string;author_id:string;reviewer_id:string}>("SELECT w.id,w.community_id,w.title,w.revision_id,r.text,r.created,r.language,r.citations,r.author_id,r.reviewer_id FROM wiki_pages w JOIN communities c ON c.id=w.community_id JOIN wiki_revisions r ON r.id=w.revision_id AND r.page_id=w.id WHERE c.visibility='public' AND w.draft=0 ORDER BY r.created DESC,w.id DESC LIMIT 100").map(row=>{
      const {text,created,citations,author_id,reviewer_id,...page}=row,cited=JSON.parse(citations) as string[]
      const excerpt=plainWikiText(text).slice(0,360)
      return {...page,excerpt,updated:created,citationCount:cited.length,newsCitations:cited.filter(url=>newsStoryId(url,this.store.base)).length,sectionCount:(text.match(/^#{1,4}\s+/gm)??[]).length,authorKind:this.store.actor(author_id).kind,reviewer:this.reviewerOf(row.revision_id,reviewer_id),review:this.reviewStateOf(row.revision_id)}
    })
  }
  /** Resident evidence lookup over current accepted revisions of public pages
   * only. Never drafts, pending/rejected proposals, earlier revisions or
   * protected rooms. Callers re-check their own authority before use. */
  searchAccepted(query:string,limit=5){
    const terms=[...new Set(query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(t=>Array.from(t).length>=3))].slice(0,6)
    if(!terms.length)return []
    const score=terms.map(()=>"(instr(lower(w.title||' '||r.text),?)>0)").join('+')
    const rows=this.store.all<{id:string;title:string;text:string;score:number}>(`SELECT w.id,w.title,r.text,(${score}) score FROM wiki_pages w JOIN communities c ON c.id=w.community_id JOIN wiki_revisions r ON r.id=w.revision_id AND r.page_id=w.id WHERE c.visibility='public' AND w.draft=0 AND (${score})>0 ORDER BY score DESC,r.created DESC,w.id DESC LIMIT ?`,...terms,...terms,Math.max(1,Math.min(limit,5)))
    return rows.map(row=>{
      const plain=plainWikiText(row.text),lower=plain.toLowerCase(),first=Math.min(...terms.map(t=>{const i=lower.indexOf(t);return i<0?Infinity:i}))
      const start=Number.isFinite(first)?Math.max(0,first-80):0,excerpt=(start>0?'…':'')+plain.slice(start,start+280).trim()+(start+280<plain.length?'…':'')
      return {pageId:row.id,title:row.title,excerpt,url:this.store.base+'/wiki/'+row.id}
    })
  }
  all(actorId?:string,communityId?:string){return this.store.all<Page>("SELECT w.* FROM wiki_pages w JOIN communities c ON c.id=w.community_id WHERE c.visibility='public' AND (? IS NULL OR w.community_id=?) AND (w.draft=0 OR w.revision_id IS NOT NULL OR (EXISTS(SELECT 1 FROM memberships m WHERE m.community_id=w.community_id AND m.actor_id=? AND m.active=1) AND (EXISTS(SELECT 1 FROM wiki_proposals p WHERE p.page_id=w.id AND p.author_id=?) OR EXISTS(SELECT 1 FROM memberships m WHERE m.community_id=w.community_id AND m.actor_id=? AND m.active=1 AND m.role IN ('owner','moderator') AND (NOT EXISTS(SELECT 1 FROM wiki_policies wp WHERE wp.community_id=w.community_id AND wp.reviewer_group_id IS NOT NULL) OR EXISTS(SELECT 1 FROM wiki_policies wp JOIN group_members gm ON gm.group_id=wp.reviewer_group_id WHERE wp.community_id=w.community_id AND gm.actor_id=m.actor_id AND gm.active=1)))))) ORDER BY w.created DESC,w.id DESC LIMIT 100",communityId??null,communityId??null,actorId??null,actorId??null,actorId??null)}
  proposals(actorId:string,pageId:string){
    const s=this.store,page=this.page(pageId);s.requireMember(actorId,page.community_id);this.draftAccess(page,actorId)
    let steward=false;try{this.reviewer(actorId,page.community_id);steward=true}catch{}
    return s.all<Proposal>('SELECT * FROM wiki_proposals WHERE page_id=? AND (?=1 OR author_id=?) ORDER BY created DESC,id DESC LIMIT 100',pageId,steward?1:0,actorId).map(p=>({...p,authorKind:s.actor(p.author_id).kind,author:this.attribution(p.author_id),citations:JSON.parse(p.citations) as string[],basis:p.basis?JSON.parse(p.basis):null}))
  }
  propose(actorId:string,pageId:string,baseRevision:string|null,body:string,sourceUrls:string[],language:string,perspective:string,editorialMandateId?:string) {
    const s=this.store
    return s.tx(()=>{
      const page=this.page(pageId);this.authorizeProposal(actorId,page.community_id,editorialMandateId)
      if(baseRevision!==page.revision_id)throw new Fault(409,'Wiki changed; review the current revision before proposing')
      const content={text:text(body,50000),citations:citations(sourceUrls),language:text(language,40),perspective:text(perspective,300)}
      const digest=createHash('sha256').update(canonical(content)).digest('hex'),id=randomUUID()
      s.run("INSERT INTO wiki_proposals(id,page_id,author_id,base_revision_id,text,citations,language,perspective,digest,state,created,editorial_mandate_id) VALUES(?,?,?,?,?,?,?,?,?,'pending',?,?)",id,pageId,actorId,baseRevision,content.text,JSON.stringify(content.citations),content.language,content.perspective,digest,s.clock(),editorialMandateId??null)
      s.audit(actorId,'wiki.propose',pageId)
      const revisionId=this.publishLive(id,page)
      if(revisionId)return {id,digest,state:'accepted' as const,live:true,revisionId,authorKind:s.actor(actorId).kind}
      return {id,digest,state:'pending',authorKind:s.actor(actorId).kind}
    })
  }
  /** Whether a public community publishes wiki changes before review. Off by default. */
  isLive(communityId:string){return !!this.store.get<{live:number}>('SELECT live FROM wiki_policies WHERE community_id=?',communityId)?.live}
  setLive(actorId:string,communityId:string,live:boolean){
    return this.store.tx(()=>{const s=this.store;s.requireSteward(actorId,communityId);this.human(actorId)
      if(typeof live!=='boolean')throw new Fault(400,'Invalid setting')
      if(s.community(communityId).visibility!=='public')throw new Fault(400,'Only public communities publish before review')
      s.run('INSERT INTO wiki_policies(community_id,contributor_group_id,reviewer_group_id,live) VALUES(?,NULL,NULL,?) ON CONFLICT(community_id) DO UPDATE SET live=excluded.live',communityId,live?1:0)
      s.audit(actorId,live?'wiki.live.on':'wiki.live.off',communityId);return {live}})
  }
  /** Publish a just-written proposal at once when its community publishes live.
   * The revision is marked unreviewed; a reviewer later marks it reviewed or reverts it.
   * Proposals that rest on working-knowledge notes keep the review-first path. */
  private publishLive(proposalId:string,page:Page){
    const s=this.store
    if(!this.isLive(page.community_id))return null
    const proposal=s.get<Proposal>('SELECT * FROM wiki_proposals WHERE id=?',proposalId)!
    if(page.revision_id!==proposal.base_revision_id)return null
    if(s.get('SELECT 1 FROM knowledge_notes WHERE wiki_page_id=?',page.id))return null
    const id=randomUUID()
    s.run('INSERT INTO wiki_revisions VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',id,page.id,page.revision_id,proposalId,proposal.author_id,proposal.author_id,proposal.text,proposal.citations,proposal.language,proposal.perspective,proposal.digest,s.clock())
    s.run('UPDATE wiki_pages SET revision_id=?,draft=0 WHERE id=?',id,page.id)
    s.run("UPDATE wiki_proposals SET state='accepted',decided=? WHERE id=?",s.clock(),proposalId)
    s.run("INSERT INTO wiki_reviews(revision_id,page_id,community_id,state,created) VALUES(?,?,?,'unreviewed',?)",id,page.id,page.community_id,s.clock())
    s.invalidatePublicContext(page.community_id)
    s.audit(proposal.author_id,'wiki.publish',page.id)
    return id
  }
  /** Revisions published before review, still waiting, newest first. Reviewers only. */
  unreviewed(actorId:string,communityId:string){
    this.reviewer(actorId,communityId)
    return this.store.all<{revision_id:string;page_id:string;title:string;author_id:string;created:number;current:number}>("SELECT r.revision_id,r.page_id,w.title,v.author_id,r.created,(w.revision_id=r.revision_id) current FROM wiki_reviews r JOIN wiki_pages w ON w.id=r.page_id JOIN wiki_revisions v ON v.id=r.revision_id WHERE r.community_id=? AND r.state='unreviewed' ORDER BY r.created DESC LIMIT 200",communityId)
      .map(r=>({...r,current:!!r.current,author:this.attribution(r.author_id)}))
  }
  /** Mark a live revision reviewed, or revert it. Reverting restores the previous revision,
   * or hides a page that had none. */
  review(actorId:string,revisionId:string,accept:boolean){
    const s=this.store
    return s.tx(()=>{
      const r=s.get<{revision_id:string;page_id:string;community_id:string;state:string}>('SELECT * FROM wiki_reviews WHERE revision_id=?',revisionId)
      if(!r)throw new Fault(404,'Not found')
      this.reviewer(actorId,r.community_id)
      if(r.state!=='unreviewed')throw new Fault(409,'Already reviewed')
      if(typeof accept!=='boolean')throw new Fault(400,'Invalid review')
      if(!accept){
        const page=s.get<Page>('SELECT * FROM wiki_pages WHERE id=?',r.page_id)!
        if(page.revision_id===revisionId){
          const parent=s.get<{parent_id:string|null}>('SELECT parent_id FROM wiki_revisions WHERE id=?',revisionId)!.parent_id
          s.run('UPDATE wiki_pages SET revision_id=?,draft=? WHERE id=?',parent,parent?0:1,page.id)
        }
        s.invalidatePublicContext(r.community_id)
      }
      s.run('UPDATE wiki_reviews SET state=?,reviewer_id=?,decided=? WHERE revision_id=?',accept?'reviewed':'reverted',actorId,s.clock(),revisionId)
      s.audit(actorId,accept?'wiki.review':'wiki.revert',r.page_id)
      return {state:accept?'reviewed':'reverted'}
    })
  }
  proposal(actorId:string,proposalId:string) {
    const s=this.store,proposal=s.get<Proposal>('SELECT * FROM wiki_proposals WHERE id=?',proposalId)
    if(!proposal)throw new Fault(404,'Not found')
    const page=this.page(proposal.page_id);s.requireMember(actorId,page.community_id)
    if(proposal.author_id!==actorId)this.reviewer(actorId,page.community_id)
    return {...proposal,authorKind:s.actor(proposal.author_id).kind,citations:JSON.parse(proposal.citations) as string[],basis:proposal.basis?JSON.parse(proposal.basis):null}
  }
  decide(actorId:string,proposalId:string,expectedDigest:string,accept:boolean) {
    const s=this.store
    return s.tx(()=>{
      const proposal=this.proposal(actorId,proposalId),page=this.page(proposal.page_id)
      this.reviewer(actorId,page.community_id)
      if(proposal.state!=='pending'||proposal.digest!==expectedDigest)throw new Fault(409,'Review no longer matches')
      if(!accept) {
        s.run("UPDATE wiki_proposals SET state='rejected',decided=? WHERE id=?",s.clock(),proposalId)
        s.audit(actorId,'wiki.reject',page.id)
        return {state:'rejected' as const,revisionId:null}
      }
      // Recheck admission at the effect, not just when a draft was written.
      this.authorizeProposal(proposal.author_id,page.community_id,proposal.editorial_mandate_id,false)
      // Source-backed working knowledge must still be current at acceptance.
      // A source correction/withdrawal after draft creation cannot be ignored.
      if(s.get(`SELECT 1 FROM knowledge_notes n WHERE n.wiki_page_id=? AND (
        n.state='withdrawn' OR EXISTS(SELECT 1 FROM knowledge_evidence ke JOIN discovery_items i ON i.id=ke.item_id
          WHERE ke.note_id=n.id AND (i.state!='published' OR i.revision!=ke.item_revision OR NOT EXISTS(
            SELECT 1 FROM discovery_evidence de JOIN discovery_sources ds ON ds.id=de.source_id
            WHERE de.item_id=i.id AND ds.state='active' AND ds.revision=de.source_revision))))`,page.id))throw new Fault(409,'Working knowledge evidence changed; review the source and create a current proposal')
      if(page.revision_id!==proposal.base_revision_id)throw new Fault(409,'Wiki changed; proposal must be reviewed against the new base')
      const id=randomUUID()
      s.run('INSERT INTO wiki_revisions VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',id,page.id,page.revision_id,proposalId,proposal.author_id,actorId,
        proposal.text,JSON.stringify(proposal.citations),proposal.language,proposal.perspective,proposal.digest,s.clock())
      s.run('UPDATE wiki_pages SET revision_id=?,draft=0 WHERE id=?',id,page.id)
      s.run("UPDATE wiki_proposals SET state='accepted',decided=? WHERE id=?",s.clock(),proposalId)
      s.invalidatePublicContext(page.community_id)
      s.audit(actorId,'wiki.accept',page.id)
      return {state:'accepted' as const,revisionId:id}
    })
  }
  /** Where an accepted page came from and where it leads, built only from
   * public, accepted records: the current revision's citations, a promoted
   * working note and its public announcement, accepted revision history and
   * open public work in the page's public contexts. Drafts, proposals,
   * mandates, resident jobs and private rooms never contribute. */
  trail(pageId:string){
    const s=this.store,page=this.page(pageId)
    if(page.draft||!page.revision_id)throw new Fault(404,'Not found')
    const current=s.get<Revision>('SELECT * FROM wiki_revisions WHERE id=? AND page_id=?',page.revision_id,page.id)
    if(!current)throw new Fault(404,'Not found')
    const steps:TrailStep[]=[]
    const sources=(JSON.parse(current.citations) as string[]).map(url=>{const story=newsStoryId(url,s.base);return {href:story?'/news/'+story:url,label:story?'Kabar':new URL(url).hostname.replace(/^www\./,''),news:!!story}})
    if(sources.length)steps.push({kind:'sources',at:null,label:sources.length+' sumber dikutip',items:sources})
    const note=s.get<{id:string;title:string;author_id:string;created:number;kind:string}>("SELECT id,title,author_id,created,kind FROM knowledge_notes WHERE wiki_page_id=? AND community_id=? AND state='promoted' ORDER BY created LIMIT 1",page.id,page.community_id)
    if(note){
      steps.push({kind:'note',at:note.created,label:note.title,actor:this.attribution(note.author_id),href:'/wiki/notes/'+note.id})
      const told=s.get<{id:string;created:number}>(`SELECT p.id,p.created FROM knowledge_announcements a JOIN posts p ON p.id=a.post_id JOIN communities c ON c.id=p.community_id WHERE a.note_id=? AND ${visiblePosts(VISITOR).sql} ORDER BY a.created LIMIT 1`,note.id)
      if(told)steps.push({kind:'announced',at:told.created,label:'Diumumkan di percakapan',href:'/square/'+told.id})
    }
    const revisions=s.all<{author_id:string;reviewer_id:string;created:number}>('SELECT author_id,reviewer_id,created FROM wiki_revisions WHERE page_id=? ORDER BY created,id LIMIT 100',page.id)
    if(revisions.length>1)steps.push({kind:'earlier',at:revisions[0].created,label:(revisions.length-1)+' revisi diterima sebelumnya',actor:this.attribution(revisions[0].author_id)})
    steps.push({kind:'proposed',at:null,label:'Ditulis',actor:this.attribution(current.author_id)})
    const contexts=s.all<{id:string;slug:string;title:string}>('SELECT c.id,c.slug,c.title FROM record_contexts l JOIN contexts c ON c.id=l.context_id WHERE l.record_kind=? AND l.record_id=? AND c.active=1 ORDER BY c.title LIMIT 10','wiki',page.id)
    steps.push({kind:'page',at:current.created,label:page.title,actor:this.reviewerOf(current.id,current.reviewer_id)??this.attribution(current.author_id),href:'/wiki/'+page.id,contexts:contexts.map(({slug,title})=>({slug,title}))})
    if(contexts.length){
      const marks=contexts.map(()=>'?').join(',')
      for(const w of s.all<{id:string;title:string;state:string;updated:number;sponsor:string}>(`SELECT w.id,w.title,w.state,w.updated,g.title sponsor FROM public_work w JOIN groups g ON g.id=w.group_id JOIN communities c ON c.id=w.community_id WHERE g.visibility='public' AND c.visibility='public' AND w.state IN ('proposed','adopted','active','blocked') AND EXISTS(SELECT 1 FROM record_contexts l WHERE l.record_kind='work' AND l.record_id=w.id AND l.context_id IN (${marks})) ORDER BY w.updated DESC,w.id LIMIT 3`,...contexts.map(c=>c.id)))
        steps.push({kind:'work',at:w.updated,label:w.title,detail:w.sponsor,state:w.state,href:'/work/'+w.id})
    }
    return {pageId:page.id,title:page.title,steps}
  }
  /** Deterministic public gaps: active contexts without an accepted public
   * page (regions and places before topics and languages, so a large language
   * catalogue does not crowd out places), and accepted pages whose current revision cites nothing. Pending
   * drafts and private rooms neither fill nor reveal a gap. */
  gaps(){
    const contexts=this.store.all<{id:string;slug:string;title:string;kind:string}>(`SELECT x.id,x.slug,x.title,x.kind FROM contexts x WHERE x.active=1 AND NOT EXISTS(SELECT 1 FROM record_contexts l JOIN wiki_pages w ON w.id=l.record_id JOIN communities c ON c.id=w.community_id WHERE l.record_kind='wiki' AND l.context_id=x.id AND c.visibility='public' AND w.draft=0 AND w.revision_id IS NOT NULL) ORDER BY CASE x.kind WHEN 'region' THEN 0 WHEN 'place' THEN 1 WHEN 'topic' THEN 2 ELSE 3 END,x.title LIMIT 50`)
    const uncited=this.store.all<{id:string;title:string;community_id:string}>(`SELECT w.id,w.title,w.community_id FROM wiki_pages w JOIN communities c ON c.id=w.community_id JOIN wiki_revisions r ON r.id=w.revision_id AND r.page_id=w.id WHERE c.visibility='public' AND w.draft=0 AND r.citations='[]' ORDER BY r.created DESC,w.id LIMIT 20`)
    return {contexts,uncited}
  }
  history(pageId:string) {
    this.page(pageId)
    return this.store.all<Omit<Revision,'text'|'citations'|'proposal_id'>>('SELECT id,page_id,parent_id,author_id,reviewer_id,language,perspective,digest,created FROM wiki_revisions WHERE page_id=? ORDER BY created DESC,id DESC LIMIT 100',pageId).map(r=>({...r,author:this.attribution(r.author_id),reviewer:this.reviewerOf(r.id,r.reviewer_id),review:this.reviewStateOf(r.id)}))
  }
}
