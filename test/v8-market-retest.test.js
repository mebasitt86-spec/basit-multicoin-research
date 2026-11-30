import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {v8Signal,V8_STEP} from "../src/v8-market-retest.js";
import {V8ForwardShadow} from "../src/v8-forward-paper.js";
import {compactFastResearchReport} from "../src/fast-market-research.js";
const start=Date.UTC(2026,10,25),step=V8_STEP;
function fixture(){
 const b=Array.from({length:180},(_,i)=>{const c=100+i*.1;return {time:start+i*step,open:c-.08,close:c,high:c+.2,low:c-1.2,volume:100};});
 const x=b.at(-1);x.close+=.35;x.high=x.close+.15;x.open=x.close-.35;return b;
}
const mirror=b=>b.map(x=>({...x,open:250-x.open,close:250-x.close,high:250-x.low,low:250-x.high}));
test("V8 confirmed retests work in both directions and reject conflicting market",()=>{
 const b=fixture(),at=b.at(-1).time+step,m=mirror(b);
 assert.equal(v8Signal(b,b,at).side,1);assert.equal(v8Signal(m,m,at).side,-1);
 assert.equal(v8Signal(b,m,at).reason,"MARKET_TRANSITION");
 assert.equal(v8Signal(b.map((x,i)=>i===179?{...x,volume:900}:x),b,at).side,0);
});
test("V8 signal has no lookahead and refuses missing context",()=>{
 const b=fixture(),at=b.at(-1).time+step;
 const future={...b.at(-1),time:at,open:1,high:10000,low:1,close:9000};
 assert.deepEqual(v8Signal([...b,future],[...b,future],at),v8Signal(b,b,at));
 assert.equal(v8Signal(b,b.slice(0,-1),at).side,0);
 assert.equal(v8Signal(b,b.filter((_,i)=>i!==100),at).side,0);
});
test("V8 fresh ledger never backfills historical signals and remains separate after reload",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v8-paper-"));try{
 const b=fixture(),at=b.at(-1).time+step;
 const a=await new V8ForwardShadow(dir,{clock:()=>at}).init();
 await a.scan("BTC",b,b,at);
 const r=a.snapshot(at);assert.equal(r.open,0);assert.equal(r.closed,0);
 assert.equal(r.coins.find(c=>c.coin==="BTC").pending,0);assert.equal(r.realOrders,false);
 const z=await new V8ForwardShadow(dir,{clock:()=>at}).init();
 assert.equal(z.snapshot(at).closed,0);assert.equal(z.snapshot(at).coins.length,8);
 const h=JSON.parse(await readFile(join(dir,"v8-market-retest-forward.json"),"utf8"));assert.equal(h.id,"V8_MARKET_RETEST_FORWARD_20261130");
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("FAST compact health retains counts and full API source unchanged",()=>{
 const r={signals:4,rows:[{cohorts:[{rejected:4,rejectionDiagnostics:{base:{LOW_R:4},recent:[{detail:"large"}]}}]}]};
 const c=compactFastResearchReport(r);assert.equal(c.rows[0].cohorts[0].rejectionDiagnostics.recent.length,0);
 assert.equal(c.rows[0].cohorts[0].rejectionDiagnostics.base.LOW_R,4);
 assert.equal(r.rows[0].cohorts[0].rejectionDiagnostics.recent.length,1);
});

test("V8 saves a new forward confirmed quote entry and exit with no synthetic historical trade",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v8-live-"));try{
 const b=fixture(),at=b.at(-1).time+step;let now=at-step;
 const a=await new V8ForwardShadow(dir,{clock:()=>now}).init();
 await a.scan("BTC",b.slice(0,-1),b.slice(0,-1),now);
 now=at+1000;const scanned=await a.scan("BTC",b,b,now);assert.equal(scanned.pending,1);
 const q=(bid,ask)=>({coin:"BTC",symbol:"BTCUSDT",bid,ask,bidQty:100,askQty:100,spreadBps:10000*(ask-bid)/((ask+bid)/2),receivedAt:now});
 const entered=await a.observedQuote("BTC",q(118.24,118.25),now);assert.equal(entered.kind,"ENTRY");
 const pos=a.state.books.BTC.position;assert.equal(pos.signalPolicy,"V8_MARKET_RETEST_LONG");assert.equal(pos.riskBudgetUSDT,.5);
 now+=1000;const exited=await a.observedQuote("BTC",q(pos.target+.1,pos.target+.11),now);
 assert.equal(exited.kind,"EXIT");assert.ok(exited.netPnl>0);assert.equal(a.snapshot(now).closed,1);
 const z=await new V8ForwardShadow(dir,{clock:()=>now}).init();assert.equal(z.snapshot(now).closed,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
