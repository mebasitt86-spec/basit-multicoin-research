// Strategy V3: deterministic selective-reversal overlay for NEW ORIGINAL paper signals.
// Uses only the already-closed candle and earlier EMA/RSI/ATR observations.
// Never alters historical trades or existing positions; not a proven trading edge.
import {ema,rsi,atr} from "./indicators.js";

const finite=n=>typeof n==="number"&&Number.isFinite(n);
export function selectiveReversalV3(bars,baseSignals){
 if(!Array.isArray(bars)||!Array.isArray(baseSignals)||bars.length!==baseSignals.length||
   baseSignals.some(x=>![-1,0,1].includes(x)))
   throw Error("Invalid V3 candle/signal input");
 const closes=bars.map(b=>b.close),fast=ema(closes,21),slow=ema(closes,55),
   momentum=rsi(closes,14),volatility=atr(bars,14);
 const signals=[],policies=[],counts={kept:0,reversed:0,rejected:0,noSignal:0};
 for(let i=0;i<bars.length;i++){
  const original=baseSignals[i],b=bars[i],f=fast[i],s=slow[i],r=momentum[i],
    v=volatility[i],priorSlow=slow[i-3];
  if(!original){signals.push(0);policies.push("NO_SIGNAL");counts.noSignal++;continue;}
  if(i<65||!finite(f)||!finite(s)||!finite(r)||!finite(v)||v<=0||
     !finite(priorSlow)||!finite(b?.open)||!finite(b?.close)||
     b.close<=0||!finite(bars[i-1]?.close)){
   signals.push(0);policies.push("V3_REJECT_INSUFFICIENT_CLOSED_BAR_EVIDENCE");
   counts.rejected++;continue;
  }
  const trendStrength=Math.abs(f-s)/v,previous=bars.slice(i-3,i),
    previousHigh=Math.max(...previous.map(x=>x.high)),
    previousLow=Math.min(...previous.map(x=>x.low));
  const rising=f>s&&s>priorSlow&&b.close>f&&r>=50,
    falling=f<s&&s<priorSlow&&b.close<f&&r<=50;
  // A reversal requires actual opposite trend AND a fresh 3-candle breakout,
  // not just the fact that earlier LONG or SHORT paper trades lost money.
  const bearishFlip=falling&&trendStrength>=0.7&&r<=45&&
    b.close<previousLow&&b.close<b.open;
  const bullishFlip=rising&&trendStrength>=0.7&&r>=55&&
    b.close>previousHigh&&b.close>b.open;
  let next=0,policy;
  if(original===1&&rising){next=1;policy="V3_KEEP_CONFIRMED_LONG";}
  else if(original===-1&&falling){next=-1;policy="V3_KEEP_CONFIRMED_SHORT";}
  else if(original===1&&bearishFlip){next=-1;policy="V3_SELECTIVE_REVERSE_LONG_TO_SHORT";}
  else if(original===-1&&bullishFlip){next=1;policy="V3_SELECTIVE_REVERSE_SHORT_TO_LONG";}
  else policy=original===1?"V3_REJECT_WEAK_OR_CONFLICTING_LONG":
     "V3_REJECT_WEAK_OR_CONFLICTING_SHORT";
  signals.push(next);policies.push(policy);
  if(!next)counts.rejected++;
  else if(next===original)counts.kept++;
  else counts.reversed++;
 }
 return {signals,policies,counts,mode:"FORWARD_PAPER_ONLY_SELECTIVE_REVERSAL_V3",
  provenProfitability:false,usesFutureCandles:false};
}
