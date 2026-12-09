import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {V5ForwardShadow,V5_FORWARD_COINS} from "../src/v5-forward-shadow.js";
const H=3600000,base=Date.UTC(2026,10,27,12);
const bars=end=>Array.from({length:260},(_,i)=>({
 time:end-260*H+i*H,open:100,close:100,high:102,low:98,volume:1000
}));
const fakeSignals=data=>({side:data.map(()=>-1),policies:data.map(()=>"V5_1H_EXPANSION_SHORT")});
const q=(coin,at,bid=100,ask=100.01)=>({coin,symbol:coin+"USDT",bid,ask,
 bidQty:100,askQty:100,spreadBps:10000*(ask-bid)/((ask+bid)/2),receivedAt:at});
async function setup(){
 const dir=await mkdtemp(join(tmpdir(),"v5-shadow-"));let now=base;
 const clock=()=>now,set=t=>{now=t;};
 const p=await new V5ForwardShadow(dir,{clock,signalFn:fakeSignals}).init();
 return {dir,p,clock,set,cleanup:()=>rm(dir,{recursive:true,force:true})};
}
test("V5 starts with exactly four new separate books and no historical or V4 records",async()=>{
 const {dir,p,cleanup}=await setup();
 try{
  await writeFile(join(dir,"active-regime-v4-paper.json"),"V4 must remain untouched");
  assert.deepEqual(V5_FORWARD_COINS,["BTC","ETC","FIL","SOL"]);
  const r=await p.scan("BTC",bars(base));
  assert.equal(r.changed,true);assert.equal(r.pending,0);
  assert.equal(p.snapshot().closed,0);assert.equal(p.snapshot().open,0);
  assert.equal(p.snapshot().historyImported,false);assert.equal(p.snapshot().autoPromoted,false);
  assert.equal(p.snapshot().separateFromV4,true);
  assert.equal(await readFile(join(dir,"active-regime-v4-paper.json"),"utf8"),"V4 must remain untouched");
  assert.equal((await p.scan("ETH",bars(base))).reason,"OUTSIDE_PILOT");
 }finally{await cleanup();}
});
test("V5 admits only a fresh next-hour observed quote, persists fee-aware entry and executable stop",async()=>{
 const {dir,p,clock,set,cleanup}=await setup();
 try{
  await p.scan("BTC",bars(base));
  set(base+H);
  const r=await p.scan("BTC",bars(clock()));
  assert.equal(r.pending,-1);
  assert.equal((await p.observedQuote("BTC",q("BTC",clock()-5000))).changed,false);
  assert.equal((await p.observedQuote("BTC",q("ETC",clock()))).changed,false);
  assert.equal((await p.observedQuote("BTC",q("BTC",clock(),100,101))).changed,false);
  const entry=await p.observedQuote("BTC",q("BTC",clock()));
  assert.equal(entry.changed,true);assert.equal(entry.kind,"ENTRY");
  const pos=p.state.books.BTC.position;
  assert.equal(pos.side,-1);assert.equal(pos.riskBudgetUSDT,1.2);
  assert.ok(pos.plannedStopLossAtEntryUSDT<=1.200001);
  assert.ok(pos.qty*pos.entry<=60);
  assert.equal(pos.entryQuoteSource,"OBSERVED_SPOT_BOOK");
  set(clock()+3000);
  const exit=await p.observedQuote("BTC",q("BTC",clock(),pos.stop+.03,pos.stop+.04));
  assert.equal(exit.kind,"EXIT");assert.ok(exit.netPnl<0);
  assert.equal(p.snapshot().coins.find(c=>c.coin==="BTC").quoteExits,1);
  assert.equal(p.snapshot().coins.find(c=>c.coin==="BTC").fallbackExits,0);
  const persisted=await new V5ForwardShadow(dir,{clock,signalFn:fakeSignals}).init();
  assert.equal(persisted.snapshot().closed,1);
  assert.equal(persisted.snapshot().open,0);
  assert.equal(persisted.snapshot().coins.find(c=>c.coin==="BTC").lastExit.reason,"STOP");
 }finally{await cleanup();}
});
test("V5 concurrent candidate entries obey two-position limit and exits still work",async()=>{
 const {p,clock,set,cleanup}=await setup();
 try{
  for(const coin of V5_FORWARD_COINS)await p.scan(coin,bars(base));
  set(base+H);
  for(const coin of V5_FORWARD_COINS)await p.scan(coin,bars(clock()));
  const results=await Promise.all(V5_FORWARD_COINS.map(c=>p.observedQuote(c,q(c,clock()))));
  assert.equal(results.filter(x=>x.changed&&x.kind==="ENTRY").length,2);
  assert.equal(p.snapshot().open,2);
  assert.equal(results.filter(x=>x.reason==="V5_SHADOW_TWO_POSITION_LIMIT").length,2);
  const coin=p.snapshot().coins.find(c=>c.open).coin,pos=p.state.books[coin].position;
  set(clock()+5000);
  const exit=await p.observedQuote(coin,q(coin,clock(),pos.target-.04,pos.target-.03));
  assert.equal(exit.kind,"EXIT");assert.ok(exit.netPnl>0);assert.equal(p.snapshot().open,1);
 }finally{await cleanup();}
});
test("V5 rejects unclosed candle and expired signal, never backdates outage entries",async()=>{
 const {p,clock,set,cleanup}=await setup();
 try{
  await assert.rejects(()=>p.scan("BTC",bars(base+H)),/V5_UNCLOSED_BAR/);
  await p.scan("BTC",bars(base));set(base+H);
  await p.scan("BTC",bars(clock()));set(base+2*H);
  assert.equal((await p.observedQuote("BTC",q("BTC",clock()))).reason,"SIGNAL_EXPIRED");
  set(base+5*H);
  await p.scan("BTC",bars(clock()));
  assert.equal(p.snapshot().closed,0);assert.equal(p.snapshot().open,0);
  assert.equal(p.state.books.BTC.pendingSignalTime,clock()-H);
 }finally{await cleanup();}
});
test("V5 serialized write rejects quote that became stale while queued",async()=>{
 const {p,clock,set,cleanup}=await setup();
 try{
  await p.scan("BTC",bars(base));set(base+H);
  await p.scan("BTC",bars(clock()));
  let release;const hold=new Promise(r=>{release=r;});
  p.queue=hold;
  const result=p.observedQuote("BTC",q("BTC",clock()));
  set(clock()+2000);release();
  assert.equal((await result).changed,false);assert.equal(p.snapshot().open,0);
 }finally{await cleanup();}
});
test("V5 invalid persisted identity fails closed without reset",async()=>{
 const {dir,clock,cleanup}=await setup();
 try{
  const file=join(dir,"v5-four-coin-forward-shadow.json");
  await writeFile(file,JSON.stringify({version:1,id:"WRONG",paperOnly:true}));
  await assert.rejects(()=>new V5ForwardShadow(dir,{clock}).init(),/V5_SHADOW_INVALID_STATE_NO_RESET/);
  assert.match(await readFile(file,"utf8"),/WRONG/);
 }finally{await cleanup();}
});

