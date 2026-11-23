// Read-only mark of V3's own independent paper ledger, never ORIGINAL P&L.
// Require a fresh observed bid/ask, same coin, enough top-of-book quantity,
// and an acceptable spread. Otherwise show an unpriced open position.
import {quoteIsFresh} from "./spot-quotes.js";
import {validCosts} from "./backtest.js";
const round=n=>Number.isFinite(n)?Math.round(n*1e6)/1e6:null;
export function selectiveV3Mark(coin,position,quote,costs={},now=Date.now()){
 const result={asOf:new Date(now).toISOString(),markStatus:"NOT_PRICED",
  quoteAgeMs:null,netUnrealizedUSDT:null,priceSource:"OBSERVED_SPOT_BOOK",
  paperOnly:true,realOrders:false};
 if(!position)return {...result,markStatus:"NO_OPEN_POSITION"};
 const side=Number(position.side),qty=Number(position.qty),
  entry=Number(position.entry),fee=Number(position.entryFee);
 if(![-1,1].includes(side)||!(qty>0&&entry>0)||
   position.entryFee==null||!Number.isFinite(fee)||fee<0)
  return {...result,markStatus:"INVALID_SAVED_POSITION"};
 if(!quote)return {...result,markStatus:"QUOTE_UNAVAILABLE"};
 if(Number.isSafeInteger(quote.receivedAt))result.quoteAgeMs=now-quote.receivedAt;
 if(quote.coin!==coin||quote.symbol!==coin+"USDT")
  return {...result,markStatus:"WRONG_QUOTE_SYMBOL"};
 if(!quoteIsFresh(quote,now,1500))
  return {...result,markStatus:"STALE_QUOTE"};
 if(!Number.isFinite(quote.spreadBps)||quote.spreadBps<0||
    quote.spreadBps>15)return {...result,markStatus:"WIDE_SPREAD"};
 const depth=side===1?quote.bidQty:quote.askQty;
 if(!Number.isFinite(depth)||depth<qty)
  return {...result,markStatus:"INSUFFICIENT_TOP_BOOK_DEPTH"};
 const c=validCosts(costs),slip=c.slippageBps/10000,exitFeeRate=c.feeBps/10000;
 const observed=side===1?quote.bid:quote.ask;
 const modeledExit=observed*(1-side*slip);
 const exitFee=qty*modeledExit*exitFeeRate;
 const net=side*qty*(modeledExit-entry)-fee-exitFee;
 if(!(modeledExit>0)||!Number.isFinite(net))
  return {...result,markStatus:"INVALID_MARK"};
 return {...result,markStatus:"FRESH_EXECUTABLE_SIDE_ESTIMATE",
  netUnrealizedUSDT:round(net),indicativeExitPrice:modeledExit,
  spreadBps:quote.spreadBps};
}
