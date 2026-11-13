import test from "node:test";
import assert from "node:assert/strict";
import {SpotLeadLagResearch} from "../src/leadlag-shadow.js";

const START=Date.UTC(2026,10,13,12,0,0);
const quote=(coin,mid,at,spreadBps=1)=>({
  coin,symbol:coin+"USDT",bid:mid*(1-spreadBps/20000),
  ask:mid*(1+spreadBps/20000),receivedAt:at});
const make=(coins=["BTC","ETH","SOL"])=>new SpotLeadLagResearch({coins});
test("records only forward observations at 5s, 10s and 30s, not historical candles",()=>{
  const x=make(),q=new Map();let at;
  for(let i=0;i<=36;i++){
    at=START+i*1000;
    q.set("BTC",quote("BTC",i<5?100:100.20,at));
    q.set("ETH",quote("ETH",i<5?50:50*(i>=10?1.002:1),at));
    q.set("SOL",quote("SOL",i<5?80:80*(i>=15?1.003:1),at));
    x.tick(q,at);
    if(i===5){const s=x.snapshot(at);assert.equal(s.signals,1);assert.equal(s.resolved,0);}
    if(i===9)assert.equal(x.snapshot(at).resolved,0,"no look-ahead before five seconds");
  }
  const s=x.snapshot(at);
  assert.equal(s.signals,1,"cooldown prevents repeated triggers");
  assert.equal(s.active,0);
  assert.equal(s.resolved,9,"three coins times three future horizons");
  assert.equal(s.results.find(a=>a.coin==="ETH").windows[0].samples,1);
  assert.ok(s.results.find(a=>a.coin==="ETH").windows[0].meanHypotheticalNetBps<0,
    "spread fees and slippage can make a positive gross midquote move unprofitable");
  assert.equal(s.results.find(a=>a.coin==="SOL").windows[1].samples,1);
  assert.equal(s.liveOrders,false);assert.equal(s.paperLedgerWrites,false);
  assert.equal(s.results.find(a=>a.coin==="BTC").windows[0].qualifiedForTrading,false);
});
test("missing and stale quotes do not create fabricated event outcomes",()=>{
  const x=make(["BTC","ETH"]),q=new Map();let at;
  for(let i=0;i<=40;i++){
    at=START+i*1000;
    q.set("BTC",quote("BTC",i<5?100:100.2,at));
    if(i<5||i>35)q.set("ETH",quote("ETH",50,at));
    x.tick(q,at);
  }
  const s=x.snapshot(at);
  assert.equal(s.signals,1);
  assert.ok(s.unavailable>=1);
  assert.equal(s.results.find(a=>a.coin==="ETH").windows[0].samples,0);
  assert.equal(s.results.find(a=>a.coin==="ETH").windows[1].samples,0);
  assert.equal(s.results.find(a=>a.coin==="ETH").windows[2].samples,1,"a genuinely observed quote one second after the 30-second horizon is valid within grace");
});
test("bad BTC timestamps cannot trigger signals and no event occurs without two valid books",()=>{
  const x=make(["BTC","ETH"]),q=new Map();
  for(let i=0;i<10;i++){
    const at=START+i*1000;
    q.set("BTC",quote("BTC",i<5?100:102,at-4000));
    q.set("ETH",quote("ETH",50,at));
    x.tick(q,at);
  }
  assert.equal(x.snapshot(START+10000).signals,0);
});
test("aggregated research survives restore, but pending signals cannot be backfilled",()=>{
  const x=make(["BTC","ETH"]),q=new Map();
  for(let i=0;i<=37;i++){
    const at=START+i*1000;
    q.set("BTC",quote("BTC",i<5?100:100.2,at));
    q.set("ETH",quote("ETH",50,at));
    x.tick(q,at);
  }
  const prior=x.snapshot(START+37000),persist=x.serialize(),restored=make(["BTC","ETH"]);
  assert.equal(restored.restore(persist),true);
  assert.equal(restored.snapshot(START+38000).resolved,prior.resolved);
  assert.equal(restored.snapshot(START+38000).active,0);
  assert.equal(restored.snapshot(START+38000).signals,prior.signals);
  assert.equal(restored.restore({version:0,aggregates:{}}),false);
  assert.equal(JSON.stringify(persist).includes("ADMIN_TOKEN"),false);
});

test("one-second-late future quote is included instead of falsely declared missing",()=>{
 const x=make(),q=new Map();
 for(let i=0;i<=13;i++){
  const at=START+i*1000;
  q.set("BTC",quote("BTC",i<5?100:100.2,at));
  // The 5-second future horizon is at t=10: ETH does not publish until t=11.
  if(i!==10)q.set("ETH",quote("ETH",50,at));
  q.set("SOL",quote("SOL",80,at));
  x.tick(q,at);
  if(i===10){assert.equal(x.snapshot(at).resolved,2);
    assert.equal(x.snapshot(at).unavailable,0,"deadline has not expired");}
 }
 const s=x.snapshot(START+13000);
 assert.equal(s.results.find(r=>r.coin==="ETH").windows[0].samples,1);
 assert.equal(s.unavailable,0);
 assert.equal(s.resolved,3);
});
test("a pre-horizon quote is never counted even if it remains fresh at horizon",()=>{
 const x=make(),q=new Map();
 for(let i=0;i<=13;i++){
  const at=START+i*1000;
  q.set("BTC",quote("BTC",i<5?100:100.2,at));
  if(i<=9)q.set("ETH",quote("ETH",50,at));
  q.set("SOL",quote("SOL",80,at));
  x.tick(q,at);
 }
 const s=x.snapshot(START+13000);
 assert.equal(s.results.find(r=>r.coin==="ETH").windows[0].samples,0);
 assert.equal(s.unavailable,1);
});
