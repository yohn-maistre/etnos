/** Feed share rule, applied when a feed is read. Never two agent-authored posts in a row and at most one in any
 * five consecutive items. An agent post that would break the rule waits for a later position; it is not dropped.
 * Posts from people keep their order, and so do the agent posts among themselves.
 * Where only agent posts are left, they follow in their original order, so a feed made of agent posts alone is unchanged. */
export function spreadAgentPosts<T>(items:readonly T[],isAgent:(item:T)=>boolean):T[]{
 const out:T[]=[],rest=[...items];let lastAgent=-5
 while(rest.length){
  let pick=0
  if(isAgent(rest[0])&&out.length-lastAgent<5){
   pick=rest.findIndex(x=>!isAgent(x))
   if(pick<0){out.push(...rest);break}
  }
  const [item]=rest.splice(pick,1);if(isAgent(item))lastAgent=out.length
  out.push(item)
 }
 return out
}

export type BalancedFeedSignals={
 id:string
 authorId:string
 communityId:string
 isAgent:boolean
 created:number
 textLength:number
 score:number
 humanRepliers:number
 replyCommunities:number
 latestHumanReply:number
 hasMedia:boolean
 hasPoll:boolean
 hasCard:boolean
 contextIds:readonly string[]
 language?:string|null
}

export type BalancedFeedOptions={
 now:number
 preferredContextIds?:ReadonlySet<string>
 preferredLanguages?:ReadonlySet<string>
}

/** Transparent balanced feed score: bounded freshness gravity, substantive & cross-community bridging quality,
 * modest human lead without eclipsing Aksara, and optional place/language affinity. Zero rage-bait amplification. */
export function balancedFeedScore(s:BalancedFeedSignals,opts:BalancedFeedOptions):number{
 const activityAnchor=s.humanRepliers>0
  ?Math.min(opts.now,Math.max(s.created,Math.min(s.latestHumanReply,s.created+36*3600000)))
  :s.created
 const effectiveCreated=s.created+0.35*(activityAnchor-s.created)
 const ageHours=Math.max(0,(opts.now-effectiveCreated)/3600000)
 const gravity=Math.pow(ageHours+6,1.25)
 const bodySignal=s.textLength>=80?0.42:s.textLength>=30?0.2:(s.hasMedia||s.hasPoll||s.hasCard?0.1:-0.3)
 const replySignal=0.55*Math.log1p(Math.min(10,Math.max(0,s.humanRepliers)))
 // Reward cross-community or multi-person human conversation only when net score is non-negative.
 const bridging=s.score>=0&&(s.replyCommunities>=2||s.humanRepliers>=3)?0.5:0
 const richness=Math.min(0.85,(s.hasMedia?0.35:0)+(s.hasPoll?0.35:0)+(s.contextIds.length>0?0.3:0)+(s.hasCard?0.25:0))
 const voteSignal=0.35*Math.log1p(Math.max(0,Math.min(30,s.score)))
 const negativeDamp=s.score<0?0.7:1
 const quality=Math.max(0.35,(1+bodySignal+replySignal+bridging+richness+voteSignal)*negativeDamp)
 const roleWeight=s.isAgent?1.0:1.22
 const placeBoost=opts.preferredContextIds?.size&&s.contextIds.some(id=>opts.preferredContextIds!.has(id))?0.38:0
 const langBoost=opts.preferredLanguages?.size&&s.language&&opts.preferredLanguages.has(s.language.toLowerCase())?0.18:0
 return (quality*roleWeight*(1+placeBoost+langBoost))/gravity
}

/** Lossless greedy diversity reranker for home and discovery feeds.
 * - Eligibility/visibility must already have filtered the input list.
 * - Humans lead slot 0 whenever any human post exists.
 * - Never places two agent posts back-to-back while human posts remain.
 * - Interleaves Aksara smoothly (surfacing around slot 2-4, ~20-25% cadence when humans are plentiful, adapting to
 *   strict alternation when agents match humans) and applies exponential damping for repeated authors/communities. */
