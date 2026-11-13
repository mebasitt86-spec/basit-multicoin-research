// BTC-specific RESEARCH hypothesis, NOT a production signal or brokerage order.
// Confirm 1h closed-bar EMA21/55 pullbacks with ALREADY-CLOSED 4h trend data.
// Do not select using holdout, and do not change any existing paper ledger.
import {ema} from "./indicators.js";
import {signalSeries} from "./strategy.js";
import {backtest,metrics,validCosts} from "./backtest.js";
import {validateCandles} from "./market.js";

export const BTC_VARIANTS=Object.freeze([
 "BTC_BASE_1H_EMA21_55_PULLBACK",
 "BTC_1H_PULLBACK_CONFIRMED_4H_EMA20_50",
 "BTC_1H_PULLBACK_CONFIRMED_4H_EMA50_200"
]);
export const BTC_EXITS=Object.freeze(["fixed","atr_trail"]);
const MS_1H=3600000,MS_4H=4*MS_1H;
const SPLIT_WARMUP=90;

// Closed times compare, not opening candle labels. 4h 04:00 bar may not
// influence a 1h 05:00 close because that 4h bar closes at 08:00.
export function lastClosed4hIndex(htfBars,oneHourCloseTime){
 if(!Array.isArray(htfBars)||!Number.isSafeInteger(oneHourCloseTime))return -1;
 let left=0,right=htfBars.length-1,idx=-1;
 while(left<=right){
  const mid=(left+right)>>1;
  if(htfBars[mid].time+MS_4H<=oneHourCloseTime){idx=mid;left=mid+1;}
  else right=mid-1;
 }
 return idx;
}

export function btcOneHourSignals(oneHour,fourHour,profile,variant,minEntryAt=0){
 if(!BTC_VARIANTS.includes(variant)||profile?.coin!=="BTC"||profile?.timeframe!=="1h")
  throw Error("Only BTC 1h closed-candle variants are supported");
 validateCandles(oneHour,"1h");
 validateCandles(fourHour,"4h");
 if(fourHour.length<260)throw Error("At least 260 verified 4h candles needed");
 const base=signalSeries(oneHour,{...profile,strategy:"trend_pullback",direction:"normal"}).signals;
 const result=Array(base.length).fill(0);
 const htfc=fourHour.map(b=>b.close);
 const useSlow=variant.endsWith("50_200"),useHTF=variant!==BTC_VARIANTS[0];
 const fast=useHTF?ema(htfc,useSlow?50:20):null,
  slow=useHTF?ema(htfc,useSlow?200:50):null;
 for(let i=SPLIT_WARMUP;i<oneHour.length;i++){
  const entryEarliest=oneHour[i].time+MS_1H;
  if(entryEarliest<minEntryAt)continue;
  const direction=base[i];
  if(!direction)continue;
  if(!useHTF){result[i]=direction;continue;}
  const h=lastClosed4hIndex(fourHour,entryEarliest);
  if(h<3||fast[h]===null||slow[h]===null||slow[h-3]===null)continue;
  const alignedLong=fast[h]>slow[h]&&slow[h]>slow[h-3];
  const alignedShort=fast[h]<slow[h]&&slow[h]<slow[h-3];
  if(direction===1&&alignedLong||direction===-1&&alignedShort)result[i]=direction;
 }
 return result;
}
function section(bars,htf,profile,variant,exitMode,at,costs,includeTrades=false){
 const p={...profile,exitMode,strategy:"trend_pullback",direction:"normal"};
 const signals=btcOneHourSignals(bars,htf,p,variant,at);
 const finished=backtest(bars,"1h",p,costs,{signals});
 const done=finished.trades.filter(t=>t.entryTime>=at);
 const m=metrics(done,validCosts(costs).startingCapital);
 return {metrics:m,signals:signals.filter(Boolean).length,
  openAtEnd:!!finished.openPosition,
  ...(includeTrades?{trades:done.map(t=>({
   coin:"BTC",timeframe:"1h",variant,exitMode,side:t.side,
   entryAt:new Date(t.entryTime).toISOString(),
   exitAt:new Date(t.exitTime).toISOString(),
   entryPrice:t.entryPrice,exitPrice:t.exitPrice,
   quantity:t.qty,entryFee:t.entryFee,exitFee:t.exitFee,
   grossPnL:t.grossPnl,netPnL:t.pnl,exitReason:t.reason,
   simulated:true,execution:"CLOSED_SPOT_OHLC_MODEL_NOT_A_BROKER_FILL"
  }))}:{} )};
}
const round=x=>Number.isFinite(x)?Math.round(x*1000)/1000:null;
const trainScore=m=>m.trades>=8&&m.netPnl>0&&m.profitFactor!==null&&
 m.profitFactor>=1.2&&m.maxClosedDrawdownPct<=10?
 m.profitFactor+Math.log1p(m.trades)/10-m.maxClosedDrawdownPct/5:-Infinity;
