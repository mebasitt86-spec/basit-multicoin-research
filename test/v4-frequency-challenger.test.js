import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {V4FrequencyChallenger,V4_FREQUENCY_COINS} from "../src/v4-frequency-challenger.js";
import {v4FrequencyLongSignals,V4_FREQUENCY_POLICIES} from "../src/v4-frequency-challenger-signals.js";
import {paperSignalWindowOpen} from "../src/paper.js";
import {applySpotPaperEntry} from "../src/spot-paper-entry.js";

const H=1800000,base=Date.UTC(2026,11,1,0,0);
function bars(end,n=260){
 return Array.from({length:n},(_,i)=>({
  time:end-(n-1-i)*H,open:100,close:100,high:102,low:98,volume:1000
 }));
}
const fakeSignals=data=>({
 signals:data.map((_,i)=>i===data.length-1?1:0),
 policies:data.map((_,i)=>i===data.length-1?V4_FREQUENCY_POLICIES[0]:""),
 latestDecision:{side:1,policy:V4_FREQUENCY_POLICIES[0],reason:"TEST_ONLY"}
});
async function setup(){
 const dir=await mkdtemp(join(tmpdir(),"v4-frequency-challenger-"));
 const c=await new V4FrequencyChallenger(dir,{clock:()=>base,signalFn:fakeSignals}).init();
 return {dir,c,cleanup:()=>rm(dir,{recursive:true,force:true})};
}
test("V4 frequency challenger creates its own forward-only books without touching active V4",async()=>{
 const {dir,c,cleanup}=await setup();
 try{
  const originalFile=join(dir,"active-regime-v4-paper.json");
  await writeFile(originalFile,"ACTIVE V4 MUST REMAIN UNTOUCHED");
  const r=await c.scan("BTC",bars(base),{feeBps:10,slippageBps:5},base+H);
  assert.equal(r.changed,true);
  assert.equal(r.signal,"LONG");
  assert.equal(r.pending,"LONG");
  assert.equal(r.policy,V4_FREQUENCY_POLICIES[0]);
  assert.equal(c.state.books.BTC.trades.length,0);
  assert.equal(c.state.books.BTC.pendingSignal,1);
  assert.equal(c.state.books.BTC.pendingSignalTime,base);
  const snap=c.snapshot();
  assert.equal(snap.independentFromActiveV4,true);
  assert.equal(snap.activeV4LongGuardUnchanged,true);
  assert.equal(snap.historyImported,false);
  assert.equal(snap.autoPromotion,false);
  assert.equal(snap.paperOnly,true);
  assert.equal(snap.realOrders,false);
  assert.equal(snap.risk.riskPct,.05);
  assert.equal(snap.risk.maxExposurePct,2);
  assert.equal(snap.risk.maxOpenPositions,4);
  assert.equal(snap.pendingSignals,1);
  assert.equal(snap.closedTrades,0);
  assert.equal(await readFile(originalFile,"utf8"),"ACTIVE V4 MUST REMAIN UNTOUCHED");
  assert.ok(V4_FREQUENCY_COINS.includes("BTC"));
  assert.equal((await c.scan("XAU",bars(base),{},base+H)).reason,"OUTSIDE_V4_FREQUENCY_UNIVERSE");
  const reopened=await new V4FrequencyChallenger(dir,{clock:()=>base+H,signalFn:fakeSignals}).init();
  assert.equal(reopened.snapshot().pendingSignals,1);
  assert.equal(reopened.snapshot().startedAt,new Date(base).toISOString());
 }finally{await cleanup();}
});

test("candidate scanner never backfills earlier candle signals",async()=>{
 const {c,cleanup}=await setup();
 try{
  const all=Array.from({length:260},(_,i)=>({
   time:base-(259-i)*H,open:100,close:100,high:102,low:98,volume:1000
  }));
  const r=await c.scan("ETH",all,{},base+H);
  assert.equal(r.changed,true);
  assert.equal(c.state.books.ETH.events.filter(e=>e.type==="CLOSED_BAR_SIGNAL").length,1);
  assert.equal(c.state.books.ETH.pendingSignalTime,base);
 }finally{await cleanup();}
});

test("frequency signal features are causal and long-only",()=>{
 const input=Array.from({length:240},(_,i)=>{
  const close=100+i*.025+Math.sin(i/4)*.3;
  return {time:base+i*H,open:close-.05,close,high:close+.35,low:close-.35,
    volume:1000+(i%7)*25};
 });
 const first=v4FrequencyLongSignals(input);
 assert.ok(first.signals.every(x=>x===0||x===1));
 assert.ok(first.policies.every(x=>x===""||V4_FREQUENCY_POLICIES.includes(x)));
 const changed=input.map((b,i)=>i>=210?{...b,open:b.open*1.2,close:b.close*1.2,
   high:b.high*1.2,low:b.low*1.2}:b);
 const second=v4FrequencyLongSignals(changed);
 assert.deepEqual(second.signals.slice(0,210),first.signals.slice(0,210));
 assert.equal(first.noLookahead,true);
 assert.equal(first.longOnly,true);
});

test("two-candle entry window keeps the default one-candle expiry unchanged",()=>{
 assert.equal(paperSignalWindowOpen(base,base+H,H,1),false);
 assert.equal(paperSignalWindowOpen(base,base+H,H,2),true);
 assert.equal(paperSignalWindowOpen(base,base+2*H,H,2),false);
 assert.throws(()=>paperSignalWindowOpen(base,base+H,H,3),/Invalid paper signal entry window/);
});

