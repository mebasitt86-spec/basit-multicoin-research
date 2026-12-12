import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {defaultCoinConfig} from "../src/config.js";
import {V8_COSTS,V8_PROFILE,V8_STEP,v8SignalSeries} from "../src/v8-market-retest.js";
import {v8AnchoredEntryPlan} from "../src/v8-anchored-entry.js";
import {V8_ANCHORED_ENTRY,validateAnchoredPlan} from "../src/v4-anchored-entry.js";
import {V8ForwardShadow,V8_ANCHORED_MAX_ENTRY_DELAY_MS} from "../src/v8-forward-paper.js";

const start=Date.UTC(2026,10,25),step=V8_STEP;
function fixture(){
 const b=Array.from({length:180},(_,i)=>{
  const close=100+i*.1;
  return {time:start+i*step,open:close-.08,close,high:close+.2,low:close-1.2,volume:100};
 });
 const x=b.at(-1);x.close+=.35;x.high=x.close+.15;x.open=x.close-.35;
 return b;
}
const profile=coin=>({...defaultCoinConfig(coin),...V8_PROFILE,coin,
 enabled:true,strategy:"regime_adaptive",direction:"normal",exitMode:"fixed"});
const quote=(coin,at,bid,ask,bidQty=100,askQty=100)=>({
 coin,symbol:coin+"USDT",bid,ask,bidQty,askQty,
 spreadBps:10000*(ask-bid)/((ask+bid)/2),receivedAt:at
});
async function prepared(dir,variant="V8A"){
 const b=fixture(),last=b.at(-1).time;
 let now=last+1000;
 const a=await new V8ForwardShadow(dir,{clock:()=>now,variant,entriesEnabled:true}).init();
 const warm=await a.scan("BTC",b.slice(0,-1),b.slice(0,-1),now);
 assert.equal(warm.pending,0,JSON.stringify(warm));
 now=last+step+1000;
 const scanned=await a.scan("BTC",b,b,now);
 assert.equal(scanned.pending,1,JSON.stringify(scanned));
 const book=a.state.books.BTC;
 assert.ok(book.pendingEntryPlan);
 return {a,b,book,plan:book.pendingEntryPlan,now};
}

test("V8A derives a fixed plan from the confirmed V8 retest without changing the V8 model",()=>{
 const b=fixture(),last=b.at(-1).time,observedAt=last+step+1000;
 const model=v8SignalSeries(b,b,last+step,"BTC",observedAt);
 assert.equal(model.decision.reason,"CONFIRMED_RETEST");
 assert.equal(model.side.at(-1),1);
 const p={...profile("BTC")};
 const book={coin:"BTC",timeframe:"30m",pendingSignal:1,pendingSignalTime:last,
  pendingSignalAtr:model.decision.atr,position:null,realizedEquity:1000,trades:[],events:[]};
 const plan=v8AnchoredEntryPlan(b,model.decision,book,p,observedAt);
 assert.ok(plan);
 assert.equal(plan.revision,V8_ANCHORED_ENTRY);
 assert.equal(plan.signalAt,last);
 assert.equal(plan.referenceClose,b.at(-1).close);
 assert.equal(validateAnchoredPlan(plan,1,last,step),true);
 assert.equal(v8AnchoredEntryPlan(b,model.decision,book,p,last),null);
 assert.equal(v8AnchoredEntryPlan(b,{...model.decision,reason:"WAIT_RETEST"},book,p,observedAt),null);
});

