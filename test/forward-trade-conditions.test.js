import test from "node:test";
import assert from "node:assert/strict";
import {forwardTradeConditions} from "../src/forward-trade-conditions.js";
const trade=(n,p,side="LONG",reason=p>0?"TARGET":"STOP")=>{
 const entry=Date.UTC(2026,10,1+n,10,0,0);
 return {entryTime:new Date(entry).toISOString(),exitTime:new Date(entry+7200000).toISOString(),
  side,reason,netPnl:p,executionSource:"BINANCE_SPOT_BEST_BID_ASK"};
};
test("fixed conditions separate losses by actual saved direction, reason, UTC session and hold",()=>{
 const trades=[trade(0,-3,"SHORT"),trade(1,-2,"SHORT"),trade(2,9,"LONG"),
  {...trade(3,-1),entryTime:null,executionSource:"LEGACY_UNVERIFIED"}];
 const before=JSON.stringify(trades),result=forwardTradeConditions(trades);
 assert.equal(result.count,4);
 assert.equal(result.byDirection.SHORT.net,-5);
 assert.equal(result.byExitReason.STOP.trades,3);
 assert.equal(result.byEntryUTCSession["06_TO_11"].trades,3);
 assert.equal(result.byEntryUTCSession.UNKNOWN.trades,1);
 assert.equal(result.byHoldingDuration["1_TO_4H"].trades,3);
 assert.equal(result.byHoldingDuration.UNKNOWN.trades,1);
 assert.equal(result.byQuoteEvidence.UNVERIFIED_SOURCE.trades,1);
 assert.equal(result.chronologicalHalves.status,"TOO_FEW_SAVED_FORWARD_EXITS");
 assert.equal(result.eligibility,"DESCRIPTIVE_ONLY_NOT_A_FORWARD_TRADING_APPROVAL");
 assert.equal(JSON.stringify(trades),before);
});
test("at least 30 saved trades from one day do NOT qualify a fixed forward split",()=>{
 const base=Date.UTC(2026,10,1);
 const a=Array.from({length:40},(_,i)=>({entryTime:new Date(base+i*60000).toISOString(),
  exitTime:new Date(base+i*60000+500).toISOString(),netPnl:1,
  executionSource:"BINANCE_SPOT_BEST_BID_ASK",side:"LONG",reason:"TARGET"}));
 const result=forwardTradeConditions(a);
 assert.equal(result.chronologicalHalves.status,"INSUFFICIENT_DISTINCT_FORWARD_DAYS");
 assert.equal(result.chronologicalHalves.later.trades,20);
});
test("negative latest half fails even if whole period looks profitable",()=>{
 const arr=Array.from({length:30},(_,i)=>trade(i,i<15?10:-1));
 const r=forwardTradeConditions(arr);
 assert.equal(r.chronologicalHalves.earlier.net,150);
 assert.equal(r.chronologicalHalves.later.net,-15);
 assert.equal(r.chronologicalHalves.status,"LATEST_SAVED_FORWARD_HALF_UNFAVORABLE");
});
test("even two positive saved chronological halves are NOT independent proof",()=>{
 const arr=Array.from({length:40},(_,i)=>trade(i,i%4===0?-1:2));
 const r=forwardTradeConditions(arr);
 assert.equal(r.chronologicalHalves.status,"BOTH_HALVES_POSITIVE_DESCRIPTIVE_ONLY");
 assert.equal(r.eligibility,"DESCRIPTIVE_ONLY_NOT_A_FORWARD_TRADING_APPROVAL");
});

test("observed EXIT alone is not a saved quote-to-quote paper trade",()=>{
 const legacy=trade(0,-3),modern={...trade(1,3),entryExecutionSource:"OBSERVED_SPOT_BOOK"};
 const fallback={...trade(2,-1),entryExecutionSource:"OBSERVED_SPOT_BOOK",
  executionSource:"CLOSED_SPOT_OHLC_FALLBACK"};
 const x=forwardTradeConditions([legacy,modern,fallback]);
 assert.equal(x.verifiedRoundTrips,1);
 assert.equal(x.byExecutionRoundTrip.OBSERVED_EXIT_ENTRY_UNVERIFIED.trades,1);
 assert.equal(x.byExecutionRoundTrip.ENTRY_AND_EXIT_OBSERVED_QUOTES.trades,1);
 assert.equal(x.byExecutionRoundTrip.OBSERVED_ENTRY_CANDLE_EXIT.trades,1);
 assert.equal(x.requireVerifiedBothEndsForWatch,true);
});

test("invalid saved P&L never counts toward a forward winner or a zero-result sample",()=>{
 const known=trade(0,-3),missing={...trade(1,0),netPnl:null},
 blank={...trade(2,0),netPnl:"  "},bad={...trade(3,0),netPnl:"not-a-number"};
 const before=JSON.stringify([known,missing,blank,bad]);
 const r=forwardTradeConditions([known,missing,blank,bad]);
 assert.equal(r.count,1);
 assert.equal(r.byDirection.LONG.trades,1);
 assert.equal(r.byDirection.LONG.net,-3);
 assert.equal(r.chronologicalHalves.later.trades,1);
 assert.equal(JSON.stringify([known,missing,blank,bad]),before);
});
