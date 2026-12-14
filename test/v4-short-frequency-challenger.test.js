import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {V4FrequencyChallenger,V4ShortFrequencyChallenger,V4_FREQUENCY_COINS} from "../src/v4-frequency-challenger.js";
import {v4FrequencyShortSignals,V4_SHORT_FREQUENCY_POLICIES} from "../src/v4-frequency-challenger-signals.js";

const H=1800000,base=Date.UTC(2026,11,1,0,0);
function bars(end,n=260){
 return Array.from({length:n},(_,i)=>({
  time:end-(n-1-i)*H,open:100,close:100,high:102,low:98,volume:1000
 }));
}
const shortSignals=data=>({
 signals:data.map((_,i)=>i===data.length-1?-1:0),
 policies:data.map((_,i)=>i===data.length-1?V4_SHORT_FREQUENCY_POLICIES[0]:""),
 latestDecision:{side:-1,policy:V4_SHORT_FREQUENCY_POLICIES[0],reason:"TEST_ONLY"}
});
const longSignals=data=>({
 signals:data.map((_,i)=>i===data.length-1?1:0),
 policies:data.map((_,i)=>i===data.length-1?"V4_FREQ_TREND_RECLAIM_LONG":""),
 latestDecision:{side:1,policy:"V4_FREQ_TREND_RECLAIM_LONG",reason:"TEST_ONLY"}
});
async function setup(){
 const dir=await mkdtemp(join(tmpdir(),"v4-short-frequency-challenger-"));
 const short=await new V4ShortFrequencyChallenger(dir,{clock:()=>base,signalFn:shortSignals}).init();
 const long=await new V4FrequencyChallenger(dir,{clock:()=>base,signalFn:longSignals}).init();
 return {dir,short,long,cleanup:()=>rm(dir,{recursive:true,force:true})};
}

test("short challenger generates only causal SHORT hypotheses",()=>{
 const input=Array.from({length:240},(_,i)=>{
  const close=150-i*.08+Math.sin(i/4)*.25;
  return {time:base+i*H,open:close+.04,close,high:close+.30,low:close-.30,
    volume:1000+(i%7)*25};
 });
 const first=v4FrequencyShortSignals(input);
 assert.ok(first.signals.every(x=>x===0||x===-1));
 assert.ok(first.policies.every(x=>x===""||V4_SHORT_FREQUENCY_POLICIES.includes(x)));
 const changed=input.map((b,i)=>i>=210?{...b,open:b.open*.8,close:b.close*.8,
   high:b.high*.8,low:b.low*.8}:b);
 const second=v4FrequencyShortSignals(changed);
 assert.deepEqual(second.signals.slice(0,210),first.signals.slice(0,210));
 assert.equal(first.noLookahead,true);
 assert.equal(first.shortOnly,true);
 assert.equal(first.profitabilityProven,false);
});

test("short challenger keeps an isolated persistent ledger and never emits LONG",async()=>{
 const {dir,short,long,cleanup}=await setup();
 try{
  const activeV4File=join(dir,"active-regime-v4-paper.json");
  const marker="ACTIVE V4 MUST REMAIN UNTOUCHED";
  await (await import("node:fs/promises")).writeFile(activeV4File,marker);
  const shortResult=await short.scan("BTC",bars(base),{},base+H);
  const longResult=await long.scan("BTC",bars(base),{},base+H);
  assert.equal(shortResult.changed,true);
  assert.equal(shortResult.signal,"SHORT");
  assert.equal(shortResult.pending,"SHORT");
  assert.equal(shortResult.policy,V4_SHORT_FREQUENCY_POLICIES[0]);
  assert.equal(short.state.books.BTC.pendingSignal,-1);
  assert.equal(longResult.signal,"LONG");
  assert.equal(short.file,join(dir,"v4-short-frequency-challenger-v1.json"));
  assert.equal(long.file,join(dir,"v4-frequency-challenger-v1.json"));
  assert.notEqual(short.file,long.file);
  assert.equal(short.snapshot().id,"V4_FREQUENCY_CHALLENGER_SHORT_20261213");
  assert.equal(short.snapshot().independentFromActiveV4,true);
  assert.equal(short.snapshot().historyImported,false);
  assert.equal(short.snapshot().autoPromotion,false);
  assert.equal(short.snapshot().paperOnly,true);
  assert.equal(short.snapshot().realOrders,false);
  assert.equal(short.snapshot().risk.riskPct,.05);
  assert.equal(short.snapshot().risk.maxExposurePct,2);
  assert.equal(short.snapshot().risk.maxOpenPositions,4);
  assert.equal(await readFile(activeV4File,"utf8"),marker);
  assert.ok(V4_FREQUENCY_COINS.includes("BTC"));
 }finally{await cleanup();}
});

test("short challenger requires a fresh executable Spot quote before paper entry",async()=>{
 const {short,cleanup}=await setup();
 try{
  await short.scan("ETH",bars(base),{feeBps:10,slippageBps:5},base+H);
  const receivedAt=base+H+1000;
  const quote={coin:"ETH",symbol:"ETHUSDT",bid:99.99,ask:100,
    bidQty:1000,askQty:1000,spreadBps:1,receivedAt};
  const result=await short.observedQuote("ETH",quote,{feeBps:10,slippageBps:5},receivedAt);
  assert.equal(result.changed,true,result.reason);
  assert.equal(result.kind,"ENTRY");
  assert.equal(result.side,"SHORT");
  const position=short.state.books.ETH.position;
  assert.equal(position.side,-1);
  assert.equal(position.signalPolicy,V4_SHORT_FREQUENCY_POLICIES[0]);
  assert.ok(position.entryQuoteSource==="OBSERVED_SPOT_BOOK");
  assert.ok(position.riskBudgetUSDT<=.500001);
  assert.ok(position.entryWindowBars===2);
  assert.equal(short.snapshot().openPositions,1);
 }finally{await cleanup();}
});

test("short challenger rejects LONG signal output rather than mixing directions",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v4-short-frequency-invalid-"));
 try{
  const invalid=await new V4ShortFrequencyChallenger(dir,{
   clock:()=>base,
   signalFn:data=>({signals:data.map((_,i)=>i===data.length-1?1:0),
     policies:data.map(()=>""),latestDecision:{side:1}})
  }).init();
  await assert.rejects(()=>invalid.scan("BTC",bars(base),{},base+H),
    /INVALID_V4_FREQUENCY_SIGNAL_OUTPUT/);
 }finally{await rm(dir,{recursive:true,force:true});}
});


test("production pause is inherited by the short challenger without changing saved positions",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v4-short-frequency-paused-"));
 try{
  const paused=await new V4ShortFrequencyChallenger(dir,{
   clock:()=>base,signalFn:shortSignals,entriesEnabled:false
  }).init();
  const result=await paused.scan("BTC",bars(base),{},base+H);
  assert.equal(result.changed,false);
  assert.equal(result.reason,"NEW_ENTRIES_PAUSED");
  assert.equal(paused.snapshot().entriesEnabled,false);
  assert.equal(paused.snapshot().entryPaused,true);
  assert.equal(paused.snapshot().openPositions,0);
  assert.equal(paused.snapshot().realOrders,false);
 }finally{await rm(dir,{recursive:true,force:true});}
});
