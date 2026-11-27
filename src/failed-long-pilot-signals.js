// A deliberately unqualified, paper-only hypothesis. No V4 changes.
import {activeRegimeV4Signals} from "./active-regime-v4-signals.js";
import {validateCandles} from "./market.js";
export const FAILED_LONG_PROFILE=Object.freeze({timeframe:"30m",stopAtr:1.7,targetAtr:3.4,maxHoldingBars:6,riskPct:.05,maxExposurePct:2});
export const FAILED_LONG_COSTS=Object.freeze({feeBps:10,slippageBps:5,startingCapital:1000});
export function confirmedFailedLong(p,b,a,previousSide,previousPolicy){
 return previousSide===1&&["V4_TREND_RECLAIM_LONG","V4_SWEEP_RECLAIM_LONG"].includes(previousPolicy)&&
  Number.isFinite(a)&&a>0&&b.close<p.low&&b.close<b.open&&b.high-b.low<=2.65*a;
}
export function failedLongSignals(bars){
 validateCandles(bars,"30m");
 const raw=activeRegimeV4Signals(bars);
 const side=Array(bars.length).fill(0),policies=Array(bars.length).fill("");
 for(let i=161;i<bars.length;i++){
  const p=bars[i-1],b=bars[i],a=raw.atr[i];
  // Reverse only after next completed candle breaks the prior signal low.
  // No hindsight or automatic reversal of every blocked LONG.
  if(!confirmedFailedLong(p,b,a,raw.signals[i-1],raw.policies[i-1]))continue;
  side[i]=-1;policies[i]="FAILED_LONG_CONFIRMED_SHORT";
 }
 return {side,policies,atr:raw.atr,model:"FAILED_LONG_CONFIRMED_SHORT",paperOnly:true,qualified:false};
}