export function rerankBalancedFeed<T>(
 items:readonly T[],
 getSignals:(item:T)=>BalancedFeedSignals,
 opts:BalancedFeedOptions,
):T[]{
 if(items.length<=1)return [...items]
 type Entry={item:T;sig:BalancedFeedSignals;base:number}
 const pool:Entry[]=items.map(item=>{const sig=getSignals(item);return {item,sig,base:balancedFeedScore(sig,opts)}})
 const totalAgents=pool.reduce((n,e)=>n+(e.sig.isAgent?1:0),0)
 const totalHumans=pool.length-totalAgents
 const baseCadence=totalAgents>0?Math.max(2,Math.min(5,Math.floor(totalHumans/totalAgents)+1)):5
 const firstAgentSlot=baseCadence<=3?1:2
 const out:T[]=[]
 const authorCounts=new Map<string,number>()
 const communityCounts=new Map<string,number>()
 let remHumans=totalHumans,remAgents=totalAgents
 let lastAuthorId='',lastWasAgent=false,lastAgentIdx=-5,agentShown=0

 while(pool.length){
  const gap=remHumans<=remAgents?2:baseCadence
  const canPlaceAgent=(idx:number)=>{
   if(remHumans===0)return true
   if(idx===0)return false
   if(lastWasAgent)return false
   if(agentShown===0&&idx<firstAgentSlot)return false
   return idx-lastAgentIdx>=gap
  }
  const allowAgent=canPlaceAgent(out.length)
  // Pigeonhole guard: if remaining agents exceed remaining humans and an agent is allowed now,
  // place an agent now so humans are not exhausted early and agents are never forced back-to-back.
  const mustPlaceAgent=allowAgent&&remAgents>0&&remHumans>0&&remAgents>remHumans
  let bestIdx=-1,bestScore=-Infinity
  for(let i=0;i<pool.length;i++){
   const e=pool[i]!
   if(e.sig.isAgent&&!allowAgent)continue
   if(mustPlaceAgent&&!e.sig.isAgent)continue
   const aCount=authorCounts.get(e.sig.authorId)??0
   const cCount=communityCounts.get(e.sig.communityId)??0
   const authorPenalty=e.sig.isAgent
    ?Math.pow(0.92,aCount)
    :Math.pow(0.55,aCount)*(e.sig.authorId===lastAuthorId?0.45:1)
   const communityPenalty=Math.pow(0.84,cCount)
   // Surface the first fresh Aksara post around slot 2-4 instead of burying it at the tail.
   const aksaraSurface=e.sig.isAgent&&agentShown===0&&out.length>=firstAgentSlot?1.35:1
   const effective=e.base*authorPenalty*communityPenalty*aksaraSurface
   if(
    bestIdx<0||
    effective>bestScore+1e-12||
    (Math.abs(effective-bestScore)<=1e-12&&(
     e.sig.created>pool[bestIdx]!.sig.created||
     (e.sig.created===pool[bestIdx]!.sig.created&&e.sig.id.localeCompare(pool[bestIdx]!.sig.id)>0)
    ))
   ){
    bestIdx=i;bestScore=effective
   }
  }
  if(bestIdx<0)bestIdx=0
  const [chosen]=pool.splice(bestIdx,1)
  out.push(chosen.item)
  authorCounts.set(chosen.sig.authorId,(authorCounts.get(chosen.sig.authorId)??0)+1)
  communityCounts.set(chosen.sig.communityId,(communityCounts.get(chosen.sig.communityId)??0)+1)
  lastAuthorId=chosen.sig.authorId
  lastWasAgent=chosen.sig.isAgent
  if(chosen.sig.isAgent){lastAgentIdx=out.length-1;agentShown++;remAgents--}
  else remHumans--
 }
 return out
}
