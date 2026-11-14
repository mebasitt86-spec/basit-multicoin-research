// Saved paper exits only; no data inferred from candles, no live broker orders.
const date=x=>{const t=typeof x==="number"?x:Date.parse(x??"");return Number.isFinite(t)&&t>0?t:0;};
// Missing or blank values must remain unknown, never silently become a zero P&L.
const safe=x=>x==null||(typeof x==="string"&&!x.trim())?null:
 Number.isFinite(Number(x))?Number(x):null;
export function savedTradeHistory(base,challenger,suiForward=null){
 const activeSui=!!suiForward;
 const trades=[],count={baseline:0,challenger:0,
  ...(activeSui?{sui_volume_4h:0}:{})};
 const add=(engine,coin,book)=>{
  for(const t of (Array.isArray(book?.trades)?book.trades:[])){
   count[engine]++;
   trades.push({engine,coin,side:t.side??"UNSPECIFIED",
    strategyEra:activeSui&&coin==="SUI"?
      (engine==="sui_volume_4h"?"ACTIVE_SUI_4H_VOLUME_PAPER":"ARCHIVED_SUI_LEGACY"):
      "OTHER_SAVED_PAPER",
    savedTimeframe:t.timeframe??book?.timeframe??null,
    entryAt:t.entryTime??null,exitAt:t.exitTime??null,
    entryPrice:safe(t.entryPrice),exitPrice:safe(t.exitPrice),
    quantity:safe(t.qty),netPnl:safe(t.netPnl),
    reason:t.reason??"UNSPECIFIED",exitMode:t.exitMode??null,
    executionSource:t.executionSource??"LEGACY_UNVERIFIED",
    feeAwareRiskSizing:t.feeAwareRiskSizing===true,
    simulated:true});
  }
 };
 for(const [coin,p] of Object.entries(base?.paper??{}))
  if(base?.coins?.[coin]?.enabled||coin==="SUI")add("baseline",coin,p);
 for(const [coin,c] of Object.entries(challenger?.coins??{}))
  if(base?.coins?.[coin]?.enabled||coin==="SUI")add("challenger",coin,c.book);
 const activeBook=suiForward?.state?.book??null;
 if(activeSui&&activeBook)add("sui_volume_4h","SUI",activeBook);
 trades.sort((x,y)=>date(y.exitAt)-date(x.exitAt)||x.coin.localeCompare(y.coin));
 return {mode:"READ_ONLY_COMPLETE_SAVED_PAPER_EXIT_HISTORY",paperOnly:true,liveOrders:false,
  at:new Date().toISOString(),total:trades.length,counts:count,trades,
  ...(activeSui?{suiStrategyHistory:{
    legacyOriginal:trades.filter(t=>t.coin==="SUI"&&t.engine==="baseline").length,
    legacyChallenger:trades.filter(t=>t.coin==="SUI"&&t.engine==="challenger").length,
    activeVolume4h:trades.filter(t=>t.coin==="SUI"&&t.engine==="sui_volume_4h").length,
    oldTradesRetained:true,legacyNewEntriesBlocked:true,
    note:"Old SUI paper trade history is archived, not deleted. New 4h forward trades have separate ledger and costs."
  }}:{}),
  warning:"Saved simulated exits only. If ledger storage rotated old trades before this audit, earlier trades are not reconstructed or fabricated."};
}
