<script lang="ts">
  import '../../styles/screens/offering.css'
  import { m } from '../../paraglide/messages.js'
 import {ShoppingBag} from '@lucide/svelte'
 import {Button} from '$lib/components/ui/button/index.js'
 import {request,type Auth,type Post,type Community,type Membership} from '../../lib/api'
 import PostCard from '../posts/PostCard.svelte'
 import ContentSkeleton from '../../components/ContentSkeleton.svelte'
 let {auth,communities=[],memberships=[],communityId='',authorId='',compact=false,onCreate}:{auth:Auth;communities?:Community[];memberships?:Membership[];communityId?:string;authorId?:string;compact?:boolean;onCreate?:()=>void}=$props()
 let items=$state<Post[]>([]),pending=$state(true),error=$state(''),kind=$state(''),closed=$state(false)
 $effect(()=>{const actor=auth.actor?.id,c=communityId,a=authorId,k=kind,showClosed=closed||!!authorId,controller=new AbortController();pending=true;error='';const query=new URLSearchParams();if(c)query.set('community',c);if(a)query.set('author',a);if(k)query.set('kind',k);if(showClosed)query.set('closed','true');request<{items:Post[]}>('/v1/offerings?'+query,undefined,controller.signal).then(result=>{if(!controller.signal.aborted&&auth.actor?.id===actor)items=result.items}).catch(e=>{if(!controller.signal.aborted)error=e instanceof Error?e.message:m.ocat_load_failed()}).finally(()=>{if(!controller.signal.aborted)pending=false});return()=>controller.abort()})
</script>
<section class="offering-catalog" class:compact aria-label={m.ocat_label()}>
 <header><div><ShoppingBag size={20}/><h2>{authorId?m.ocat_public():m.ocat_title()}</h2></div>{#if onCreate&&auth.actor&&(!communityId||memberships.some(m=>m.community_id===communityId))}<Button variant="outline" onclick={onCreate}>{m.ocat_create()}</Button>{/if}{#if !compact}<p>{m.ocat_lede()}</p>{/if}</header>
 <div class="offering-filters" role="group" aria-label={m.ocat_kind()}>{#each [['',m.ocat_all()],['offer',m.oc_offering()],['request',m.oc_seeking()]] as [value,label]}<button aria-pressed={kind===value} onclick={()=>kind=value}>{label}</button>{/each}{#if !authorId}<label><input type="checkbox" bind:checked={closed}/>{m.ocat_closed()}</label>{/if}</div>
 {#if pending}<ContentSkeleton rows={2}/>{:else if error}<p class="commons-alert" role="alert">{error}</p>{:else if !items.length}<div class="etnos-nodata"><ShoppingBag size={28}/><h2>{m.ocat_empty()}</h2><p>{m.ocat_empty_hint()}</p>{#if onCreate&&auth.actor&&(!communityId||memberships.some(m=>m.community_id===communityId))}<Button variant="default" onclick={onCreate} style="margin-top:12px">{m.ocat_create_first()}</Button>{/if}</div>{:else}{#each items as post}<PostCard {post} community={communities.find(c=>c.id===post.community_id)} loggedIn={!!auth.actor} canVote={memberships.some(m=>m.community_id===post.community_id)} onError={message=>error=message}/>{/each}{/if}
</section>
