import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {v4AnnotateUnfilledFirstDenial} from "../src/v4-unfilled-denial-evidence.js";
import {v4SignalFunnel,recordV4QuoteGate} from "../src/v4-signal-funnel.js";
const signal=Date.UTC(2026,10,26,9),ms=1800000;
const before={coin:"LINK",pendingSignal:-1,
 pendingSignalPolicy:"V4_TREND_RECLAIM_SHORT",
 pendingSignalTime:signal,position:null};
const finished=()=>({coin:"LINK",position:null,pendingSignal:0,events:[
 {time:new Date(signal+2*ms).toISOString(),type:"CLOSED_SIGNAL_UNFILLED",
  side:"SHORT",signalCandleAt:new Date(signal).toISOString(),
  reason:"NO_SAVED_FORWARD_SPOT_PAPER_ENTRY"}
]});
const windowReason=(reason,now=signal+ms+1000)=>{
 const stats=new Map();
 recordV4QuoteGate(stats,"LINK",reason,now,before);
 recordV4QuoteGate(stats,"LINK","SPREAD_TOO_WIDE",now+50,before);
 return stats.get("LINK");
};
test("real saved rejected window persists FIRST quote denial into only its own expired event",()=>{
 const gate=windowReason("V4_SAME_SIDE_CONCENTRATION_LIMIT"),after=finished();
 assert.equal(gate.windows.length,1);
 const old=JSON.stringify(before);
 const r=v4AnnotateUnfilledFirstDenial(after,before,gate);
 assert.equal(r,after);
 assert.equal(r.events[0].denialEvidence,"OBSERVED_FIRST_REJECTED_ENTRY_QUOTE");
 assert.equal(r.events[0].observedFirstDenialReason,"V4_SAME_SIDE_CONCENTRATION_LIMIT");
 assert.equal(r.events[0].observedFirstDenialAt,
  new Date(signal+ms+1000).toISOString());
 assert.equal(r.events[0].reason,"NO_SAVED_FORWARD_SPOT_PAPER_ENTRY");
 assert.equal(JSON.stringify(before),old,"Saved prior book must not mutate");
 assert.equal(r.position,null);
 const report=v4SignalFunnel({LINK:after},new Map(),null,signal+2*ms);
 assert.equal(report.total.unfilled,1);
 assert.deepEqual(report.total.persistedUnfilledObservedFirstDenials,
  {V4_SAME_SIDE_CONCENTRATION_LIMIT:1});
 assert.equal(report.total.persistedUnfilledDenialUnknown,0);
 assert.equal(report.coins.LINK.mostRecentUnfilled.firstObservedDenialReason,
  "V4_SAME_SIDE_CONCENTRATION_LIMIT");
});
test("after restart or without exact evidence, cause remains UNKNOWN instead of fabricated",()=>{
 const after=finished();
 v4AnnotateUnfilledFirstDenial(after,before,null);
 assert.equal(after.events[0].denialEvidence,"NOT_CAPTURED");
 assert.equal(after.events[0].observedFirstDenialReason,undefined);
 const report=v4SignalFunnel({LINK:after},new Map(),null,signal+2*ms);
 assert.equal(report.total.unfilled,1);
 assert.deepEqual(report.total.persistedUnfilledObservedFirstDenials,{});
 assert.equal(report.total.persistedUnfilledDenialUnknown,1);
 assert.equal(report.coins.LINK.mostRecentUnfilled.denialEvidence,"NOT_CAPTURED");
});
test("other coin, policy, side or next signal cannot receive an earlier quote denial",()=>{
 const notThis=finished();
 const prior={...before,pendingSignalPolicy:"V4_SWEEP_RECLAIM_SHORT"};
 v4AnnotateUnfilledFirstDenial(notThis,prior,windowReason("SPREAD_TOO_WIDE"));
 assert.equal(notThis.events[0].denialEvidence,"NOT_CAPTURED");
 const later=finished();
 later.events[0].signalCandleAt=new Date(signal+ms).toISOString();
 v4AnnotateUnfilledFirstDenial(later,before,windowReason("NO_FRESH_SPOT_QUOTE"));
 assert.equal(later.events[0].denialEvidence,undefined);
 const opposite=finished();
 opposite.events[0].side="LONG";
 v4AnnotateUnfilledFirstDenial(opposite,before,windowReason("INSUFFICIENT_TOP_OF_BOOK_DEPTH"));
 assert.equal(opposite.events[0].denialEvidence,undefined);
});
test("no backfill or double attribution; same saved record stays unchanged",()=>{
 const after=finished(),gate=windowReason("NET_REFERENCE_REWARD_BELOW_STOP_RISK");
 v4AnnotateUnfilledFirstDenial(after,before,gate);
 const first=JSON.stringify(after);
 v4AnnotateUnfilledFirstDenial(after,before,windowReason("SPREAD_TOO_WIDE"));
 assert.equal(JSON.stringify(after),first);
 // An old signal recorded before this telemetry existed stays unannotated.
 const older=finished();
 v4AnnotateUnfilledFirstDenial(older,{...before,pendingSignal:0},gate);
 assert.equal(older.events[0].denialEvidence,undefined);
});
test("persisted first-denial aggregate counts only genuine V4 unfilled events within 24h",()=>{
 const now=signal+2*ms;
 const a=finished(),b=finished(),old=finished();
 v4AnnotateUnfilledFirstDenial(a,before,windowReason("V4_SAME_SIDE_CONCENTRATION_LIMIT"));
 v4AnnotateUnfilledFirstDenial(b,before,windowReason("NET_REFERENCE_REWARD_BELOW_STOP_RISK"));
 old.events[0].time=new Date(now-25*3600000).toISOString();
 const z=v4SignalFunnel({LINK:a,BTC:b,ETH:old},new Map(),null,now);
 assert.equal(z.total.unfilled,2);
 assert.deepEqual(z.total.persistedUnfilledObservedFirstDenials,{
  V4_SAME_SIDE_CONCENTRATION_LIMIT:1,NET_REFERENCE_REWARD_BELOW_STOP_RISK:1});
 assert.equal(z.total.persistedUnfilledDenialUnknown,0);
});
test("capture is wired only into new saved closed-bar scans; no strategy or order route changes",async()=>{
 const engine=await readFile(new URL("../src/active-regime-v4-paper.js",import.meta.url),"utf8");
 const ui=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8");
 const server=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.match(engine,/v4AnnotateUnfilledFirstDenial\(next\.book,previous,this\.gateStats\.get\(coin\)\)/);
 assert.match(ui,/persistedUnfilledObservedFirstDenials/);
 assert.match(server,/summary\.last24hUnfilledFirstQuoteDenials=/);
 assert.doesNotMatch(engine,/broker\.placeOrder|exchange\.createOrder/);
});
