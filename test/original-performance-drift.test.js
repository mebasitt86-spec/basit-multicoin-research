import test from "node:test";
import assert from "node:assert/strict";
import {originalPerformanceDrift} from "../src/original-performance-drift.js";
import {readFile} from "node:fs/promises";

const ref={at:"2026-11-15T13:00:00Z",closed:2,netUSDT:5};
const saved={
 coins:{BTC:{enabled:true},ETH:{enabled:true},SUI:{enabled:true},TON:{enabled:false}},
 paper:{
  BTC:{capital:1000,realizedEquity:997,position:{side:-1},trades:[
   {exitTime:"2026-11-14T10:00:00Z",netPnl:7,side:"SHORT",reason:"TARGET",
    entryFee:.1,exitFee:.1,entryExecutionSource:"OBSERVED_SPOT_BOOK",
    executionSource:"BINANCE_SPOT_BEST_BID_ASK"},
   {exitTime:"2026-11-15T18:00:00Z",netPnl:-10,side:"LONG",reason:"STOP",
    entryFee:.1,exitFee:.1,entryExecutionSource:"OBSERVED_SPOT_BOOK",
    executionSource:"BINANCE_SPOT_BEST_BID_ASK"}]},
  ETH:{capital:1000,realizedEquity:998,position:null,trades:[
   {exitTime:"2026-11-14T11:00:00Z",netPnl:-2,side:"LONG",reason:"STOP",
    entryFee:null,exitFee:.1,entryExecutionSource:"LEGACY_OR_UNVERIFIED_ENTRY",
    executionSource:"CLOSED_SPOT_OHLC_FALLBACK"}]},
  SUI:{capital:1000,realizedEquity:100000,position:null,trades:[
   {exitTime:"2026-11-15T10:00:00Z",netPnl:99000,side:"LONG",reason:"TARGET"}]}
 }
};
test("saved original before/after checkpoint agrees with both count and independent recorded equity",()=>{
 const original=structuredClone(saved),r=originalPerformanceDrift(saved,ref);
 assert.equal(r.mode,"READ_ONLY_ORIGINAL_PAPER_PERFORMANCE_DRIFT");
 assert.equal(r.currentSavedNetUSDT,-5);
 assert.equal(r.currentOpen,1);
 assert.equal(r.retained.count,3);
 assert.equal(r.checkpointRetained.count,2);
 assert.equal(r.checkpointRetained.netUSDT,5);
 assert.equal(r.afterCheckpoint.count,1);
 assert.equal(r.afterCheckpoint.netUSDT,-10);
 assert.equal(r.afterCheckpoint.byDirection.LONG.netUSDT,-10);
 assert.equal(r.afterCheckpoint.stops,1);
 assert.equal(r.checkpointRetained.missingCostFields,1);
 assert.equal(r.checkpointRetained.byExecutionSource.BOTH_OBSERVED_QUOTES,1);
 assert.equal(r.checkpointRetained.byExecutionSource.UNVERIFIED_ENTRY_CANDLE_EXIT,1);
 assert.equal(r.afterCheckpoint.byExecutionSource.BOTH_OBSERVED_QUOTES,1);
 assert.equal(r.exactCheckpointReconciled,true);
 assert.equal(r.comparisonStatus,"SAVED_CHECKPOINT_MATCH");
 assert.equal(r.autoChangeStrategy,false);
 assert.equal(r.liveOrders,false);
 assert.deepEqual(saved,original,"Audit must never mutate positions, profiles or trade history");
});
test("legacy entry with real observed exit is not mislabeled as a verified round trip",()=>{
 const copy=structuredClone(saved);
 copy.paper.BTC.trades[1].entryExecutionSource="LEGACY_OR_UNVERIFIED_ENTRY";
 const result=originalPerformanceDrift(copy,ref);
 assert.equal(result.afterCheckpoint.byExecutionSource.UNVERIFIED_ENTRY_OBSERVED_EXIT,1);
 assert.equal(result.afterCheckpoint.byExecutionSource.BOTH_OBSERVED_QUOTES,undefined);
});
test("incomplete retained history cannot be claimed to match old snapshots",()=>{
 const partial=structuredClone(saved);
 partial.paper.BTC.trades.splice(0,1);
 const r=originalPerformanceDrift(partial,ref);
 assert.equal(r.exactCheckpointReconciled,false);
 assert.equal(r.independentLedgerEquityMatched,false);
 assert.equal(r.comparisonStatus,"RETAINED_EXITS_DO_NOT_RECONCILE_TO_LEDGER_EQUITY");
});
test("saved 2-close prefix can reconcile exactly when the dated checkpoint misses a saved exit",()=>{
 const r=originalPerformanceDrift(saved,{...ref,at:"2026-11-14T10:30:00Z"});
 assert.equal(r.independentLedgerEquityMatched,true);
 assert.equal(r.timestampCohort.before.count,1);
 assert.equal(r.timestampCohort.before.netUSDT,7);
 assert.equal(r.countOrderedCohort.before.count,2);
 assert.equal(r.countOrderedCohort.before.netUSDT,5);
 assert.equal(r.countOrderedCohort.after.netUSDT,-10);
 assert.equal(r.exactCheckpointReconciled,true);
 assert.equal(r.comparisonStatus,"SAVED_CHECKPOINT_MATCH_BY_TRADE_COUNT_NOT_EXIT_TIME");
 assert.equal(r.comparisonMethod,"SAVED_TRADE_COUNT_AND_EQUITY_NOT_TIMESTAMP");
});
test("matching equity but mismatched historical checkpoint remains explicitly uncertain",()=>{
 const r=originalPerformanceDrift(saved,{...ref,netUSDT:7});
 assert.equal(r.independentLedgerEquityMatched,true);
 assert.equal(r.exactCheckpointReconciled,false);
 assert.equal(r.comparisonStatus,"CHECKPOINT_DOES_NOT_MATCH_RETAINED_HISTORY");
});
test("API drift evidence stays read-only and is never a strategy-apply endpoint",async()=>{
 const src=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.match(src,/originalPerformanceDrift\(st\)/);
 assert.match(src,/originalPerformanceDrift/);
});

