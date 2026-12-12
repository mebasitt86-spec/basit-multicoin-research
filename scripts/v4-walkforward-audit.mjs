// PREDECLARED, read-only V4 historical audit. Uses REAL closed Binance spot OHLC.
// Does not create any saved forward fill, alter paper capital or auto-promote.
import {writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {COINS} from "../src/config.js";
import {fetchCandles,validateCandles} from "../src/market.js";
import {activeRegimeV4Signals} from "../src/active-regime-v4-signals.js";
import {ActiveRegimeV4Paper,ACTIVE_V4_COINS,v4ExpansionSignalAllowed} from "../src/active-regime-v4-paper.js";
import {sizeObservedPaperPosition} from "../src/forward-risk.js";
import {evaluatePaperEntryQuality} from "../src/entry-quality.js";
import {exitDecision} from "../src/exits.js";
import {metrics,validCosts} from "../src/backtest.js";

const CANDLES=3000,SEED=1000,MIN_EXITS=12;
const BASE=Object.freeze({feeBps:10,slippageBps:5,startingCapital:SEED});
const STRESS=Object.freeze({feeBps:15,slippageBps:12,startingCapital:SEED});
const round=(x,d=4)=>Number.isFinite(x)?Number(x.toFixed(d)):null;
const wait=ms=>new Promise(ok=>setTimeout(ok,ms));
export function v4AuditTargetDistance(profile,stopDistance,atrValue){
 const targetR=Number.isFinite(profile?.targetR)&&profile.targetR>0?
  Number(profile.targetR):null;
 return targetR!==null?stopDistance*targetR:Number(profile?.targetAtr)*atrValue;
}

export function simulateV4OHLC(bars,profile,assumptions=BASE){
 validateCandles(bars,"30m");
 const costs=validCosts(assumptions);
 const {signals,policies,atr,reasons}=activeRegimeV4Signals(bars);
 const fee=costs.feeBps/1e4,slip=costs.slippageBps/1e4;
 let equity=SEED,position=null,peak=SEED,maxClosedDrawdownPct=0;
 const trades=[],counts={signaled:0,accepted:0,stops:0,targets:0,timeExits:0,
  inPosition:0,entryCostGateRejected:0,riskSizeRejected:0,noSignal:0,
  expansionPolicyFiltered:0};
 for(let i=0;i<bars.length;i++){
  const b=bars[i],hadOpen=!!position;
  if(position){
   const decision=exitDecision(position,b);
   const timeExpired=i-position.entryBar>=profile.maxHoldingBars;
   const x=decision??(timeExpired?{rawPrice:b.close,reason:"TIME_EXIT"}:null);
   if(x){
    // Entry and exit slippage are both adverse, fees paid twice.
    const exit=x.rawPrice*(1-position.side*slip);
    const exitFee=Math.abs(exit*position.qty)*fee;
    const gross=position.side*position.qty*(exit-position.entry);
    const pnl=gross-position.entryFee-exitFee;
    equity+=pnl;peak=Math.max(peak,equity);
    maxClosedDrawdownPct=Math.max(maxClosedDrawdownPct,
      (peak-equity)/SEED*100);
    trades.push({coin:profile.coin,side:position.side===1?"LONG":"SHORT",
     policy:position.policy,entryBar:position.entryBar,exitBar:i,
     entryTime:bars[position.entryBar].time,exitTime:b.time,
     entryPrice:position.entry,exitPrice:exit,
     qty:position.qty,entryFee:position.entryFee,exitFee,
     pnl,grossPnl:gross,reason:x.reason,
     stop:position.stop,target:position.target});
    if(x.reason==="STOP")counts.stops++;
    else if(x.reason==="TARGET")counts.targets++;
    else counts.timeExits++;
    position=null;
   }
  }
  if(i<1||signals[i-1]===0)continue;
  counts.signaled++;
  const side=signals[i-1],policy=policies[i-1];
  // New expansion markets are intentionally a separate trend-short-only cohort.
  // Their long/sweep signals are counted but never admitted by this audit.
  if(!v4ExpansionSignalAllowed(profile.coin,side,policy)){
   counts.expansionPolicyFiltered++;continue;
  }
  // One position per coin. No same-candle reversal after an existing exit.
  if(position||hadOpen){counts.inPosition++;continue;}
  const a=atr[i-1],entry=b.open*(1+side*slip),
   stopDistance=profile.stopAtr*a;
  if(!(entry>stopDistance&&stopDistance>0&&equity>0)){
   counts.riskSizeRejected++;continue;
  }
  const size=sizeObservedPaperPosition({side,entry,stopDistance,
   equity,riskPct:profile.riskPct,maxExposurePct:profile.maxExposurePct,
   feeBps:costs.feeBps,slippageBps:costs.slippageBps});
  if(!size){counts.riskSizeRejected++;continue;}
  const targetR=Number.isFinite(profile.targetR)&&profile.targetR>0?
   Number(profile.targetR):null;
  const targetDistance=v4AuditTargetDistance(profile,stopDistance,a);
  const quality=evaluatePaperEntryQuality({side,entry,qty:size.qty,
   entryFee:size.entryFee,
   referenceDistance:targetDistance,
   plannedStopLossAtEntryUSDT:size.plannedStopLossAtEntryUSDT,
   feeBps:costs.feeBps,slippageBps:costs.slippageBps,
   referenceKind:"FIXED_TARGET"});
  if(!quality.eligible||quality.referenceRewardRisk<1.3){
   counts.entryCostGateRejected++;continue;
  }
  position={side,qty:size.qty,entry,entryFee:size.entryFee,entryBar:i,
   stop:entry-side*stopDistance,target:entry+side*targetDistance,
   policy,exitMode:"fixed",trailActive:false,targetR};
  counts.accepted++;
  // Entry at next-candle OHLC OPEN is a historical counterfactual, NOT a
  // reconstructed executable Binance bid/ask fill. Same-bar fill ambiguity:
  // conservative stop-first evaluation avoids counting a fake instant target.
  const immediate=exitDecision(position,b);
  if(immediate){
   const exit=immediate.rawPrice*(1-position.side*slip);
   const exitFee=Math.abs(exit*position.qty)*fee;
   const gross=position.side*position.qty*(exit-position.entry);
   const pnl=gross-position.entryFee-exitFee;
   equity+=pnl;peak=Math.max(peak,equity);
   maxClosedDrawdownPct=Math.max(maxClosedDrawdownPct,
     (peak-equity)/SEED*100);
   trades.push({coin:profile.coin,side:position.side===1?"LONG":"SHORT",
    policy:position.policy,entryBar:i,exitBar:i,
    entryTime:b.time,exitTime:b.time,entryPrice:position.entry,
    exitPrice:exit,qty:position.qty,entryFee:position.entryFee,exitFee,
    grossPnl:gross,pnl,reason:immediate.reason,
    stop:position.stop,target:position.target});
   if(immediate.reason==="STOP")counts.stops++;else counts.targets++;
   position=null;
  }
 }
 const tail=bars.at(-1);
 const indicativeOpenPnl=position?
  position.side*position.qty*(tail.close*(1-position.side*slip)-position.entry)-
   position.entryFee-position.qty*tail.close*fee:null;
 const full=metrics(trades,SEED);
 return {coin:profile.coin,timeframe:"30m",bars:bars.length,trades,signals:reasons,
  counts,stats:full,realizedEquityUSDT:equity,
  maxClosedDrawdownPct,openAtEnd:position?{
   side:position.side===1?"LONG":"SHORT",entryBar:position.entryBar,
   indicativeNetPnlUSDT:round(indicativeOpenPnl)}:null,
  model:"CLOSED_30M_REAL_OHLC_NEXT_BAR_OPEN_WITH_ADVERSE_SLIPPAGE_STOP_FIRST_AND_EXPANSION_POLICY",
  modeledFeesBps:costs.feeBps,modeledSlippageBps:costs.slippageBps,
  noBrokerOrQuoteFills:true,noFundingOrBorrowCosts:true,
  portfolioConcurrencyNotModeled:true,quoteSpreadDepthNotModeled:true,
  expansionPolicyFiltered:counts.expansionPolicyFiltered,
  targetR:profile.targetR??null,
  expansionCohort:profile.entryCohort??"V4_CORE",
  targetR:profile.targetR??null,
  anchoredPlanAndSpotFootprintNotModeled:true};
}
function segmentSummary(result){
 const n=result.bars,trainCut=Math.floor(n*.5),reviewCut=Math.floor(n*.75);
 const defs=[["train",0,trainCut],["review",trainCut,reviewCut],
  ["holdout",reviewCut,n]];
 return Object.fromEntries(defs.map(([name,a,b])=>{
  const trades=result.trades.filter(t=>t.entryBar>=a&&t.entryBar<b);
  const m=metrics(trades,SEED);
  const bySetup={};
  for(const t of trades){const k=t.policy;
   const x=bySetup[k]??{trades:0,net:0,stops:0,targets:0};
   x.trades++;x.net+=t.pnl;
   if(t.reason==="STOP")x.stops++;if(t.reason==="TARGET")x.targets++;
   bySetup[k]=x;
  }
  return [name,{candles:b-a,exits:trades.length,
   netUSDT:round(m.netPnl),profitFactor:round(m.profitFactor),
   winRatePct:round(m.winRatePct,2),expectancy:round(m.expectancy),
   maxClosedDrawdownPct:round(m.maxClosedDrawdownPct,3),
   bySetup:Object.fromEntries(Object.entries(bySetup).map(([k,v])=>
    [k,{...v,net:round(v.net)}]))}];
 }));
}
export function auditV4Coin(bars,profile){
 const base=simulateV4OHLC(bars,profile,BASE),stress=simulateV4OHLC(bars,profile,STRESS);
 const segments=segmentSummary(base),stressSegments=segmentSummary(stress);
 const r=segments.review,h=segments.holdout,sh=stressSegments.holdout;
 const checks={
  reviewSample:r.exits>=MIN_EXITS,holdoutSample:h.exits>=MIN_EXITS,
  reviewNet:r.netUSDT>0,holdoutNet:h.netUSDT>0,
  reviewPf:r.profitFactor!==null&&r.profitFactor>=1.15,
  holdoutPf:h.profitFactor!==null&&h.profitFactor>=1.15,
  stressHoldoutNet:sh.netUSDT>0,holdoutDD:h.maxClosedDrawdownPct<=5
 };
 return {coin:profile.coin,source:"BINANCE_PUBLIC_SPOT_CLOSED_30M",
  from:new Date(bars[0].time).toISOString(),
  to:new Date(bars.at(-1).time+1800000).toISOString(),
  candleCount:bars.length,model:base.model,targetR:base.targetR??null,
  expansionCohort:base.expansionCohort??"V4_CORE",
  anchoredPlanAndSpotFootprintNotModeled:true,
  baseCostsBps:{feePerSide:10,slippagePerSide:5},
  stressCostsBps:{feePerSide:15,slippagePerSide:12},
  signals:base.signals,entryGates:base.counts,
  train:segments.train,review:segments.review,holdout:segments.holdout,
  stressHoldout:stressSegments.holdout,
  openAtEnd:base.openAtEnd,
  checks,historicalQualified:Object.values(checks).every(Boolean),
  notLiveTradeEvidence:true,portfolioExposureNotModeled:true,
  candleFallbackStopFirst:true,spreadDepthUnobserved:true,
  fundingBorrowNotModeled:true};
}
async function main(){
 const boot=await new ActiveRegimeV4Paper("/tmp/v4-audit-profile-only").init();
 const report={asOf:new Date().toISOString(),model:boot.state.experiment,
  markets:ACTIVE_V4_COINS.length,results:[],errors:[],
  disallowAutoPromotion:true,portfolioRiskNotIncluded:true,
  nextOpenNotQuoted:true,chartSource:"BINANCE_PUBLIC_SPOT_CLOSED_30M"};
 for(const coin of ACTIVE_V4_COINS){
  let worked=false;
  for(let attempt=0;attempt<3&&!worked;attempt++){
   try{
    const bars=await fetchCandles(coin,"30m",CANDLES,{noCache:true});
    if(bars.length!==CANDLES)throw Error("Candle history incomplete: "+bars.length);
    const row=auditV4Coin(bars,boot.state.profiles[coin]);
    report.results.push(row);
    console.log("V4_WALKFORWARD_COIN "+JSON.stringify(row));
    worked=true;
   }catch(err){
    if(attempt===2){
     report.errors.push({coin,error:String(err?.message??err).slice(0,170)});
     console.error("V4_WALKFORWARD_SOURCE_FAILED "+coin+" "+String(err?.message??err));
    }else await wait(1100*(attempt+1));
   }
  }
 }
 const r=report.results,aggregate=(segment,field)=>
  r.reduce((n,x)=>n+(x[segment]?.[field]??0),0);
 const qual=r.filter(x=>x.historicalQualified).map(x=>x.coin);
 report.summary={marketsRequested:ACTIVE_V4_COINS.length,
  marketsEvaluated:r.length,missing:report.errors,
  historicallyQualified:qual,qualifiedCount:qual.length,
  trainExits:aggregate("train","exits"),trainNetUSDT:round(aggregate("train","netUSDT")),
  reviewExits:aggregate("review","exits"),reviewNetUSDT:round(aggregate("review","netUSDT")),
  holdoutExits:aggregate("holdout","exits"),holdoutNetUSDT:round(aggregate("holdout","netUSDT")),
  stressedHoldoutNetUSDT:round(aggregate("stressHoldout","netUSDT")),
  holdoutPositiveCoins:r.filter(x=>x.holdout.netUSDT>0).length,
  holdoutNegativeCoins:r.filter(x=>x.holdout.netUSDT<0).length,
  zeroHoldoutExits:r.filter(x=>x.holdout.exits===0).length,
  enoughHoldoutSample:r.filter(x=>x.holdout.exits>=MIN_EXITS).length,
  oldLedgersUsed:false,realOrdersPlaced:false,
  note:"These are independent 1000-USDT hypothetical wallets with OHLC next-open entries; not a realizable single portfolio. Expansion markets use trend-reclaim shorts only and their configured 2R target. This audit does not model anchored-entry plans, 5m/15m Spot footprint, quote spread/depth, portfolio concurrency, funding or broker fills."};
 console.log("V4_WALKFORWARD_SUMMARY "+JSON.stringify(report.summary));
 await writeFile("v4-walkforward-audit.json",JSON.stringify(report,null,2));
 if(report.errors.length)process.exitCode=1;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 main().catch(err=>{console.error(err);process.exitCode=1;});
}
