// Read-only best bid/ask snapshot for terminal watchlists; no mid-price fills.
import {quoteIsFresh} from "./spot-quotes.js";
export function spotMarketQuoteSnapshot(coins,quotes,at=Date.now()){
 const rows={};
 for(const c of coins){
  const q=quotes?.get?.(c);
  const good=quoteIsFresh(q,at,1500)&&q.coin===c&&q.symbol===c+"USDT";
  rows[c]=good?{
   coin:c,bid:q.bid,ask:q.ask,ageMs:at-q.receivedAt,receivedAt:q.receivedAt,
   spreadBps:Number.isFinite(q.spreadBps)?Math.round(q.spreadBps*100)/100:null,
   fresh:true,source:"BINANCE_SPOT_BOOK_TICKER_LOCAL_RECEIPT",
   indicativeMid:(q.bid+q.ask)/2,
   notAnExecution:true
  }:null;
 }
 return {mode:"READ_ONLY_SPOT_BEST_BID_ASK",paperOnly:true,liveOrders:false,
  asOf:new Date(at).toISOString(),markets:coins.length,
  fresh:Object.values(rows).filter(Boolean).length,quotes:rows,
  disclaimer:"Observed Binance Spot best bid/ask with LOCAL receipt timestamps. Neither the indicative mid nor top of book guarantees an executable paper or futures fill."};
}
