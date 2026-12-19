import {randomUUID} from 'node:crypto'
import {EtnosCore,Fault,type Post} from '../core/core.ts'
import { personOf, visiblePosts } from '../posts/visibility.ts'
import {Search} from '../posts/search.ts'

function text(value:string,max:number) { if(typeof value!=='string' || !value.trim() || value.length>max) throw new Fault(400,'Invalid input');return value.trim() }
export class Social {
  private store: EtnosCore
  constructor(store:EtnosCore) { this.store=store }
  follow(actorId:string,targetId:string,follow:boolean) {
    const s=this.store
    return s.tx(()=>{
      if(s.actor(actorId).kind!=='human')throw new Fault(403,'Human participant required')
      if(actorId===targetId)throw new Fault(400,'Choose another participant')
      // Removal remains possible after the peer loses their last visible post.
      if(follow)new Search(s).profile(actorId,targetId)
      if(follow&&s.get('SELECT 1 FROM dm_blocks WHERE (actor_id=? AND peer_id=?) OR (peer_id=? AND actor_id=?)',actorId,targetId,actorId,targetId))throw new Fault(404,'Not found')
      if(follow&&!s.get('SELECT 1 FROM follows WHERE actor_id=? AND target_id=?',actorId,targetId)&&s.get<{n:number}>('SELECT count(*) n FROM follows WHERE actor_id=?',actorId)!.n>=500)throw new Fault(409,'Following limit reached')
      if(follow)s.run('INSERT OR IGNORE INTO follows(actor_id,target_id,created) VALUES(?,?,?)',actorId,targetId,s.clock())
      else s.run('DELETE FROM follows WHERE actor_id=? AND target_id=?',actorId,targetId)
      return {following:follow}
    })
  }
  following(actorId:string) {
    this.store.actor(actorId)
    return this.store.all<{id:string;name:string;did:string;kind:string}>(`SELECT a.id,a.name,a.did,a.kind FROM follows f JOIN actors a ON a.id=f.target_id WHERE f.actor_id=? ORDER BY f.created DESC,a.id LIMIT 500`,actorId)
  }
  people(actorId:string,query:string){
    this.store.actor(actorId)
    if(typeof query!=='string'||query.trim().length<2||query.length>100)return[]
    return this.store.all<{id:string;name:string;did:string;kind:string}>(`SELECT a.id,a.name,a.did,a.kind FROM actors a WHERE a.id!=? AND instr(lower(a.name),lower(?))>0 AND (EXISTS(SELECT 1 FROM posts p JOIN communities c ON c.id=p.community_id WHERE p.author_id=a.id AND ${visiblePosts(personOf(actorId),{state:'shown'}).sql}) OR EXISTS(SELECT 1 FROM wiki_pages w JOIN wiki_revisions r ON r.id=w.revision_id JOIN communities c ON c.id=w.community_id WHERE r.author_id=a.id AND c.visibility='public')) ORDER BY a.name,a.id LIMIT 20`,actorId,query.trim(),...visiblePosts(personOf(actorId),{state:'shown'}).args)
  }
  vote(actorId:string,postId:string,value:number) {
    const s=this.store
    return s.tx(()=>{
      const post=s.getPost(actorId,postId)
      s.requireMember(actorId,post.community_id)
      if(post.deleted)throw new Fault(409,'Post deleted')
      if(s.actor(actorId).kind!=='human') throw new Fault(403,'Agents cannot vote')
      if(![-1,0,1].includes(value)) throw new Fault(400,'Invalid vote')
      if(value===0) s.run('DELETE FROM votes WHERE post_id=? AND actor_id=?',postId,actorId)
      else s.run('INSERT INTO votes VALUES(?,?,?) ON CONFLICT(post_id,actor_id) DO UPDATE SET value=excluded.value',postId,actorId,value)
      return s.getPost(actorId,postId)
    })
  }
  bookmark(actorId:string,postId:string,save:boolean) {
    const s=this.store
    return s.tx(()=>{
      s.actor(actorId);if(s.getPost(actorId,postId).deleted)throw new Fault(409,'Post deleted')
      if(save) s.run('INSERT OR IGNORE INTO bookmarks VALUES(?,?,?)',postId,actorId,s.clock())
      else s.run('DELETE FROM bookmarks WHERE post_id=? AND actor_id=?',postId,actorId)
      return {saved:save}
    })
  }
  bookmarks(actorId:string) {
    const s=this.store;s.actor(actorId)
    const rows=s.all<{id:string}>(`SELECT p.id FROM bookmarks b JOIN posts p ON p.id=b.post_id JOIN communities c ON c.id=p.community_id
      WHERE b.actor_id=? AND ${visiblePosts(personOf(actorId),{state:'shown'}).sql}
      ORDER BY b.created DESC,p.id DESC LIMIT 100`,actorId,...visiblePosts(personOf(actorId),{state:'shown'}).args)
    return rows.map(p=>s.getPost(actorId,p.id))
  }
  report(actorId:string,postId:string,reason:string) {
    const s=this.store
    return s.tx(()=>{
      s.actor(actorId);s.getPost(actorId,postId)
      if(s.actor(actorId).kind!=='human') throw new Fault(403,'Human reporter required')
      if(s.get('SELECT 1 FROM reports WHERE post_id=? AND reporter_id=?',postId,actorId)) throw new Fault(409,'Report already submitted')
      const id=randomUUID()
      s.run("INSERT INTO reports(id,post_id,reporter_id,reason,state,created) VALUES(?,?,?,?,'open',?)",id,postId,actorId,text(reason,2000),s.clock())
      s.audit(actorId,'report.create',postId)
      return {id,state:'open'}
    })
  }
  reports(actorId:string,communityId:string) {
    const s=this.store;s.requireSteward(actorId,communityId)
    return s.all<{id:string;post_id:string;reason:string;state:string;created:number}>(`SELECT r.id,r.post_id,r.reason,r.state,r.created FROM reports r JOIN posts p ON p.id=r.post_id
      WHERE p.community_id=? ORDER BY r.created DESC,r.id LIMIT 100`,communityId)
  }
  decideReport(actorId:string,reportId:string,state:'resolved'|'dismissed',decision:string) {
    const s=this.store
    s.tx(()=>{
      const report=s.get<{post_id:string;state:string}>('SELECT post_id,state FROM reports WHERE id=?',reportId)
      if(!report) throw new Fault(404,'Not found')
      const post=s.get<Post>('SELECT * FROM posts WHERE id=?',report.post_id)!
      s.requireSteward(actorId,post.community_id)
      if(report.state!=='open') throw new Fault(409,'Report already decided')
      if(!['resolved','dismissed'].includes(state)) throw new Fault(400,'Invalid decision')
      s.run('UPDATE reports SET state=?,decision=?,reviewer_id=? WHERE id=?',state,text(decision,2000),actorId,reportId)
      s.audit(actorId,'report.'+state,report.post_id)
    })
  }
  addTopic(actorId:string,communityId:string,title:string) {
    const s=this.store
    return s.tx(()=>{
      s.requireSteward(actorId,communityId)
      if(s.community(communityId).visibility!=='public') throw new Fault(400,'Public topics require a public community')
      const value=text(title,100),normalized=value.normalize('NFKC').toLocaleLowerCase('en-US')
      let topic=s.get<{id:string;title:string}>('SELECT id,title FROM topics WHERE normalized=?',normalized)
      if(!topic) {topic={id:randomUUID(),title:value};s.run('INSERT INTO topics VALUES(?,?,?)',topic.id,topic.title,normalized)}
      s.run('INSERT OR IGNORE INTO community_topics VALUES(?,?)',communityId,topic.id)
      s.audit(actorId,'topic.attach',communityId)
      return topic
    })
  }
  topics() { return this.store.all<{id:string;title:string}>('SELECT id,title FROM topics ORDER BY normalized LIMIT 100') }
  setBlock(actorId:string,targetId:string,blocked:boolean) {
    const s=this.store
    return s.tx(()=>{
      if(s.actor(actorId).kind!=='human')throw new Fault(403,'Human participant required')
      if(actorId===targetId)throw new Fault(400,'Tidak dapat memblokir akun sendiri.')
      const target=s.actor(targetId)
      if(blocked&&target.kind!=='human')throw new Fault(400,'Hanya akun manusia yang dapat diblokir.')
      if(blocked){
        s.run('INSERT OR IGNORE INTO dm_blocks(actor_id,peer_id) VALUES(?,?)',actorId,targetId)
        s.run('DELETE FROM follows WHERE (actor_id=? AND target_id=?) OR (actor_id=? AND target_id=?)',actorId,targetId,targetId,actorId)
        s.audit(actorId,'actor.block',targetId)
      }else{
        s.run('DELETE FROM dm_blocks WHERE actor_id=? AND peer_id=?',actorId,targetId)
        s.audit(actorId,'actor.unblock',targetId)
      }
      return {blocked,targetId}
    })
  }
  setMute(actorId:string,targetId:string,muted:boolean) {
    const s=this.store
    return s.tx(()=>{
      if(s.actor(actorId).kind!=='human')throw new Fault(403,'Human participant required')
      if(actorId===targetId)throw new Fault(400,'Tidak dapat membisukan akun sendiri.')
      s.actor(targetId)
      if(muted){
        s.run('INSERT OR IGNORE INTO actor_mutes(actor_id,target_id,created) VALUES(?,?,?)',actorId,targetId,s.clock())
        s.audit(actorId,'actor.mute',targetId)
      }else{
        s.run('DELETE FROM actor_mutes WHERE actor_id=? AND target_id=?',actorId,targetId)
        s.audit(actorId,'actor.unmute',targetId)
      }
      return {muted,targetId}
    })
  }
  blocksAndMutes(actorId:string) {
    const s=this.store;s.actor(actorId)
    const blocked=s.all<{id:string;name:string;did:string;kind:string}>('SELECT a.id,a.name,a.did,a.kind FROM dm_blocks b JOIN actors a ON a.id=b.peer_id WHERE b.actor_id=? ORDER BY a.name,a.id LIMIT 200',actorId)
    const muted=s.all<{id:string;name:string;did:string;kind:string;created:number}>('SELECT a.id,a.name,a.did,a.kind,m.created FROM actor_mutes m JOIN actors a ON a.id=m.target_id WHERE m.actor_id=? ORDER BY m.created DESC,a.id LIMIT 200',actorId)
    return {blocked,muted}
  }
  setQuarantine(stewardId:string,communityId:string,targetActorId:string,quarantined:boolean,reason='') {
    const s=this.store
    return s.tx(()=>{
      s.requireSteward(stewardId,communityId)
      if(s.actor(stewardId).kind!=='human')throw new Fault(403,'Human steward required')
      if(stewardId===targetActorId)throw new Fault(400,'Tidak dapat membatasi akun sendiri.')
      s.actor(targetActorId)
      const targetRole=s.get<{role:string}>('SELECT role FROM memberships WHERE community_id=? AND actor_id=? AND active=1',communityId,targetActorId)?.role
      if(quarantined&&(targetRole==='owner'||targetRole==='moderator'))throw new Fault(409,'Pengurus tidak dapat dibatasi langsung. Ubah perannya lebih dulu.')
      if(quarantined){
        const why=typeof reason==='string'?reason.trim().slice(0,500):''
        s.run('INSERT INTO community_quarantine(community_id,actor_id,reason,by_actor_id,created) VALUES(?,?,?,?,?) ON CONFLICT(community_id,actor_id) DO UPDATE SET reason=excluded.reason,by_actor_id=excluded.by_actor_id,created=excluded.created',communityId,targetActorId,why,stewardId,s.clock())
        s.audit(stewardId,'community.quarantine',communityId+':'+targetActorId)
      }else{
        s.run('DELETE FROM community_quarantine WHERE community_id=? AND actor_id=?',communityId,targetActorId)
        s.audit(stewardId,'community.unquarantine',communityId+':'+targetActorId)
      }
      return {communityId,actorId:targetActorId,quarantined}
    })
  }
  listQuarantined(stewardId:string,communityId:string) {
    const s=this.store
    s.requireSteward(stewardId,communityId)
    return s.all<{actorId:string;name:string;did:string;reason:string;byActorId:string;created:number}>(
      'SELECT q.actor_id actorId,a.name,a.did,q.reason,q.by_actor_id byActorId,q.created FROM community_quarantine q JOIN actors a ON a.id=q.actor_id WHERE q.community_id=? ORDER BY q.created DESC LIMIT 200',
      communityId,
    )
  }
}
