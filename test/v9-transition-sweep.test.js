import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {v9TransitionSignal} from "../src/v9-transition-sweep.js";
import {V8ForwardShadow,V9ForwardShadow} from "../src/v8-forward-paper.js";
const step=1800000,start=Date.UTC(2026,10,25);
const fixture=()=>{
 const b=Array.from({length:179},(_,i)=>({time:start+i*step,open:100,close:100,high:100.6,low:99.4,volume:100})),btc=b.map(x=>({...x}));
 Object.assign(b[177],{open:99.9,close:100.2,high:100.4,low:98.9});
 Object.assign(b[178],{open:100.2,close:100.8,high:100.9,low:100.1});
 Object.assign(btc[178],{open:100,close:100.8,high:100.9,low:99.9});
 return {b,btc,at:b.at(-1).time+step};
};
const mirror=b=>b.map(x=>({...x,open:200-x.open,close:200-x.close,high:200-x.low,low:200-x.high}));
test("V9 detects confirmed transition sweep in both directions; no blanket reversal",()=>{
 const {b,btc,at}=fixture();
 assert.equal(v9TransitionSignal(b,btc,at).side,1);
 assert.equal(v9TransitionSignal(mirror(b),mirror(btc),at).side,-1);
 assert.equal(v9TransitionSignal(b,mirror(btc),at).side,0);
 const noSweep=b.map((x,i)=>i===177?{...x,low:99.4}:x);
 assert.equal(v9TransitionSignal(noSweep,btc,at).side,0);
});
test("V9 never uses unclosed candles, requires complete context, and rejects volume spikes",()=>{
 const {b,btc,at}=fixture(),future={time:at,open:100,high:200,low:1,close:199,volume:9999};
 assert.deepEqual(v9TransitionSignal([...b,future],[...btc,future],at),v9TransitionSignal(b,btc,at));
 assert.equal(v9TransitionSignal(b,btc.slice(0,-1),at).side,0);
 assert.equal(v9TransitionSignal(b.map((x,i)=>i===178?{...x,volume:1000}:x),btc,at).side,0);
});
test("V9 uses its own durable identity and forward quote fills; V8 remains unchanged",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v9-paper-"));try{
 const {b,btc,at}=fixture();let now=at-step;
 const a=await new V8ForwardShadow(dir,{clock:()=>now}).init();
 const z=await new V9ForwardShadow(dir,{clock:()=>now}).init();
 await z.scan("BTC",b.slice(0,-1),btc.slice(0,-1),now);assert.equal(z.snapshot(now).open,0);
 now=at+1000;await z.scan("BTC",b,btc,now);
 const row=z.snapshot(now).coins.find(x=>x.coin==="BTC");
 assert.equal(row.lastCandleClosedAt,new Date(at).toISOString());
 assert.equal(row.missingClosedCandles,0);
 assert.equal(row.candleState,"CURRENT");
 const late=z.snapshot(now+step).coins.find(x=>x.coin==="BTC");
 assert.equal(late.missingClosedCandles,1);
 assert.equal(late.candleState,"LAGGING");
 const q=(bid,ask)=>({coin:"BTC",symbol:"BTCUSDT",bid,ask,bidQty:100,askQty:100,spreadBps:10000*(ask-bid)/((ask+bid)/2),receivedAt:now});
 const entered=await z.observedQuote("BTC",q(100.8,100.81),now);assert.equal(entered.kind,"ENTRY");
 const pos=z.state.books.BTC.position;assert.equal(pos.signalPolicy,"V9_TRANSITION_SWEEP_LONG");
 now+=1000;const exited=await z.observedQuote("BTC",q(pos.target+.1,pos.target+.11),now);assert.equal(exited.kind,"EXIT");
 assert.ok(exited.netPnl>0);assert.equal(a.snapshot(now).closed,0);assert.equal(z.snapshot(now).closed,1);
 const reload=await new V9ForwardShadow(dir,{clock:()=>now}).init();assert.equal(reload.snapshot(now).closed,1);
 assert.equal(JSON.parse(await readFile(join(dir,"v8-market-retest-forward.json"),"utf8")).id,"V8_MARKET_RETEST_FORWARD_20261130");
 assert.equal(JSON.parse(await readFile(join(dir,"v9-transition-sweep-forward.json"),"utf8")).id,"V9_TRANSITION_SWEEP_FORWARD_20261130");
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("V9 decision evidence separates missing sweep, local confirmation and BTC confirmation",()=>{
 const {b,btc,at}=fixture();
 const yes=v9TransitionSignal(b,btc,at);
 assert.equal(yes.evidence.stage,"CONFIRMED");
 assert.equal(yes.evidence.sweepLong,true);
 assert.equal(yes.evidence.confirmationLong,true);
 assert.equal(yes.evidence.marketLong,true);
 const noMarket=v9TransitionSignal(b,mirror(btc),at);
 assert.equal(noMarket.side,0);
 assert.equal(noMarket.evidence.stage,"WAIT_BTC_CONFIRMATION");
 const noSweep=b.map((x,i)=>i===177?{...x,low:99.4}:x);
 assert.equal(v9TransitionSignal(noSweep,btc,at).evidence.stage,"NO_SWEEP");
 const noConfirm=b.map((x,i)=>i===178?{...x,close:100.3}:x);
 assert.equal(v9TransitionSignal(noConfirm,btc,at).evidence.stage,"WAIT_LOCAL_CONFIRMATION");
});
