// Read-only Spot best bid/ask and quote freshness; NEVER use old quotes for fills.
import {quoteIsFresh} from "./spot-quotes.js";
export function spotMarketQuoteSnapshot(coins,quotes,at=Date.now()){
 const rows={},qualityByCoin={},counts={fresh:0,staleUnder10s:0,stale10To60s:0,
  staleOver60s:0,notObserved:0,invalid:0};
 for(const c of coins){
  const q=quotes?.get?.(c);
  const receiptOK=Number.isSafeInteger(q?.receivedAt)&&q.receivedAt>0&&
    Number.isFinite(new Date(q.receivedAt).getTime());
  const age=receiptOK?at-q.receivedAt:null;
  let state="NOT_OBSERVED";
  if(q){
   if(q.coin!==c||q.symbol!==c+"USDT"||
     !Number.isFinite(q.bid)||!Number.isFinite(q.ask)||!(q.bid>0&&q.ask>=q.bid)||
     age===null||age<0)state="INVALID_QUOTE_OR_TIME";
   else if(quoteIsFresh(q,at,1500))state="FRESH";
   else if(age<10000)state="STALE_UNDER_10S";
   else if(age<60000)state="STALE_10_TO_60S";
   else state="STALE_OVER_60S";
  }
  const bucket={FRESH:"fresh",STALE_UNDER_10S:"staleUnder10s",
   STALE_10_TO_60S:"stale10To60s",STALE_OVER_60S:"staleOver60s",
   NOT_OBSERVED:"notObserved",INVALID_QUOTE_OR_TIME:"invalid"}[state];
  counts[bucket]++;
  const good=state==="FRESH";
  qualityByCoin[c]={state,ageMs:age!==null&&age>=0?age:null,
   lastReceivedAt:age!==null&&age>=0?new Date(q.receivedAt).toISOString():null,
   priceIsCurrent:good,quoteIsBrokerFill:false};
  rows[c]=good?{
   coin:c,bid:q.bid,ask:q.ask,ageMs:age,receivedAt:q.receivedAt,
   spreadBps:Number.isFinite(q.spreadBps)?Math.round(q.spreadBps*100)/100:null,
   fresh:true,source:"BINANCE_SPOT_BOOK_TICKER_LOCAL_RECEIPT",
   indicativeMid:(q.bid+q.ask)/2,notAnExecution:true
  }:null;
 }
 return {mode:"READ_ONLY_SPOT_BEST_BID_ASK",paperOnly:true,liveOrders:false,
  asOf:new Date(at).toISOString(),markets:coins.length,fresh:counts.fresh,
  strictFreshMs:1500,coverage:counts,qualityByCoin,quotes:rows,
  disclaimer:"Local receipt times only, not exchange timestamps. The 1.5-second execution gate is NOT relaxed. Stale markets are monitored, their bid/ask withheld, and no real fill is assumed."};
}
