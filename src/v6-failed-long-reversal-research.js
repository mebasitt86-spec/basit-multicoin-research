// V6 RESEARCH ONLY: test whether a failed V4 LONG setup produces a distinct
// SHORT opportunity. No active scanner import, paper writes, broker APIs,
// parameter tuning, or auto-promotion. The next CLOSED bar must confirm failure.
import {activeRegimeV4Signals} from "./active-regime-v4-signals.js";
import {validateCandles} from "./market.js";
import {sizeObservedPaperPosition} from "./forward-risk.js";
import {evaluatePaperEntryQuality} from "./entry-quality.js";
import {exitDecision} from "./exits.js";
import {metrics,validCosts} from "./backtest.js";

export const V6_PARAMETERS=Object.freeze({
 timeframe:"30m",riskPct:.12,maxExposurePct:5,
 minimumStopATR:1.5,stopBufferATR:.10,targetR:2,
 maxHoldingBars:24,confirmationFailureATR:.15,confirmationBodyATR:.4,
 confirmationVolumeFraction:.85,maximumConfirmationRangeATR:2.8,
 minNetReferenceR:1.25});
export const V6_BASE_COSTS=Object.freeze({feeBps:10,slippageBps:5,startingCapital:1000});
export const V6_STRESS_COSTS=Object.freeze({feeBps:15,slippageBps:12,startingCapital:1000});
const round=x=>Number.isFinite(x)?Number(x.toFixed(4)):null;
const median=xs=>{const s=[...xs].sort((a,b)=>a-b);return s[Math.floor(s.length/2)];};
const blockedLong=new Set(["V4_TREND_RECLAIM_LONG","V4_SWEEP_RECLAIM_LONG"]);

// Every input is observable at or before the confirmation candle close.
export function v6FailedLongConfirmation(setup,confirmation,atr,previousMedianVolume){
 const p=V6_PARAMETERS;
 if(!setup||!confirmation||![setup.open,setup.high,setup.low,
   confirmation.open,confirmation.high,confirmation.low,confirmation.close,
   confirmation.volume,atr,previousMedianVolume].every(Number.isFinite)||
   !(atr>0&&previousMedianVolume>=0))return false;
 return confirmation.close<setup.open-p.confirmationFailureATR*atr&&
   confirmation.close<confirmation.open&&
   confirmation.open-confirmation.close>=p.confirmationBodyATR*atr&&
   confirmation.volume>=previousMedianVolume*p.confirmationVolumeFraction&&
   confirmation.high-confirmation.low<=p.maximumConfirmationRangeATR*atr;
}

export function v6FailedLongSignals(bars,mode="CONFIRMED_FAILURE"){
 if(!["CONFIRMED_FAILURE","BLIND_FLIP_CONTROL"].includes(mode))
  throw Error("Unknown V6 counterfactual model");
 validateCandles(bars,"30m");
 const v4=activeRegimeV4Signals(bars),n=bars.length,
  signals=Array(n).fill(0),origin=Array(n).fill(null),
  counts={blockedLongRaw:0,confirmed:0,rejectedConfirmation:0,blindFlipSignals:0};
 for(let i=160;i<n;i++){
  if(v4.signals[i]!==1||!blockedLong.has(v4.policies[i]))continue;
  counts.blockedLongRaw++;
  if(mode==="BLIND_FLIP_CONTROL"){
   signals[i]=-1;origin[i]={index:i,policy:v4.policies[i]};
   counts.blindFlipSignals++;continue;
  }
  const next=i+1;
  if(next>=n)continue;
  const volMedian=median(bars.slice(Math.max(0,next-20),next).map(b=>b.volume));
  if(v6FailedLongConfirmation(bars[i],bars[next],v4.atr[i],volMedian)){
   signals[next]=-1;origin[next]={index:i,policy:v4.policies[i]};
   counts.confirmed++;
  }else counts.rejectedConfirmation++;
 }
 return {signals,origin,atr:v4.atr,counts,
  mode,closedCandleOnly:true,entryNeedsFollowingBar:true,
  noRepainting:true,noPaperLedgerMutation:true,noRealOrders:true,
  warning:"Confirmed reversal is a separate short setup, not an automatic reversal of historical losses."};
}

