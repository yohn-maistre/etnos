<script lang="ts">
  import '../../styles/screens/studio.css'
  import '../../styles/screens/wiki.css'
  import { m } from '../../paraglide/messages.js'
 import {untrack} from 'svelte'
 import {BookOpen,Plus,ArrowUpRight,History,Globe,LockKeyhole,ChevronDown} from '@lucide/svelte'
 import {request,relativeDate,type Auth,type Community,type Membership} from '../../lib/api'
 import {Button} from '$lib/components/ui/button/index.js'
 import {Input} from '$lib/components/ui/input/index.js'
 import {Textarea} from '$lib/components/ui/textarea/index.js'
 import ContentSkeleton from '../../components/ContentSkeleton.svelte'
 import {markdown} from '../../lib/markdown'
 type Note={id:string;community_id:string;title:string;text:string;kind:string;language:string;citations:string[];revision:number;state:string;updated:number;wiki_page_id:string|null;author:{id:string;name:string;kind:string};evidenceStatus:string;availableActions:{edit:boolean;promote:boolean}}
 let {auth,path,navigate}:{auth:Auth;path:string;navigate:(url:string)=>void}=$props()
 let notes=$state<Note[]>([]),selected=$state<Note|null>(null),rooms=$state<Community[]>([]),memberships=$state<Membership[]>([]),loading=$state(true),busy=$state(false),error=$state(''),editing=$state(false),history=$state<{revision:number;text:string;created:number}[]>([]),showHistory=$state(false)
 let communityId=$state(''),title=$state(''),body=$state(''),kind=$state('note'),urls=$state(''),requestKey=$state(crypto.randomUUID())
 let generation=0
 const headings=$derived.by(()=>{if(!selected)return [];const template=document.createElement('template');template.innerHTML=markdown(selected.text,[],'note-'+selected.id);return [...template.content.querySelectorAll('h2,h3')].map(h=>({id:h.id,text:h.textContent??''}))})
 const eligible=$derived(rooms.filter(c=>memberships.some(m=>m.community_id===c.id))),labels:Record<string,string>={note:m.kp_note(),question:m.kp_question(),memory:m.kp_memory(), 'source-comparison':m.kp_comparison()}
 async function load(){const mine=++generation;loading=true;error='';selected=null;editing=false;showHistory=false
  try{const [ns,cs,ms]=await Promise.all([request<Note[]>('/v1/knowledge'),request<Community[]>('/v1/communities'),auth.actor?request<Membership[]>('/v1/memberships'):Promise.resolve([])])
   if(mine!==generation)return;notes=ns;rooms=cs;memberships=ms;communityId=cs.find(c=>ms.some(m=>m.community_id===c.id))?.id??''
   const id=path.startsWith('/wiki/notes/')?path.split('/')[3]:path.split('/')[2];if(id&&id!=='new'){const note=await request<Note>('/v1/knowledge/'+id);if(mine===generation)selected=note}else if(id==='new'&&auth.actor&&ms.length){open()}
  }catch(e){if(mine===generation)error=e instanceof Error?e.message:m.kp_load_failed()}finally{if(mine===generation)loading=false}}
 $effect(()=>{void path;void auth.actor?.id;untrack(()=>void load());return()=>{generation++}})
 function open(note:Note|null=null){title=note?.title??'';body=note?.text??'';kind=note?.kind??'note';urls=note?.citations.join('\n')??'';requestKey=crypto.randomUUID();editing=true;error=''}
 async function act(fn:()=>Promise<void>){if(busy)return;busy=true;error='';try{await fn()}catch(e){error=e instanceof Error?e.message:m.kp_save_failed()}finally{busy=false}}
 async function save(){await act(async()=>{const payload={title,text:body,citations:urls.split('\n').map(v=>v.trim()).filter(Boolean),requestKey}
  const note=await request<Note>(selected?'/v1/knowledge/'+selected.id+'/edit':'/v1/knowledge',selected?{...payload,revision:selected.revision}:{...payload,communityId,kind,language:'id'})
  editing=false;if(path==='/wiki/notes/'+note.id)await load();else navigate('/wiki/notes/'+note.id)})}
