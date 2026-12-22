// Independent 1m pullback + 10s Spot-flow confirmation challenger.
// The 1m OHLC bars are built only from six contiguous completed 10s aggTrade bars.
// This module creates signals only; it never touches the primary V4 ledger.
import {ema,atr,rsi} from "./indicators.js";

export const V4_ONE_MINUTE_PULLBACK_ID="V4_30M_REGIME_1M_PULLBACK_10S_CONFIRM_20261219";
export const V4_1M_DATA_INTEGRITY_REVISION="V4_1M_CONTIGUOUS_TRIGGER_20261222";
const STEP_30=1800000,STEP_1M=60000,STEP_10=10000;
const finite=Number.isFinite,round=(x,d=4)=>finite(x)?Number(x.toFixed(d)):null;

// Indicator warmups must never bridge missing/invalid buckets. Keep only the
// newest contiguous, completed suffix; do not fill gaps or change full feeds.
export function contiguousCompletedPriceBars(rows,step,now){
 if(!Array.isArray(rows)||!Number.isSafeInteger(now)||!Number.isSafeInteger(step)||step<=0)return [];
 let start=rows.length;
 for(let i=rows.length-1;i>=0;i--){
  const b=rows[i];
  if(!Number.isSafeInteger(b?.time)||b.time%step!==0||b.time+step>now||
     ![b.open,b.high,b.low,b.close].every(finite)||
     !(b.open>0&&b.low>0&&b.high>=Math.max(b.open,b.close)&&b.low<=Math.min(b.open,b.close))||
     (step===STEP_10&&(b.closeAt!==b.time+step||b.complete===false||
       !finite(b.volume)||b.volume<0))||
     (i<rows.length-1&&rows[i+1].time-b.time!==step))break;
  start=i;
 }
 return rows.slice(start);
}

function validBars(rows,step,min,now){
 if(!Array.isArray(rows)||rows.length<min)return false;
 const selected=rows.slice(-min);
 return selected.every((b,i)=>Number.isSafeInteger(b?.time)&&
  b.time%step===0&&b.time+step<=now&&
  [b.open,b.high,b.low,b.close].every(finite)&&
  b.open>0&&b.low>0&&b.high>=Math.max(b.open,b.close)&&
  b.low<=Math.min(b.open,b.close)&&
  (i===0||b.time-selected[i-1].time===step));
}

/**
 * Build real 1m OHLCV buckets from six contiguous completed 10s trade bars.
 * Missing 10s buckets are not fabricated; an incomplete minute is discarded.
 */
export function aggregateOneMinuteBars(microBars,now=Date.now()){
 if(!Array.isArray(microBars)||!Number.isSafeInteger(now))return [];
 const groups=new Map();
 for(const b of microBars){
  if(!b||!Number.isSafeInteger(b.time)||b.time%STEP_10!==0||
     !Number.isSafeInteger(b.closeAt)||b.closeAt!==b.time+STEP_10||
     b.closeAt>now||b.complete===false||
     ![b.open,b.high,b.low,b.close,b.volume].every(finite)||
     !(b.open>0&&b.low>0&&b.high>=Math.max(b.open,b.close)&&
       b.low<=Math.min(b.open,b.close)))continue;
  const start=Math.floor(b.time/STEP_1M)*STEP_1M;
  const list=groups.get(start)??[];
  list.push(b);groups.set(start,list);
 }
 const out=[];
 for(const [time,list] of groups){
  list.sort((a,b)=>a.time-b.time);
  if(list.length!==6||list.some((b,i)=>b.time!==time+i*STEP_10))continue;
  const first=list[0],last=list[5];
  if(last.closeAt!==time+STEP_1M||last.closeAt>now)continue;
  out.push({
   time,closeAt:last.closeAt,open:first.open,
   high:Math.max(...list.map(x=>x.high)),
   low:Math.min(...list.map(x=>x.low)),close:last.close,
   volume:list.reduce((n,x)=>n+x.volume,0),
   quoteVolumeUSDT:list.reduce((n,x)=>n+Number(x.quoteVolumeUSDT??0),0),
   buyNotionalUSDT:list.reduce((n,x)=>n+Number(x.buyNotionalUSDT??0),0),
   sellNotionalUSDT:list.reduce((n,x)=>n+Number(x.sellNotionalUSDT??0),0),
   tradeCount:list.reduce((n,x)=>n+Number(x.tradeCount??0),0),
   source:"BINANCE_SPOT_AGGTRADE_6X10S",
   complete:true
  });
 }
 return out.sort((a,b)=>a.time-b.time).slice(-100);
}