export function simulateV6FailedLong(bars,mode="CONFIRMED_FAILURE",costs=V6_BASE_COSTS){
 const c=validCosts(costs),p=V6_PARAMETERS,fee=c.feeBps/10000,
  slip=c.slippageBps/10000,sig=v6FailedLongSignals(bars,mode);
 let equity=c.startingCapital,position=null;
 const trades=[],gates={signaled:0,entries:0,alreadyPositioned:0,
  invalidRisk:0,costRejected:0,stops:0,targets:0,timeExits:0};
 function finish(b,i,raw,reason){
  const t=position,fill=raw*(1+t.side*slip*-1),
   exitFee=t.qty*fill*fee,
   gross=t.side*t.qty*(fill-t.entry),
   pnl=gross-t.entryFee-exitFee;
  equity+=pnl;
  trades.push({side:"SHORT",policy:t.originPolicy,originIndex:t.originIndex,
   signalIndex:t.signalIndex,entryIndex:t.entryIndex,exitIndex:i,
   entryTime:new Date(bars[t.entryIndex].time).toISOString(),
   exitTime:new Date(b.time).toISOString(),
   entryPrice:t.entry,exitPrice:fill,qty:t.qty,
   entryFee:t.entryFee,exitFee,grossPnl:gross,pnl,reason});
  gates[reason==="STOP"?"stops":reason==="TARGET"?"targets":"timeExits"]++;
  position=null;
 }
 for(let i=0;i<bars.length;i++){
  const b=bars[i],hadOpen=!!position;
  if(position){
   const hit=exitDecision(position,b);
   if(hit)finish(b,i,hit.rawPrice,hit.reason);
   else if(i-position.entryIndex>=p.maxHoldingBars)
    finish(b,i,b.close,"TIME_EXIT");
  }
  if(i===0||sig.signals[i-1]!==-1)continue;
  gates.signaled++;
  if(position||hadOpen){gates.alreadyPositioned++;continue;}
  const parent=sig.origin[i-1],a=sig.atr[i-1];
  if(!parent||!Number.isFinite(a)||a<=0){gates.invalidRisk++;continue;}
  const entry=b.open*(1-slip),setup=bars[parent.index],
   stopDistance=Math.max(p.minimumStopATR*a,setup.high+p.stopBufferATR*a-entry);
  if(!(entry>stopDistance&&entry>0)){gates.invalidRisk++;continue;}
  const size=sizeObservedPaperPosition({side:-1,entry,stopDistance,
   equity,riskPct:p.riskPct,maxExposurePct:p.maxExposurePct,
   feeBps:c.feeBps,slippageBps:c.slippageBps});
  if(!size){gates.invalidRisk++;continue;}
  const quality=evaluatePaperEntryQuality({side:-1,entry,qty:size.qty,
   entryFee:size.entryFee,referenceDistance:p.targetR*stopDistance,
   plannedStopLossAtEntryUSDT:size.plannedStopLossAtEntryUSDT,
   feeBps:c.feeBps,slippageBps:c.slippageBps,
   referenceKind:"FIXED_TARGET"});
  if(!quality.eligible||quality.referenceRewardRisk<p.minNetReferenceR||
     entry-p.targetR*stopDistance<=0){gates.costRejected++;continue;}
  position={side:-1,entry,qty:size.qty,entryFee:size.entryFee,
   stop:entry+stopDistance,target:entry-p.targetR*stopDistance,
   signalIndex:i-1,originIndex:parent.index,originPolicy:parent.policy,
   entryIndex:i,exitMode:"fixed",trailActive:false};
  gates.entries++;
  // Entry candle is evaluated too; ambiguous double hits resolve stop first.
  const instant=exitDecision(position,b);
  if(instant)finish(b,i,instant.rawPrice,instant.reason);
 }
 return {model:mode,counts:sig.counts,gates,trades,equity,
  openAtEnd:!!position,stats:metrics(trades,c.startingCapital),
  historicalNextOpenNotQuoted:true,quoteSpreadAndDepthNotModeled:true,
  noFundingOrBorrow:true,noSavedForwardPaperTrades:true,noRealOrders:true};
}

function splitTrades(result,n,from,to){
 const ts=result.trades.filter(t=>t.entryIndex>=from&&t.entryIndex<to);
 const m=metrics(ts,1000);
 return {exits:ts.length,netUSDT:round(m.netPnl),winRatePct:round(m.winRatePct),
  profitFactor:round(m.profitFactor),expectancyUSDT:round(m.expectancy),
  drawdownPct:round(m.maxClosedDrawdownPct),stops:ts.filter(t=>t.reason==="STOP").length,
  targets:ts.filter(t=>t.reason==="TARGET").length};
}
export function v6FailedLongResearchAudit(bars){
 const n=bars.length,a=Math.floor(n*.5),b=Math.floor(n*.75),modes={};
 for(const mode of ["CONFIRMED_FAILURE","BLIND_FLIP_CONTROL"]){
  const base=simulateV6FailedLong(bars,mode,V6_BASE_COSTS),
   stress=simulateV6FailedLong(bars,mode,V6_STRESS_COSTS),
   train=splitTrades(base,n,0,a),
   review=splitTrades(base,n,a,b),holdout=splitTrades(base,n,b,n),
   stressedHoldout=splitTrades(stress,n,b,n);
  // Predeclared historical thresholds; still no permission to auto-promote.
  const historicalQualified=review.exits>=8&&holdout.exits>=8&&
   review.netUSDT>0&&review.profitFactor>=1.25&&
   holdout.netUSDT>0&&holdout.profitFactor>=1.25&&
   stressedHoldout.netUSDT>0&&holdout.drawdownPct<=5;
  modes[mode]={train,review,holdout,stressedHoldout,
   signalCounts:base.counts,gates:base.gates,
   historicalQualified,autoPromote:false};
 }
 return {model:"V6_FAILED_LONG_SELECTIVE_REVERSAL_RESEARCH_ONLY",
  source:"BINANCE_SPOT_CLOSED_30M",from:new Date(bars[0].time).toISOString(),
  to:new Date(bars.at(-1).time+1800000).toISOString(),
  candles:n,costs:{base:V6_BASE_COSTS,stress:V6_STRESS_COSTS},modes,
  historicalPeriodsAreDevelopmentData:true,forwardQuoteValidationMissing:true,
  realOrders:false,autoPromotion:false,savedPaperHistoryUntouched:true,
  profitabilityProven:false,warning:"These are counterfactual OHLC fills, not observed executable quotes. Even passing historical thresholds cannot qualify an active strategy without later forward evidence."};
}
