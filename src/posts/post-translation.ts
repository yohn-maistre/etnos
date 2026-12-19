import {createHash} from 'node:crypto'
import {Fault,type EtnosCore,type Post} from '../core/core.ts'
import { MODEL, visiblePosts } from './visibility.ts'
import {contentOf} from './post-content.ts'
import type {Models} from '../aksara/models.ts'
import {dayOf} from '../ops/angka.ts'
import {guessLanguage,postBody,type PostLanguage} from '../../apps/web/src/shared/post-language.ts'

/** Translating a public post, like "Translate post" elsewhere (the internal note "english interface", part 2).
 *
 * - Only a post that anyone may read: a public community, not hidden, not deleted, in a thread that is not hidden.
 *   The check runs on every read and every new translation, before the cache and before the model, and again after
 *   the model answers, so a community that turns private stops showing its translations at once.
 * - Only between Indonesian (Papuan Malay counts) and English, by the same word guess the web uses. A post mostly in
 *   Mee or another language of the land is never sent.
 * - One translation per post, text and target language, kept in the node and shared by everyone. An edit changes the
 *   text hash, so the old row is dropped; deleting the post drops its rows (src/community/forum.ts).
 * - A signed-in person may make up to `perPerson` new translations a day and the node `perNode`; reading a kept one
 *   is free and open to visitors. The node's model wrapper counts each call in Angka (src/worker.ts). */

export const TRANSLATE_INSTRUCTION=[
 'You translate one social media post. Translate it faithfully and completely into the target language.',
 'Keep names of people, places, communities and organisations exactly as written.',
 'Words from Papuan or other indigenous languages stay exactly as written; do not translate or explain them.',
 'Keep links, @mentions, #hashtags, numbers and emoji exactly as written. Keep the line breaks.',
 'Add nothing: no notes, no explanations, no quotation marks around the result.',
 'Papuan Malay is a form of Indonesian; translate it like Indonesian.',
 'The input has <title> and <text> parts. Reply with the same parts, translated, and nothing else.',
].join('\n')

const NAMES:Record<PostLanguage,string>={id:'Indonesian (Bahasa Indonesia)',en:'English'}
export const TRANSLATION_LIMITS={perPerson:100,perNode:2000}
const MAX_TEXT=6000

export type Translation={postId:string;target:PostLanguage;source:PostLanguage;title:string|null;text:string;model:string;created:number}
export type PreparedTranslation={postId:string;to:PostLanguage;source:PostLanguage;title:string;text:string;hash:string;logId:number}

export const textHash=(title:string,text:string)=>createHash('sha256').update(title+'\u0000'+text).digest('hex')

/** The model's reply split back into title and text; a reply without the tags is taken as the text. */
export function parseTranslation(reply:string,hadTitle:boolean):{title:string|null;text:string}|null{
 const strip=(s:string)=>s.replace(/^\s+|\s+$/g,'')
 const text=/<text>([\s\S]*?)(?:<\/text>|$)/i.exec(reply)?.[1]
 const title=/<title>([\s\S]*?)<\/title>/i.exec(reply)?.[1]
 const body=strip(text??reply.replace(/<title>[\s\S]*?<\/title>/i,'').replace(/<\/?text>/gi,''))
 if(!body)return null
 return {title:hadTitle&&title!==undefined?strip(title)||null:null,text:body}
}

export class PostTranslations{
 limits={...TRANSLATION_LIMITS}
 private s:EtnosCore
 constructor(s:EtnosCore){this.s=s}

 /** The post when anyone may read it, else Not found: the same answer as for a post that does not exist. */
 publicPost(postId:string):Post&{author_kind:string}{
  const p=this.s.get<Post&{author_kind:string}>(`SELECT p.*,a.kind author_kind FROM posts p JOIN communities c ON c.id=p.community_id JOIN actors a ON a.id=p.author_id
   WHERE p.id=? AND ${visiblePosts(MODEL).sql} AND c.forming_until IS NULL`,postId)
  if(!p)throw new Fault(404,'Not found')
  return p
 }

 private parts(p:Post&{author_kind:string}){
  const c=contentOf(p.content)
  return {title:typeof c.title==='string'&&c.title.trim()?c.title.trim():'',text:postBody(p.text,p.author_kind==='agent',!!c.sources?.length)}
 }

 /** What may be translated, and into what; throws when the post may not be. */
 private check(postId:string,target:unknown){
  if(target!=='id'&&target!=='en')throw new Fault(400,'Target must be id or en')
  const p=this.publicPost(postId),{title,text}=this.parts(p)
  const source=guessLanguage([title,text].filter(Boolean).join('\n'))
  if(!source||source===target)throw new Fault(409,'This post is not in a language that can be translated here')
  if(!text.trim()||text.length>MAX_TEXT)throw new Fault(409,'This post is too long or has no text')
  return {p,title,text,source,hash:textHash(title,text)}
 }

 private kept(postId:string,target:PostLanguage,hash:string){
  const row=this.s.get<{post_id:string;target:PostLanguage;source:PostLanguage;title:string|null;text:string;model:string;created:number;text_hash:string}>('SELECT * FROM post_translations WHERE post_id=? AND target=?',postId,target)
  if(!row)return null
  if(row.text_hash!==hash){this.s.run('DELETE FROM post_translations WHERE post_id=? AND target=?',postId,target);return null}
  return {postId:row.post_id,target:row.target,source:row.source,title:row.title,text:row.text,model:row.model,created:row.created} satisfies Translation
 }

