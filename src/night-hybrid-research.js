// NIGHT-specific experiment combining distinct setup types. RESEARCH ONLY:
// no incumbent paper modification; no claims of profit or broker-fill parity.
import {ema,rsi,atr} from "./indicators.js";
import {signalSeries} from "./strategy.js";
import {backtest,metrics,validCosts} from "./backtest.js";
import {validateCandles} from "./market.js";
import {laggedMacroFactors} from "./night-macro-daily.js";
const WARMUP=260;
export const NIGHT_HYBRID_SETUP=Object.freeze(["BREAKOUT","PULLBACK","SWEEP","REGIME_MIX"]);
export const NIGHT_HYBRID_MACRO=Object.freeze(["NONE","YIELD","DOLLAR","YIELD_DOLLAR"]);
export const NIGHT_HYBRID_BTC=Object.freeze(["OFF","BTC_TREND"]);
export const NIGHT_HYBRID_MODELS=Object.freeze(NIGHT_HYBRID_SETUP.flatMap(setup=>
 NIGHT_HYBRID_MACRO.flatMap(macro=>NIGHT_HYBRID_BTC.map(btc=>
  Object.freeze({setup,macro,btc})))));
const mean=values=>values.reduce((a,b)=>a+b,0)/values.length;
function btcTrendDirection(bars){
 if(!bars)return null;validateCandles(bars,"4h");
 const fast=ema(bars.map(x=>x.close),21),slow=ema(bars.map(x=>x.close),55);
 const map=new Map();
 for(let i=60;i<bars.length;i++)map.set(bars[i].time,
  fast[i]>slow[i]&&bars[i].close>slow[i]?1:
  fast[i]<slow[i]&&bars[i].close<slow[i]?-1:0);
 return map;
}
export function nightHybridSignals(bars,profile,choice,macroDaily=null,btcBars=null){
 validateCandles(bars,"4h");
 if(profile?.coin!=="NIGHT"||profile.timeframe!=="4h"||
   !NIGHT_HYBRID_SETUP.includes(choice?.setup)||
   !NIGHT_HYBRID_MACRO.includes(choice?.macro)||
   !NIGHT_HYBRID_BTC.includes(choice?.btc))throw Error("Invalid NIGHT research setup");
 if(choice.macro!=="NONE"&&(!macroDaily?.yield10y||!macroDaily?.dollarBroad))
  throw Error("Macro research requires both official series; never impute fake yields");
 if(choice.btc==="BTC_TREND"&&!btcBars)throw Error("BTC history required");
 const btc=choice.btc==="BTC_TREND"?btcTrendDirection(btcBars):null;
 const close=bars.map(b=>b.close),fast=ema(close,21),slow=ema(close,55),
  rv=rsi(close,14),vol=atr(bars,14);
 const pull=signalSeries(bars,{...profile,strategy:"trend_pullback"}).signals;
 const breakout=signalSeries(bars,{...profile,strategy:"channel_breakout"}).signals;
 const adaptive=signalSeries(bars,{...profile,strategy:"regime_adaptive"}).signals;
 const signals=Array(bars.length).fill(0),
  rejected={warmup:0,setupAbsent:0,trend:0,rsi:0,volume:0,macro:0,macroMissing:0,btc:0,atr:0};
 const closeTs=4*3600000;
 for(let i=0;i<bars.length;i++){
  if(i<WARMUP){rejected.warmup++;continue;}
  const candle=bars[i],prior=bars.slice(i-20,i),v=vol[i],
   strength=Math.abs(fast[i]-slow[i])/v;
  if(!Number.isFinite(v)||v<=0||v/candle.close<.0008){rejected.atr++;continue;}
  const up=fast[i]>slow[i]&&slow[i]>slow[i-3],
   down=fast[i]<slow[i]&&slow[i]<slow[i-3],
   relativeVolume=candle.volume/Math.max(1e-12,mean(prior.map(p=>p.volume)));
  const low=Math.min(...bars.slice(i-10,i).map(b=>b.low)),
   high=Math.max(...bars.slice(i-10,i).map(b=>b.high));
  // Reclaim is observed at a completed candle; no swing confirmation from future bars.
  const sweepLong=candle.low<low&&candle.close>low&&candle.close>candle.open&&
   candle.close>fast[i]&&rv[i]>=45;
  const sweepShort=candle.high>high&&candle.close<high&&candle.close<candle.open&&
   candle.close<fast[i]&&rv[i]<=55;
  const sweep=sweepLong?1:sweepShort?-1:0;
  let side=0,needVolume=0;
  switch(choice.setup){
   case "BREAKOUT":side=breakout[i];needVolume=1.3;break;
   case "PULLBACK":side=pull[i];needVolume=.9;break;
   case "SWEEP":side=sweep;needVolume=1.1;break;
   case "REGIME_MIX":
    // Trend: breakout or pullback; range: wick sweep, RSI reaction.
    // EMA trend, RSI and ATR filters still applied after setup selection.
    side=strength>=.35?(breakout[i]||pull[i]||adaptive[i]):sweep;
    needVolume=side===breakout[i]&&side!==0?1.2:
      side===sweep&&side!==0?1.1:.9;
    break;
  }
  if(!side){rejected.setupAbsent++;continue;}
  if(side===1&&!up||side===-1&&!down){rejected.trend++;continue;}
  if(side===1&&(rv[i]<48||rv[i]>77)||
     side===-1&&(rv[i]>52||rv[i]<23)){rejected.rsi++;continue;}
  if(relativeVolume<needVolume){rejected.volume++;continue;}
  if(choice.btc==="BTC_TREND"){
   // The reference is the exact same already-closed 4h bar; no lookahead.
   if(btc.get(candle.time)!==side){rejected.btc++;continue;}
  }
  if(choice.macro!=="NONE"){
   // Daily FRED source is delayed eight calendar days before eligible.
   // This is slow regime context, never the alleged 5-second lead/lag.
   const m=laggedMacroFactors(candle.time,macroDaily),
    needsYield=choice.macro==="YIELD"||choice.macro==="YIELD_DOLLAR",
    needsDollar=choice.macro==="DOLLAR"||choice.macro==="YIELD_DOLLAR";
   if(needsYield&&m.yieldBp5==null||needsDollar&&m.broadDollarPct5==null){
    rejected.macroMissing++;continue;
   }
   // Rising 10y yields / stronger trade-weighted dollar are *possible*
   // headwinds to risk-on longs, not universally causal relationships.
   const yieldHeadwind=side===1?m.yieldBp5>12:m.yieldBp5< -12,
    dollarHeadwind=side===1?m.broadDollarPct5>.5:m.broadDollarPct5< -.5;
   if(needsYield&&yieldHeadwind||needsDollar&&dollarHeadwind){
    rejected.macro++;continue;
   }
  }
  // This remains the signal on CLOSED bar i; backtest enters i+1 at next open.
  signals[i]=side;
 }
 return {signals,rejected,passed:signals.filter(Boolean).length,
  strategy:"NIGHT_RESEARCH_ONLY_MULTI_SETUP_MACRO_FILTER",choice};
}
export function nightHybridAudit(bars,profile,daily,btcBars=null,costs={}){
 validateCandles(bars,"4h");
 if(bars.length<1100||profile?.coin!=="NIGHT"||profile.timeframe!=="4h")
  throw Error("Need >=1100 genuine NIGHT 4h closed candles");
 const c=validCosts(costs),n=bars.length,a=Math.floor(n*.5),b=Math.floor(n*.75);
 const sections=[{name:"TRAIN",first:bars[0].time,bars:bars.slice(0,a)},
  {name:"REVIEW",first:bars[a].time,bars:bars.slice(a-WARMUP-10,b)},
  {name:"HOLDOUT",first:bars[b].time,bars:bars.slice(b-WARMUP-10)}];
 const results=[];
 for(const choice of NIGHT_HYBRID_MODELS){
  const periods={},gates={};
  for(const section of sections){
   const sig=nightHybridSignals(section.bars,profile,choice,daily,btcBars);
   const test=backtest(section.bars,"4h",profile,c,{signals:sig.signals});
   const closed=test.trades.filter(t=>t.entryTime>=section.first);
   periods[section.name]=metrics(closed.map(t=>({
    pnl:t.pnl,entryTime:t.entryTime,exitTime:t.exitTime
   })),c.startingCapital);
   gates[section.name]=sig.rejected;
  }
  results.push({choice,...periods,gates});
 }
 // Selection uses TRAIN only, never review/holdout. Reused old data is
 // labelled exploratory regardless of subsequent results.
 const trainOk=r=>r.TRAIN.trades>=10&&r.TRAIN.netPnl>0&&
   r.TRAIN.profitFactor!=null&&r.TRAIN.profitFactor>=1.25&&
   r.TRAIN.maxClosedDrawdownPct<=5;
 const ranked=results.filter(trainOk).sort((x,y)=>
  y.TRAIN.expectancy-x.TRAIN.expectancy||
  y.TRAIN.trades-x.TRAIN.trades);
 const selected=ranked[0]??null;
 const modelPass=selected&&["REVIEW","HOLDOUT"].every(p=>
   selected[p].trades>=8&&selected[p].netPnl>0&&
   selected[p].profitFactor!=null&&selected[p].profitFactor>=1.2&&
   selected[p].maxClosedDrawdownPct<=5);
 return {mode:"READ_ONLY_NIGHT_CUSTOM_HYBRID_MACRO_EXPLORATION",coin:"NIGHT",
  market:"BINANCE_SPOT_NIGHTUSDT_4H",models:results.length,delayedMacro:true,
  macroSource:"FRED_DGS10_PLUS_DTWEXBGS_NOT_DXY",macroDelayDays:8,
  studyFrom:new Date(bars[0].time).toISOString(),
  lastClosedCandle:new Date(bars.at(-1).time).toISOString(),
  boundaries:{trainEndExclusive:new Date(bars[a].time).toISOString(),
   reviewEndExclusive:new Date(bars[b].time).toISOString()},
  selectedOnTrain:selected?.choice??null,
  selectedMetrics:selected?{TRAIN:selected.TRAIN,REVIEW:selected.REVIEW,
   HOLDOUT:selected.HOLDOUT}:null,
  trainCandidates:ranked.length,selectedPassedHistoricalFilters:!!modelPass,
  approvedForForward:false,autoPromoted:false,liveOrders:false,changesToSavedPaper:0,
  results,warnings:[
   "All prior NIGHT periods have been inspected; this is exploratory, NOT untouched out-of-sample validation.",
   "DGS10 and DTWEXBGS are DAILY delayed series; cannot test 5-second causality.",
   "DTWEXBGS is the FED BROAD dollar index, NOT TradingView TVC:DXY.",
   "Historical FRED revisions can create point-in-time distortion despite the 8-day availability lag.",
   "Spot shorts, borrow/funding and order book fills are NOT verified.",
   "Trade only if a future separate forward paper account proves robust net expectancy, drawdown and execution quality."
  ]};
}
