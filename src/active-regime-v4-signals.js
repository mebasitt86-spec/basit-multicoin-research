// New V4 forward PAPER strategy: confirmed trend reclaim OR liquidity-sweep
// rejection. No repaint, no future candles, no broker orders, no parameter search.
// Liquidity levels are OHLC swing proxies, NOT verified exchange resting orders.
import {ema,rsi,atr} from "./indicators.js";
const POLICY="V4_REGIME_PULLBACK_OR_SWEEP_30M";
const median=arr=>{const s=[...arr].sort((a,b)=>a-b);return s[Math.floor(s.length/2)];};
export const V4_DEFAULT_MINIMUM_VOLUME_RATIO=0.75;
export const V4_TREND_SHORT_VOLUME_FREQUENCY_CANARY=Object.freeze({
 id:"V4_TREND_SHORT_VOLUME_CANARY_060_20261213",
 baselineMinimumVolumeRatio:V4_DEFAULT_MINIMUM_VOLUME_RATIO,
 candidateMinimumVolumeRatio:0.60,
 policy:"V4_TREND_RECLAIM_SHORT",
 mode:"SHADOW_CURRENT_CLOSED_BAR_ONLY",
 paperOnly:true,realOrders:false,
 changesActiveSignals:false,createsTrades:false,modifiesLedgers:false,
 historyReplay:false,autoPromotion:false
});
export function activeRegimeV4Signals(bars,{minimumVolumeRatio=V4_DEFAULT_MINIMUM_VOLUME_RATIO}={}){
 if(!Number.isFinite(minimumVolumeRatio)||minimumVolumeRatio<=0||minimumVolumeRatio>1)
  throw Error("V4 minimum volume ratio must be greater than 0 and no more than 1");
 if(!Array.isArray(bars)||bars.length<170)throw Error("V4 requires at least 170 completed candles");
 const closes=bars.map(b=>b.close),fast=ema(closes,21),
  trend=ema(closes,55),anchor=ema(closes,144),
  oscillator=rsi(closes,14),vol=atr(bars,14);
 let latestDecision=null;
 const signals=Array(bars.length).fill(0),
  policies=Array(bars.length).fill(""),
  reasons={warmup:0,trendPullback:0,sweepReject:0,volatility:0,quality:0,noSetup:0};
 for(let i=0;i<bars.length;i++){
  // A bar is judged only after this bar closes. History before i can be used;
  // the next bar must independently provide a fresh tradable bid/ask to enter.
  if(i<160||![fast[i],fast[i-1],trend[i],trend[i-3],anchor[i],
    anchor[i-3],oscillator[i],vol[i]].every(Number.isFinite)||
    !(vol[i]>0&&bars[i].close>0)){reasons.warmup++;if(i===bars.length-1)latestDecision={time:bars[i]?.time??null,reason:"WARMUP",side:0,policy:null};continue;}
  const b=bars[i],p=bars[i-1],a=vol[i],v=a/b.close,
   range=b.high-b.low,
   volumeMedian=median(bars.slice(i-20,i).map(x=>x.volume));
  const flags={atrTooLow:v<.001,atrTooHigh:v>.055,rangeTooLarge:range>2.65*a,volumeTooLow:b.volume<volumeMedian*minimumVolumeRatio};
  const decision=i===bars.length-1?{time:b.time,reason:null,side:0,policy:null,atrPct:v*100,rangeAtr:range/a,rsi:oscillator[i],volumeVsMedian:volumeMedian>0?b.volume/volumeMedian:null,minimumVolumeRatio,flags}:null;
  if(decision)latestDecision=decision;
  if(flags.atrTooLow||flags.atrTooHigh||flags.rangeTooLarge||flags.volumeTooLow){
   if(decision)decision.reason="VOLATILITY_OR_VOLUME_GATE";
   reasons.volatility++;continue;
  }
  const alignedLong=fast[i]>trend[i]&&trend[i]>anchor[i]&&
   trend[i]>trend[i-3]&&anchor[i]>anchor[i-3],
   alignedShort=fast[i]<trend[i]&&trend[i]<anchor[i]&&
   trend[i]<trend[i-3]&&anchor[i]<anchor[i-3];
  const closeNearFast=Math.abs(b.close-fast[i])<1.45*a;
  const pullbackLong=alignedLong&&closeNearFast&&
   p.low<=fast[i-1]+.22*a&&p.close>=trend[i-1]-.38*a&&
   b.close>p.high+.02*a&&b.close>b.open&&
   oscillator[i]>=49&&oscillator[i]<=70;
  const pullbackShort=alignedShort&&closeNearFast&&
   p.high>=fast[i-1]-.22*a&&p.close<=trend[i-1]+.38*a&&
   b.close<p.low-.02*a&&b.close<b.open&&
   oscillator[i]>=30&&oscillator[i]<=51;
  if(decision)Object.assign(decision,{alignedLong,alignedShort,closeNearFast,pullbackLong,pullbackShort});
  let side=0,policy="";
  if(pullbackLong){side=1;policy="V4_TREND_RECLAIM_LONG";reasons.trendPullback++;}
  else if(pullbackShort){side=-1;policy="V4_TREND_RECLAIM_SHORT";reasons.trendPullback++;}
  else{
   // Closed-candle fake break of the *previous* 20 bars, reclaim inside the
   // range. Only accept in non-strong-trend conditions, not blindly reversing.
   const look=bars.slice(i-20,i),high=Math.max(...look.map(x=>x.high)),
    low=Math.min(...look.map(x=>x.low)),
    uncertainTrend=Math.abs(trend[i]-anchor[i])<.9*a,
    reclaimLong=uncertainTrend&&b.low<low-.10*a&&
     b.close>low+.08*a&&b.close>b.open&&
     (b.close-b.low)/Math.max(range,1e-14)>=.67&&
     oscillator[i]>=35&&oscillator[i]<=59,
    reclaimShort=uncertainTrend&&b.high>high+.10*a&&
     b.close<high-.08*a&&b.close<b.open&&
     (b.high-b.close)/Math.max(range,1e-14)>=.67&&
     oscillator[i]>=41&&oscillator[i]<=65;
   if(decision)Object.assign(decision,{uncertainTrend,reclaimLong,reclaimShort});
   if(reclaimLong){side=1;policy="V4_SWEEP_RECLAIM_LONG";reasons.sweepReject++;}
   else if(reclaimShort){side=-1;policy="V4_SWEEP_RECLAIM_SHORT";reasons.sweepReject++;}
  }
  if(!side){if(decision)decision.reason="NO_TREND_RECLAIM_OR_SWEEP_SETUP";reasons.noSetup++;continue;}
  if(decision)Object.assign(decision,{reason:"RAW_SIGNAL",side,policy});
  // Preserve all origin evidence in the saved pendingSignalPolicy.
  // A liquidity proxy is not an observed order book.
  signals[i]=side;policies[i]=policy;
 }
 return {signals,policies,atr:vol,reasons,latestDecision,model:POLICY,
  usesOnlyCompletedBars:true,liquidityIsOHLCProxy:true,
  noLookahead:true,profitabilityProven:false,minimumVolumeRatio};
}

