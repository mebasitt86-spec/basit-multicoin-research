// Isolated EMA hypothesis test. No profile writes, paper-ledger changes or broker orders.
// A selected training winner is NEVER an approved trading strategy.
import {ema} from "./indicators.js";
import {signalSeries} from "./strategy.js";
import {backtest,metrics,validCosts} from "./backtest.js";
import {validateCandles} from "./market.js";
import {INTERVAL_MS} from "./config.js";

export const EMA_VARIANTS=Object.freeze([
 "UNCHANGED_21_55_PULLBACK", "EMA_9_21_PULLBACK_FILTER",
 "EMA_20_50_PULLBACK_FILTER", "EMA_50_200_PULLBACK_FILTER",
 "EMA_9_21_CROSS", "EMA_20_50_CROSS"
]);
const DETAILS=Object.freeze({
 EMA_9_21_PULLBACK_FILTER:[9,21,"filter"],
 EMA_20_50_PULLBACK_FILTER:[20,50,"filter"],
 EMA_50_200_PULLBACK_FILTER:[50,200,"filter"],
 EMA_9_21_CROSS:[9,21,"cross"],
 EMA_20_50_CROSS:[20,50,"cross"]
});
const WARMUP_BARS=250;
const round=(x,places=4)=>Number.isFinite(x)?Math.round(x*10**places)/10**places:null;

/** Causal series: each signal uses prices no later than its own CLOSED candle. */
export function emaResearchSignals(bars,timeframe,profile,variant,eligibleEntryAt=0){
 if(!EMA_VARIANTS.includes(variant)||!INTERVAL_MS[timeframe])throw Error("Invalid EMA study settings");
 validateCandles(bars,timeframe);
 const closes=bars.map(b=>b.close);
 const ordinary=signalSeries(bars,{...profile,strategy:"trend_pullback",direction:"normal"}).signals;
 const def=DETAILS[variant],fast=def?ema(closes,def[0]):null,slow=def?ema(closes,def[1]):null;
 const signals=Array(bars.length).fill(0),interval=INTERVAL_MS[timeframe];
 for(let i=WARMUP_BARS;i<bars.length;i++){
  // Candle i closes at time+interval. Its signal can enter only from the NEXT bar.
  if(bars[i].time+interval<eligibleEntryAt)continue;
  if(!def){signals[i]=ordinary[i];continue;}
  if(fast[i]==null||slow[i]==null||slow[i-3]==null||fast[i-1]==null||slow[i-1]==null)continue;
  const up=fast[i]>slow[i]&&slow[i]>slow[i-3],down=fast[i]<slow[i]&&slow[i]<slow[i-3];
  if(def[2]==="filter"){
    if(ordinary[i]===1&&up)signals[i]=1;
    else if(ordinary[i]===-1&&down)signals[i]=-1;
  }else{
    if(fast[i-1]<=slow[i-1]&&up&&bars[i].close>slow[i])signals[i]=1;
    else if(fast[i-1]>=slow[i-1]&&down&&bars[i].close<slow[i])signals[i]=-1;
  }
 }
 return signals;
}

function windowMetrics(bars,tf,profile,variant,minEntryAt,costs){
 const sig=emaResearchSignals(bars,tf,profile,variant,minEntryAt);
 const result=backtest(bars,tf,profile,costs,{signals:sig});
 const completed=result.trades.filter(t=>t.entryTime>=minEntryAt);
 return {metrics:metrics(completed,validCosts(costs).startingCapital),
  signalCount:sig.filter(Boolean).length,openAtEnd:!!result.openPosition};
}
const trainScore=m=>m.trades>=8&&m.netPnl>0&&m.profitFactor!==null&&m.profitFactor>=1.1&&
 m.maxClosedDrawdownPct<=10?
 (m.profitFactor>3?3:m.profitFactor)+Math.log1p(m.trades)/10+
 m.returnPct/10-m.maxClosedDrawdownPct/5:-Infinity;
const qualifiedWindow=m=>m.trades>=10&&m.netPnl>0&&m.profitFactor!==null&&
 m.profitFactor>=1.2&&m.maxClosedDrawdownPct<=5;