const passes=m=>m.trades>=10&&m.netPnl>0&&m.profitFactor!==null&&
 m.profitFactor>=1.2&&m.maxClosedDrawdownPct<=5;
export function evaluateBtcMultitimeframe(oneHour,fourHour,profile,costs={},stressCosts=null){
 validateCandles(oneHour,"1h");validateCandles(fourHour,"4h");
 if(oneHour.length<1050)throw Error("BTC needs 60-day 1h candles for chronological validation");
 if(profile.coin!=="BTC"||profile.timeframe!=="1h")throw Error("BTC profile mismatch");
 const a=Math.floor(oneHour.length/2),b=Math.floor(oneHour.length*.75);
 const intervals=[
  {name:"TRAIN",bars:oneHour.slice(0,a),at:oneHour[0].time},
  {name:"REVIEW",bars:oneHour.slice(a-SPLIT_WARMUP-10,b),at:oneHour[a].time},
  {name:"HOLDOUT",bars:oneHour.slice(b-SPLIT_WARMUP-10),at:oneHour[b].time}
 ];
 const candidates=[];
 for(const variant of BTC_VARIANTS)for(const exitMode of BTC_EXITS){
  const data=Object.fromEntries(intervals.map(it=>[it.name,
    section(it.bars,fourHour,profile,variant,exitMode,it.at,costs)]));
  const stress=stressCosts?Object.fromEntries(intervals.map(it=>[it.name,
    section(it.bars,fourHour,profile,variant,exitMode,it.at,stressCosts).metrics])):null;
  candidates.push({variant,exitMode,
   train:data.TRAIN.metrics,review:data.REVIEW.metrics,holdout:data.HOLDOUT.metrics,
   entriesByPeriod:{train:data.TRAIN.signals,review:data.REVIEW.signals,holdout:data.HOLDOUT.signals},
   stress,score:trainScore(data.TRAIN.metrics)});
 }
 // Selection uses TRAIN ONLY. Review/holdout cannot change ranking.
 const qualified=candidates.filter(x=>Number.isFinite(x.score)).slice()
  .sort((x,y)=>y.score-x.score||candidates.indexOf(x)-candidates.indexOf(y));
 const selected=qualified[0]??null;
 const positiveLater=selected&&passes(selected.review)&&passes(selected.holdout)&&
    (!selected.stress||selected.stress.HOLDOUT.netPnl>0);
 return {mode:"READ_ONLY_BTC_1H_4H_CONFIRMATION_RESEARCH",
  oneHourBars:oneHour.length,fourHourBars:fourHour.length,
  start:new Date(oneHour[0].time).toISOString(),end:new Date(oneHour.at(-1).time).toISOString(),
  lastHTF:new Date(fourHour.at(-1).time).toISOString(),
  candidates,baseline:candidates[0],
  selectedOnTraining:selected?{variant:selected.variant,exitMode:selected.exitMode}:null,
  evaluationStatus:positiveLater?
    "HISTORICAL_CONSISTENCY_ONLY_FORWARD_TEST_REQUIRED":"UNQUALIFIED",
  trainingSelectionOnly:true,autoPromotion:false,
  existingPaperLedgersModified:false,liveOrders:false,
  sampleSizes:{train:a,review:b-a,holdout:oneHour.length-b},
  warning:"Higher-timeframe EMA values use the last COMPLETED 4h candle only. All entries are simulated 1h next-bar fills; futures funding, borrow, market depth and true spread are not modeled. Historical holdout already inspected and cannot validate future profitability."};
}
export function btcMultitimeframeTradeAudit(oneHour,fourHour,profile,variant,exitMode,costs={}){
 if(!BTC_VARIANTS.includes(variant)||!BTC_EXITS.includes(exitMode))throw Error("Invalid BTC audit profile");
 const n=oneHour.length,a=Math.floor(n/2),b=Math.floor(n*.75);
 const intervals=[
  {name:"TRAIN",bars:oneHour.slice(0,a),at:oneHour[0].time},
  {name:"REVIEW",bars:oneHour.slice(a-SPLIT_WARMUP-10,b),at:oneHour[a].time},
  {name:"HOLDOUT",bars:oneHour.slice(b-SPLIT_WARMUP-10),at:oneHour[b].time}];
 return intervals.flatMap(it=>section(it.bars,fourHour,profile,variant,exitMode,it.at,costs,true)
   .trades.map(t=>({...t,period:it.name})));
}