// Revised forward-only entry hypothesis. The first confirmed V4 pattern is
// a setup, not an entry. A second completed candle must retest its broken
// level and reject in the intended direction. No change to historical model.
export const V4_RETEST_REVISION="V4_RETEST_ENTRY_20261201";
export function v4RetestSignals(bars,revisionAt,model=activeRegimeV4Signals){
 const raw=model(bars),signals=raw.signals.slice(),policies=raw.policies.slice();
 const step=1800000;let latestDecision=raw.latestDecision;
 for(let i=161;i<bars.length;i++){
  const x=bars[i];
  if(x.time+step<=revisionAt)continue;
  // Keep the existing blocked-LONG evidence path; do not promote it.
  if(raw.signals[i]===1){
   if(i===bars.length-1)latestDecision={...raw.latestDecision,
    rawCandidateGate:{reason:raw.latestDecision?.reason??null,minimumVolumeRatio:raw.latestDecision?.minimumVolumeRatio??raw.minimumVolumeRatio??null,
     volumeVsMedian:raw.latestDecision?.volumeVsMedian??null,flags:raw.latestDecision?.flags??null},
    retestDiagnostics:{status:"NOT_APPLICABLE_RAW_LONG",minimumVolumeRatio:.5,checks:null,failedChecks:[]}};
   continue;
  }
  signals[i]=0;policies[i]="";
  const prior=raw.signals[i-1],policy=raw.policies[i-1],setup=bars[i-1],before=bars[i-2],a=raw.atr[i-1];
  const valid=prior===-1&&setup.time+step===x.time&&before.time+step===setup.time&&Number.isFinite(a)&&a>0;
  let level=null,confirmed=false,retestDiagnostics=null;
  if(valid){
   if(policy==="V4_TREND_RECLAIM_SHORT")level=before.low;
   if(policy==="V4_SWEEP_RECLAIM_SHORT")level=Math.max(...bars.slice(i-21,i-1).map(b=>b.high));
   if(Number.isFinite(level)){
    const vr=median(bars.slice(i-20,i).map(b=>b.volume));
    confirmed=x.high>=level-.25*a&&x.high<=level+.35*a&&x.close<level-.05*a&&
     x.close>=level-1.25*a&&x.close<x.open&&x.high-x.low<=2.65*a&&vr>0&&x.volume>=.5*vr;
    // Diagnostic values are separate from the raw candidate filter (.75 by default).
    // Keep the confirmation expression above unchanged, including strict boundaries.
    if(i===bars.length-1){
     const checks={highReachedLevel:x.high>=level-.25*a,highWithinUpperBand:x.high<=level+.35*a,
      closeBelowLevel:x.close<level-.05*a,closeWithinLowerBand:x.close>=level-1.25*a,
      bearishCandle:x.close<x.open,rangeWithinLimit:x.high-x.low<=2.65*a,
      positiveVolumeMedian:vr>0,volumePass:x.volume>=.5*vr};
     retestDiagnostics={status:confirmed?"CONFIRMED":"FAILED",level,setupAtr:a,
      candleHigh:x.high,candleLow:x.low,candleClose:x.close,candleOpen:x.open,
      highOffsetAtr:(x.high-level)/a,closeOffsetAtr:(x.close-level)/a,rangeAtr:(x.high-x.low)/a,
      volumeVsMedian:vr>0?x.volume/vr:null,minimumVolumeRatio:.5,
      thresholds:{highMinOffsetAtr:-.25,highMaxOffsetAtr:.35,closeMaxOffsetAtrExclusive:-.05,
       closeMinOffsetAtr:-1.25,maxRangeAtr:2.65},checks,
      failedChecks:Object.entries(checks).filter(([,pass])=>!pass).map(([name])=>name)};
    }
   }
  }
  if(confirmed){signals[i]=-1;policies[i]=policy;}
  if(i===bars.length-1)latestDecision={...raw.latestDecision,revision:V4_RETEST_REVISION,
   rawSide:raw.signals[i],rawPolicy:raw.policies[i]||null,priorSetupPolicy:valid?policy:null,
   rawCandidateGate:{reason:raw.latestDecision?.reason??null,minimumVolumeRatio:raw.latestDecision?.minimumVolumeRatio??raw.minimumVolumeRatio??null,
    volumeVsMedian:raw.latestDecision?.volumeVsMedian??null,flags:raw.latestDecision?.flags??null},
   retestDiagnostics:retestDiagnostics??{status:valid?"NO_SUPPORTED_RETEST_LEVEL":"NO_VALID_PRIOR_SHORT_SETUP",
    minimumVolumeRatio:.5,checks:null,failedChecks:[]},
   retestLevel:level,retestConfirmed:confirmed,side:signals[i],policy:policies[i]||null,
   reason:confirmed?"CONFIRMED_LEVEL_RETEST":valid?"WAIT_LEVEL_RETEST":raw.signals[i]===-1?"WAIT_NEXT_CANDLE_RETEST":raw.latestDecision?.reason??"NO_SETUP"};
 }
 return {...raw,signals,policies,latestDecision,model:V4_RETEST_REVISION};
}

