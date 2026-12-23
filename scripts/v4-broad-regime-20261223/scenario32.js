import {sizeObservedPaperPosition} from "../../src/forward-risk.js";
const STEP=1800000, HORIZON=32, LOOKBACK=7*86400000;
const round=x=>Math.round(x*1e6)/1e6;
export const BLOCKED_AUDIT_SPEC=Object.freeze({horizonBars:HORIZON,timeframe:"30m",
 stopAtr:1.7,targetAtr:3.1,initialVirtualCapitalUSDT:1000,riskPct:.15,
 maxExposurePct:5,baseFeeBps:10,baseSlippageBps:5,baseHalfSpreadBps:3,
 stressFeeBps:10,stressSlippageBps:10,stressHalfSpreadBps:9,
 lookbackDays:7,syntheticNextOpen:true,stopFirst:true,portfolioSimulation:false,
 automaticPromotion:false});

export function scenario(bars,entryIdx,signalAtr,side,stress){
 const p=BLOCKED_AUDIT_SPEC,fee=p.baseFeeBps/10000,
 slip=(stress?p.stressSlippageBps+p.stressHalfSpreadBps:p.baseSlippageBps+p.baseHalfSpreadBps)/10000;
 const open=bars[entryIdx].open,entry=open*(1+side*slip),distance=p.stopAtr*signalAtr;
 const size=sizeObservedPaperPosition({side,entry,stopDistance:distance,equity:1000,
  riskPct:p.riskPct,maxExposurePct:p.maxExposurePct,feeBps:p.baseFeeBps,slippageBps:slip*10000});
 if(!size)return null;
 const stop=entry-side*distance,target=entry+side*p.targetAtr*signalAtr;
 if(!(target>0&&stop>0))return null;
 let exitRef=bars[entryIdx+HORIZON-1].close,reason="TIME_32_BARS";
 for(let i=entryIdx;i<entryIdx+HORIZON;i++){
  const b=bars[i],stopHit=side===1?b.low<=stop:b.high>=stop,
   targetHit=side===1?b.high>=target:b.low<=target;
  if(stopHit){exitRef=side===1?Math.min(stop,b.open):Math.max(stop,b.open);reason="STOP";break;}
  if(targetHit){exitRef=target;reason="TARGET";break;}
 }
 const exit=exitRef*(1-side*slip),pnl=side*(exit-entry)*size.qty-fee*(entry+exit)*size.qty;
 if(!Number.isFinite(pnl))return null;
 return {pnlUSDT:round(pnl),reason,netR:round(pnl/size.plannedStopLossAtEntryUSDT)};
}

