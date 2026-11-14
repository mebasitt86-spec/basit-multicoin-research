// Saved paper exits only; no data inferred from candles, no live broker orders.
const date=x=>{const t=typeof x==="number"?x:Date.parse(x??"");return Number.isFinite(t)&&t>0?t:0;};
// Missing or blank values must remain unknown, never silently become a zero P&L.
const safe=x=>x==null||(typeof x==="string"&&!x.trim())?null:
 Number.isFinite(Number(x))?Number(x):null;
export function savedTradeHistory(base,challenger,suiForward=null,nightForward=null){
 const activeSui=!!suiForward,activeNight=!!nightForward;
 const trades=[],count={baseline:0,challenger:0,
  ...(activeSui?{sui_volume_4h:0}:{}),...(activeNight?{night_volume_4h:0}:{})};
 const add=(engine,coin,book)=>{
  for(const t of (Array.isArray(book?.trades)?book.trades:[])){
   count[engine]++;
   trades.push({engine,coin,side:t.side??"UNSPECIFIED",
    strategyEra:engine==="sui_volume_4h"?"ACTIVE_SUI_4H_VOLUME_PAPER":
      engine==="night_volume_4h"?"EXPERIMENTAL_NIGHT_4H_FORWARD_ONLY":"OTHER_SAVED_PAPER",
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
 // Disabled scanner does NOT mean the saved history was deleted.
 // Include retained closed paper exits from previously enabled markets,
 // but never resurrect the archived SUI/NIGHT original engines.
 for(const [coin,p] of Object.entries(base?.paper??{}))
  if(coin!=="SUI"&&coin!=="NIGHT"&&base?.coins?.[coin])add("baseline",coin,p);
 for(const [coin,c] of Object.entries(challenger?.coins??{}))
  if(coin!=="SUI"&&coin!=="NIGHT"&&base?.coins?.[coin])add("challenger",coin,c.book);
 const activeBook=suiForward?.state?.book??null;
 if(activeSui&&activeBook)add("sui_volume_4h","SUI",activeBook);
 if(activeNight&&nightForward?.state?.book)add("night_volume_4h","NIGHT",nightForward.state.book);
 trades.sort((x,y)=>date(y.exitAt)-date(x.exitAt)||x.coin.localeCompare(y.coin));
 return {mode:"READ_ONLY_COMPLETE_SAVED_PAPER_EXIT_HISTORY",paperOnly:true,liveOrders:false,
  at:new Date().toISOString(),total:trades.length,counts:count,trades,
  ...(activeNight?{nightStrategyHistory:{
    activeForwardTrades:trades.filter(t=>t.coin==="NIGHT"&&t.engine==="night_volume_4h").length,
    trainingApproved:false,qualified:false,forwardOnly:true,
    note:"NIGHT historical TRAIN failed. Saved forward experiments only; no old engine trades included."
  }}:{}),
  ...(activeSui?{suiStrategyHistory:{
    activeVolume4h:trades.filter(t=>t.coin==="SUI"&&t.engine==="sui_volume_4h").length,
    activeModelOnly:true,
    note:"Only actual saved SUI 4h forward paper exits are included. Backtest is available separately."
  }}:{}),
  warning:"Saved simulated exits from active AND now-disabled scanner markets remain visible. Disabled scanners are never reactivated by these read-only history responses. SUI/NIGHT old models remain separate archives. If storage rotated old trades, earlier records are not reconstructed or fabricated."};
}

// Read-only, isolated SUI ARCHIVE of original/challenger SAVED closed trades.
// These engines are no longer active and must never supply open positions or signals.
export function archivedSuiTradeHistory(originalBook,challengerBook){
 const rows=[];
 for(const [engine,book] of [["sui_legacy_baseline",originalBook],
   ["sui_legacy_challenger",challengerBook]]){
  for(const t of Array.isArray(book?.trades)?book.trades:[]){
   const entered=date(t?.entryTime),exited=date(t?.exitTime);
   if(!entered||!exited||exited<entered||
     !["LONG","SHORT",1,-1].includes(t?.side))continue;
   rows.push({engine,coin:"SUI",strategyEra:"ARCHIVED_SUI_PAPER_READ_ONLY",
    savedTimeframe:t.timeframe??book.timeframe??null,
    side:t.side===1?"LONG":t.side===-1?"SHORT":t.side,
    entryAt:new Date(entered).toISOString(),exitAt:new Date(exited).toISOString(),
    entryPrice:safe(t.entryPrice),exitPrice:safe(t.exitPrice),
    quantity:safe(t.qty),netPnl:safe(t.netPnl),
    reason:t.reason??"UNSPECIFIED",exitMode:t.exitMode??null,
    executionSource:t.executionSource??"LEGACY_UNVERIFIED",
    simulated:true,archiveOnly:true,liveOrders:false});
  }
 }
 rows.sort((a,b)=>date(b.exitAt)-date(a.exitAt));
 return {mode:"READ_ONLY_ARCHIVED_SUI_CLOSED_PAPER_EXITS",paperOnly:true,
  archiveOnly:true,liveOrders:false,total:rows.length,
  original:rows.filter(t=>t.engine==="sui_legacy_baseline").length,
  challenger:rows.filter(t=>t.engine==="sui_legacy_challenger").length,trades:rows,
  warning:"Previous SUI paper strategy records are archived and no longer traded. Never combined with new SUI 4h forward performance. Records unavailable due to past retention cannot be invented."};
}
