// Private authenticated, read-only saved challenger paper feed for Telegram.
// Never mixes original ledger state or authorizes real orders.
import {COINS,NON_BINANCE,INTERVAL_MS} from "./config.js";

export function buildChallengerNotifierSnapshot(state){
 const coins=COINS.filter(c=>!NON_BINANCE.has(c)&&!!state?.coins?.[c]?.book);
 const books={},profiles={};
 for(const coin of coins){
  const row=state.coins[coin],book=row.book,profile=row.profile??{};
  const side=Number(book.pendingSignal),stamp=Number(book.pendingSignalTime);
  const interval=INTERVAL_MS[profile.timeframe];
  const eligibleAt=[-1,1].includes(side)&&Number.isSafeInteger(stamp)&&stamp>0&&interval?
   new Date(stamp+interval).toISOString():null;
  books[coin]={
   position:book.position??null,
   pending:!book.position&&eligibleAt?{
    side:side===1?"LONG":"SHORT",signalAt:new Date(stamp).toISOString(),
    eligibleAt,expiresAt:new Date(stamp+2*interval).toISOString(),
    source:"SAVED_CHALLENGER_CLOSED_CANDLE_UNEXECUTED"
   }:null,
   trades:Array.isArray(book.trades)?book.trades.slice(-100):[],
   events:Array.isArray(book.events)?book.events.slice(-120):[],
   lastScanAt:book.lastScanAt??null
  };
  profiles[coin]={strategy:profile.strategy??null,timeframe:profile.timeframe??null,
   direction:profile.direction??null,exitMode:profile.exitMode??null};
 }
 return {mode:"PAPER_ONLY",engine:"challenger",paperOnly:true,
  liveOrderIntegration:false,canPlaceOrders:false,canModifyLedgers:false,
  source:"SAVED_INDEPENDENT_CHALLENGER_PAPER_LEDGERS",coins,profiles,books,
  note:"Read-only saved challenger books. Separate from original trades. Existing trades are never retroactively announced as new."};
}