 /** A kept translation, for anyone who may read the post. */
 read(postId:string,target:unknown):{translation:Translation|null}{
  const {hash}=this.check(postId,target)
  return {translation:this.kept(postId,target as PostLanguage,hash)}
 }

 used(actorId:string){
  const day=dayOf(this.s.clock())
  const mine=this.s.get<{n:number}>('SELECT count(*) n FROM post_translation_log WHERE actor_id=? AND day=?',actorId,day)!.n
  const node=this.s.get<{n:number}>('SELECT count(*) n FROM post_translation_log WHERE day=?',day)!.n
  return {mine,node}
 }

 /** Synchronous DO phase 1: validate public eligibility, return cache hit or reserve daily quota and log row. */
 prepare(actorId:string,postId:string,target:unknown):{hit:Translation}|{pending:PreparedTranslation}{
  if(this.s.actor(actorId).kind!=='human')throw new Fault(403,'Human participant required')
  const first=this.check(postId,target),to=target as PostLanguage
  const kept=this.kept(postId,to,first.hash)
  if(kept)return {hit:kept}
  const used=this.used(actorId)
  if(used.mine>=this.limits.perPerson)throw new Fault(429,'Daily translation limit reached')
  if(used.node>=this.limits.perNode)throw new Fault(429,'This node has reached its translations for today')
  // Counted before the call, so a failed call still uses one of the day's translations.
  this.s.run('INSERT INTO post_translation_log(actor_id,post_id,target,day,created,input_tokens,output_tokens) VALUES(?,?,?,?,?,0,0)',actorId,postId,to,dayOf(this.s.clock()),this.s.clock())
  const logId=this.s.get<{id:number}>('SELECT last_insert_rowid() id')!.id
  return {pending:{postId,to,source:first.source,title:first.title,text:first.text,hash:first.hash,logId}}
 }

 /** Build bounded model messages for a prepared translation (safe to run outside DO). */
 messagesFor(pending:Pick<PreparedTranslation,'source'|'to'|'title'|'text'>){
  const input=(pending.title?`<title>${pending.title}</title>\n`:'')+`<text>${pending.text}</text>`
  return {
   purpose:'fast' as const,
   temperature:0.1,
   maxTokens:Math.min(2400,Math.ceil(pending.text.length/2)+200),
   messages:[
    {role:'system' as const,content:TRANSLATE_INSTRUCTION},
    {role:'user' as const,content:`Translate this post from ${NAMES[pending.source]} into ${NAMES[pending.to]}.\n\n${input}`},
   ],
  }
 }

 /** Synchronous DO phase 2: record tokens, recheck public eligibility and hash, and store shared translation. */
 commit(actorId:string,pending:PreparedTranslation,reply:{text:string;model:string;inputTokens:number;outputTokens:number}):{translation:Translation;fresh:boolean}{
  if(this.s.actor(actorId).kind!=='human')throw new Fault(403,'Human participant required')
  this.s.run('UPDATE post_translation_log SET input_tokens=?,output_tokens=? WHERE id=? AND actor_id=?',reply.inputTokens,reply.outputTokens,pending.logId,actorId)
  const parsed=parseTranslation(reply.text,!!pending.title)
  if(!parsed)throw new Fault(502,'The model gave no translation')
  // Check again: the post may have been edited, hidden or made private while the model worked.
  const now=this.check(pending.postId,pending.to)
  if(now.hash!==pending.hash)throw new Fault(409,'Post changed; translate it again')
  const row:Translation={postId:pending.postId,target:pending.to,source:pending.source,title:parsed.title,text:parsed.text,model:reply.model,created:this.s.clock()}
  this.s.run('INSERT OR REPLACE INTO post_translations(post_id,target,source,text_hash,title,text,model,created) VALUES(?,?,?,?,?,?,?,?)',pending.postId,pending.to,pending.source,pending.hash,row.title,row.text,row.model,row.created)
  return {translation:row,fresh:true}
 }

 /** The kept translation, or a new one from the model for a signed-in person within the day's limits. */
 async translate(actorId:string,postId:string,target:unknown,models:(()=>Promise<Models|undefined>)|undefined):Promise<{translation:Translation;fresh:boolean}>{
  const prep=this.prepare(actorId,postId,target)
  if('hit' in prep)return {translation:prep.hit,fresh:false}
  const model=await models?.()
  if(!model)throw new Fault(503,'No model is available')
  const reply=await model.chat(this.messagesFor(prep.pending)).catch(()=>{throw new Fault(503,'The model did not answer')})
  return this.commit(actorId,prep.pending,reply)
 }

 /** Whether the node can translate now, and how many the person has left today. */
 status(actorId:string|undefined,available:boolean){
  const left=actorId?Math.max(0,this.limits.perPerson-this.used(actorId).mine):0
  return {available,left}
 }
}

/** Called by src/community/forum.ts when a post is edited or deleted. */
export function dropTranslations(s:EtnosCore,postId:string){s.run('DELETE FROM post_translations WHERE post_id=?',postId)}
