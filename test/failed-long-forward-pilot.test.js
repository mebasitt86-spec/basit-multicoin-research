import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {FailedLongForwardPilot,FAILED_LONG_PILOT_COINS} from "../src/failed-long-forward-pilot.js";
const H=1800000,base=Date.UTC(2026,10,27,12);
const bars=end=>Array.from({length:260},(_,i)=>({
 time:end-260*H+i*H,open:100,close:100,high:102,low:98,volume:1000
}));
const fakeSignals=data=>({side:data.map(()=>-1),policies:data.map(()=>"FAILED_LONG_CONFIRMED_SHORT")});
const q=(coin,at,bid=100,ask=100.01)=>({coin,symbol:coin+"USDT",bid,ask,
 bidQty:100,askQty:100,spreadBps:10000*(ask-bid)/((ask+bid)/2),receivedAt:at});
async function setup(){
 const dir=await mkdtemp(join(tmpdir(),"failed-long-pilot-"));let now=base;
 const clock=()=>now,set=t=>{now=t;};
 const p=await new FailedLongForwardPilot(dir,{clock,signalFn:fakeSignals}).init();
 return {dir,p,clock,set,cleanup:()=>rm(dir,{recursive:true,force:true})};
}
test("Failed LONG starts with exactly four new separate books and no historical or V4 records",async()=>{
 const {dir,p,cleanup}=await setup();
 try{
  await writeFile(join(dir,"active-regime-v4-paper.json"),"V4 must remain untouched");
  assert.deepEqual(FAILED_LONG_PILOT_COINS,["SOL","NEAR","UNI","ICP"]);
  const r=await p.scan("SOL",bars(base));
  assert.equal(r.changed,true);assert.equal(r.pending,0);
  assert.equal(p.snapshot().closed,0);assert.equal(p.snapshot().open,0);
  assert.equal(p.snapshot().historyImported,false);assert.equal(p.snapshot().autoPromoted,false);
  assert.equal(p.snapshot().separateFromV4,true);
  assert.equal(await readFile(join(dir,"active-regime-v4-paper.json"),"utf8"),"V4 must remain untouched");
  assert.equal((await p.scan("ETH",bars(base))).reason,"OUTSIDE_PILOT");
 }finally{await cleanup();}
});
test("Failed LONG admits only a fresh next-half-hour observed quote, persists fee-aware entry and executable stop",async()=>{
 const {dir,p,clock,set,cleanup}=await setup();
 try{
  await p.scan("SOL",bars(base));
  set(base+H);
  const r=await p.scan("SOL",bars(clock()));
  assert.equal(r.pending,-1);
  assert.equal((await p.observedQuote("SOL",q("SOL",clock()-5000))).changed,false);
  assert.equal((await p.observedQuote("SOL",q("NEAR",clock()))).changed,false);
  assert.equal((await p.observedQuote("SOL",q("SOL",clock(),100,101))).changed,false);
  const entry=await p.observedQuote("SOL",q("SOL",clock()));
  assert.equal(entry.changed,true);assert.equal(entry.kind,"ENTRY");
  const pos=p.state.books.SOL.position;
  assert.equal(pos.side,-1);assert.equal(pos.riskBudgetUSDT,.5);
  assert.ok(pos.plannedStopLossAtEntryUSDT<=.500001);
  assert.ok(pos.qty*pos.entry<=20);
  assert.equal(pos.entryQuoteSource,"OBSERVED_SPOT_BOOK");
  set(clock()+3000);
  const exit=await p.observedQuote("SOL",q("SOL",clock(),pos.stop+.03,pos.stop+.04));
  assert.equal(exit.kind,"EXIT");assert.ok(exit.netPnl<0);
  assert.equal(p.snapshot().coins.find(c=>c.coin==="SOL").quoteExits,1);
  assert.equal(p.snapshot().coins.find(c=>c.coin==="SOL").fallbackExits,0);
  const persisted=await new FailedLongForwardPilot(dir,{clock,signalFn:fakeSignals}).init();
  assert.equal(persisted.snapshot().closed,1);
  assert.equal(persisted.snapshot().open,0);
  assert.equal(persisted.snapshot().coins.find(c=>c.coin==="SOL").lastExit.reason,"STOP");
 }finally{await cleanup();}
});
test("Failed LONG concurrent candidate entries obey two-position limit and exits still work",async()=>{
 const {p,clock,set,cleanup}=await setup();
 try{
  for(const coin of FAILED_LONG_PILOT_COINS)await p.scan(coin,bars(base));
  set(base+H);
  for(const coin of FAILED_LONG_PILOT_COINS)await p.scan(coin,bars(clock()));
  const results=await Promise.all(FAILED_LONG_PILOT_COINS.map(c=>p.observedQuote(c,q(c,clock()))));
  assert.equal(results.filter(x=>x.changed&&x.kind==="ENTRY").length,2);
  assert.equal(p.snapshot().open,2);
  assert.equal(results.filter(x=>x.reason==="FAILED_LONG_PILOT_TWO_POSITION_LIMIT").length,2);
  const coin=p.snapshot().coins.find(c=>c.open).coin,pos=p.state.books[coin].position;
  set(clock()+5000);
  const exit=await p.observedQuote(coin,q(coin,clock(),pos.target-.04,pos.target-.03));
  assert.equal(exit.kind,"EXIT");assert.ok(exit.netPnl>0);assert.equal(p.snapshot().open,1);
 }finally{await cleanup();}
});
test("Failed LONG rejects unclosed candle and expired signal, never backdates outage entries",async()=>{
 const {p,clock,set,cleanup}=await setup();
 try{
  await assert.rejects(()=>p.scan("SOL",bars(base+H)),/FAILED_LONG_UNCLOSED_BAR/);
  await p.scan("SOL",bars(base));set(base+H);
  await p.scan("SOL",bars(clock()));set(base+2*H);
  assert.equal((await p.observedQuote("SOL",q("SOL",clock()))).reason,"SIGNAL_EXPIRED");
  set(base+5*H);
  await p.scan("SOL",bars(clock()));
  assert.equal(p.snapshot().closed,0);assert.equal(p.snapshot().open,0);
  assert.equal(p.state.books.SOL.pendingSignalTime,clock()-H);
 }finally{await cleanup();}
});
test("Failed LONG serialized write rejects quote that became stale while queued",async()=>{
 const {p,clock,set,cleanup}=await setup();
 try{
  await p.scan("SOL",bars(base));set(base+H);
  await p.scan("SOL",bars(clock()));
  let release;const hold=new Promise(r=>{release=r;});
  p.queue=hold;
  const result=p.observedQuote("SOL",q("SOL",clock()));
  set(clock()+2000);release();
  assert.equal((await result).changed,false);assert.equal(p.snapshot().open,0);
 }finally{await cleanup();}
});
test("Failed LONG invalid persisted identity fails closed without reset",async()=>{
 const {dir,clock,cleanup}=await setup();
 try{
  const file=join(dir,"failed-long-four-coin-forward-pilot.json");
  await writeFile(file,JSON.stringify({version:1,id:"WRONG",paperOnly:true}));
  await assert.rejects(()=>new FailedLongForwardPilot(dir,{clock}).init(),/FAILED_LONG_PILOT_INVALID_STATE_NO_RESET/);
  assert.match(await readFile(file,"utf8"),/WRONG/);
 }finally{await cleanup();}
});

test("failed LONG marks stay independent and missing quote leaves open PnL unavailable",async()=>{
 const {p,clock,set,cleanup}=await setup();
 try{
  await p.scan("SOL",bars(base));set(base+H);await p.scan("SOL",bars(clock()));
  assert.equal((await p.observedQuote("SOL",q("SOL",clock()))).kind,"ENTRY");
  const prior=JSON.stringify(p.state),good=q("SOL",clock(),98.99,99);
  const r=p.snapshot(clock(),new Map([["SOL",good]]));
  assert.equal(r.markedOpen,1);assert.equal(r.unpricedOpen,0);assert.ok(r.unrealizedNetUSDT>0);
  assert.equal(p.snapshot(clock(),new Map([["SOL",q("UNI",clock())]])).unrealizedNetUSDT,null);
  assert.equal(p.snapshot(clock()+1501,new Map([["SOL",good]])).unpricedOpen,1);
  assert.equal(JSON.stringify(p.state),prior);
 }finally{await cleanup();}
});