/**
 * Read-only comparison of the existing 0.75 V4 volume filter with a 0.60
 * research candidate. Only the latest completed candle is reported. The
 * candidate is never passed to advancePaper and cannot create a position.
 */
export function v4TrendShortVolumeFrequencyCanary(bars,revisionAt,baselineResult=null){
 if(!Array.isArray(bars)||bars.length<170)
  throw Error("V4 frequency canary requires at least 170 completed candles");
 if(!Number.isSafeInteger(revisionAt)||revisionAt<=0)
  throw Error("V4 frequency canary requires a valid forward revision timestamp");
 const baseline=baselineResult??v4RetestSignals(bars,revisionAt);
 const candidate=v4RetestSignals(bars,revisionAt,input=>
  activeRegimeV4Signals(input,{
   minimumVolumeRatio:V4_TREND_SHORT_VOLUME_FREQUENCY_CANARY.candidateMinimumVolumeRatio
  }));
 const i=bars.length-1;
 const summarize=result=>({
  side:result.signals[i]??0,
  policy:result.policies[i]||null,
  reason:result.latestDecision?.reason??null,
  rawSide:result.latestDecision?.rawSide??result.latestDecision?.side??0,
  priorSetupPolicy:result.latestDecision?.priorSetupPolicy??null,
  retestConfirmed:result.latestDecision?.retestConfirmed===true,
  volumeVsMedian:result.latestDecision?.volumeVsMedian??null,
  volumeTooLow:result.latestDecision?.flags?.volumeTooLow??null
 });
 const baselineLatest=summarize(baseline),candidateLatest=summarize(candidate);
 const trendShort=row=>row.side===-1&&
  row.policy===V4_TREND_SHORT_VOLUME_FREQUENCY_CANARY.policy;
 const priorSetup=bars[i-1];
 const priorMedian=priorSetup&&i>=21?
  median(bars.slice(i-21,i-1).map(x=>x.volume)):null;
 const priorSetupVolumeVsMedian=priorMedian>0?
  priorSetup.volume/priorMedian:null;
 const priorSetupVolumeInRelaxedBand=Number.isFinite(priorSetupVolumeVsMedian)&&
  priorSetupVolumeVsMedian>=V4_TREND_SHORT_VOLUME_FREQUENCY_CANARY.candidateMinimumVolumeRatio&&
  priorSetupVolumeVsMedian<V4_TREND_SHORT_VOLUME_FREQUENCY_CANARY.baselineMinimumVolumeRatio;
 return {
  ...V4_TREND_SHORT_VOLUME_FREQUENCY_CANARY,
  candleTime:bars[i]?.time??null,
  baseline:baselineLatest,candidate:candidateLatest,
  priorSetupVolumeVsMedian,
  priorSetupVolumeInRelaxedBand,
  additionalTrendShortSetup:trendShort(candidateLatest)&&!trendShort(baselineLatest),
  comparisonScope:"LATEST_CLOSED_CANDLE_ONLY",
  note:"The 0.60 result is shadow evidence only. Existing V4 signals remain on the 0.75 threshold; no paper trade, position, ledger or leverage overlay is created."
 };
}
