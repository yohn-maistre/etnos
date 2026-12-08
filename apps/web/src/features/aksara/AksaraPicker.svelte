<script lang="ts">
  import '../../styles/screens/composer.css'
  import { m } from '../../paraglide/messages.js'
  import {Sparkle, X, LoaderCircle} from '@lucide/svelte'
  import type {ResidentChoice} from '../../lib/api'
  import type {ResidentUnavailableReason} from '../../lib/api'
  const why:Record<ResidentUnavailableReason,string>={'requests-off':m.picker_requests_off(),'not-admitted-here':m.picker_not_admitted(),'no-posting-mandate':m.picker_no_mandate(),budget:m.picker_budget(),'binding-changed':m.picker_changed(),other:m.picker_changed()}
  let {id,choices,loading,error,index,top,left,onChoose,onClose}:{id:string;choices:ResidentChoice[];loading:boolean;error:string;index:number;top:number;left:number;onChoose:(choice:ResidentChoice)=>void;onClose:()=>void}=$props()
</script>

<div class="aksara-picker" style:top={top+'px'} style:left={left+'px'}>
  <header><span><Sparkle size={16}/>{m.picker_call()}</span><button type="button" aria-label={m.picker_close()} onmousedown={e=>e.preventDefault()} onclick={onClose}><X size={16}/></button></header>
  <div {id} role="listbox" aria-label={m.picker_choose()} aria-busy={loading}>
    {#each choices as choice,i}<button type="button" id={id+'-'+i} role="option" aria-selected={index===i&&choice.available} disabled={!choice.available} onmousedown={e=>e.preventDefault()} onclick={()=>onChoose(choice)}>
      <span class="aksara-picker-symbol"><Sparkle size={19}/></span><span><strong>{choice.actor.name}</strong><small>{choice.scope==='sitewide'?m.picker_sitewide():m.picker_this_community()} · {choice.operator.name}</small>{#if !choice.available}<small>{m.picker_inactive()}</small>{/if}</span>
    </button>{#if !choice.available}<p class="aksara-picker-why" role="presentation">{choice.reason?why[choice.reason]:m.picker_not_enabled()}{#if choice.reason} <a href="/dashboard/konten">{m.picker_open_dasbor()}</a>{/if}</p>{/if}{/each}
  </div>
  {#if loading}<p role="status"><LoaderCircle size={13} class="animate-spin"/>{m.picker_checking()}</p>{:else if error}<p role="status">{error}</p>{:else if !choices.length}<p>{m.picker_none()}</p>{:else}<p>{m.picker_hint()}</p>{/if}
</div>