function higherTimeframeBias(bars,now){
 if(!validBars(bars,STEP_30,170,now))
  return {side:0,reason:"WAIT_FOR_170_CONTIGUOUS_CLOSED_30M_BARS"};
 if(now>=bars.at(-1).time+2*STEP_30+2500)
  return {side:0,reason:"WAIT_FOR_CURRENT_CLOSED_30M_CONTEXT"};
 const closes=bars.map(b=>b.close),fast=ema(closes,21),
  mid=ema(closes,55),slow=ema(closes,144),i=bars.length-1;
 if(![fast[i],mid[i],slow[i],mid[i-3],slow[i-3]].every(finite))
  return {side:0,reason:"30M_INDICATORS_UNAVAILABLE"};
 const long=fast[i]>mid[i]&&mid[i]>slow[i]&&
  mid[i]>mid[i-3]&&slow[i]>slow[i-3]&&bars[i].close>fast[i];
 const short=fast[i]<mid[i]&&mid[i]<slow[i]&&
  mid[i]<mid[i-3]&&slow[i]<slow[i-3]&&bars[i].close<fast[i];
 return {side:long?1:short?-1:0,
  reason:long?"30M_BULLISH_REGIME":short?"30M_BEARISH_REGIME":"30M_REGIME_NOT_ALIGNED",
  candleAt:bars[i].time,close:bars[i].close,
  ema21:fast[i],ema55:mid[i],ema144:slow[i]};
}

