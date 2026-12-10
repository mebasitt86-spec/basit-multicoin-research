import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {v4PolicyEntryGate,v4PolicyEntryGuardStatus,
 V4_BLOCKED_POLICY,V4_SWEEP_LONG_POLICY} from "../src/v4-entry-policy.js";
import {v4SavedForwardAttribution} from "../src/v4-forward-attribution.js";
import {ActiveRegimeV4Paper} from "../src/active-regime-v4-paper.js";

test("V4 blocks negative LONG setups and weak sweep SHORTs for NEW entries only",()=>{
 const status=v4PolicyEntryGuardStatus();
 assert.deepEqual(status.disabledForNewEntries,[V4_BLOCKED_POLICY,V4_SWEEP_LONG_POLICY,V4_BLOCKED_SWEEP_SHORT_POLICY]);
 assert.equal(v4PolicyEntryGate(1,V4_BLOCKED_POLICY).allowed,false);
 assert.equal(v4PolicyEntryGate(1,V4_BLOCKED_POLICY).reason,
  "V4_TREND_LONG_NEGATIVE_HISTORICAL_EVIDENCE");
 assert.equal(v4PolicyEntryGate(1,V4_SWEEP_LONG_POLICY).allowed,false);
 assert.equal(v4PolicyEntryGate(1,V4_SWEEP_LONG_POLICY).reason,
  "V4_SWEEP_LONG_NEGATIVE_HISTORICAL_AND_FORWARD_EVIDENCE");
 assert.equal(status.sweepLongDecisionEvidence.savedObservedQuoteExits.sample,2);
 assert.equal(status.sweepLongDecisionEvidence.reviewWasPositive,true);
 assert.equal(v4PolicyEntryGate(-1,"V4_TREND_RECLAIM_SHORT").allowed,true);
 assert.equal(v4PolicyEntryGate(-1,V4_BLOCKED_SWEEP_SHORT_POLICY).allowed,false);
 assert.equal(v4PolicyEntryGate(-1,V4_BLOCKED_SWEEP_SHORT_POLICY).reason,
  "V4_SWEEP_SHORT_NEGATIVE_FORWARD_EVIDENCE");
 assert.equal(status.sweepShortForwardEvidence.closed,8);
 assert.equal(status.sweepShortForwardEvidence.wins,2);
 assert.equal(status.sweepShortForwardEvidence.losses,6);
 assert.equal(status.sweepShortForwardEvidence.netUSDT,-1.6813);
 assert.equal(status.sweepShortForwardEvidence.profitFactor,.281);
 assert.deepEqual(status.validForNewEntries,["V4_TREND_RECLAIM_SHORT"]);
 assert.equal(v4PolicyEntryGate(1,"V4_TREND_RECLAIM_SHORT").allowed,false);
 assert.equal(v4PolicyEntryGate(1,"OLD_ORIGINAL_LONG").allowed,false);
 assert.equal(v4PolicyEntryGate(0,"V4_SWEEP_RECLAIM_LONG").allowed,false);
 assert.equal(status.existingStopsTargetsAndExitsUnchanged,true);
 assert.equal(status.modifiedCandidateHoldoutNoLongerUntouched,true);
 assert.equal(status.profitabilityProven,false);
});

