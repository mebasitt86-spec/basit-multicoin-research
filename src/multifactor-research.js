// Predeclared, read-only signal/market-regime hypotheses, not a paper/live signal.
// All features are evaluated on COMPLETED bars, and orders are simulated on the NEXT bar.
import {ema,rsi,atr} from "./indicators.js";
import {signalSeries} from "./strategy.js";
import {backtest,metrics,validCosts} from "./backtest.js";
import {validateCandles} from "./market.js";
import {TIMEFRAMES} from "./config.js";

export const FACTOR_FAMILIES=Object.freeze(["trend_pullback","channel_breakout"]);
export const FACTOR_FILTERS=Object.freeze([
 "UNCHANGED", "LOCAL_TREND", "RELATIVE_VOLUME",
 "NORMAL_ATR", "LOCAL_TREND_AND_VOLUME", "RSI_DIRECTION",
 "BTC_TREND_1H"
]);
export const FACTOR_EXITS=Object.freeze(["fixed","atr_trail"]);
const WARMUP=260;
const mean=x=>x.reduce((a,b)=>a+b,0)/x.length;
const median=x=>{const a=[...x].sort((m,n)=>m-n);return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;};
const defined=x=>Number.isFinite(x)&&x>0;
function btcContext(btcBars,timeframe){
 if(!btcBars||timeframe!=="1h")return null;
 validateCandles(btcBars,"1h");
 const f=ema(btcBars.map(x=>x.close),20),s=ema(btcBars.map(x=>x.close),50);
 const map=new Map();
 for(let i=60;i<btcBars.length;i++){
  // Timestamp key is that candle's OPEN; both candles close at the same instant.
  map.set(btcBars[i].time,{up:f[i]>s[i]&&s[i]>s[i-3],
    down:f[i]<s[i]&&s[i]<s[i-3]});
 }
 return map;
}
export function multifactorSignals(bars,timeframe,profile,filter,btcBars=null,baseStrategy="trend_pullback"){
 if(!TIMEFRAMES.includes(timeframe)||!FACTOR_FAMILIES.includes(baseStrategy)||
    !FACTOR_FILTERS.includes(filter))throw Error("Invalid multifactor hypothesis");
 validateCandles(bars,timeframe);
 if(filter==="BTC_TREND_1H"&& (timeframe!=="1h"||profile.coin==="BTC"||!btcBars))
  throw Error("BTC cross-asset filter requires altcoin and synchronized BTC 1h bars");
 const candidates=signalSeries(bars,{...profile,strategy:baseStrategy,direction:"normal"}).signals;
 const close=bars.map(b=>b.close),volume=bars.map(b=>b.volume);
 const fast=ema(close,21),slow=ema(close,55),osc=rsi(close,14),vol=atr(bars,14);
 const btc=filter==="BTC_TREND_1H"?btcContext(btcBars,timeframe):null;
 const out=Array(bars.length).fill(0),rejected={warmup:0,localTrend:0,relativeVolume:0,atrRegime:0,rsiDirection:0,btcTrend:0};
 for(let i=0;i<bars.length;i++){
  if(i<WARMUP){rejected.warmup++;continue;}
  const signal=candidates[i];if(!signal)continue;
  const trendUp=fast[i]>slow[i]&&slow[i]>slow[i-3]&&(fast[i]-slow[i])/vol[i]>=.7;
  const trendDown=fast[i]<slow[i]&&slow[i]<slow[i-3]&&(slow[i]-fast[i])/vol[i]>=.7;
  const trend=signal===1?trendUp:trendDown;
  const volumeOk=volume[i]>=1.3*mean(volume.slice(i-20,i))&&volume[i]>0;
  const currentATR=vol[i]/close[i];
  const priorATR=median(vol.slice(i-60,i).map((x,j)=>x/close[i-60+j]));
  const atrOk=defined(priorATR)&&currentATR>=priorATR*.65&&currentATR<=priorATR*1.55;
  const rsiOk=signal===1?osc[i]>=52&&osc[i]<=72:osc[i]>=28&&osc[i]<=48;
  let approved=false;
  switch(filter){
   case "UNCHANGED": approved=true;break;
   case "LOCAL_TREND":approved=trend;if(!approved)rejected.localTrend++;break;
   case "RELATIVE_VOLUME":approved=volumeOk;if(!approved)rejected.relativeVolume++;break;
   case "NORMAL_ATR":approved=atrOk;if(!approved)rejected.atrRegime++;break;
   case "LOCAL_TREND_AND_VOLUME":approved=trend&&volumeOk;
    if(!trend)rejected.localTrend++;if(!volumeOk)rejected.relativeVolume++;break;
   case "RSI_DIRECTION":approved=rsiOk;if(!approved)rejected.rsiDirection++;break;
   case "BTC_TREND_1H":{
    const match=btc.get(bars[i].time);
    approved=!!match&&(signal===1?match.up:match.down);
    if(!approved)rejected.btcTrend++;break;
   }
  }
  if(approved)out[i]=signal;
 }
 return {signals:out,rejected,passed:out.filter(Boolean).length};
}
function trainScore(m){
 if(m.trades<10||m.netPnl<=0||m.profitFactor===null||m.profitFactor<1.2||
    m.maxClosedDrawdownPct>10)return -Infinity;
 return Math.min(3,m.profitFactor)+Math.log1p(m.trades)/10+
   m.returnPct/15-m.maxClosedDrawdownPct/4;
}
function eligible(m){return m.trades>=10&&m.netPnl>0&&m.profitFactor!==null&&
  m.profitFactor>=1.2&&m.maxClosedDrawdownPct<=5;}
