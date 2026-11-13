import {ema, rsi, atr} from "./indicators.js";
import {STRATEGIES} from "./config.js";

// Signals are computed exclusively at completed candle closes. A trade may enter on the NEXT bar open.
export function signalSeries(bars,profile) {
  if(!STRATEGIES.includes(profile.strategy))throw new Error("Unknown strategy");
  const closes=bars.map(x=>x.close),fast=ema(closes,21),slow=ema(closes,55),osc=rsi(closes,14),vol=atr(bars,14);
  const signals=Array(bars.length).fill(0),blockers={warmup:0,setupAbsent:0,lowVolatility:0,signals:0};
  for(let i=0;i<bars.length;i++){
    if(i<65||fast[i]===null||slow[i]===null||vol[i]===null){blockers.warmup++;continue;}
    const b=bars[i],prev=bars[i-1];
    const volatilityPct=vol[i]/b.close*100;
    if(volatilityPct<0.08){blockers.lowVolatility++;continue;}
    let s=0;
    if(profile.strategy==="trend_pullback"){
      // Prior bar tested the fast trend; current bar recovers it in prevailing slow trend.
      if(fast[i]>slow[i] && prev.low<=fast[i-1] && b.close>fast[i] && b.close>prev.close && osc[i]<75)s=1;
      else if(fast[i]<slow[i] && prev.high>=fast[i-1] && b.close<fast[i] && b.close<prev.close && osc[i]>25)s=-1;
    } else if(profile.strategy==="channel_breakout"){
      const past=bars.slice(i-20,i),high=Math.max(...past.map(x=>x.high)),low=Math.min(...past.map(x=>x.low));
      if(b.close>high && b.close>slow[i] && osc[i]<80)s=1;
      else if(b.close<low && b.close<slow[i] && osc[i]>20)s=-1;
    } else if(profile.strategy==="rsi_reversion"){
      if(osc[i-1]<30 && osc[i]>=30 && b.close<slow[i])s=1;
      else if(osc[i-1]>70 && osc[i]<=70 && b.close>slow[i])s=-1;
    } else if(profile.strategy==="regime_adaptive"){
      // EXPERIMENTAL: strong trend recovery or calmer range reversal only.
      // Every value comes from this or earlier CLOSED candles.
      const strength=Math.abs(fast[i]-slow[i])/vol[i];
      if(strength>=0.7){
        if(fast[i]>slow[i]&&slow[i]>slow[i-3]&&b.close>fast[i]&&
           b.close>prev.close&&osc[i]<75&&
           (prev.close<=fast[i-1]||(osc[i-1]<52&&osc[i]>=52)))s=1;
        else if(fast[i]<slow[i]&&slow[i]<slow[i-3]&&b.close<fast[i]&&
           b.close<prev.close&&osc[i]>25&&
           (prev.close>=fast[i-1]||(osc[i-1]>48&&osc[i]<=48)))s=-1;
      } else if(strength<0.35){
        if(osc[i-1]<32&&osc[i]>=32&&b.close>prev.close)s=1;
        else if(osc[i-1]>68&&osc[i]<=68&&b.close<prev.close)s=-1;
      }
    }
    if(profile.direction==="reverse"&&s!==0)s=-s;
    signals[i]=s;if(s)blockers.signals++;else blockers.setupAbsent++;
  }
  return {signals, atr:vol, blockers};
}
