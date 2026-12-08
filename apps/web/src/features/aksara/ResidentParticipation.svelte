<script lang="ts">
  import '../../styles/screens/studio.css'
  import { m } from '../../paraglide/messages.js'
  import { intlLocale } from '../../lib/i18n.ts'
  import {untrack} from 'svelte'
  import {Globe, Pause} from '@lucide/svelte'
  import {Button} from '$lib/components/ui/button/index.js'
  import {request,type Auth,type Community} from '../../lib/api'
  import {notify} from '../../lib/notifications.svelte'
  type Binding={agent_id:string;home_community_id:string;operator_id:string;enabled:number;coverage:string[];revision:number}
  type Participation={sitewide:{agentId:string;name:string;homeCommunityId:string;operatorId:string;enabled:boolean}|null;destination:{enabled:boolean;revision:number;expires:number|null;hourlyLimit:number|null}|null}
  let {auth,scope,rooms,agentId,ready}:{auth:Auth;scope:string;rooms:Community[];agentId:string;ready:boolean}=$props()
  let binding=$state<Binding|null>(null),participation=$state<Participation|null>(null),coverage=$state<string[]>([]),busy=$state(false),loading=$state(true),error=$state(''),consent=$state(false),generation=0
  async function load(id=scope,mine=++generation){
    loading=true;error='';consent=false
    try{const [p,g]=await Promise.all([request<Participation>('/v1/resident/destinations?community='+encodeURIComponent(id)),auth.steward?request<{binding:Binding|null}>('/v1/resident/sitewide'):Promise.resolve({binding:null})]);if(mine!==generation)return;participation=p;binding=g.binding;coverage=g.binding?.coverage??[id]}
    catch{if(mine===generation)error=m.rpa_load_failed()}
    finally{if(mine===generation)loading=false}
  }
  $effect(()=>{const id=scope;void auth.actor?.id;untrack(()=>void load(id));return()=>{generation++}})
  async function change(fn:()=>Promise<unknown>){if(busy)return;busy=true;error='';try{await fn();notify(m.rpa_updated());await load()}catch(e){error=e instanceof Error?e.message:m.rpa_not_saved()}finally{busy=false}}
  function designate(enabled:boolean){const prior=binding;return change(()=>request('/v1/resident/sitewide',{agentId:enabled?agentId:prior!.agent_id,homeCommunityId:enabled?scope:prior!.home_community_id,enabled,coverage:enabled?coverage:[],revision:prior?.revision??0,requestKey:crypto.randomUUID()}))}
  function destination(enabled:boolean){return change(()=>request('/v1/resident/destinations',{agentId:participation!.sitewide!.agentId,communityId:scope,enabled,revision:participation?.destination?.revision??0,...(enabled?{issueGrant:true,admitAgent:true,durationHours:24,hourlyLimit:3}:{}),requestKey:crypto.randomUUID()}))}
</script>

<details class="resident-settings resident-participation"><summary><Globe size={15}/>{m.rpa_summary()}</summary>
  {#if loading}<p class="cx-hint" role="status">{m.rpa_checking()}</p>{:else}
    {#if error}<p class="commons-alert" role="alert">{error}</p>{/if}
    {#if auth.steward}
      {#if binding?.enabled&&binding.home_community_id!==scope}<p class="cx-hint">{m.rpa_elsewhere()}</p>
      {:else if ready&&agentId}<form class="commons-editor" onsubmit={e=>{e.preventDefault();void designate(true)}}>
        <p class="cx-hint">{m.rpa_use_hint()}</p>
        <fieldset disabled={busy}><legend>{m.rpa_coverage()}</legend>{#each rooms.filter(r=>r.visibility==='public') as room}<label class="commons-check"><input type="checkbox" checked={room.id===scope||coverage.includes(room.id)} disabled={room.id===scope} onchange={e=>coverage=e.currentTarget.checked?[...new Set([...coverage,room.id])]:coverage.filter(id=>id!==room.id)}/>{room.title}</label>{/each}</fieldset>
        <Button type="submit" disabled={busy||coverage.length>16}>{binding?.enabled?m.rpa_save():m.rpa_use()}</Button>
      </form>{:else}<p class="cx-hint">{m.rpa_enable_first()}</p>{/if}
      {#if binding?.enabled}<Button variant="outline" disabled={busy} onclick={()=>void designate(false)}><Pause size={14}/>{m.rpa_pause()}</Button>{/if}
    {/if}
    {#if participation?.sitewide?.enabled&&participation.sitewide.homeCommunityId!==scope}
      <div class="resident-destination"><h3>{m.rpa_here({ name: participation.sitewide.name })}</h3><p class="cx-hint">{participation.destination?.enabled?m.rpa_enabled():m.rpa_not_enabled()}{participation.destination?.expires?' '+m.rpa_until({ date: new Date(participation.destination.expires).toLocaleString(intlLocale()) }):''}</p>
      {#if participation.sitewide.operatorId===auth.actor?.id}<form class="commons-editor" onsubmit={e=>{e.preventDefault();if(consent)void destination(true)}}><label class="commons-check"><input type="checkbox" bind:checked={consent} disabled={busy}/>{m.rpa_consent()}</label><small class="cx-hint">{m.rpa_owner_note()}</small><Button type="submit" disabled={busy||!consent}>{m.rpa_allow()}</Button></form>{:else}<p class="cx-hint">{m.rpa_operator_note()}</p>{/if}
      {#if participation.destination?.enabled}<Button variant="outline" disabled={busy} onclick={()=>void destination(false)}><Pause size={14}/>{m.rpa_stop()}</Button>{/if}</div>
    {:else if !auth.steward}<p class="cx-hint">{m.rpa_none()}</p>{/if}
  {/if}
</details>
