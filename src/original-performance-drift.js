// Retrospective, READ-ONLY comparison against a recorded historical Original
// checkpoint. All numbers come from the SAVED paper ledgers, never invented
// entries or reconstructed fills. A checkpoint is MATCHED only when both its
// retained trade count and retained net agree with the external snapshot.
const REFERENCE=Object.freeze({
 at:"2026-11-15T13:01:15.000Z",closed:177,netUSDT:73.042
});
const round=n=>Number.isFinite(n)?Math.round(n*1000)/1000:null;
const sum=items=>items.reduce((n,t)=>n+t.netPnl,0);
function tally(items){
 const result={count:items.length,netUSDT:round(sum(items)),wins:0,losses:0,
  stops:0,targets:0,missingCostFields:0,byDirection:{LONG:{count:0,netUSDT:0},SHORT:{count:0,netUSDT:0}},
  byExecutionSource:{},byCoin:[]};
 const coins=new Map();
 for(const t of items){
  if(t.netPnl>0)result.wins++;else if(t.netPnl<0)result.losses++;
  const reason=String(t.reason??"").toUpperCase();
  if(reason.includes("STOP")||reason.includes("TRAIL"))result.stops++;
  if(reason.includes("TARGET"))result.targets++;
  if(!Number.isFinite(t.entryFee)||!Number.isFinite(t.exitFee))result.missingCostFields++;
  const dir=t.side==="LONG"?"LONG":t.side==="SHORT"?"SHORT":null;
  if(dir){result.byDirection[dir].count++;result.byDirection[dir].netUSDT+=t.netPnl;}
  // Saved quote-driven exits are stamped BINANCE_SPOT_BEST_BID_ASK,
  // not OBSERVED_SPOT_BOOK (that value identifies the saved entry).
  // Do not silently classify quote exits as unknown.
  const source=t.entryExecutionSource==="OBSERVED_SPOT_BOOK"?
   t.executionSource==="BINANCE_SPOT_BEST_BID_ASK"?"BOTH_OBSERVED_QUOTES":
   t.executionSource==="CLOSED_SPOT_OHLC_FALLBACK"?"OBSERVED_ENTRY_CANDLE_EXIT":
    "OBSERVED_ENTRY_EXIT_SOURCE_UNKNOWN":
   t.entryExecutionSource==="LEGACY_OR_UNVERIFIED_ENTRY"?
    t.executionSource==="BINANCE_SPOT_BEST_BID_ASK"?
     "UNVERIFIED_ENTRY_OBSERVED_EXIT":
    t.executionSource==="CLOSED_SPOT_OHLC_FALLBACK"?
     "UNVERIFIED_ENTRY_CANDLE_EXIT":"ENTRY_NOT_VERIFIED":
    "ENTRY_SOURCE_NOT_RECORDED";
  result.byExecutionSource[source]=(result.byExecutionSource[source]??0)+1;
  let item=coins.get(t.coin);if(!item){item={coin:t.coin,count:0,netUSDT:0,stops:0};coins.set(t.coin,item);}
  item.count++;item.netUSDT+=t.netPnl;if(reason.includes("STOP"))item.stops++;
 }
 result.byDirection.LONG.netUSDT=round(result.byDirection.LONG.netUSDT);
 result.byDirection.SHORT.netUSDT=round(result.byDirection.SHORT.netUSDT);
 result.byCoin=[...coins.values()].map(x=>({...x,netUSDT:round(x.netUSDT)}))
  .sort((a,b)=>a.netUSDT-b.netUSDT||a.coin.localeCompare(b.coin));
 return result;
}
export function originalPerformanceDrift(state,reference=REFERENCE){
 const stored=[];
 let bookNet=0,invalid=0,open=0,excluded=0;
 for(const [coin,profile] of Object.entries(state?.coins??{})){
  if(profile?.enabled!==true||["SUI","NIGHT","XAU","XAG","TON"].includes(coin))continue;
  const book=state?.paper?.[coin];
  if(!book){excluded++;continue;}
  if(book.position)open++;
  const realized=Number(book.realizedEquity)-Number(book.capital??1000);
  if(Number.isFinite(realized))bookNet+=realized;
  for(const tr of book.trades??[]){
   const net=tr?.netPnl,at=Date.parse(String(tr?.exitTime??""));
   if(typeof net!=="number"||!Number.isFinite(net)||!Number.isFinite(at)){invalid++;continue;}
   stored.push({coin,side:tr.side,reason:tr.reason,netPnl:net,exitAt:at,
    entryFee:tr.entryFee,exitFee:tr.exitFee,
    entryExecutionSource:tr.entryExecutionSource,executionSource:tr.executionSource});
  }
 }
 stored.sort((a,b)=>a.exitAt-b.exitAt||a.coin.localeCompare(b.coin));
 const checkpointAt=Date.parse(reference.at);
 if(!Number.isFinite(checkpointAt)||!Number.isSafeInteger(reference.closed)||
  !Number.isFinite(reference.netUSDT))throw Error("Invalid read-only checkpoint");
 const earlier=stored.filter(x=>x.exitAt<=checkpointAt),later=stored.filter(x=>x.exitAt>checkpointAt);
 const old=tally(earlier),recent=tally(later),total=tally(stored);
 // Exit timestamps can disagree with the journal snapshot boundary.
 // Independently compare the FIRST N saved exits in chronological order.
 const bySavedCountOld=tally(stored.slice(0,reference.closed));
 const bySavedCountNew=tally(stored.slice(reference.closed));
 const equityMatch=invalid===0&&Math.abs(total.netUSDT-bookNet)<0.05;
 const timestampMatch=equityMatch&&old.count===reference.closed&&
  Math.abs(old.netUSDT-reference.netUSDT)<0.05;
 const countOrderMatch=equityMatch&&stored.length>=reference.closed&&
  bySavedCountOld.count===reference.closed&&
  Math.abs(bySavedCountOld.netUSDT-reference.netUSDT)<0.05;
 const checkpointMatch=timestampMatch||countOrderMatch;
 // Show the ACTUAL retained trades between the timestamp boundary and the
 // first-N saved-exit boundary. These records are NOT proof of missing fills.
 const datedCount=earlier.length,countBound=Math.min(reference.closed,stored.length);
 const low=Math.min(datedCount,countBound),high=Math.max(datedCount,countBound);
 const edgeRows=stored.slice(low,high),MAX_EDGE_ROWS=15;
 const forensics={
  mode:"READ_ONLY_RETAINED_CHECKPOINT_BOUNDARY",
  referenceClosed:reference.closed,referenceNetUSDT:reference.netUSDT,
  referenceAt:reference.at,
  retainedExits:stored.length,retainedBeforeDate:datedCount,
  retainedBeforeDateNetUSDT:old.netUSDT,
  checkpointCountDifference:reference.closed-datedCount,
  timestampNetVsReferenceUSDT:round(old.netUSDT-reference.netUSDT),
  countPrefixAvailable:stored.length>=reference.closed,
  countPrefixNetUSDT:stored.length>=reference.closed?bySavedCountOld.netUSDT:null,
  countPrefixNetVsReferenceUSDT:stored.length>=reference.closed?
   round(bySavedCountOld.netUSDT-reference.netUSDT):null,
  boundaryMeaning:stored.length<reference.closed?
   "REFERENCE_COUNT_EXCEEDS_AVAILABLE_RETAINED_EXITS":
   reference.closed>datedCount?
    "ROWS_AFTER_CHECKPOINT_DATE_IN_FIRST_N_RETAINED_EXITS":
   reference.closed<datedCount?
    "ROWS_BEFORE_CHECKPOINT_DATE_OUTSIDE_FIRST_N_RETAINED_EXITS":
    "COUNT_BOUNDARIES_ALIGN",
  boundaryRowsTotal:high-low,boundaryRowsTruncated:edgeRows.length>MAX_EDGE_ROWS,
  boundaryRows:edgeRows.slice(0,MAX_EDGE_ROWS).map(t=>({
   coin:t.coin,side:t.side,exitTime:new Date(t.exitAt).toISOString(),
   reason:t.reason,netPnlUSDT:round(t.netPnl),
   quoteEvidence:t.entryExecutionSource==="OBSERVED_SPOT_BOOK"&&
    t.executionSource==="BINANCE_SPOT_BEST_BID_ASK"?
     "BOTH_SIDES_OBSERVED_QUOTES":"INCOMPLETE_QUOTE_EVIDENCE"
  })),
  boundaryNetUSDT:round(sum(edgeRows)),
  exactCheckpointMatch:checkpointMatch,
  warning:"Boundary records are already RETAINED trades, not missing trades or fabricated fills. A count gap cannot establish which entries the old external snapshot included, nor prove a software update caused losses."
 };
 return {mode:"READ_ONLY_ORIGINAL_PAPER_PERFORMANCE_DRIFT",
  at:new Date().toISOString(),checkpoint:reference,
  evidence:"RETAINED_SAVED_ORIGINAL_FORWARD_PAPER_EXITS_ONLY",
  currentSavedNetUSDT:round(bookNet),currentOpen:open,
  checkpointForensics:forensics,
  retained:total,checkpointRetained:checkpointMatch&&countOrderMatch?
    bySavedCountOld:old,
  afterCheckpoint:checkpointMatch&&countOrderMatch?bySavedCountNew:recent,
  timestampCohort:{before:old,after:recent,matched:timestampMatch},
  countOrderedCohort:{before:bySavedCountOld,after:bySavedCountNew,matched:countOrderMatch},
  comparisonMethod:timestampMatch?"EXACT_EXIT_TIMESTAMP_AND_EQUITY":
   countOrderMatch?"SAVED_TRADE_COUNT_AND_EQUITY_NOT_TIMESTAMP":"NO_EXACT_COHORT_MATCH",
  independentLedgerEquityMatched:equityMatch,
  exactCheckpointReconciled:checkpointMatch,
  excludedBooks:excluded,invalidTradeRows:invalid,
  comparisonStatus:timestampMatch?"SAVED_CHECKPOINT_MATCH":
    countOrderMatch?"SAVED_CHECKPOINT_MATCH_BY_TRADE_COUNT_NOT_EXIT_TIME":
    !equityMatch?"RETAINED_EXITS_DO_NOT_RECONCILE_TO_LEDGER_EQUITY":
    "CHECKPOINT_DOES_NOT_MATCH_RETAINED_HISTORY",
  canAttributeNewLossesToCodeChange:false,
  autoChangeStrategy:false,liveOrders:false,paperOnly:true,
  warning:"A later P&L decline is not evidence that a code release caused losses. Trade-count-ordered cohorts are explicitly labeled and cannot substitute for matching actual exit timestamps. Compare independent trade cohorts and quote-source evidence, then test changes only on separate forward paper. Missing verified fills, funding, borrow, spread and changing market regime limit causality. No existing position or strategy was changed."};
}
