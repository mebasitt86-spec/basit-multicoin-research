import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {V4TenSecondPaper} from "../src/v4-ten-second-paper.js";

const STEP10=10000,STEP30=1800000;
function context(now,range=100){
 const last=now-STEP30;
 return Array.from({length:220},(_,i)=>({
  time:last-(219-i)*STEP30,open:10000,high:10000+range/2,
  low:10000-range/2,close:10000,volume:100000
 }));
}
function candidate(side=1,barAt=Date.UTC(2026,11,18,12,0,0),contextAt=barAt-STEP30){
 return {side,policy:side===1?"V4_10S_REGIME_PULLBACK_LONG":"V4_10S_REGIME_PULLBACK_SHORT",
  microBarAt:barAt,contextAt,atr10s:.5};
}
function quote(now,{bid=10000,ask=10000.1,qty=1,spreadBps=.1}={}){
 return {symbol:"BTCUSDT",coin:"BTC",bid,ask,bidQty:qty,askQty:qty,
  spreadBps,receivedAt:now,source:"BINANCE_SPOT_BOOKTICKER_WS"};
}
async function withDir(fn){
 const dir=await mkdtemp(join(tmpdir(),"v4-10s-paper-"));
 try{return await fn(dir);}finally{await rm(dir,{recursive:true,force:true});}
}

test("10s challenger persists an isolated quote-based paper entry and closes it on a later target quote",async()=>{
 await withDir(async dir=>{
  const start=Date.UTC(2026,11,18,12,0,20),ctx=context(start,100);
  const engine=await new V4TenSecondPaper(dir).init();
  const signal=candidate(1,start-STEP10,start-STEP30);
  const entered=await engine.processDecision("BTC",signal,quote(start),ctx,start);
  assert.equal(entered.created,true);
  assert.equal(entered.position.side,1);
  assert.equal(entered.position.paperOnly,true);
  assert.equal(entered.position.realOrders,false);
  assert.ok(entered.position.stressedNetR>=1.05);
  assert.ok(entered.position.plannedStressedStopLossUSDT<=entered.position.riskBudgetUSDT+1e-8);
  assert.equal(engine.snapshot(start).openCount,1);
  const duplicate=await engine.processDecision("BTC",signal,quote(start),ctx,start);
  assert.equal(duplicate.created,undefined);
  assert.equal(duplicate.reason,"DUPLICATE_OR_INVALID_SIGNAL_BAR");
  const p=entered.position,exitAt=start+1000;
  const exited=await engine.observeQuotes(new Map([["BTC",quote(exitAt,{
   bid:p.target+5,ask:p.target+5.1,qty:1
  })]]),exitAt);
  assert.equal(exited.closed.length,1);
  assert.equal(exited.closed[0].reason,"TARGET");
  assert.ok(exited.closed[0].netPnlUSDT>0);
  const reloaded=await new V4TenSecondPaper(dir).init();
  const snap=reloaded.snapshot(exitAt);
  assert.equal(snap.entries,1);
  assert.equal(snap.exits,1);
  assert.equal(snap.openCount,0);
  assert.equal(snap.closedTrades.length,1);
  assert.equal(snap.realOrders,false);
  assert.equal(snap.separateFromActiveV4,true);
  assert.equal(snap.stats.closed,1);
  assert.equal(snap.stats.wins,1);
  assert.equal(snap.stats.losses,0);
  assert.equal(snap.stats.bySide.LONG.closed,1);
  assert.equal(snap.stats.byCoin.BTC.closed,1);
  assert.equal(snap.stats.byExitReason.TARGET.closed,1);
  assert.equal(snap.stats.byExitReason.TARGET.netUSDT,snap.closedTrades[0].netPnlUSDT.toFixed(6)*1);
 });
});

test("10s challenger supports SHORT entries and exits using the ask side",async()=>{
 await withDir(async dir=>{
  const now=Date.UTC(2026,11,18,12,0,20),ctx=context(now,100);
  const engine=await new V4TenSecondPaper(dir).init();
  const entryQuote=quote(now,{bid:10000,ask:10000.1});
  const entered=await engine.processDecision("ETH",candidate(-1,now-STEP10,now-STEP30),
   entryQuote,ctx,now);
  assert.equal(entered.created,true,entered.reason);
  assert.equal(entered.position.side,-1);
  const p=entered.position,exitAt=now+1000;
  const ask=p.target-5;
  const exited=await engine.observeQuotes(new Map([["ETH",quote(exitAt,{
   bid:ask-.1,ask,qty:1
  })]]),exitAt);
  assert.equal(exited.closed[0].reason,"TARGET");
  assert.ok(exited.closed[0].netPnlUSDT>0);
 });
});

