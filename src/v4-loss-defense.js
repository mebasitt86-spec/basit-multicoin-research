// Prospective paper risk containment, not a fitted signal filter or profit claim.
// Only completed V4 trades, strictly before the decision time. No ledger mutation.
export function v4LossDefense(books,now=Date.now()){
 const trades=[],seen=new Set();let invalid=0;
 for(const [coin,b] of Object.entries(books??{})){
  for(const t of b?.trades??[]){
   const at=Date.parse(t?.exitTime),p=t?.netPnl;
   if(!Number.isFinite(at)||p==null||typeof p!=="number"||!Number.isFinite(p)){invalid++;continue;}
   if(at>now)continue;
   const key=[coin,t.entryTime,t.exitTime,t.side,t.entryPrice,t.exitPrice,t.qty].join("|");
   if(seen.has(key))continue;seen.add(key);
   trades.push({coin,at,p});
  }
 }
 trades.sort((a,b)=>a.at-b.at);
 // Equal timestamps are processed together, with losses before wins.
 // Simultaneous positive exits count only once toward recovery.
 let defensive=false,lossStreak=0,recoveryWins=0,quarantined=false;
 for(let i=0;i<trades.length;){
  let j=i+1;while(j<trades.length&&trades[j].at===trades[i].at)j++;
  const g=trades.slice(i,j),losses=g.filter(x=>x.p<0).length,hasWin=g.some(x=>x.p>0);
  if(losses){lossStreak+=losses;recoveryWins=0;if(lossStreak>=3)defensive=true;if(lossStreak>=6)quarantined=true;}
  else if(hasWin){lossStreak=0;if(defensive&&++recoveryWins>=2){defensive=false;recoveryWins=0;}}
  i=j;
 }
 return {version:"V4_FORWARD_LOSS_DEFENSE_20261130",mode:quarantined?"RESEARCH_QUARANTINE":defensive?"HALF_RISK":"STANDARD",defensive:defensive||quarantined,quarantined,lossStreak,recoveryWins,
  closed:trades.length,invalid,latestExitAt:trades.length?new Date(trades.at(-1).at).toISOString():null,
  normalRiskCapPct:.075,normalExposureCapPct:2.5,triggerConsecutiveLosses:3,recoveryWinningExitTimes:2,quarantineTriggerLosses:6,quarantineAutomaticRelease:false,
  existingPositionsUnaffected:true,profitabilityProven:false};
}
export function applyV4LossDefense(admission,defense){
 if(!defense?.defensive)return admission;
 return {...admission,profile:{...admission.profile,
  riskPct:Math.min(admission.profile.riskPct,.075),maxExposurePct:Math.min(admission.profile.maxExposurePct,2.5)}};
}

// Separate from exit handling. After a six-loss sequence, new entries remain
// quarantined for explicit review; research and existing exits continue.
export function v4DefensiveEntryGate(defense,positions,side){
 if(![-1,1].includes(side))return {allowed:true};
 if(defense?.quarantined)return {allowed:false,reason:"V4_LOSS_QUARANTINE_RESEARCH_ONLY"};
 if(defense?.defensive&&positions.some(p=>Number(p.side)===side))return {allowed:false,reason:"V4_DEFENSIVE_SAME_SIDE_LIMIT"};
 return {allowed:true};
}
