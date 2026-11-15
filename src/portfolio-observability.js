import {COINS,NON_BINANCE} from "./config.js";

/** Summarize SAVED paper ledgers only. No network, trade action, risk change or synthetic marks. */
export function paperPortfolioSnapshot(state,now=Date.now()){
 // SUI and NIGHT trade only in their own dedicated 4H PAPER ledgers. The
  // retired SUI Original book remains stored, but is not an active scanner.
  const active=COINS.filter(c=>!NON_BINANCE.has(c)&&c!=="SUI"&&c!=="NIGHT"&&
   state.coins?.[c]?.enabled===true);
 const open=[],pending=[];let closed=0,realizedDelta=0,ledgerCount=0,unknownEquity=0;
 const scanAges=[];
 for(const coin of active){
  const book=state.paper?.[coin];if(!book)continue;
  ledgerCount++;
  closed+=(book.trades??[]).length;
  if(Number.isFinite(book.realizedEquity))realizedDelta+=book.realizedEquity-1000;
  else unknownEquity++;
  const scan=Date.parse(book.lastScanAt??"");
  if(Number.isFinite(scan))scanAges.push(now-scan);
  const p=book.position;
  if(p){
   open.push({coin,side:p.side===1?"LONG":p.side===-1?"SHORT":"UNKNOWN",
    entry:p.entry,stop:p.stop,target:p.target,targetActive:p.exitMode!=="atr_trail",
    exitMode:p.exitMode??"fixed",trailArmed:!!p.trailActive,
    lastEntryAt:p.entryTime?new Date(p.entryTime).toISOString():null,
    riskDistance:p.riskDistance??null});
  }else if([-1,1].includes(Number(book.pendingSignal))){
   pending.push({coin,side:Number(book.pendingSignal)===1?"LONG":"SHORT",
    source:"SAVED_PENDING_CLOSED_CANDLE_SIGNAL",
    signalTime:book.pendingSignalTime??null});
  }
 }
 return {at:new Date(now).toISOString(),mode:"READ_ONLY_SAVED_PAPER_PORTFOLIO",
   paperOnly:true,activeMarkets:active.length,existingLedgers:ledgerCount,
   closedTradeRecords:closed,simulatedRealizedDelta:Math.round(realizedDelta*100)/100,
   unknownEquityCount:unknownEquity,openCount:open.length,
   atrTrailPositions:open.filter(x=>x.exitMode==="atr_trail").length,
   trailArmedCount:open.filter(x=>x.trailArmed).length,pendingCount:pending.length,
   oldestRecordedScanAgeSeconds:scanAges.length?Math.max(0,Math.round(Math.max(...scanAges)/1000)):null,
   open,pending,
   warnings:["No broker fills or live orders. Positions represent saved simulated ledgers.",
    "Historical candle fallback fills and spot short simulations do not prove futures execution.",
    "No unrealized quote marking is computed by this read-only snapshot."]};
}