test("frequency challenger can enter in its second completed 30m window with reduced risk",()=>{
 const signalTime=base,at=signalTime+2*H+1000;
 const profile={coin:"BTC",timeframe:"30m",stopAtr:1.7,targetAtr:3.1,
  riskPct:.05,maxExposurePct:2,exitMode:"fixed",maxHoldingBars:32,
  trailAtr:2.2,trailActivateR:1.5};
 const book={coin:"BTC",timeframe:"30m",capital:1000,realizedEquity:1000,
  position:null,pendingSignal:1,pendingSignalTime:signalTime,
  pendingSignalAtr:10,pendingSignalPolicy:V4_FREQUENCY_POLICIES[0],
  trades:[],events:[]};
 const quote={coin:"BTC",symbol:"BTCUSDT",bid:100,ask:100.01,
  bidQty:1000,askQty:1000,spreadBps:1,receivedAt:at};
 const entry=applySpotPaperEntry(book,quote,profile,{feeBps:10,slippageBps:5},at,
  {entryWindowBars:2,maxAgeMs:1500,maxSpreadBps:18,minNetReferenceR:1.15});
 assert.equal(entry.changed,true,entry.reason);
 assert.equal(entry.position.entryWindowBars,2);
 assert.equal(entry.position.signalPolicy,V4_FREQUENCY_POLICIES[0]);
 assert.ok(entry.position.riskBudgetUSDT<=.500001);
 assert.ok(entry.notional<=20.000001);
 const expired=applySpotPaperEntry(book,{...quote,receivedAt:signalTime+3*H},
  profile,{feeBps:10,slippageBps:5},signalTime+3*H,
  {entryWindowBars:2,maxAgeMs:1500,maxSpreadBps:18,minNetReferenceR:1.15});
 assert.equal(expired.reason,"SIGNAL_EXPIRED");
});


test("production pause cancels only pending challenger signals and blocks future entries",async()=>{
 const {dir,c,cleanup}=await setup();
 try{
  const first=await c.scan("BTC",bars(base),{feeBps:10,slippageBps:5},base+H);
  assert.equal(first.pending,"LONG");
  const beforeEvents=c.state.books.BTC.events.length;
  const paused=await new V4FrequencyChallenger(dir,{
   clock:()=>base+H,signalFn:fakeSignals,entriesEnabled:false
  }).init();
  const book=paused.state.books.BTC;
  assert.equal(paused.entriesEnabled,false);
  assert.equal(book.pendingSignal,0);
  assert.equal(book.pendingSignalTime,null);
  assert.equal(book.pendingSignalAtr,null);
  assert.equal(book.pendingSignalPolicy,null);
  assert.equal(book.events.length,beforeEvents+1);
  assert.equal(book.events.at(-1).type,"CHALLENGER_ENTRY_PAUSED");
  assert.equal(book.trades.length,0);
  assert.equal(book.lastProcessedTime,base);
  assert.equal(paused.snapshot().entriesEnabled,false);
  assert.equal(paused.snapshot().entryPaused,true);
  assert.equal(paused.snapshot().existingPositionsContinueToExit,true);
  const blockedScan=await paused.scan("BTC",bars(base+H),{},base+2*H);
  assert.equal(blockedScan.reason,"NEW_ENTRIES_PAUSED");
  assert.equal(paused.state.books.BTC.lastProcessedTime,base);
  const blockedQuote=await paused.observedQuote("BTC",{
   coin:"BTC",symbol:"BTCUSDT",bid:100,ask:100.01,
   bidQty:1000,askQty:1000,spreadBps:1,receivedAt:base+H+1000
  },{feeBps:10,slippageBps:5},base+H+1000);
  assert.equal(blockedQuote.reason,"NEW_ENTRIES_PAUSED");
  assert.equal(paused.state.books.BTC.position,null);
 }finally{await cleanup();}
});

test("paused challenger preserves an existing position and continues its quote-driven target exit",async()=>{
 const {dir,c,cleanup}=await setup();
 try{
  const first=await c.scan("BTC",bars(base),{feeBps:10,slippageBps:5},base+H);
  assert.equal(first.pending,"LONG");
  const entryAt=base+H+1000;
  const entry=await c.observedQuote("BTC",{
   coin:"BTC",symbol:"BTCUSDT",bid:100,ask:100.01,
   bidQty:1000,askQty:1000,spreadBps:1,receivedAt:entryAt
  },{feeBps:10,slippageBps:5},entryAt);
  assert.equal(entry.changed,true,entry.reason);
  assert.equal(entry.kind,"ENTRY");
  const saved=structuredClone(c.state.books.BTC.position);
  const paused=await new V4FrequencyChallenger(dir,{
   clock:()=>entryAt+1000,signalFn:fakeSignals,entriesEnabled:false
  }).init();
  const reopened=paused.state.books.BTC.position;
  assert.ok(reopened);
  assert.equal(reopened.entry,saved.entry);
  assert.equal(reopened.stop,saved.stop);
  assert.equal(reopened.target,saved.target);
  assert.equal(reopened.qty,saved.qty);
  assert.equal(reopened.entryTime,saved.entryTime);
  assert.equal(paused.snapshot().openPositions,1);
  assert.equal(paused.snapshot().entriesEnabled,false);
  const exitAt=entryAt+60000,bid=reopened.target+0.1;
  const exit=await paused.observedQuote("BTC",{
   coin:"BTC",symbol:"BTCUSDT",bid,ask:bid+0.01,
   bidQty:1000,askQty:1000,spreadBps:1,receivedAt:exitAt
  },{feeBps:10,slippageBps:5},exitAt);
  assert.equal(exit.changed,true,exit.reason);
  assert.equal(exit.kind,"EXIT");
  assert.equal(paused.state.books.BTC.position,null);
  assert.equal(paused.state.books.BTC.trades.length,1);
  assert.equal(paused.snapshot().openPositions,0);
 }finally{await cleanup();}
});
