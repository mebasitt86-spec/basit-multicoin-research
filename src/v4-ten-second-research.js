// Independent 10-second V4 micro-entry hypothesis.
// Higher-timeframe regime is based only on completed 30m Spot candles.
// Fast trigger uses locally aggregated, completed 10s Binance Spot aggTrade bars.
// Shadow only: it never creates positions or modifies the active V4 book.
import {ema,atr} from "./indicators.js";

export const V4_TEN_SECOND_RESEARCH_ID="V4_30M_REGIME_10S_MICRO_RECLAIM_SHADOW_20261218";
const STEP_30=1800000,STEP_10=10000;
const finite=Number.isFinite;
const round=(x,d=4)=>finite(x)?Number(x.toFixed(d)):null;

function validSeries(rows,step,min,now){
 if(!Array.isArray(rows)||rows.length<min)return false;
 const x=rows.slice(-min);
 return x.every((b,i)=>Number.isSafeInteger(b?.time)&&b.time+step<=now&&
  [b.open,b.high,b.low,b.close].every(finite)&&b.open>0&&b.low>0&&
  b.high>=Math.max(b.open,b.close)&&b.low<=Math.min(b.open,b.close)&&
  (i===0||b.time-x[i-1].time===step));
}

function higherTimeframeBias(bars,now){
 if(!validSeries(bars,STEP_30,170,now))
  return {side:0,reason:"WAIT_FOR_170_CLOSED_30M_CANDLES"};
 const closes=bars.map(b=>b.close),fast=ema(closes,21),
  mid=ema(closes,55),slow=ema(closes,144),last=bars.length-1;
 if(![fast[last],mid[last],slow[last],mid[last-3],slow[last-3]].every(finite))
  return {side:0,reason:"HIGHER_TIMEFRAME_INDICATORS_UNAVAILABLE"};
 const long=fast[last]>mid[last]&&mid[last]>slow[last]&&
  mid[last]>mid[last-3]&&slow[last]>slow[last-3]&&
  bars[last].close>fast[last];
 const short=fast[last]<mid[last]&&mid[last]<slow[last]&&
  mid[last]<mid[last-3]&&slow[last]<slow[last-3]&&
  bars[last].close<fast[last];
 return {side:long?1:short?-1:0,
  reason:long?"30M_BULLISH_REGIME":short?"30M_BEARISH_REGIME":"30M_REGIME_NOT_ALIGNED",
  close:bars[last].close,ema21:fast[last],ema55:mid[last],ema144:slow[last],
  candleAt:bars[last].time};
}

