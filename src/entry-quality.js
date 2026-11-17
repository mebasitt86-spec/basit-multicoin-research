// Cost-aware eligibility for NEW forward PAPER entries only.
// Reference: fixed exit at the profile target; for ATR trail, the close required to ARM
// trailing, NOT a take-profit order. This cannot predict win rate or realized profits.
export function evaluatePaperEntryQuality({side,entry,qty,entryFee,referenceDistance,
  plannedStopLossAtEntryUSDT,feeBps,slippageBps,referenceKind}){
 const input=[side,entry,qty,entryFee,referenceDistance,plannedStopLossAtEntryUSDT,feeBps,slippageBps];
 if(!input.every(Number.isFinite)||![-1,1].includes(side)||
    !(entry>0&&qty>0&&entryFee>=0&&referenceDistance>0&&plannedStopLossAtEntryUSDT>0)||
    !(feeBps>=0&&feeBps<=100&&slippageBps>=0&&slippageBps<=100)||
    !["FIXED_TARGET","TRAIL_ARMING_REFERENCE"].includes(referenceKind))
  return {eligible:false,reason:"INVALID_ENTRY_QUALITY_INPUT"};
 const referenceQuote=entry+side*referenceDistance;
 if(!(referenceQuote>0))
  return {eligible:false,reason:"UNREACHABLE_REFERENCE_PRICE"};
 const simulatedExit=referenceQuote*(1-side*slippageBps/10000);
 const modeledExitFee=qty*simulatedExit*feeBps/10000;
 const modeledNetRewardUSDT=side*qty*(simulatedExit-entry)-entryFee-modeledExitFee;
 const referenceRewardRisk=modeledNetRewardUSDT/plannedStopLossAtEntryUSDT;
 if(!Number.isFinite(modeledNetRewardUSDT)||!Number.isFinite(referenceRewardRisk))
  return {eligible:false,reason:"INVALID_MODELED_REFERENCE_REWARD"};
 // Structural condition, NOT an optimized profit threshold: avoid a paper entry
 // if even its hypothetical favorable reference price loses after modeled costs.
 // For a new paper entry to justify its planned stop risk, even the favorable
 // target (or trailing-arming reference) must offer at least 1R AFTER costs.
 // This is a structural risk rule, not an estimate of win probability.
 const eligible=modeledNetRewardUSDT>0&&referenceRewardRisk>=1;
 const reason=modeledNetRewardUSDT<=0?"MODELED_COSTS_EXCEED_REFERENCE_REWARD":
   referenceRewardRisk<1?"NET_REFERENCE_REWARD_BELOW_STOP_RISK":"COST_AWARE_REFERENCE_POSITIVE";
 return {eligible,reason,minimumModeledReferenceRewardRisk:1,
  referenceKind,referenceQuote,modeledNetRewardUSDT,modeledExitFee,
  referenceRewardRisk,modelIncludesEntryFee:true,modelIncludesExitFee:true,
  modelIncludesExitSlippage:true,
  disclaimer:"Hypothetical fixed-target or trail-arming reference; not an expected win probability, achieved exit or broker execution. Spread changes, gaps, funding and depth omitted."};
}