test("blocked pending setup from BEFORE deployment cannot enter on later quote",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v4-policy-block-"));
 try{
  const b=await new ActiveRegimeV4Paper(dir).init();
  const now=Date.UTC(2026,10,24,12,0),last=now-1800000;
  const bars=Array.from({length:200},(_,i)=>{
   const close=100+i*.01;
   return {time:last-(199-i)*1800000,open:close-.1,high:close+.5,
    low:close-.5,close,volume:900};
  });
  await b.scan("BTC",bars,{},now);
  const saved=b.state.books.BTC;
  saved.pendingSignal=1;
  saved.pendingSignalAtr=.8;
  saved.pendingSignalTime=last;
  saved.pendingSignalPolicy=V4_BLOCKED_POLICY;
  const before=JSON.stringify(saved),quote={
   coin:"BTC",symbol:"BTCUSDT",bid:101,ask:101.01,spreadBps:1,
   bidQty:1000,askQty:1000,receivedAt:now+1200};
  const out=await b.observedQuote("BTC",quote,{},now+1300);
  assert.equal(out.changed,false);
  assert.equal(out.reason,"V4_TREND_LONG_NEGATIVE_HISTORICAL_EVIDENCE");
  assert.equal(JSON.stringify(b.state.books.BTC),before);
  assert.equal(b.snapshot(now).entryPolicyGuard.onlyNewPaperEntries,true);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("V4 policy attribution counts only saved forward paper exits with verified fee fields",()=>{
 const btc={coin:"BTC",trades:[
  {side:"SHORT",signalPolicy:"V4_TREND_RECLAIM_SHORT",
   entryTime:"2026-11-24T10:00:00Z",exitTime:"2026-11-24T10:30:00Z",
   entryPrice:100,exitPrice:101,qty:1,netPnl:-1.3,
   entryFee:.1,exitFee:.2,reason:"STOP",
   executionSource:"BINANCE_SPOT_BEST_BID_ASK"},
  {side:"SHORT",signalPolicy:"V4_SWEEP_RECLAIM_SHORT",
   entryTime:"2026-11-24T10:31:00Z",exitTime:"2026-11-24T11:30:00Z",
   entryPrice:101,exitPrice:99,qty:1,netPnl:1.8,
   entryFee:.1,exitFee:.1,reason:"TARGET",
   executionSource:"CLOSED_SPOT_OHLC_FALLBACK"},
  {side:"LONG",signalPolicy:"LEGACY_ORIGINAL",
   entryTime:"2026-11-24T10:00:00Z",exitTime:"2026-11-24T10:30:00Z",
   entryPrice:100,exitPrice:101,qty:1,netPnl:4,
   reason:"TARGET"}
 ]};
 const out=v4SavedForwardAttribution({BTC:btc,ETH:null});
 assert.equal(out.mode,"SAVED_V4_FORWARD_POLICY_ATTRIBUTION");
 assert.equal(out.retainedClosedCount,2);
 assert.equal(out.unknownPolicyCount,1);
 assert.equal(out.invalidCount,0);
 assert.equal(out.policies.V4_TREND_RECLAIM_SHORT.closed,1);
 assert.equal(out.policies.V4_TREND_RECLAIM_SHORT.netUSDT,-1.3);
 assert.equal(out.policies.V4_TREND_RECLAIM_SHORT.stopExits,1);
 assert.equal(out.policies.V4_TREND_RECLAIM_SHORT.quoteObservedExits,1);
 assert.equal(out.policies.V4_TREND_RECLAIM_SHORT.modeledFeesUSDT,.3);
 assert.equal(out.policies.V4_SWEEP_RECLAIM_SHORT.netUSDT,1.8);
 assert.equal(out.policies.V4_SWEEP_RECLAIM_SHORT.candleFallbackExits,1);
 assert.equal(out.byCoin.BTC.V4_TREND_RECLAIM_SHORT.closed,1);
 assert.equal(out.noOldEnginesIncluded,true);
 assert.equal(out.historicalBacktestsIncluded,false);
});

test("published historical OHLC report is explicitly separated from actual V4 forward PnL",async()=>{
 const audit=JSON.parse(await readFile(new URL("../public/v4-historical-audit.json",import.meta.url),"utf8"));
 assert.equal(audit.mode,"HISTORICAL_V4_RESEARCH_READ_ONLY");
 assert.equal(audit.coins.length,28);
 assert.equal(audit.noSavedV4PaperTradesIncluded,true);
 assert.equal(audit.provenProfitability,false);
 assert.equal(audit.summary.train.exits,566);
 assert.equal(audit.summary.review.exits,306);
 assert.equal(audit.summary.holdout.exits,384);
 assert.equal(audit.summary.holdout.netUSDT,-41.4183);
 assert.ok(audit.byPolicy.train.V4_TREND_RECLAIM_LONG.netUSDT<0);
 assert.ok(audit.byPolicy.review.V4_TREND_RECLAIM_LONG.netUSDT<0);
 assert.ok(audit.byPolicy.holdout.V4_TREND_RECLAIM_LONG.netUSDT<0);
 assert.equal(audit.autoPromote,false);
 const app=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8");
 const html=await readFile(new URL("../public/active-v4.html",import.meta.url),"utf8");
 const server=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 for(const id of ["v4PolicyAttribution","v4HistoricalResults","v4HistoricalAudit"])
  assert.ok(html.includes('id="'+id+'"'));
 assert.match(app,/\/api\/paper\/v4\/historical-audit/);
 assert.match(app,/SAVED_V4_FORWARD_POLICY_ATTRIBUTION/);
 assert.match(app,/historicalBacktestsIncluded|historical V4|Historical V4/i);
 assert.match(server,/HISTORICAL_V4_RESEARCH_READ_ONLY/);
 assert.doesNotMatch(app,/\/api\/paper\/all-trades|\/api\/paper\/coin-history/);
});

test("old sweep-long pending signal cannot open, but an already-open sweep-long position can exit",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v4-sweep-entry-block-"));
 try{
  const pilot=await new ActiveRegimeV4Paper(dir).init();
  const now=Date.UTC(2026,10,24,12,0),last=now-1800000;
  const bars=Array.from({length:200},(_,i)=>{
   const close=100+i*.01;
   return {time:last-(199-i)*1800000,open:close-.1,high:close+.5,
    low:close-.5,close,volume:900};
  });
  await pilot.scan("BTC",bars,{},now);
  const saved=pilot.state.books.BTC;
  saved.pendingSignal=1;
  saved.pendingSignalAtr=.8;
  saved.pendingSignalTime=last;
  saved.pendingSignalPolicy=V4_SWEEP_LONG_POLICY;
  const quote={coin:"BTC",symbol:"BTCUSDT",bid:99.8,ask:99.9,
   bidQty:200,askQty:200,spreadBps:10,receivedAt:now+1200};
  const before=JSON.stringify(saved);
  const denied=await pilot.observedQuote("BTC",quote,{},now+1300);
  assert.equal(denied.changed,false);
  assert.equal(denied.reason,"V4_SWEEP_LONG_NEGATIVE_HISTORICAL_AND_FORWARD_EVIDENCE");
  assert.equal(JSON.stringify(saved),before,"blocked entry must not change ledger");
  // A pre-existing position retains its real saved stop/target.
  saved.position={side:1,qty:1,entry:101,entryFee:.01,entryTime:now-60000,
   stop:100,target:104,exitMode:"fixed",trailActive:false,
   signalPolicy:V4_SWEEP_LONG_POLICY,entryQuoteSource:"OBSERVED_SPOT_BOOK"};
  const exited=await pilot.observedQuote("BTC",quote,{},now+1300);
  assert.equal(exited.changed,true);
  assert.equal(exited.kind,"EXIT");
  assert.equal(pilot.state.books.BTC.position,null);
  assert.equal(pilot.state.books.BTC.trades.length,1);
  assert.equal(pilot.state.books.BTC.trades[0].reason,"STOP");
  assert.equal(pilot.state.books.BTC.trades[0].signalPolicy,V4_SWEEP_LONG_POLICY);
 }finally{await rm(dir,{recursive:true,force:true});}
});