test("V5 open marks use actual fresh same-symbol ask and never mark stale quote as zero",async()=>{
 const {p,clock,set,cleanup}=await setup();
 try{
  await p.scan("BTC",bars(base));set(base+H);
  await p.scan("BTC",bars(clock()));
  assert.equal((await p.observedQuote("BTC",q("BTC",clock()))).kind,"ENTRY");
  const before=JSON.stringify(p.state),quote=q("BTC",clock(),98.99,99);
  const report=p.snapshot(clock(),new Map([["BTC",quote]]));
  assert.equal(report.markedOpen,1);assert.equal(report.unpricedOpen,0);
  assert.ok(report.unrealizedNetUSDT>0);
  assert.equal(report.coins.find(c=>c.coin==="BTC").mark.markStatus,"FRESH_EXECUTABLE_SIDE_ESTIMATE");
  const stale=p.snapshot(clock()+2000,new Map([["BTC",quote]]));
  assert.equal(stale.unpricedOpen,1);assert.equal(stale.unrealizedNetUSDT,null);
  assert.equal(stale.coins.find(c=>c.coin==="BTC").mark.markStatus,"STALE_QUOTE");
  assert.equal(p.snapshot().unrealizedNetUSDT,null);
  assert.equal(JSON.stringify(p.state),before);
 }finally{await cleanup();}
});

test("V5 entry pause preserves state and permits exits for existing paper positions",async()=>{
 const {dir,p,clock,set,cleanup}=await setup();
 try{
  await p.scan("BTC",bars(base));set(base+H);await p.scan("BTC",bars(clock()));
  assert.equal((await p.observedQuote("BTC",q("BTC",clock()))).kind,"ENTRY");
  const paused=await new V5ForwardShadow(dir,{clock,signalFn:fakeSignals,entriesEnabled:false}).init();
  assert.equal(paused.snapshot().entryPaused,true);
  assert.equal(paused.snapshot().entriesEnabled,false);
  assert.equal(paused.snapshot().open,1);
  assert.equal(paused.snapshot().closed,0);
  await paused.scan("ETC",bars(base));set(base+H);await paused.scan("ETC",bars(clock()));
  const denied=await paused.observedQuote("ETC",q("ETC",clock()));
  assert.equal(denied.changed,false);
  assert.equal(denied.reason,"V5_NEW_ENTRIES_PAUSED");
  const pos=paused.state.books.BTC.position;
  set(clock()+5000);
  const exit=await paused.observedQuote("BTC",q("BTC",clock(),pos.stop+.03,pos.stop+.04));
  assert.equal(exit.changed,true);
  assert.equal(exit.kind,"EXIT");
  assert.equal(paused.snapshot().open,0);
  assert.equal(paused.snapshot().closed,1);
  const restored=await new V5ForwardShadow(dir,{clock,signalFn:fakeSignals,entriesEnabled:false}).init();
  assert.equal(restored.snapshot().closed,1);
  assert.equal(restored.snapshot().entriesEnabled,false);
 }finally{await cleanup();}
});
