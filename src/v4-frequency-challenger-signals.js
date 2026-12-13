// Separate, forward-only V4 frequency challenger. Long hypotheses only; never imported into active V4.
import {ema,rsi,atr} from "./indicators.js";

export const V4_FREQUENCY_CHALLENGER_ID="V4_FREQUENCY_CHALLENGER_LONG_20261213";
export const V4_FREQUENCY_POLICIES=Object.freeze([
  "V4_FREQ_TREND_RECLAIM_LONG",
  "V4_FREQ_SWEEP_RECLAIM_LONG"
]);
const median=values=>{
  const sorted=[...values].sort((a,b)=>a-b);
  return sorted[Math.floor(sorted.length/2)];
};

export function v4FrequencyLongSignals(bars){
  if(!Array.isArray(bars)||bars.length<170)
    throw Error("V4 frequency challenger requires at least 170 completed candles");
  const closes=bars.map(x=>x.close),fast=ema(closes,21),trend=ema(closes,55),
    anchor=ema(closes,144),oscillator=rsi(closes,14),volatility=atr(bars,14);
  const signals=Array(bars.length).fill(0),policies=Array(bars.length).fill("");
  const reasons={warmup:0,volatilityOrVolume:0,trendReclaim:0,sweepReclaim:0,noSetup:0};
  let latestDecision=null;
  for(let i=0;i<bars.length;i++){
    if(i<160||![fast[i],trend[i],trend[i-3],anchor[i],anchor[i-3],
      oscillator[i],volatility[i]].every(Number.isFinite)||
      !(volatility[i]>0&&bars[i].close>0)){
      reasons.warmup++;
      if(i===bars.length-1)latestDecision={time:bars[i]?.time??null,reason:"WARMUP",side:0,policy:null};
      continue;
    }
    const b=bars[i],p=bars[i-1],a=volatility[i],range=b.high-b.low;
    const volumeMedian=median(bars.slice(i-20,i).map(x=>x.volume));
    const volumeRatio=volumeMedian>0?b.volume/volumeMedian:null;
    const flags={
      atrTooLow:a/b.close<0.001,
      atrTooHigh:a/b.close>0.055,
      rangeTooLarge:range>2.65*a,
      volumeTooLow:!Number.isFinite(volumeRatio)||volumeRatio<0.60
    };
    const decision=i===bars.length-1?{
      time:b.time,reason:null,side:0,policy:null,atrPct:a/b.close*100,
      volumeVsMedian:volumeRatio,flags
    }:null;
    if(decision)latestDecision=decision;
    if(Object.values(flags).some(Boolean)){
      if(decision)decision.reason="VOLATILITY_OR_VOLUME_GATE";
      reasons.volatilityOrVolume++;
      continue;
    }

    // The trend hypothesis keeps bullish structure but relaxes the V4
    // pullback depth and breakout trigger. It does not reverse a short.
    const trendUp=fast[i]>trend[i]&&trend[i]>anchor[i]&&
      trend[i]-trend[i-3]>-0.15*a&&anchor[i]-anchor[i-3]>-0.25*a;
    const nearFast=Math.abs(b.close-fast[i])<1.8*a;
    const pullback=p.low<=fast[i-1]+0.55*a&&
      p.close>=trend[i-1]-0.80*a;
    const reclaim=nearFast&&pullback&&b.close>b.open&&
      b.close>p.close&&b.close>=fast[i]-0.08*a&&
      oscillator[i]>=44&&oscillator[i]<=70;
    const trendLong=trendUp&&reclaim;

    // A shorter lookback and shallower reclaim is a distinct sweep hypothesis.
    // OHLC levels are proxies, not observed resting liquidity.
    const prior=bars.slice(i-16,i);
    const priorLow=Math.min(...prior.map(x=>x.low));
    const candleCloseLocation=(b.close-b.low)/Math.max(range,1e-14);
    const sweepContext=trend[i]>=anchor[i]-0.45*a;
    const sweepLong=sweepContext&&b.low<priorLow-0.05*a&&
      b.close>priorLow+0.02*a&&b.close>b.open&&
      candleCloseLocation>=0.58&&oscillator[i]>=32&&oscillator[i]<=62;

    if(trendLong){
      signals[i]=1;policies[i]=V4_FREQUENCY_POLICIES[0];reasons.trendReclaim++;
    }else if(sweepLong){
      signals[i]=1;policies[i]=V4_FREQUENCY_POLICIES[1];reasons.sweepReclaim++;
    }else reasons.noSetup++;

    if(decision)Object.assign(decision,{
      trendUp,nearFast,pullback,reclaim,trendLong,sweepContext,
      prior16BarLow:priorLow,candleCloseLocation,sweepLong,
      reason:trendLong?"FREQUENCY_TREND_RECLAIM":
        sweepLong?"FREQUENCY_SWEEP_RECLAIM":"NO_FREQUENCY_LONG_SETUP",
      side:signals[i],policy:policies[i]||null
    });
  }
  return {signals,policies,atr:volatility,reasons,latestDecision,
    model:V4_FREQUENCY_CHALLENGER_ID,usesOnlyCompletedBars:true,
    noLookahead:true,longOnly:true,independentHypothesis:true,
    profitabilityProven:false};
}