test("V8A waits for a fresh observed quote at its anchored price and keeps fixed stop/target",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v8a-anchored-"));
 try{
  const {a,plan,now}=await prepared(dir);
  const atr=plan.atr;
  let at=now+100;
  const chased=quote("BTC",at,plan.referenceClose+.3*atr-.01,plan.referenceClose+.3*atr);
  const deny=await a.observedQuote("BTC",chased,at+10);
  assert.equal(deny.reason,"ANCHOR_WAIT_PRICE");
  at+=100;
  const good=quote("BTC",at,plan.referenceClose-.002,plan.referenceClose);
  const entered=await a.observedQuote("BTC",good,at+10);
  assert.equal(entered.kind,"ENTRY",JSON.stringify(entered));
  const saved=a.state.books.BTC.position;
  assert.equal(saved.entryPlan.revision,V8_ANCHORED_ENTRY);
  assert.equal(saved.stop,plan.stop);
  assert.equal(saved.target,plan.target);
  assert.equal(saved.entryPlan.referenceClose,plan.referenceClose);
  assert.equal(saved.leverageModeled,false);
  assert.equal(saved.fundingModeled,false);
  assert.equal(saved.entryAnchoredEvidence.revision,"V8A_ENTRY_OBSERVATION_20261209");
  assert.ok(Number.isFinite(saved.entryAnchoredEvidence.anchorDeviationAtr));
  assert.ok(Number.isFinite(saved.entryAnchoredEvidence.sideAlignedTopBookImbalance));
  assert.equal(saved.entryAnchoredEvidence.usedAsEntryGate,false);
  at+=1000;
  const exitQuote=quote("BTC",at,plan.target+.01,plan.target+.02);
  const exited=await a.observedQuote("BTC",exitQuote,at+10);
  assert.equal(exited.kind,"EXIT",JSON.stringify(exited));
  assert.equal(a.state.books.BTC.trades.at(-1).entryAnchoredEvidence.revision,"V8A_ENTRY_OBSERVATION_20261209");
  assert.equal(a.snapshot(at+10).closed,1);
  const v8File=JSON.parse(await readFile(join(dir,"v8-anchored-market-retest-forward.json"),"utf8"));
  assert.equal(v8File.id,"V8_ANCHORED_MARKET_RETEST_FORWARD_20261209");
  const legacyFile=JSON.parse(await readFile(join(dir,"v8-market-retest-forward.json"),"utf8").catch(e=>e.code==="ENOENT"?"{}":Promise.reject(e)));
  assert.equal(legacyFile.id,undefined);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("V8A and V8B reject anchored entries after the 15-minute observation window",async()=>{
 for(const variant of ["V8A","V8B"]){
  const dir=await mkdtemp(join(tmpdir(),"v8-anchored-expiry-"));
  try{
   const {a,plan}=await prepared(dir,variant);
   const at=plan.observedAt+V8_ANCHORED_MAX_ENTRY_DELAY_MS+100;
   const lateQuote=quote("BTC",at,plan.referenceClose-.002,plan.referenceClose);
   const denied=await a.observedQuote("BTC",lateQuote,at+10);
   assert.equal(denied.changed,false);
   assert.equal(denied.reason,"ANCHOR_ENTRY_WINDOW_EXPIRED");
   assert.equal(denied.maxEntryDelayMs,V8_ANCHORED_MAX_ENTRY_DELAY_MS);
   assert.equal(denied.entryDelayMs,V8_ANCHORED_MAX_ENTRY_DELAY_MS+100);
   assert.equal(a.state.books.BTC.position,null);
  }finally{await rm(dir,{recursive:true,force:true});}
 }
});

test("V8A permanently invalidates an anchored setup after its structural stop is touched",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v8a-invalidated-"));
 try{
  const {a,plan,now}=await prepared(dir);
  const at=now+100;
  const touched=quote("BTC",at,plan.stop-.02,plan.stop-.01);
  const invalidated=await a.observedQuote("BTC",touched,at+10);
  assert.equal(invalidated.kind,"ENTRY_PLAN_INVALIDATED");
  assert.ok(a.state.books.BTC.pendingEntryPlan.invalidatedAt);
  const later=at+100;
  const recovered=quote("BTC",later,plan.referenceClose-.002,plan.referenceClose);
  const denied=await a.observedQuote("BTC",recovered,later+10);
  assert.equal(denied.reason,"ANCHOR_PLAN_INVALID");
  assert.equal(a.state.books.BTC.position,null);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("V8A uses its own persistent ledger and never resets the original V8 ledger",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v8a-isolation-"));
 try{
  const legacy=await new V8ForwardShadow(dir,{variant:"V8",entriesEnabled:true}).init();
  const before=structuredClone(legacy.state);
  const a=await new V8ForwardShadow(dir,{variant:"V8A",entriesEnabled:true}).init();
  const after=JSON.parse(await readFile(join(dir,"v8-market-retest-forward.json"),"utf8"));
  assert.deepEqual(after,before);
  assert.equal(a.snapshot().mode,"V8_ANCHORED_MARKET_RETEST_FORWARD_PAPER");
  assert.equal(a.snapshot().anchoredEntries,true);
  assert.equal(a.snapshot().coins.length,8);
  assert.equal(legacy.snapshot().mode,"V8_MARKET_RETEST_FORWARD_PAPER");
 }finally{await rm(dir,{recursive:true,force:true});}
});
