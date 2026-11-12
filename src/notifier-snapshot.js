import {COINS,NON_BINANCE,INTERVAL_MS} from "./config.js";

/** Compact, authenticated, read-only view of existing paper ledgers for notifications. */
export function buildNotifierSnapshot(state){
  const coins=COINS.filter(coin=>!NON_BINANCE.has(coin)&&state.coins?.[coin]?.enabled===true);
  const books={};
  for(const coin of coins){
    const b=state.paper?.[coin]??{},profile=state.coins[coin];
    const side=Number(b.pendingSignal),signalAt=Number(b.pendingSignalTime);
    const interval=INTERVAL_MS[profile.timeframe];
    const eligibleAt=[-1,1].includes(side)&&Number.isSafeInteger(signalAt)&&signalAt>0&&interval?
      new Date(signalAt+interval).toISOString():null;
    const pending=b.pending??(!b.position&&eligibleAt?{
      side:side===1?"LONG":"SHORT",
      signalAt:new Date(signalAt).toISOString(),
      eligibleAt,expiresAt:new Date(signalAt+2*interval).toISOString(),
      source:"SAVED_CLOSED_CANDLE_SIGNAL_NOT_EXECUTED"
    }:null);
    books[coin]={
      position:b.position??null,
      pending,
      trades:Array.isArray(b.trades)?b.trades.slice(-100):[],
      events:Array.isArray(b.events)?b.events.slice(-120):[],
      lastScanAt:b.lastScanAt??null
    };
  }
  return {mode:"PAPER_ONLY",liveOrderIntegration:false,
    source:"AUTHENTICATED_SAVED_PAPER_LEDGERS",coins,
    profiles:Object.fromEntries(coins.map(c=>[c,state.coins[c]])),books,errors:[]};
}