export function evaluateMultifactor(coin,timeframe,bars,profile,btcBars=null,costs={}){
 validateCandles(bars,timeframe);
 if(!TIMEFRAMES.includes(timeframe)||bars.length<1100||profile.coin!==coin||
    profile.timeframe!==timeframe)throw Error("Invalid multifactor study scope");
 if(btcBars)validateCandles(btcBars,timeframe==="1h"?"1h":timeframe);
 const n=bars.length,a=Math.floor(n*.5),b=Math.floor(n*.75);
 const periods=[
  {name:"train",bars:bars.slice(0,a),first:bars[0].time},
  {name:"review",bars:bars.slice(a-WARMUP-10,b),first:bars[a].time},
  {name:"holdout",bars:bars.slice(b-WARMUP-10),first:bars[b].time}
 ];
 const candidates=[];
 for(const strategy of FACTOR_FAMILIES)for(const filter of FACTOR_FILTERS){
  if(filter==="BTC_TREND_1H"&& (coin==="BTC"||timeframe!=="1h"||!btcBars))continue;
  for(const exitMode of FACTOR_EXITS){
   const p={...profile,coin,timeframe,strategy,direction:"normal",exitMode};
   const section={};
   for(const per of periods){
    const signals=multifactorSignals(per.bars,timeframe,p,filter,btcBars,strategy);
    const result=backtest(per.bars,timeframe,p,costs,{signals:signals.signals});
    const closed=result.trades.filter(t=>t.entryTime>=per.first);
    section[per.name]={...metrics(closed,validCosts(costs).startingCapital),
     closedSignals:signals.passed,unclosedAtEnd:!!result.openPosition,
     blockers:signals.rejected};
   }
   candidates.push({strategy,filter,exitMode,...section,trainingScore:trainScore(section.train)});
  }
 }
 // The last two chronological segments never choose the selected model.
 const best=candidates.filter(c=>Number.isFinite(c.trainingScore)).slice()
  .sort((x,y)=>y.trainingScore-x.trainingScore||candidates.indexOf(x)-candidates.indexOf(y))[0]??null;
 const status=best&&eligible(best.review)&&eligible(best.holdout)?
  "HISTORICAL_CONSISTENCY_ONLY_FORWARD_PROOF_REQUIRED":"UNQUALIFIED";
 return {coin,timeframe,period:{trainEndExclusive:new Date(bars[a].time).toISOString(),
   holdoutStart:new Date(bars[b].time).toISOString(),end:new Date(bars.at(-1).time).toISOString()},
  candidateCount:candidates.length,candidates,selectedTrainingOnly:best?
   {strategy:best.strategy,filter:best.filter,exitMode:best.exitMode}:null,
  selectedMetrics:best?{train:best.train,review:best.review,holdout:best.holdout}:null,
  historicalStatus:status,assumptions:validCosts(costs),autoPromotion:false,
  currentPaperTradesUnchanged:true,selection:"TRAIN_ONLY",warnings:[
   "All filters use closed bars. A new entry is modeled only on next candle.",
   "28 or fewer predeclared models per timeframe create multiple-testing risk.",
   "Cross-asset BTC confirmation requires matching fully CLOSED BTC 1-hour bars.",
   "The reused historical review/holdout is exploratory, NOT new untouched future proof.",
   "Binance Spot candles cannot establish futures funding, depth, borrow costs or verified broker fills."
  ]};
}

/** Complete hypothetical trade history for the predeclared baseline or TRAIN-selected candidate. */
export function multifactorTradeAudit(coin,timeframe,bars,profile,candidate,btcBars=null,costs={}){
 if(!candidate||!FACTOR_FAMILIES.includes(candidate.strategy)||
   !FACTOR_FILTERS.includes(candidate.filter)||!FACTOR_EXITS.includes(candidate.exitMode))
  throw Error("Invalid selected multifactor trade audit");
 validateCandles(bars,timeframe);
 if(profile.coin!==coin||profile.timeframe!==timeframe||bars.length<1100)
  throw Error("Invalid coin-specific multifactor audit");
 const n=bars.length,a=Math.floor(n*.5),b=Math.floor(n*.75);
 const periods=[
  {name:"TRAIN",bars:bars.slice(0,a),first:bars[0].time},
  {name:"REVIEW",bars:bars.slice(a-WARMUP-10,b),first:bars[a].time},
  {name:"HOLDOUT",bars:bars.slice(b-WARMUP-10),first:bars[b].time}
 ],out=[];
 for(const s of periods){
  const p={...profile,coin,timeframe,strategy:candidate.strategy,exitMode:candidate.exitMode,direction:"normal"};
  const signals=multifactorSignals(s.bars,timeframe,p,candidate.filter,btcBars,candidate.strategy);
  const done=backtest(s.bars,timeframe,p,costs,{signals:signals.signals}).trades
    .filter(t=>t.entryTime>=s.first);
  for(const t of done)out.push({period:s.name,coin,timeframe,
   strategy:candidate.strategy,filter:candidate.filter,exitMode:candidate.exitMode,
   side:t.side,entryAt:new Date(t.entryTime).toISOString(),exitAt:new Date(t.exitTime).toISOString(),
   entryPrice:t.entryPrice,exitPrice:t.exitPrice,quantity:t.qty,
   grossPnL:t.grossPnl,entryFee:t.entryFee,exitFee:t.exitFee,
   historicalExitMode:t.exitMode??candidate.exitMode,
   initialStop:t.initialStop??null,stopAtExit:t.stopAtExit??null,
   targetReference:t.targetReference??null,trailArmedAtExit:t.trailArmedAtExit===true,
   netPnL:t.pnl,exitReason:t.reason,simulated:true,
   execution:"OHLC_NEXT_BAR_NOT_BROKER_EXECUTION"});
 }
 return out;
}