/** Chronological 50/25/25; only TRAIN metrics select the model. */
export function evaluateEmaResearch(coin,timeframe,bars,profile,costs={}){
 validateCandles(bars,timeframe);
 if(bars.length<1100)throw Error("Need at least 1100 continuous closed bars for EMA 250-bar warmup and splits");
 if(profile.coin!==coin||profile.timeframe!==timeframe)throw Error("EMA profile coin/timeframe mismatch");
 const n=bars.length,a=Math.floor(n*.5),b=Math.floor(n*.75),warm=WARMUP_BARS+10;
 const ranges={train:bars.slice(0,a),review:bars.slice(a-warm,b),holdout:bars.slice(b-warm)};
 const reviewAt=bars[a].time,holdoutAt=bars[b].time;
 // The execution/fee model stays fixed across candidates and segments.
 const researchProfile={...profile,coin,timeframe,strategy:"trend_pullback",direction:"normal"};
 const candidates=EMA_VARIANTS.map(variant=>{
  const train=windowMetrics(ranges.train,timeframe,researchProfile,variant,ranges.train[0].time,costs);
  const review=windowMetrics(ranges.review,timeframe,researchProfile,variant,reviewAt,costs);
  const holdout=windowMetrics(ranges.holdout,timeframe,researchProfile,variant,holdoutAt,costs);
  return {variant,train:train.metrics,review:review.metrics,holdout:holdout.metrics,
   signals:{train:train.signalCount,review:review.signalCount,holdout:holdout.signalCount},
   openPositionsAtEnd:{train:train.openAtEnd,review:review.openAtEnd,holdout:holdout.openAtEnd},
   trainingScore:trainScore(train.metrics)};
 });
 const ranked=candidates.filter(x=>Number.isFinite(x.trainingScore)).slice()
   .sort((x,y)=>y.trainingScore-x.trainingScore||EMA_VARIANTS.indexOf(x.variant)-EMA_VARIANTS.indexOf(y.variant));
 const chosen=ranked[0]??null;
 const eligible=chosen&&qualifiedWindow(chosen.review)&&qualifiedWindow(chosen.holdout);
 return {coin,timeframe,model:"CLOSED_CANDLE_NEXT_BAR_PAPER_EMA_HYPOTHESES",
  start:new Date(bars[0].time).toISOString(),end:new Date(bars.at(-1).time).toISOString(),
  reviewStart:new Date(reviewAt).toISOString(),holdoutStart:new Date(holdoutAt).toISOString(),
  trainingSelected:chosen?.variant??null,
  historicalStatus:eligible?"HISTORICAL_REVIEW_ONLY_NEEDS_FRESH_FORWARD_PROOF":"UNQUALIFIED",
  baseline:candidates[0],candidates,
  assumptions:validCosts(costs),warmupBarsPerPeriod:WARMUP_BARS,
  selection:"TRAIN_ONLY_NO_HOLDOUT_SELECTION",
  autoPromotion:false,liveOrders:false,existingPaperLedgersModified:false,
  warnings:[
   "Six predeclared hypotheses; testing multiple variants can overfit. Review and holdout are later samples but reused in future research.",
   "Only completed simulated trades counted; unclosed positions at period end excluded from realized metrics.",
   "Binance Spot OHLC and assumed per-side fees/slippage, not futures funding, borrowing, leverage, spreads, order-book depth or verified live fills.",
   "Historical performance is NOT forward profitability; do not replace incumbent paper trades automatically."
  ]};
}

/** Audit every simulated completed trade for one predeclared EMA candidate.
    Independent train/review/holdout backtests with common warmup and no holdout tuning. */
export function emaResearchTradeLedger(coin,timeframe,bars,profile,variant,costs={}){
 validateCandles(bars,timeframe);
 if(!EMA_VARIANTS.includes(variant)||bars.length<1100||
    profile.coin!==coin||profile.timeframe!==timeframe)
  throw Error("Invalid EMA trade-ledger audit scope");
 const n=bars.length,a=Math.floor(n*.5),b=Math.floor(n*.75),warm=WARMUP_BARS+10;
 const segments=[
  {name:"TRAIN",bars:bars.slice(0,a),startAt:bars[0].time},
  {name:"REVIEW",bars:bars.slice(a-warm,b),startAt:bars[a].time},
  {name:"HOLDOUT",bars:bars.slice(b-warm),startAt:bars[b].time}
 ];
 const p={...profile,coin,timeframe,strategy:"trend_pullback",direction:"normal"};
 const rows=[],summary={};
 for(const seg of segments){
  const signals=emaResearchSignals(seg.bars,timeframe,p,variant,seg.startAt);
  const done=backtest(seg.bars,timeframe,p,costs,{signals})
    .trades.filter(t=>t.entryTime>=seg.startAt);
  summary[seg.name]={...metrics(done,validCosts(costs).startingCapital),
    closedTrades:done.length};
  for(const t of done){
   rows.push({period:seg.name,coin,timeframe,variant,side:t.side,
    entryTime:new Date(t.entryTime).toISOString(),
    exitTime:new Date(t.exitTime).toISOString(),
    entryPrice:round(t.entryPrice,10),exitPrice:round(t.exitPrice,10),
    quantity:round(t.qty,10),grossPnlUSDT:round(t.grossPnl,5),
    entryFeeUSDT:round(t.entryFee,5),exitFeeUSDT:round(t.exitFee,5),
    netPnlUSDT:round(t.pnl,5),exitReason:t.reason,
    notionalUSDT:round(t.notional,5),
    simulated:true,execution:"HISTORICAL_OHLC_NEXT_BAR_MODEL_NOT_VERIFIED_FILLS"});
  }
 }
 return {coin,timeframe,variant,rows,summary,mode:"READ_ONLY_HISTORICAL_TRADE_AUDIT",
  startedAt:new Date(bars[0].time).toISOString(),
  endedAt:new Date(bars.at(-1).time).toISOString(),
  autoPromotion:false,existingPaperLedgersModified:false,
  notice:"Hypothetical next-bar entries and modeled OHLC stops/targets; no real broker quotes, order book fills, funding or borrowing."};
}