export function v4TenSecondDecision({contextBars,microBars,quote,now=Date.now()}={}){
 const base={id:V4_TEN_SECOND_RESEARCH_ID,side:0,policy:null,
  mode:"FORWARD_10S_SIGNAL_SHADOW",paperOnly:true,
  entriesCreated:false,ledgerModified:false,realOrders:false};
 const wait=(reason,bias=null,extra={})=>({...base,reason,
  bias:bias?.reason??null,contextAt:bias?.candleAt??null,...extra,
  note:"Independent 10-second paper-signal shadow only. No V4 position or ledger is changed."});
 if(!Number.isSafeInteger(now))return wait("INVALID_CLOCK");
 const bias=higherTimeframeBias(contextBars,now);
 if(!bias.side)return wait(bias.reason,bias);
 if(!validSeries(microBars,STEP_10,40,now))
  return wait("WAIT_FOR_40_CONTIGUOUS_CLOSED_10S_BARS",bias);
 const bars=microBars.slice(-40),closes=bars.map(b=>b.close),
  fast=ema(closes,9),slow=ema(closes,21),vol=atr(bars,14),i=bars.length-1;
 if(![fast[i],slow[i],slow[i-3],vol[i]].every(finite)||!(vol[i]>0))
  return wait("10S_INDICATORS_UNAVAILABLE",bias);
 const b=bars[i],prior=bars.slice(i-3,i),range=b.high-b.low;
 if(!(range>0))return wait("10S_ZERO_RANGE",bias);
 const closeLocation=(b.close-b.low)/range;
 const previousHigh=Math.max(...prior.map(x=>x.high));
 const previousLow=Math.min(...prior.map(x=>x.low));
 const pullbackLong=Math.min(...prior.map(x=>x.low))<=fast[i-1]+.20*vol[i];
 const pullbackShort=Math.max(...prior.map(x=>x.high))>=fast[i-1]-.20*vol[i];
 const priceLong=b.close>b.open&&b.close>previousHigh&&
  closeLocation>=.68&&fast[i]>slow[i]&&slow[i]>slow[i-3]&&pullbackLong;
 const priceShort=b.close<b.open&&b.close<previousLow&&
  closeLocation<=.32&&fast[i]<slow[i]&&slow[i]<slow[i-3]&&pullbackShort;
 const flowTotal=Number(b.buyNotionalUSDT??0)+Number(b.sellNotionalUSDT??0);
 const buyShare=flowTotal>0?Number(b.buyNotionalUSDT??0)/flowTotal:null;
 const flowLong=Number.isFinite(buyShare)&&buyShare>=.60&&
  Number(b.tradeCount)>=8&&flowTotal>=500;
 const flowShort=Number.isFinite(buyShare)&&buyShare<=.40&&
  Number(b.tradeCount)>=8&&flowTotal>=500;
 const q=quote;
 const quoteFresh=!!(q&&Number.isSafeInteger(q.receivedAt)&&q.receivedAt<=now&&
  now-q.receivedAt<=1500&&finite(q.bid)&&finite(q.ask)&&q.bid>0&&q.ask>=q.bid);
 const spread=quoteFresh&&finite(q.spreadBps)?q.spreadBps:null;
 const quoteOK=quoteFresh&&spread!==null&&spread<=18;
 const side=bias.side===1&&priceLong&&flowLong&&quoteOK?1:
  bias.side===-1&&priceShort&&flowShort&&quoteOK?-1:0;
 let reason="10S_SETUP_NOT_CONFIRMED";
 if(!quoteFresh)reason="WAIT_FOR_FRESH_SPOT_QUOTE";
 else if(spread===null||spread>18)reason="10S_SPREAD_GATE";
 else if(bias.side===1&&!priceLong)reason="10S_LONG_PRICE_RECLAIM_NOT_CONFIRMED";
 else if(bias.side===-1&&!priceShort)reason="10S_SHORT_PRICE_RECLAIM_NOT_CONFIRMED";
 else if(bias.side===1&&!flowLong)reason="10S_BUY_FLOW_NOT_CONFIRMED";
 else if(bias.side===-1&&!flowShort)reason="10S_SELL_FLOW_NOT_CONFIRMED";
 else if(side)reason=side===1?"V4_10S_LONG_SHADOW_SIGNAL":"V4_10S_SHORT_SHADOW_SIGNAL";
 return {...base,side,
  policy:side===1?"V4_10S_REGIME_PULLBACK_LONG":side===-1?"V4_10S_REGIME_PULLBACK_SHORT":null,
  reason,bias:bias.reason,contextAt:bias.candleAt,
  microBarAt:b.time,close:b.close,atr10s:vol[i],
  spreadBps:spread,quoteAgeMs:quoteFresh?now-q.receivedAt:null,
  quoteSource:q?.source??"UNKNOWN_QUOTE_SOURCE",
  closeLocation:round(closeLocation,3),buySharePct:round(buyShare===null?null:buyShare*100,2),
  quoteVolumeUSDT:round(flowTotal,2),tradeCount:Number(b.tradeCount)||0,
  evidence:{priceLong,priceShort,flowLong,flowShort,quoteOK},
  note:"Independent 10-second signal hypothesis. It does not reopen either blocked primary V4 LONG policy and is not a saved paper fill."};
}
export function v4TenSecondResearchSnapshot(state){
 const rows=Object.entries(state?.latestByCoin??{}).map(([coin,row])=>({coin,...row}));
 return {mode:"V4_10_SECOND_MICRO_ENTRY_RESEARCH",
  id:V4_TEN_SECOND_RESEARCH_ID,asOf:state?.asOf??null,
  timeframe:"10s trigger + completed 30m regime",
  marketsConfigured:state?.marketsConfigured??0,
  marketsWithContext:state?.marketsWithContext??0,
  barsScanned:state?.barsScanned??0,
  longSignals:state?.longSignals??0,shortSignals:state?.shortSignals??0,
  latestSignals:rows.filter(x=>x.side!==0).sort((a,b)=>
   String(b.checkedAt).localeCompare(String(a.checkedAt))).slice(0,20),
  latestByCoin:state?.latestByCoin??{},
  entriesEnabled:false,paperEntriesCreated:false,ledgerModified:false,
  paperOnly:true,realOrders:false,autoPromotion:false,
  note:"10-second bars are built from actual Spot aggTrade prints. Only contiguous completed buckets are evaluated. New LONG research is kept separate from the primary V4 LONG loss guard."};
}
