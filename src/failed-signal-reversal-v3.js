// A failed ORIGINAL closed-candle signal is NOT automatically reversed.
// This experimental model waits for a later completed rejection candle,
// and produces only independent, forward paper SHORT/LONG candidate signals.
import {ema,rsi,atr} from "./indicators.js";
import {signalSeries} from "./strategy.js";
export function failedSignalReversalV3(bars,profile){
 const base=signalSeries(bars,profile),closes=bars.map(b=>b.close);
 const fast=ema(closes,21),osc=rsi(closes,14),vol=atr(bars,14);
 const signals=bars.map(()=>0),policies=bars.map(()=>"NO_REVERSAL");
 const rejected={unconfirmed:0,confirmed:0};let lastUsed=-1;
 for(let i=70;i<bars.length;i++){
  let source=-1;
  for(let j=i-1;j>=Math.max(65,i-3);j--){
   if(base.signals[j]!==0){source=j;break;}
  }
  if(source<0||source===lastUsed)continue;
  const direction=base.signals[source],b=bars[i],prior=bars[source];
  if(![fast[i],osc[i],vol[i],b.close,b.open,prior.low,prior.high]
       .every(Number.isFinite)||vol[i]<=0)continue;
  const brokenDown=direction===1&&b.close<prior.low&&b.close<fast[i]&&
    b.close<b.open&&osc[i]<50;
  const brokenUp=direction===-1&&b.close>prior.high&&b.close>fast[i]&&
    b.close>b.open&&osc[i]>50;
  if(brokenDown||brokenUp){
   signals[i]=-direction;
   policies[i]=direction===1?"V3_CONFIRMED_FAILED_LONG_TO_SHORT":
     "V3_CONFIRMED_FAILED_SHORT_TO_LONG";
   lastUsed=source;rejected.confirmed++;
  }else rejected.unconfirmed++;
 }
 return {signals,policies,source:"CLOSED_SPOT_CANDLES_ONLY",
  inputOriginalSignals:base.signals.filter(Boolean).length,
  confirmed:rejected.confirmed,unconfirmedChecks:rejected.unconfirmed,
  paperOnly:true,causal:true,liveOrders:false,forwardProfitabilityProven:false};
}