test("retained trades between timestamp and saved-count boundaries are observable, never called missing",()=>{
 const before=structuredClone(saved);
 const report=originalPerformanceDrift(saved,{...ref,at:"2026-11-14T10:30:00Z",netUSDT:9});
 const x=report.checkpointForensics;
 assert.equal(report.exactCheckpointReconciled,false);
 assert.equal(x.referenceClosed,2);
 assert.equal(x.retainedBeforeDate,1);
 assert.equal(x.checkpointCountDifference,1);
 assert.equal(x.boundaryRowsTotal,1);
 assert.equal(x.boundaryNetUSDT,-2);
 assert.equal(x.boundaryMeaning,"ROWS_AFTER_CHECKPOINT_DATE_IN_FIRST_N_RETAINED_EXITS");
 assert.equal(x.countPrefixAvailable,true);
 assert.equal(x.countPrefixNetUSDT,5);
 assert.equal(x.countPrefixNetVsReferenceUSDT,-4);
 assert.equal(x.timestampNetVsReferenceUSDT,-2);
 assert.deepEqual(x.boundaryRows,[{
  coin:"ETH",side:"LONG",exitTime:"2026-11-14T11:00:00.000Z",
  reason:"STOP",netPnlUSDT:-2,quoteEvidence:"INCOMPLETE_QUOTE_EVIDENCE"
 }]);
 assert.match(x.warning,/not missing trades or fabricated fills/);
 assert.deepEqual(saved,before);
});
test("insufficient retained exits cannot invent the missing side of a historical snapshot",()=>{
 const input=structuredClone(saved);
 input.paper.BTC.trades.splice(1);
 input.paper.BTC.realizedEquity=1007;
 const x=originalPerformanceDrift(input,{...ref,closed:1000}).checkpointForensics;
 assert.equal(x.countPrefixAvailable,false);
 assert.equal(x.countPrefixNetUSDT,null);
 assert.equal(x.countPrefixNetVsReferenceUSDT,null);
 assert.equal(x.boundaryMeaning,"REFERENCE_COUNT_EXCEEDS_AVAILABLE_RETAINED_EXITS");
 assert.equal(x.boundaryRowsTruncated,false);
 assert.equal(x.boundaryRowsTotal,0);
});
test("HTML includes checkpoint-boundary forensic evidence only as a read-only audit",async()=>{
 const js=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
 assert.match(js,/READ_ONLY_RETAINED_CHECKPOINT_BOUNDARY/);
 assert.match(js,/These rows are NOT missing fills/);
 const server=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.match(server,/checkpointForensics:drift\.checkpointForensics/);
});
