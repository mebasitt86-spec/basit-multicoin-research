// V5 independent RESEARCH ONLY. Different idea from V4: 1h trend-aligned
// channel expansion after a low-volatility base, confirmed at the close.
// Neither historical OHLC fills nor this signal generator enter any paper
// ledger. Real quoted side / portfolio contention / borrowing are unknown.
import {ema,atr} from "./indicators.js";
import {validateCandles} from "./market.js";
import {sizeObservedPaperPosition} from "./forward-risk.js";
import {evaluatePaperEntryQuality} from "./entry-quality.js";
import {exitDecision} from "./exits.js";
import {metrics,validCosts} from "./backtest.js";

export const V5_PROFILE=Object.freeze({timeframe:"1h",stopAtr:1.8,
 targetAtr:3.4,maxHoldingBars:48,riskPct:.12,maxExposurePct:6});
export const V5_BASE_COSTS=Object.freeze({feeBps:10,slippageBps:5,startingCapital:1000});
export const V5_STRESS_COSTS=Object.freeze({feeBps:15,slippageBps:12,startingCapital:1000});
const round=(v,d=4)=>Number.isFinite(v)?Number(v.toFixed(d)):null;
const median=v=>{const a=[...v].sort((x,y)=>x-y);return a[Math.floor(a.length/2)];};

export function v5ExpansionSignals(bars){
 if(!Array.isArray(bars)||bars.length<230)throw Error("V5 requires 230 completed 1h bars");
 validateCandles(bars,"1h");
 const closes=bars.map(b=>b.close),slow=ema(closes,200),mid=ema(closes,89),
  fast=ema(closes,34),vol=atr(bars,14);
 const side=Array(bars.length).fill(0),policies=Array(bars.length).fill("");
 const count={trendNotAligned:0,volumeRejected:0,rangeRejected:0,
  noChannelBreak:0,signalsLong:0,signalsShort:0,volatilityRejected:0};
 for(let i=215;i<bars.length;i++){
  const b=bars[i],a=vol[i],v=a/b.close,
   range=b.high-b.low;
  if(![fast[i],mid[i],slow[i],mid[i-8],vol[i]].every(Number.isFinite)||
    !(a>0&&v>=.001&&v<=.07)){count.volatilityRejected++;continue;}
  if(range<.6*a||range>2.7*a){count.rangeRejected++;continue;}
  const history=bars.slice(i-20,i);
  const previousHigh=Math.max(...history.map(x=>x.high)),
   previousLow=Math.min(...history.map(x=>x.low));
  const prevVolumes=bars.slice(i-20,i).map(x=>x.volume);
  if(b.volume<median(prevVolumes)*.9){count.volumeRejected++;continue;}
  const trendUp=fast[i]>mid[i]&&mid[i]>slow[i]&&mid[i]>mid[i-8],
   trendDown=fast[i]<mid[i]&&mid[i]<slow[i]&&mid[i]<mid[i-8];
  if(!trendUp&&!trendDown){count.trendNotAligned++;continue;}
  const body=Math.abs(b.close-b.open),bodyFrac=body/Math.max(range,1e-12);
  const long=trendUp&&b.close>previousHigh+.03*a&&
   (b.close-b.low)/range>=.70&&bodyFrac>=.42&&b.close>b.open;
  const short=trendDown&&b.close<previousLow-.03*a&&
   (b.high-b.close)/range>=.70&&bodyFrac>=.42&&b.close<b.open;
  if(long){side[i]=1;policies[i]="V5_1H_EXPANSION_LONG";count.signalsLong++;}
  else if(short){side[i]=-1;policies[i]="V5_1H_EXPANSION_SHORT";count.signalsShort++;}
  else count.noChannelBreak++;
 }
 return {side,policies,atr:vol,counts:count,model:"V5_1H_CHANNEL_EXPANSION",
  noLookahead:true,closedBarsOnly:true,liveOrders:false,
  forwardPaperEntriesCreated:false,profitabilityProven:false};
}

