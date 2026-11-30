import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {v10AdaptiveSignal} from "../src/v10-adaptive.js";
import {V8ForwardShadow,V9ForwardShadow,V10ForwardShadow} from "../src/v8-forward-paper.js";
import {auditClosedTrade,summarizeClosedReview} from "../src/v4-closed-trade-review.js";
const step=1800000,start=Date.UTC(2026,10,25);
function trend(){
 const b=Array.from({length:180},(_,i)=>{const c=100+i*.1;return {time:start+i*step,open:c-.08,close:c,high:c+.2,low:c-1.2,volume:100};});
 const x=b.at(-1);x.close+=.35;x.high=x.close+.15;x.open=x.close-.35;return b;
}
const mirror=b=>b.map(x=>({...x,open:250-x.open,close:250-x.close,high:250-x.low,low:250-x.high}));
test("V10 adaptive retest is bidirectional, causal, rejects missing market context",()=>{
 const b=trend(),at=b.at(-1).time+step,m=mirror(b);
 assert.equal(v10AdaptiveSignal(b,b,at).policy,"V10_TREND_RETEST_LONG");
 assert.equal(v10AdaptiveSignal(m,m,at).policy,"V10_TREND_RETEST_SHORT");
 const future={...b.at(-1),time:at,open:1,high:10000,low:1,close:9000};
 assert.deepEqual(v10AdaptiveSignal([...b,future],[...b,future],at),v10AdaptiveSignal(b,b,at));
 assert.equal(v10AdaptiveSignal(b,b.slice(0,-1),at).side,0);
});
test("V10 routes transition sweep without changing V9 policy",()=>{
 const b=Array.from({length:179},(_,i)=>({time:start+i*step,open:100,close:100,high:100.6,low:99.4,volume:100})),btc=b.map(x=>({...x}));
 Object.assign(b[177],{open:99.9,close:100.2,high:100.4,low:98.9});
 Object.assign(b[178],{open:100.2,close:100.8,high:100.9,low:100.1});
 Object.assign(btc[178],{open:100,close:100.8,high:100.9,low:99.9});
 assert.equal(v10AdaptiveSignal(b,btc,b.at(-1).time+step).policy,"V10_TRANSITION_SWEEP_LONG");
});
test("V10 observed entry/exit persist independently; no imported positions",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v10-forward-"));try{
 const b=trend(),at=b.at(-1).time+step;let now=at-step;
 const a=await new V8ForwardShadow(dir,{clock:()=>now}).init();
 const c=await new V9ForwardShadow(dir,{clock:()=>now}).init();
 const z=await new V10ForwardShadow(dir,{clock:()=>now}).init();
 await z.scan("BTC",b.slice(0,-1),b.slice(0,-1),now);
 assert.equal(z.snapshot(now).open,0);assert.equal(z.snapshot(now).coins.find(x=>x.coin==="BTC").pending,0);
 now=at+1000;assert.equal((await z.scan("BTC",b,b,now)).pending,1);
 const q=(bid,ask)=>({coin:"BTC",symbol:"BTCUSDT",bid,ask,bidQty:100,askQty:100,spreadBps:10000*(ask-bid)/((ask+bid)/2),receivedAt:now});
 assert.equal((await z.observedQuote("BTC",q(118.24,118.25),now)).kind,"ENTRY");
 const p=z.state.books.BTC.position;assert.equal(p.signalPolicy,"V10_TREND_RETEST_LONG");
 now+=1000;assert.equal((await z.observedQuote("BTC",q(p.target+.1,p.target+.11),now)).kind,"EXIT");
 assert.equal(a.snapshot(now).closed,0);assert.equal(c.snapshot(now).closed,0);
 const reload=await new V10ForwardShadow(dir,{clock:()=>now}).init();
 assert.equal(reload.snapshot(now).closed,1);assert.equal(reload.snapshot(now).realOrders,false);
 assert.equal(JSON.parse(await readFile(join(dir,"v10-adaptive-forward.json"),"utf8")).id,"V10_ADAPTIVE_FORWARD_20261130");
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("saved trade comparison uses only full interior bars, matched costs, no mutation",()=>{
 const t={side:"SHORT",entryTime:start+1000,exitTime:start+3*step+1000,entryPrice:100,exitPrice:102,qty:1,netPnl:-2.2};
 const bars=[{time:start,open:100,high:999,low:1,close:100},{time:start+step,open:101,high:102,low:99,close:101},{time:start+2*step,open:101,high:103,low:100,close:102},{time:start+3*step,open:102,high:999,low:1,close:102}];
 const before=JSON.stringify({t,bars}),r=auditClosedTrade("BTC",t,bars,start+4*step);
 assert.equal(r.state,"VALID");assert.equal(r.excursion.bars,2);assert.equal(r.excursion.favorablePct,1);assert.equal(r.excursion.adversePct,3);
 assert.equal(r.delayed.entryPrice,101);assert.ok(r.reverse.base>r.reverse.stress);
 assert.equal(JSON.stringify({t,bars}),before);
 const missing=auditClosedTrade("BTC",t,bars.slice(0,2),start+4*step);assert.equal(missing.delayed,null);
 const s=summarizeClosedReview([r,missing],start+4*step);assert.equal(s.actual.n,2);assert.equal(s.actual.delayed.n,1);assert.equal(s.losses.n,2);assert.equal(s.tradeLedgerModified,false);
});

test("V10 compression breakout is a distinct bidirectional setup; low volume cannot admit it",()=>{
 const b=trend(),at=b.at(-1).time+step;
 for(let i=171;i<179;i++)Object.assign(b[i],{open:117.5,close:117.5,high:117.6,low:117.4,volume:100});
 Object.assign(b[179],{open:117.5,close:117.8,high:117.9,low:117.4,volume:150});
 assert.equal(v10AdaptiveSignal(b,b,at).policy,"V10_COMPRESSION_BREAKOUT_LONG");
 const m=mirror(b);assert.equal(v10AdaptiveSignal(m,m,at).policy,"V10_COMPRESSION_BREAKOUT_SHORT");
 const quiet=b.map((x,i)=>i===179?{...x,volume:80}:x);
 assert.equal(v10AdaptiveSignal(quiet,quiet,at).side,0);
});