test("10s challenger rejects poor cost-adjusted setups and stale quotes instead of forcing entries",async()=>{
 await withDir(async dir=>{
  const now=Date.UTC(2026,11,18,12,0,20),engine=await new V4TenSecondPaper(dir).init();
  const ctxLowVol=context(now,1);
  const costRejected=await engine.processDecision("BTC",candidate(1,now-STEP10,now-STEP30),
   quote(now),ctxLowVol,now);
  assert.equal(costRejected.created,false);
  assert.equal(costRejected.reason,"COST_OR_STRESSED_REWARD_RISK_REJECTED");
  const staleAt=now+STEP10;
  const stale=await engine.processDecision("ETH",candidate(1,staleAt-STEP10,staleAt-STEP30),
   quote(staleAt-2000),context(staleAt,100),staleAt);
  assert.equal(stale.created,false);
  assert.equal(stale.reason,"STALE_OR_UNSAFE_SPOT_QUOTE");
  assert.equal(engine.snapshot(staleAt).openCount,0);
 });
});

test("10s challenger enforces one open paper position per coin and does not impose a global book cap",async()=>{
 await withDir(async dir=>{
  const now=Date.UTC(2026,11,18,12,0,20),engine=await new V4TenSecondPaper(dir).init();
  const ctx=context(now,100);
  const first=await engine.processDecision("BTC",candidate(1,now-STEP10,now-STEP30),quote(now),ctx,now);
  assert.equal(first.created,true);
  const nextAt=now+STEP10;
  const second=await engine.processDecision("BTC",candidate(-1,nextAt-STEP10,nextAt-STEP30),
   quote(nextAt),context(nextAt,100),nextAt);
  assert.equal(second.created,false);
  assert.equal(second.reason,"POSITION_ALREADY_OPEN");
  const third=await engine.processDecision("ETH",candidate(-1,nextAt-STEP10,nextAt-STEP30),
   quote(nextAt),context(nextAt,100),nextAt);
  assert.equal(third.created,true,third.reason);
  assert.equal(engine.snapshot(nextAt).openCount,2);
 });
});

test("10s challenger refuses to reset an incompatible saved ledger",async()=>{
 await withDir(async dir=>{
  const engine=await new V4TenSecondPaper(dir).init();
  const file=join(dir,"v4-10s-paper-v1.json");
  await writeFile(file,JSON.stringify({...engine.state,realOrders:true}));
  await assert.rejects(()=>new V4TenSecondPaper(dir).init(),/INVALID_V4_10S_PAPER_LEDGER_PRESERVED/);
 });
});


test("production entry pause preserves saved positions and continues quote exits",async()=>{
 await withDir(async dir=>{
  const now=Date.UTC(2026,11,18,12,0,20),ctx=context(now,100);
  const active=await new V4TenSecondPaper(dir).init();
  const entered=await active.processDecision("BTC",
   candidate(1,now-STEP10,now-STEP30),quote(now),ctx,now);
  assert.equal(entered.created,true,entered.reason);
  const p=entered.position;
  const paused=await new V4TenSecondPaper(dir,{
   entriesEnabled:false,
   entryPauseReason:"PAUSED_AFTER_NEGATIVE_FORWARD_RESULTS"
  }).init();
  const snap=paused.snapshot(now, new Map());
  assert.equal(snap.enabled,true);
  assert.equal(snap.entriesEnabled,false);
  assert.equal(snap.entryPaused,true);
  assert.equal(snap.entryPauseReason,"PAUSED_AFTER_NEGATIVE_FORWARD_RESULTS");
  assert.equal(snap.openCount,1);
  assert.equal(snap.entries,1);
  const blocked=await paused.processDecision("ETH",
   candidate(1,now,now-STEP30),quote(now),ctx,now);
  assert.equal(blocked.created,false);
  assert.equal(blocked.reason,"NEW_ENTRIES_PAUSED");
  assert.equal(paused.snapshot(now).entries,1);
  assert.equal(paused.snapshot(now).openCount,1);
  const exitAt=now+1000;
  const bid=p.target+5;
  const exited=await paused.observeQuotes(new Map([["BTC",quote(exitAt,{
   bid,ask:bid+.1,qty:1
  })]]),exitAt);
  assert.equal(exited.closed.length,1);
  assert.equal(exited.closed[0].reason,"TARGET");
  assert.equal(paused.snapshot(exitAt).openCount,0);
  assert.equal(paused.snapshot(exitAt).exits,1);
  const reopened=await new V4TenSecondPaper(dir,{entriesEnabled:false}).init();
  assert.equal(reopened.snapshot(exitAt).entries,1);
  assert.equal(reopened.snapshot(exitAt).exits,1);
  assert.equal(reopened.snapshot(exitAt).closedTrades.length,1);
  assert.equal(reopened.snapshot(exitAt).entriesEnabled,false);
 });
});