export function v4OneMinutePullbackDecision({
 contextBars,microBars,quote,now=Date.now()
}={}){
 const base={id:V4_ONE_MINUTE_PULLBACK_ID,side:0,policy:null,
  mode:"V4_1M_PULLBACK_PLUS_10S_CONFIRM_RESEARCH",
  timeframe:"30m regime + completed 1m pullback + completed 10s trigger",
  paperOnly:true,realOrders:false,autoPromotion:false};
 const wait=(reason,bias=null,extra={})=>({...base,reason,
  bias:bias?.reason??null,contextAt:bias?.candleAt??null,...extra});
 if(!Number.isSafeInteger(now))return wait("INVALID_CLOCK");
 contextBars=contiguousCompletedPriceBars(contextBars,STEP_30,now);
 microBars=contiguousCompletedPriceBars(microBars,STEP_10,now);
 const bias=higherTimeframeBias(contextBars,now);
 if(!bias.side)return wait(bias.reason,bias);
 if(!Array.isArray(microBars)||microBars.length<40)
  return wait("WAIT_FOR_40_CONTIGUOUS_COMPLETED_10S_BARS",bias);
 const oneMinuteBars=aggregateOneMinuteBars(microBars,now);
 if(!validBars(oneMinuteBars,STEP_1M,26,now))
  return wait("WAIT_FOR_26_CONTIGUOUS_COMPLETED_1M_BARS",bias,{
   oneMinuteBars:oneMinuteBars.length,
   latestOneMinuteAt:oneMinuteBars.at(-1)?.time??null});
 const mi=oneMinuteBars.length-1,mb=oneMinuteBars[mi];
 const setupCloseAt=mb.closeAt;
 const setupAgeMs=now-setupCloseAt;
 if(setupAgeMs<0||setupAgeMs>=STEP_1M)
  return wait("ONE_MINUTE_SETUP_EXPIRED_OR_CLOCK_INVALID",bias,{
   setupBarAt:mb.time,setupCloseAt,setupAgeMs});
 const mc=oneMinuteBars.map(x=>x.close),mFast=ema(mc,9),
  mSlow=ema(mc,21),mAtr=atr(oneMinuteBars,14),mRsi=rsi(mc,14);
 if(![mFast[mi],mSlow[mi],mSlow[mi-3],mAtr[mi],mRsi[mi]].every(finite)||
    !(mAtr[mi]>0))
  return wait("1M_INDICATORS_UNAVAILABLE",bias,{setupBarAt:mb.time});
 const prior=oneMinuteBars.slice(mi-3,mi),prev=oneMinuteBars[mi-1];
 const range1m=mb.high-mb.low;
 if(!(range1m>0))return wait("1M_ZERO_RANGE",bias,{setupBarAt:mb.time});
 const closeLocation1m=(mb.close-mb.low)/range1m;
 const pullbackLong=prior.some(x=>x.low<=mFast[mi-1]+.25*mAtr[mi])&&
  Math.min(...prior.map(x=>x.low))>=mSlow[mi-1]-.85*mAtr[mi];
 const pullbackShort=prior.some(x=>x.high>=mFast[mi-1]-.25*mAtr[mi])&&
  Math.max(...prior.map(x=>x.high))<=mSlow[mi-1]+.85*mAtr[mi];
 const setupLong=bias.side===1&&mFast[mi]>mSlow[mi]&&
  mSlow[mi]>mSlow[mi-3]&&mb.close>mSlow[mi]&&pullbackLong&&
  mb.close>prev.high&&mb.close>mb.open&&closeLocation1m>=.62&&
  mRsi[mi]>=47&&mRsi[mi]<=70;
 const setupShort=bias.side===-1&&mFast[mi]<mSlow[mi]&&
  mSlow[mi]<mSlow[mi-3]&&mb.close<mSlow[mi]&&pullbackShort&&
  mb.close<prev.low&&mb.close<mb.open&&closeLocation1m<=.38&&
  mRsi[mi]>=30&&mRsi[mi]<=53;
 const setupSide=setupLong?1:setupShort?-1:0;
 const microLast=microBars.at(-1);
 if(!validBars(microBars,STEP_10,40,now))
  return wait("WAIT_FOR_40_CONTIGUOUS_COMPLETED_10S_BARS",bias,{
   setupSide,setupBarAt:mb.time,setupCloseAt});
 if(!setupSide)
  return wait("ONE_MINUTE_PULLBACK_NOT_CONFIRMED",bias,{
   setupBarAt:mb.time,setupCloseAt,setupAgeMs,
   ema9:round(mFast[mi],6),ema21:round(mSlow[mi],6),
   atr1m:round(mAtr[mi],6),rsi1m:round(mRsi[mi],2),
   pullbackLong,pullbackShort,closeLocation1m:round(closeLocation1m,3)});
 if(microLast.time<setupCloseAt||microLast.time>=setupCloseAt+STEP_1M)
  return wait("WAIT_FOR_FRESH_10S_CONFIRMATION_WINDOW",bias,{
   setupSide,setupBarAt:mb.time,setupCloseAt,setupAgeMs,
   microBarAt:microLast.time});
 if(now-(microLast.time+STEP_10)>=STEP_10)
  return wait("WAIT_FOR_CURRENT_COMPLETED_10S_BAR",bias,{
   setupSide,setupBarAt:mb.time,setupCloseAt,setupAgeMs,
   microBarAt:microLast.time,triggerAgeMs:now-(microLast.time+STEP_10)});
 const closes10=microBars.map(x=>x.close),fast10=ema(closes10,9),
  slow10=ema(closes10,21),vol10=atr(microBars,14),ii=microBars.length-1;
 if(![fast10[ii],slow10[ii],slow10[ii-3],vol10[ii]].every(finite)||
    !(vol10[ii]>0))
  return wait("10S_INDICATORS_UNAVAILABLE",bias,{
   setupSide,setupBarAt:mb.time,setupCloseAt});
 const prior10=microBars.slice(ii-3,ii),b10=microBars[ii],
  range10=b10.high-b10.low;
 if(!(range10>0))return wait("10S_ZERO_RANGE",bias,{
  setupSide,setupBarAt:mb.time,setupCloseAt});
 const closeLocation10=(b10.close-b10.low)/range10;
 const previousHigh=Math.max(...prior10.map(x=>x.high));
 const previousLow=Math.min(...prior10.map(x=>x.low));
 const priceLong=setupSide===1&&b10.close>b10.open&&
  b10.close>previousHigh&&closeLocation10>=.62&&
  fast10[ii]>slow10[ii]&&slow10[ii]>slow10[ii-3];
 const priceShort=setupSide===-1&&b10.close<b10.open&&
  b10.close<previousLow&&closeLocation10<=.38&&
  fast10[ii]<slow10[ii]&&slow10[ii]<slow10[ii-3];
 const flowTotal=Number(b10.buyNotionalUSDT??0)+Number(b10.sellNotionalUSDT??0);
 const buyShare=flowTotal>0?Number(b10.buyNotionalUSDT??0)/flowTotal:null;
 const flowLong=Number.isFinite(buyShare)&&buyShare>=.60&&
  Number(b10.tradeCount)>=8&&flowTotal>=500;
 const flowShort=Number.isFinite(buyShare)&&buyShare<=.40&&
  Number(b10.tradeCount)>=8&&flowTotal>=500;
 const quoteFresh=!!(quote&&typeof quote.source==="string"&&
  quote.source.startsWith("BINANCE_SPOT_")&&
  Number.isSafeInteger(quote.receivedAt)&&quote.receivedAt<=now&&
  now-quote.receivedAt>=0&&now-quote.receivedAt<=1500&&
  finite(quote.bid)&&finite(quote.ask)&&quote.bid>0&&quote.ask>=quote.bid);
 const spread=quoteFresh&&finite(quote.spreadBps)?quote.spreadBps:null;
 const quoteOK=quoteFresh&&spread!==null&&spread>=0&&spread<=18;
 const side=setupSide===1&&priceLong&&flowLong&&quoteOK?1:
  setupSide===-1&&priceShort&&flowShort&&quoteOK?-1:0;
 let reason="10S_CONFIRMATION_NOT_COMPLETE";
 if(!priceLong&&!priceShort)reason="WAIT_FOR_10S_PRICE_RECLAIM";
 else if(setupSide===1&&!flowLong)reason="WAIT_FOR_10S_BUY_FLOW";
 else if(setupSide===-1&&!flowShort)reason="WAIT_FOR_10S_SELL_FLOW";
 else if(!quoteFresh)reason="WAIT_FOR_FRESH_BINANCE_SPOT_QUOTE";
 else if(!quoteOK)reason="10S_SPREAD_GATE";
 else if(side===1)reason="V4_1M_PULLBACK_10S_LONG_SIGNAL";
 else if(side===-1)reason="V4_1M_PULLBACK_10S_SHORT_SIGNAL";
 return {...base,side,
  dataIntegrityRevision:V4_1M_DATA_INTEGRITY_REVISION,
  contextContiguousBars:contextBars.length,microContiguousBars:microBars.length,
  triggerAgeMs:now-(b10.time+STEP_10),
  policy:side===1?"V4_1M_PULLBACK_LONG":side===-1?"V4_1M_PULLBACK_SHORT":null,
  reason,bias:bias.reason,contextAt:bias.candleAt,
  setupBarAt:mb.time,setupCloseAt,setupAgeMs,
  microBarAt:b10.time,close10s:b10.close,
  atr1m:mAtr[mi],atr10s:vol10[ii],
  stopDistance:Math.max(1.25*mAtr[mi],.40*atr(contextBars,14).at(-1),
    4*vol10[ii],(quote?.ask??b10.close)*.0035),
  spreadBps:spread,quoteAgeMs:quoteFresh?now-quote.receivedAt:null,
  quoteSource:quote?.source??"UNKNOWN_QUOTE_SOURCE",
  closeLocation1m:round(closeLocation1m,3),
  closeLocation10s:round(closeLocation10,3),
  buySharePct:round(buyShare===null?null:buyShare*100,2),
  quoteVolumeUSDT:round(flowTotal,2),tradeCount:Number(b10.tradeCount)||0,
  ema9_1m:round(mFast[mi],6),ema21_1m:round(mSlow[mi],6),
  rsi1m:round(mRsi[mi],2),
  evidence:{pullbackLong,pullbackShort,setupLong,setupShort,
   priceLong,priceShort,flowLong,flowShort,quoteOK},
  note:"Independent paper challenger only. 1m candles are assembled from six real contiguous 10s Spot aggTrade buckets; trigger requires a later completed 10s price-and-flow confirmation. No live orders."};
}

export function v4OneMinutePullbackResearchSnapshot(state){
 const rows=Object.entries(state?.latestByCoin??{}).map(([coin,row])=>({coin,...row}));
 return {mode:"V4_1M_PULLBACK_PLUS_10S_CONFIRM_RESEARCH",
  id:V4_ONE_MINUTE_PULLBACK_ID,asOf:state?.asOf??null,
  timeframe:"30m regime + completed 1m pullback + completed 10s price/flow trigger",
  marketsConfigured:state?.marketsConfigured??0,
  marketsWithContext:state?.marketsWithContext??0,
  barsScanned:state?.barsScanned??0,
  longSignals:state?.longSignals??0,shortSignals:state?.shortSignals??0,
  latestSignals:rows.filter(x=>x.side!==0).sort((a,b)=>
   String(b.checkedAt).localeCompare(String(a.checkedAt))).slice(0,20),
  latestByCoin:state?.latestByCoin??{},
  paperOnly:true,realOrders:false,autoPromotion:false,
  activeV4LedgerModified:false,
  note:"New forward hypothesis, not a profitability claim. Main V4 signal rules and blocked LONG protections remain unchanged."};
}
