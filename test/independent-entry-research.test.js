import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {V8ForwardShadow,V8_FORWARD_COINS,V8_EXPANSION_COINS,V10ForwardShadow} from "../src/v8-forward-paper.js";
import {v10IndependentSignal} from "../src/v10-adaptive.js";
import {v8Signal} from "../src/v8-market-retest.js";
import {entryTrend,classifyEntryContext,summarizeEntryContext} from "../src/v4-entry-context-review.js";
import {activeCorrelationRisk} from "../src/active-correlation-risk.js";
const step=1800000,start=Date.UTC(2026,10,25);
const trend=(slope=.1)=>Array.from({length:180},(_,i)=>{const c=100+i*slope;return {time:start+i*step,open:c-.05,close:c,high:c+.3,low:c-.4,volume:100};});
const at=start+180*step;
test("new V10 rotates relative strength, avoids duplicate V8 setups and rejects missing context",()=>{
 const b=trend(),btc=trend(.05);
 Object.assign(b[178],{open:117.75,close:118.17,high:118.45,low:117.65,volume:150});
 Object.assign(b[179],{open:118.02,close:118.24,high:118.31,low:117.94});
 const r=v10IndependentSignal(b,btc,at);
 assert.equal(r.policy,"V10_RELATIVE_ROTATION_RETEST_LONG",JSON.stringify(r));
 const mirror=b=>b.map(x=>({...x,open:250-x.open,close:250-x.close,high:250-x.low,low:250-x.high}));
 assert.equal(v10IndependentSignal(mirror(b),mirror(btc),at).policy,"V10_RELATIVE_ROTATION_RETEST_SHORT");
 const future={...b.at(-1),time:at,open:1,close:900,high:1000,low:.5};
 assert.deepEqual(v10IndependentSignal([...b,future],[...btc,future],at),r);
 const shared=Array.from({length:180},(_,i)=>{const c=100+i*.1;return {time:start+i*step,open:c-.08,close:c,high:c+.2,low:c-1.2,volume:100};});
 const sx=shared.at(-1);sx.close+=.35;sx.high=sx.close+.15;sx.open=sx.close-.35;
 assert.equal(v8Signal(shared,shared,at).side,1);
 assert.equal(v10IndependentSignal(shared,shared,at).reason,"SHARED_SETUP_OBSERVED");
 assert.equal(v10IndependentSignal(b,btc.slice(0,-1),at).side,0);
});
test("V8 migration retains original wallets and cannot import old expansion signals",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v8-expand-"));
 try{
 let now=at-step;
 const original=await new V8ForwardShadow(dir,{clock:()=>now}).init();
 await original.scan("BTC",trend().slice(0,-1),trend(.05).slice(0,-1),now);
 const saved=structuredClone(original.state.books);
 now=at;
 const signalFn=(b)=>({side:b.map((_,i)=>i===b.length-1?1:0),policies:b.map(()=> "V8_TEST"),decision:{side:1}});
 const expanded=await new V8ForwardShadow(dir,{clock:()=>now,expand:true,signalFn}).init();
 assert.equal(expanded.coins.length,16);assert.deepEqual(Object.fromEntries(V8_FORWARD_COINS.map(c=>[c,expanded.state.books[c]])),saved);
 for(const c of V8_EXPANSION_COINS)assert.equal(expanded.state.books[c],null);
 await expanded.scan("LINK",trend(),trend(.05),now);
 assert.equal(expanded.state.books.LINK.pendingSignal,0);
 assert.equal(expanded.snapshot(now).cohorts[0].markets,8);
 assert.equal(expanded.snapshot(now).cohorts[1].closed,0);
 assert.equal(expanded.snapshot(now).maxOpen,3);
 const reload=await new V8ForwardShadow(dir,{clock:()=>now,expand:true}).init();
 assert.equal(reload.state.expansionStartedAt,at);assert.deepEqual(reload.state.books,expanded.state.books);
 const v10=await new V10ForwardShadow(dir,{clock:()=>now}).init();assert.equal(v10.coins.length,8);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("entry context matches only completed candles before actual saved trade",()=>{
 const b=trend(),down=trend(-.1),t={entryTime:new Date(at+1000).toISOString(),side:"SHORT",netPnl:-.5};
 assert.equal(entryTrend(b,at+1000),1);
 assert.equal(entryTrend(down,at+1000),-1);
 const a=classifyEntryContext("ETH",t,down,down),o=classifyEntryContext("ETH",t,b,down),u=classifyEntryContext("ETH",t,[],down);
 assert.equal(a.state,"ALIGNED");assert.equal(o.state,"OPPOSED");assert.equal(u.state,"UNAVAILABLE");
 const f={...b.at(-1),time:at,close:1};assert.equal(entryTrend([...b,f],at+1000),1);
 const s=summarizeEntryContext([a,o,u]);assert.equal(s.cohorts.ALIGNED.net,-.5);assert.equal(s.cohorts.UNAVAILABLE.closed,1);
});
test("cross-engine correlation includes new paper engines without changing default",()=>{
 const b=trend().slice(-49),books={V4:{},V5:{},"FAILED LONG":{},V8:{BTC:{coin:"BTC",position:{entry:110,qty:1,side:1}}}};
 const r=activeCorrelationRisk(books,new Map([["BTC",b]]),at);
 assert.equal(r.open,1);assert.equal(r.rows[0].engine,"V8");assert.equal(r.invalidOrMissingEngines,0);
});
