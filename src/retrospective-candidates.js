// POST-HOC 60d observations from Actions audit 43445694106 (13 Nov 2026).
// These were found by examining REVIEW and HOLDOUT across 1,728 candidates;
// both samples are consequently contaminated for future strategy selection.
// NEVER auto-promote or open trades on these results.
const DATA={
 DOGE:[["1h","trend_pullback","normal","fixed",23,12,14,-468.97,45.50,86.22,1.31,1.64]],
 AVAX:[["1h","channel_breakout","reverse","fixed",38,15,22,-215.30,98.94,150.82,1.42,1.39]],
 AAVE:[["30m","regime_adaptive","reverse","atr_trail",24,12,13,208.75,84.05,168.40,2.07,2.03],
       ["30m","regime_adaptive","reverse","fixed",25,14,14,186.90,159.57,124.99,2.89,1.67]],
 PEPE:[["30m","trend_pullback","reverse","atr_trail",53,24,25,-209.27,139.94,290.82,1.28,1.62]],
 DOT:[["1h","trend_pullback","normal","fixed",25,13,16,-353.93,73.99,125.12,1.30,1.54]]
};
export function retrospectiveCandidates(coin){
 return (DATA[coin]??[]).map(row=>{
  const [timeframe,strategy,direction,exitMode,trainTrades,reviewTrades,holdoutTrades,
    trainNetUSD,reviewNetUSD,holdoutNetUSD,reviewPF,holdoutPF]=row;
  return {coin,timeframe,strategy,direction,exitMode,trainTrades,reviewTrades,holdoutTrades,
   trainNetUSD,reviewNetUSD,holdoutNetUSD,reviewPF,holdoutPF,
   auditRun:43445694106,auditDate:"2026-11-13",
   foundByLookingAtHoldout:true,
   noIndependentUnusedHoldout:true,approvedForLivePaperPromotion:false,
   automaticallyApplied:false,status:"RETROSPECTIVE_EXPLORATION_ONLY",
   warning:"Selected AFTER looking at review and holdout across 1,728 configurations: holdout is no longer untouched evidence. Needs a fresh independent forward paper test, costs and trade-level evaluation. Never auto-applied."};
 });
}