export const V4_SHORT_FREQUENCY_CHALLENGER_ID="V4_FREQUENCY_CHALLENGER_SHORT_20261213";
export const V4_SHORT_FREQUENCY_POLICIES=Object.freeze([
  "V4_FREQ_TREND_RECLAIM_SHORT",
  "V4_FREQ_FAILED_BREAKOUT_SHORT"
]);

// Independent short-side candidate: a bearish pullback continuation plus a
// failed-breakout rejection. Closed OHLC only; does not change active V4 rules.
export function v4FrequencyShortSignals(bars){
  if(!Array.isArray(bars)||bars.length<170)
    throw Error("V4 short frequency challenger requires at least 170 completed candles");
  const closes=bars.map(x=>x.close),fast=ema(closes,21),trend=ema(closes,55),
    anchor=ema(closes,144),oscillator=rsi(closes,14),volatility=atr(bars,14);
  const signals=Array(bars.length).fill(0),policies=Array(bars.length).fill("");
  const reasons={warmup:0,volatilityOrVolume:0,trendReclaim:0,
    failedBreakout:0,noSetup:0};
  let latestDecision=null;
  for(let i=0;i<bars.length;i++){
    if(i<160||![fast[i],trend[i],trend[i-3],anchor[i],anchor[i-3],
      oscillator[i],volatility[i]].every(Number.isFinite)||
      !(volatility[i]>0&&bars[i].close>0)){
      reasons.warmup++;
      if(i===bars.length-1)latestDecision={time:bars[i]?.time??null,
        reason:"WARMUP",side:0,policy:null};
      continue;
    }
    const b=bars[i],p=bars[i-1],a=volatility[i],range=b.high-b.low;
    const volumeMedian=median(bars.slice(i-20,i).map(x=>x.volume));
    const volumeRatio=volumeMedian>0?b.volume/volumeMedian:null;
    const flags={atrTooLow:a/b.close<0.001,atrTooHigh:a/b.close>0.055,
      rangeTooLarge:range>2.65*a,
      volumeTooLow:!Number.isFinite(volumeRatio)||volumeRatio<0.55};
    const decision=i===bars.length-1?{time:b.time,reason:null,side:0,policy:null,
      atrPct:a/b.close*100,volumeVsMedian:volumeRatio,flags}:null;
    if(decision)latestDecision=decision;
    if(Object.values(flags).some(Boolean)){
      if(decision)decision.reason="VOLATILITY_OR_VOLUME_GATE";
      reasons.volatilityOrVolume++;continue;
    }
    const trendDown=fast[i]<trend[i]&&trend[i]<anchor[i]&&
      trend[i]-trend[i-3]<0.15*a&&anchor[i]-anchor[i-3]<0.25*a;
    const nearFast=Math.abs(b.close-fast[i])<1.8*a;
    const pullback=p.high>=fast[i-1]-0.55*a&&
      p.close<=trend[i-1]+0.80*a;
    const rejection=nearFast&&pullback&&b.close<b.open&&b.close<p.close&&
      b.close<=fast[i]+0.08*a&&oscillator[i]>=30&&oscillator[i]<=58;
    const trendShort=trendDown&&rejection;

    // Failed breakout: trade above a recent high, then close back below it.
    // OHLC levels are proxies, not proof of resting liquidity.
    const prior=bars.slice(i-16,i);
    const priorHigh=Math.max(...prior.map(x=>x.high));
    const closeLocation=(b.close-b.low)/Math.max(range,1e-14);
    const failedContext=trend[i]<=anchor[i]+0.45*a;
    const failedBreakout=failedContext&&b.high>priorHigh+0.05*a&&
      b.close<priorHigh-0.02*a&&b.close<b.open&&closeLocation<=0.42&&
      oscillator[i]>=38&&oscillator[i]<=68;
    if(trendShort){
      signals[i]=-1;policies[i]=V4_SHORT_FREQUENCY_POLICIES[0];reasons.trendReclaim++;
    }else if(failedBreakout){
      signals[i]=-1;policies[i]=V4_SHORT_FREQUENCY_POLICIES[1];reasons.failedBreakout++;
    }else reasons.noSetup++;
    if(decision)Object.assign(decision,{trendDown,nearFast,pullback,rejection,trendShort,
      failedContext,prior16BarHigh:priorHigh,closeLocation,failedBreakout,
      reason:trendShort?"FREQUENCY_TREND_PULLBACK_SHORT":
        failedBreakout?"FREQUENCY_FAILED_BREAKOUT_SHORT":"NO_FREQUENCY_SHORT_SETUP",
      side:signals[i],policy:policies[i]||null});
  }
  return {signals,policies,atr:volatility,reasons,latestDecision,
    model:V4_SHORT_FREQUENCY_CHALLENGER_ID,usesOnlyCompletedBars:true,
    noLookahead:true,shortOnly:true,independentHypothesis:true,
    profitabilityProven:false};
}
