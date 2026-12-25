// Prospective paper risk containment, not a fitted signal filter or profit claim.
// Only completed V4 trades, strictly before the decision time. No ledger mutation.
export const V4_SWEEP_SHORT_CONTAINMENT=Object.freeze({
 version:"V4_SWEEP_SHORT_SMALL_PAPER_COHORT_20261225",
 policy:"V4_SWEEP_RECLAIM_SHORT",riskCapPct:.0375,exposureCapPct:1.25,
 onlyFuturePaperEntries:true,signalsDisabled:false,existingPositionsUnaffected:true,
 reviewRequiredBeforeRelaxation:true,autoPromotion:false,profitabilityProven:false
});
function containmentCohort(rows){
 const valid=rows.filter(t=>Number.isFinite(t.r));
 return {closed:rows.length,wins:rows.filter(t=>t.p>0).length,
  netUSDT:rows.reduce((s,t)=>s+t.p,0),riskKnown:valid.length,
  riskUnknown:rows.length-valid.length,sumNetR:valid.length?valid.reduce((s,t)=>s+t.r,0):null,
  expectancyR:valid.length?valid.reduce((s,t)=>s+t.r,0)/valid.length:null};
}
export function v4LossDefense(books,now=Date.now()){
 const trades=[],seen=new Set();let invalid=0;
 for(const [coin,b] of Object.entries(books??{})){
  for(const t of b?.trades??[]){
   const at=Date.parse(t?.exitTime),p=t?.netPnl;
   if(!Number.isFinite(at)||p==null||typeof p!=="number"||!Number.isFinite(p)){invalid++;continue;}
   if(at>now)continue;
   const key=[coin,t.entryTime,t.exitTime,t.side,t.entryPrice,t.exitPrice,t.qty].join("|");
   if(seen.has(key))continue;seen.add(key);
   const rawRisk=t.plannedStopLossAtEntryUSDT;
   const risk=typeof rawRisk==="number"||(typeof rawRisk==="string"&&rawRisk.trim())?Number(rawRisk):NaN;
   const r=Number.isFinite(risk)&&risk>0?p/risk:NaN;
   trades.push({coin,at,p,policy:t.signalPolicy,containmentVersion:t.policyRiskContainment?.version,r});
  }
 }
 trades.sort((a,b)=>a.at-b.at);
 // Equal timestamps are processed together, with losses before wins.
 // Simultaneous positive exits count only once toward recovery.
 let defensive=false,lossStreak=0,recoveryWins=0;
 for(let i=0;i<trades.length;){
  let j=i+1;while(j<trades.length&&trades[j].at===trades[i].at)j++;
  const g=trades.slice(i,j),losses=g.filter(x=>x.p<0).length,hasWin=g.some(x=>x.p>0);
  if(losses){lossStreak+=losses;recoveryWins=0;if(lossStreak>=3)defensive=true;}
  else if(hasWin){lossStreak=0;if(defensive&&++recoveryWins>=2){defensive=false;recoveryWins=0;}}
  i=j;
 }
 const sweep=trades.filter(t=>t.policy===V4_SWEEP_SHORT_CONTAINMENT.policy);
 return {version:"V4_FORWARD_LOSS_DEFENSE_20261129",mode:defensive?"HALF_RISK":"STANDARD",defensive,lossStreak,recoveryWins,
  closed:trades.length,invalid,latestExitAt:trades.length?new Date(trades.at(-1).at).toISOString():null,
  normalRiskCapPct:.075,normalExposureCapPct:2.5,triggerConsecutiveLosses:3,recoveryWinningExitTimes:2,
  sweepShortContainment:{...V4_SWEEP_SHORT_CONTAINMENT,
   priorOrUnclassified:containmentCohort(sweep.filter(t=>t.containmentVersion!==V4_SWEEP_SHORT_CONTAINMENT.version)),
   contained:containmentCohort(sweep.filter(t=>t.containmentVersion===V4_SWEEP_SHORT_CONTAINMENT.version)),
   note:"Do not pool risk sizes as evidence of improved signal expectancy. Missing risk remains unknown."},
  existingPositionsUnaffected:true,profitabilityProven:false};
}
export function applyV4LossDefense(admission,defense,policy=null){
 let effective=admission;
 if(defense?.defensive)effective={...admission,profile:{...admission.profile,
  riskPct:Math.min(admission.profile.riskPct,.075),maxExposurePct:Math.min(admission.profile.maxExposurePct,2.5)}};
 if(policy!==V4_SWEEP_SHORT_CONTAINMENT.policy)return effective;
 const profile={...effective.profile,
  riskPct:Math.min(effective.profile.riskPct,V4_SWEEP_SHORT_CONTAINMENT.riskCapPct),
  maxExposurePct:Math.min(effective.profile.maxExposurePct,V4_SWEEP_SHORT_CONTAINMENT.exposureCapPct)};
 return {...effective,profile,policyRiskContainment:{...V4_SWEEP_SHORT_CONTAINMENT,
  effectiveRiskPct:profile.riskPct,effectiveExposurePct:profile.maxExposurePct}};
}
