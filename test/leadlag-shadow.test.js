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

test("BTC upward and downward bursts produce independent non-backfilled cost-aware research",()=>{
 const x=make(["BTC","ETH"]),q=new Map(),total=142;
 for(let i=0;i<=total;i++){
  const at=START+i*1000;
  const btc=i<5?100:i<95?100.2:100;
  q.set("BTC",quote("BTC",btc,at));
  q.set("ETH",quote("ETH",50+(i>=101?0.05:0),at));
  x.tick(q,at);
 }
 const study=x.snapshot(START+total*1000),btc=study.directionalResults.find(r=>r.coin==="BTC");
 assert.equal(study.signals,2);
 assert.deepEqual(study.directionalSignals,{UP:1,DOWN:1});
 assert.equal(study.directionalSinceAt,new Date(START+5000).toISOString());
 assert.equal(btc.directions.find(x=>x.direction==="UP").windows[0].samples,1);
 assert.equal(btc.directions.find(x=>x.direction==="DOWN").windows[0].samples,1);
 assert.equal(study.results.find(r=>r.coin==="ETH").windows[0].samples,2,"unsplit source preserved");
 assert.equal(study.directionalResults.find(r=>r.coin==="ETH").directions.every(d=>d.windows[0].qualifiedForTrading===false),true);
 const saved=x.serialize(),y=make(["BTC","ETH"]);
 assert.equal(y.restore(saved),true);
 assert.deepEqual(y.snapshot(START+total*1000).directionalSignals,{UP:1,DOWN:1});
 assert.equal(y.snapshot(START+total*1000).directionalResults.find(r=>r.coin==="BTC").directions[0].windows[0].samples,1);
});
test("legacy saved 5/10/30-second aggregate research is preserved without invented directional labels",()=>{
 const original=make(["BTC","ETH"]),q=new Map();
 for(let i=0;i<=36;i++){
  const at=START+i*1000;
  q.set("BTC",quote("BTC",i<5?100:100.2,at));
  q.set("ETH",quote("ETH",50,at));
  original.tick(q,at);
 }
 const legacy=original.serialize();
 delete legacy.directionalAggregates;
 delete legacy.directionalStartedAt;
 delete legacy.directionalSignals;
 const recovered=make(["BTC","ETH"]);
 assert.equal(recovered.restore(legacy),true);
 const out=recovered.snapshot(START+36000);
 assert.equal(out.results.find(r=>r.coin==="ETH").windows[0].samples,1);
 assert.equal(out.directionalResults.find(r=>r.coin==="ETH").directions[0].windows[0].samples,0);
 assert.equal(out.directionalSinceAt,null);
});

test("isolated BTC momentum uses confirmed 60s and 300s moves and future cost-aware observations",()=>{
 const x=new SpotLeadLagResearch({coins:["BTC"],btcMomentum:true}),q=new Map();
 for(let i=0;i<=1202;i++){
  const at=START+i*1000;
  const mid=i<300?100:i<360?99.4:i<480?98.8:98;
  q.set("BTC",quote("BTC",mid,at));x.tick(q,at);
  if(i===299)assert.equal(x.snapshot(at).signals,0);
  if(i===300){assert.equal(x.snapshot(at).signals,1);assert.equal(x.snapshot(at).resolved,0);}
  if(i===359)assert.equal(x.snapshot(at).resolved,0);
 }
 const s=x.snapshot(START+1202000);
 assert.equal(s.signals,1);assert.equal(s.resolved,4);
 assert.deepEqual(s.windowsSeconds,[60,180,300,900]);
 assert.equal(s.directionalSignals.DOWN,1);
 assert.ok(s.directionalResults[0].directions.find(d=>d.direction==="DOWN").windows[0].meanHypotheticalNetBps>0);
 assert.equal(s.paperLedgerWrites,false);assert.equal(s.liveOrders,false);
 const restored=new SpotLeadLagResearch({coins:["BTC"],btcMomentum:true});
 assert.equal(restored.restore(x.serialize()),true);
 assert.equal(restored.snapshot(START+1202000).resolved,4);
 assert.equal(make().restore(x.serialize()),false,"research profiles cannot mix");
});
test("BTC momentum fails closed with stale feed or incomplete five-minute history",()=>{
 const x=new SpotLeadLagResearch({coins:["BTC"],btcMomentum:true}),q=new Map();
 for(let i=0;i<=400;i++){
  const at=START+i*1000;
  q.set("BTC",quote("BTC",i<300?100:99,at-(i===250?5000:0)));x.tick(q,at);
 }
 assert.equal(x.snapshot(START+400000).signals,0);
});

test("BTC intrabar interrupted horizons reconcile without synthetic observations",()=>{
 const x=new SpotLeadLagResearch({coins:["BTC"],btcMomentum:true}),q=new Map();
 for(let i=0;i<=360;i++){
  const at=START+i*1000;
  q.set("BTC",quote("BTC",i<300?100:99,at));x.tick(q,at);
 }
 assert.equal(x.snapshot(START+360000).resolved,1);
 assert.equal(x.snapshot(START+360000).pendingObservations,3);
 assert.equal(x.snapshot(START+360000).observationCountsReconciled,true);
 const y=new SpotLeadLagResearch({coins:["BTC"],btcMomentum:true});
 assert.equal(y.restore(x.serialize()),true);
 assert.equal(y.snapshot(START+361000).interruptedObservations,3);
 assert.equal(y.snapshot(START+361000).pendingObservations,0);
 assert.equal(y.snapshot(START+361000).observationCountsReconciled,true);
 assert.equal(y.dirty,true);
 const z=new SpotLeadLagResearch({coins:["BTC"],btcMomentum:true});
 z.restore(y.serialize());
 assert.equal(z.snapshot(START+362000).interruptedObservations,3);
 assert.equal(z.snapshot(START+362000).observationCountsReconciled,true);
});
test("BTC intrabar rebound and missing future book do not become profitable fills",()=>{
 const x=new SpotLeadLagResearch({coins:["BTC"],btcMomentum:true}),q=new Map();
 for(let i=0;i<=1203;i++){
  const at=START+i*1000;
  if(i<480||i>482)q.set("BTC",quote("BTC",i<300?100:i<360?99:101,at));
  else q.delete("BTC");
  x.tick(q,at);
 }
 const s=x.snapshot(START+1203000);
 assert.equal(s.signals,1);
 assert.equal(s.resolved,3);
 assert.equal(s.unavailable,1);
 assert.equal(s.observationCountsReconciled,true);
 assert.ok(s.directionalResults[0].directions.find(d=>d.direction==="DOWN").windows[0].meanHypotheticalNetBps<0);
});