export function simulateV5OHLC(bars,costs=V5_BASE_COSTS){
 const c=validCosts(costs),sig=v5ExpansionSignals(bars),
  fee=c.feeBps/1e4,slip=c.slippageBps/1e4,profile=V5_PROFILE;
 let equity=c.startingCapital,position=null,peak=equity;
 const trades=[],gates={signalCount:0,entries:0,riskRejected:0,
  costRejected:0,inPosition:0,stops:0,targets:0,timeExits:0};
 // Entries are counterfactual NEXT hour open, no market depth/spread feed.
 // Conservatively evaluate both stop and target in the ENTRY hour: stop first.
 for(let i=0;i<bars.length;i++){
  const bar=bars[i],alreadyOpen=!!position;
  if(position){
   const decision=exitDecision(position,bar);
   const timedOut=i-position.entryIndex>=profile.maxHoldingBars;
   const exit=decision??(timedOut?{rawPrice:bar.close,reason:"TIME_EXIT"}:null);
   if(exit){
    const price=exit.rawPrice*(1-position.side*slip);
    const exitFee=Math.abs(position.qty*price)*fee;
    const pnl=position.side*position.qty*(price-position.entry)-
     position.entryFee-exitFee;
    const record={side:position.side===1?"LONG":"SHORT",
     policy:position.policy,entryIndex:position.entryIndex,
     exitIndex:i,entryTime:bars[position.entryIndex].time,
     exitTime:bar.time,entryPrice:position.entry,exitPrice:price,
     qty:position.qty,entryFee:position.entryFee,exitFee,pnl,
     grossPnl:position.side*position.qty*(price-position.entry),
     reason:exit.reason};
    trades.push(record);equity+=pnl;peak=Math.max(peak,equity);
    position=null;
    if(exit.reason==="STOP")gates.stops++;
    else if(exit.reason==="TARGET")gates.targets++;
    else gates.timeExits++;
   }
  }
  if(i<1||!sig.side[i-1])continue;
  gates.signalCount++;
  if(position||alreadyOpen){gates.inPosition++;continue;}
  const dir=sig.side[i-1],a=sig.atr[i-1],
   entry=bar.open*(1+dir*slip),distance=profile.stopAtr*a;
  if(!(entry>distance&&distance>0&&equity>0)){gates.riskRejected++;continue;}
  const sz=sizeObservedPaperPosition({side:dir,entry,stopDistance:distance,
   equity,riskPct:profile.riskPct,maxExposurePct:profile.maxExposurePct,
   feeBps:c.feeBps,slippageBps:c.slippageBps});
  if(!sz){gates.riskRejected++;continue;}
  const quality=evaluatePaperEntryQuality({side:dir,entry,qty:sz.qty,
   entryFee:sz.entryFee,referenceDistance:profile.targetAtr*a,
   plannedStopLossAtEntryUSDT:sz.plannedStopLossAtEntryUSDT,
   feeBps:c.feeBps,slippageBps:c.slippageBps,referenceKind:"FIXED_TARGET"});
  if(!quality.eligible||quality.referenceRewardRisk<1.2){
   gates.costRejected++;continue;
  }
  position={side:dir,entry,qty:sz.qty,entryFee:sz.entryFee,entryIndex:i,
   stop:entry-dir*distance,target:entry+dir*profile.targetAtr*a,
   exitMode:"fixed",trailActive:false,policy:sig.policies[i-1]};
  gates.entries++;
  const immediate=exitDecision(position,bar);
  if(immediate){
   const price=immediate.rawPrice*(1-dir*slip),
    exitFee=Math.abs(position.qty*price)*fee,
    pnl=dir*position.qty*(price-entry)-position.entryFee-exitFee;
   trades.push({side:dir===1?"LONG":"SHORT",policy:position.policy,
    entryIndex:i,exitIndex:i,entryTime:bar.time,exitTime:bar.time,
    entryPrice:entry,exitPrice:price,qty:position.qty,
    entryFee:position.entryFee,exitFee,pnl,
    grossPnl:dir*position.qty*(price-entry),reason:immediate.reason});
   equity+=pnl;peak=Math.max(peak,equity);
   if(immediate.reason==="STOP")gates.stops++;else gates.targets++;
   position=null;
  }
 }
 return {strategy:"V5_1H_CHANNEL_EXPANSION",costs:c,trades,
  counts:sig.counts,gates,
  metrics:metrics(trades,c.startingCapital),
  openAtEnd:position?{side:position.side===1?"LONG":"SHORT",
   entryIndex:position.entryIndex,unrealizedNotBooked:true}:null,
  candles:bars.length,neverTreatedAsSavedForwardPaper:true,
  fundingBorrowAndSpreadDepthNotModeled:true,
  singleCoinHistoricalNoPortfolioContention:true};
}
function periodSummary(result,start,end){
 const trades=result.trades.filter(t=>t.entryIndex>=start&&t.entryIndex<end),
  m=metrics(trades,1000),out={};
 for(const t of trades){const k=t.policy;const row=out[k]??{exits:0,net:0,stops:0,targets:0};
  row.exits++;row.net+=t.pnl;if(t.reason==="STOP")row.stops++;
  else if(t.reason==="TARGET")row.targets++;out[k]=row;}
 return {exits:trades.length,netUSDT:round(m.netPnl),
  pf:round(m.profitFactor),wins:m.wins,losses:m.losers,
  winRatePct:round(m.winRatePct,2),
  expectancy:round(m.expectancy,5),
  drawdownPct:round(m.maxClosedDrawdownPct,3),
  byPolicy:Object.fromEntries(Object.entries(out).map(([k,v])=>
   [k,{...v,netUSDT:round(v.net)}]))};
}
export function v5ResearchAudit(bars){
 const standard=simulateV5OHLC(bars,V5_BASE_COSTS),
  stressed=simulateV5OHLC(bars,V5_STRESS_COSTS),n=bars.length,
  trainEnd=Math.floor(n*.5),reviewEnd=Math.floor(n*.75);
 const train=periodSummary(standard,0,trainEnd),
  review=periodSummary(standard,trainEnd,reviewEnd),
  holdout=periodSummary(standard,reviewEnd,n),
  stressedHoldout=periodSummary(stressed,reviewEnd,n);
 const passes=Boolean(train.exits>=10&&train.netUSDT>0&&
  review.exits>=10&&review.netUSDT>0&&review.pf>=1.25&&
  holdout.exits>=10&&holdout.netUSDT>0&&holdout.pf>=1.25&&
  stressedHoldout.netUSDT>0&&holdout.drawdownPct<=5);
 return {coin:null,candles:n,source:"BINANCE_PUBLIC_SPOT_1H_OHLC",
  train,review,holdout,stressedHoldout,qualified:passes,
  gates:standard.gates,signalCounts:standard.counts,
  testedAt:new Date(bars.at(-1).time).toISOString(),
  model:"COUNTERFACTUAL_NEXT_1H_OPEN_STOP_FIRST_ADVERSE_SLIPPAGE",
  historicalReviewIsModelDevelopmentData:true,
  noExecutionDepthOrSpread:true,noFundingBorrow:true,noBrokerOrders:true,
  noPaperLedgerMutation:true,notProvenProfitable:true};
}
