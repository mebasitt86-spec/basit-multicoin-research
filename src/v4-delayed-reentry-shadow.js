// Separate counterfactual: never reopen or extend an actual V4 pending signal.
import {validateAnchoredPlan,V4_ANCHORED_ENTRY} from "./v4-anchored-entry.js";
import {sizeObservedPaperPosition} from "./forward-risk.js";
import {evaluatePaperEntryQuality} from "./entry-quality.js";
const STEP=1800000,round=x=>Math.round(x*1e6)/1e6;
const rejected=reason=>({state:"REJECTED",reason});
export function delayedV4ShortStudy(bars,i,plan,now,spec){
 const b=bars?.[i],window=bars?.[i+1],first=bars?.[i+2];
 if(!b||plan?.revision!==V4_ANCHORED_ENTRY||!validateAnchoredPlan(plan,-1,b.time,STEP)||
    !Number.isFinite(plan.retestLevel)||plan.observedAt>=b.time+2*STEP)
  return {state:"NO_SAVED_ANCHOR"};
 if(plan.invalidatedAt!==null)return rejected("ORIGINAL_STRUCTURE_INVALIDATED");
 if(!window||window.time!==b.time+STEP||window.time+STEP>now)return {state:"PENDING"};
 // Cannot know the intrabar path; conservatively reject any original-window touch.
 if(window.high>=plan.stop||window.low<=plan.target)return rejected("STOP_OR_TARGET_TOUCHED_BEFORE_REENTRY");
 if(!(window.close<window.open&&window.close<plan.retestLevel))
  return rejected("NO_BEARISH_CONTINUATION_AT_EXPIRY");
 if(!first||first.time!==window.time+STEP||first.time+spec.horizonBars*STEP>now)
  return {state:"PENDING"};
 const future=bars.slice(i+2,i+2+spec.horizonBars);
 if(future.length!==spec.horizonBars||future.some((x,j)=>x.time!==first.time+j*STEP||x.time+STEP>now))
  return {state:"UNAVAILABLE"};
 const simulate=stress=>{
  const slip=(stress?spec.stressSlippageBps+spec.stressHalfSpreadBps:spec.baseSlippageBps+spec.baseHalfSpreadBps)/10000;
  const entry=first.open*(1-slip),stopDistance=plan.stop-entry,referenceDistance=entry-plan.target;
  if(!(entry>0&&stopDistance>0&&referenceDistance>0)||first.open<=plan.target||first.open>=plan.stop)
   return {reason:"RECOVERY_PRICE_OUTSIDE_ORIGINAL_LEVELS"};
  if(plan.referenceClose-entry>plan.maxChase)return {reason:"RECOVERY_WOULD_CHASE"};
  const size=sizeObservedPaperPosition({side:-1,entry,stopDistance,equity:spec.initialVirtualCapitalUSDT,
   riskPct:spec.riskPct,maxExposurePct:spec.maxExposurePct,feeBps:spec.baseFeeBps,slippageBps:slip*10000});
  if(!size)return {reason:"INVALID_RISK_SIZE"};
  const quality=evaluatePaperEntryQuality({side:-1,entry,qty:size.qty,entryFee:size.entryFee,referenceDistance,
   plannedStopLossAtEntryUSDT:size.plannedStopLossAtEntryUSDT,feeBps:spec.baseFeeBps,slippageBps:slip*10000,referenceKind:"FIXED_TARGET"});
  if(!quality.eligible||quality.referenceRewardRisk<1.3)return {reason:"COST_ADJUSTED_R_BELOW_1_3"};
  let out=future.at(-1).close,exitReason="TIME_6_BARS";
  for(const candle of future){
   if(candle.high>=plan.stop){out=Math.max(plan.stop,candle.open);exitReason="STOP";break;}
   if(candle.low<=plan.target){out=plan.target;exitReason="TARGET";break;}
  }
  const exit=out*(1+slip),net=(entry-exit)*size.qty-size.entryFee-exit*size.qty*spec.baseFeeBps/10000;
  if(!Number.isFinite(net))return {reason:"INVALID_OUTCOME"};
  return {pnlUSDT:round(net),reason:exitReason,netR:round(net/size.plannedStopLossAtEntryUSDT),modeledReferenceR:round(quality.referenceRewardRisk)};
 };
 const normal=simulate(false),stress=simulate(true);
 if(normal.pnlUSDT===undefined||stress.pnlUSDT===undefined)return rejected(normal.pnlUSDT===undefined?normal.reason:stress.reason);
 return {state:"COMPARED",normal,stress,entryAt:new Date(first.time).toISOString(),originalStop:plan.stop,originalTarget:plan.target,
  modeledOnly:true,realOrders:false};
}