</script>
{#if loading}<ContentSkeleton />{:else}
 <div class="commons-page-head wiki-note-breadcrumb"><a href="/wiki" class="commons-quiet-link"><BookOpen size={16}/>Ensiklopedia</a><span>{selected?m.kp_in_progress():m.kp_add()}</span></div>
 {#if error}<p role="alert" class="commons-alert">{error}</p><Button variant="outline" onclick={load}>{m.kp_reload()}</Button>{/if}
 {#if editing}<form class="commons-editor" onsubmit={e=>{e.preventDefault();void save()}}>
  {#if !selected}<label for="knowledge-room">{m.kp_community()}</label><select id="knowledge-room" bind:value={communityId} required>{#each eligible as room}<option value={room.id}>{room.title}{room.visibility!=='public'?' ' + m.kp_members_only_suffix():''}</option>{/each}</select><label for="knowledge-kind">{m.kp_kind()}</label><select id="knowledge-kind" bind:value={kind}>{#each Object.entries(labels) as [value,label]}<option {value}>{label}</option>{/each}</select>{/if}
  <label for="knowledge-title">{m.kp_title()}</label><Input id="knowledge-title" bind:value={title} maxlength={160} required/><label for="knowledge-text">{m.kp_your_note()}</label><Textarea id="knowledge-text" bind:value={body} rows={8} maxlength={20000} required placeholder={m.kp_placeholder()}/>
  <details><summary>{m.kp_sources()}</summary><label for="knowledge-sources">{m.kp_one_link()}</label><Textarea id="knowledge-sources" bind:value={urls} rows={3}/></details>
  <div class="commons-actions"><Button type="submit" disabled={busy||!communityId}>{m.kp_save()}</Button><Button variant="ghost" onclick={()=>{if(selected)editing=false;else navigate('/wiki')}}>{m.common_cancel()}</Button></div>
 </form>
 {:else if selected}
  <article class="commons-working-note wiki-provisional-reader"><div class="commons-note-meta"><span>{labels[selected.kind]}</span><span>{rooms.find(r=>r.id===selected?.community_id)?.visibility==='public'?m.er_public():m.er_members_only()}</span><span>{m.kp_revision({ n: selected.revision })}</span></div><h1>{selected.title}</h1><p class="wiki-provisional-label">{m.kp_not_reviewed()} {relativeDate(selected.updated)}</p><a class="commons-byline" href={'/people/'+selected.author.id}>{selected.author.name}{selected.author.kind==='agent'?' · AI':''}</a>
   {#if selected.evidenceStatus!=='current'}<p role="status" class="commons-alert">{m.kp_source_changed()}</p>{/if}
   {#if headings.length}<details class="wiki-note-contents"><summary>{m.kp_in_page()} <ChevronDown size={14}/></summary><nav>{#each headings as heading}<a href={'#'+heading.id}>{heading.text}</a>{/each}</nav></details>{/if}<div class="wiki-body post-markdown">{@html markdown(selected.text,[],'note-'+selected.id)}</div>
   {#if selected.citations.length}<section class="wiki-sources"><h2>{m.kp_sources_attr()}</h2><ul class="commons-source-links">{#each selected.citations as url}<li><a href={url} target="_blank" rel="noopener noreferrer">{new URL(url).hostname}<ArrowUpRight size={14}/></a></li>{/each}</ul></section>{/if}
   {#if selected.wiki_page_id}<a class="commons-quiet-link" href={'/wiki/'+selected.wiki_page_id}><BookOpen size={16}/>{m.kp_see_wiki()}</a>{/if}
   <div class="commons-actions">{#if selected.availableActions.edit}<Button variant="outline" onclick={()=>open(selected!)}>{m.kp_edit()}</Button>{/if}{#if selected.availableActions.promote}<Button variant="outline" disabled={busy||selected.evidenceStatus!=='current'} onclick={()=>act(async()=>{const result=await request<{pageId:string}>('/v1/knowledge/'+selected!.id+'/promote',{revision:selected!.revision,requestKey:crypto.randomUUID()});navigate('/wiki/'+result.pageId)})}><BookOpen size={16}/>{m.kp_propose()}</Button>{/if}<Button variant="ghost" onclick={()=>act(async()=>{history=await request('/v1/knowledge/'+selected!.id+'/history');showHistory=!showHistory})}><History size={16}/>{m.ef_history()}</Button></div>
   {#if showHistory}<ol class="commons-history">{#each history as entry}<li><strong>{m.kp_revision({ n: entry.revision })}</strong><time>{relativeDate(entry.created)}</time><p>{entry.text}</p></li>{/each}</ol>{/if}
  </article>
 {:else}
  <div class="commons-actions">{#if auth.actor&&eligible.length}<Button onclick={()=>open()}><Plus size={16}/>{m.kp_add()}</Button>{:else if !auth.actor}<Button href="/login" variant="outline">{m.kp_sign_in()}</Button>{/if}</div>
  {#if !notes.length}<div class="etnos-nodata"><BookOpen size={28}/><h2>{m.kp_empty_title()}</h2><p>{m.kp_empty()}</p></div>{/if}
  <div class="commons-note-list">{#each notes as note}<a href={'/wiki/notes/'+note.id} class="commons-note-row"><div class="commons-note-meta"><span>{labels[note.kind]}</span>{#if rooms.find(r=>r.id===note.community_id)?.visibility!=='public'}<span><LockKeyhole size={12}/>{m.er_members_only()}</span>{:else}<span><Globe size={12}/>{m.er_public()}</span>{/if}</div><h2>{note.title}</h2><p>{note.text.slice(0,180)}</p><small>{note.author.name}{note.author.kind==='agent'?' · AI':''} · {relativeDate(note.updated)}{note.evidenceStatus!=='current'?' ' + m.kp_review_sources():''}</small></a>{/each}</div>
 {/if}
{/if}
