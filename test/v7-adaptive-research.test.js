import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {V7AdaptiveResearch,V7_COINS,adaptiveSignal,compareV7Exit,advanceV7} from "../src/v7-adaptive-research.js";
const step=1800000,now=Date.UTC(2026,10,29,12);
const bars=(t=now)=>Array.from({length:300},(_,i)=>({time:t-(300-i)*step,open:100,high:102,low:98,close:100,volume:100}));
const signal=()=>({regime:"UPTREND",signal:{side:1,policy:"TREND_PULLBACK",atr:4,regime:"UPTREND",volumeRatio:1.5}});
const none=()=>({regime:"RANGE",signal:null});
test("adaptive classification avoids invented signals and is prefix stable",()=>{
 const b=bars(),before=structuredClone(b);assert.equal(adaptiveSignal(b).signal,null);assert.deepEqual(b,before);
 const next=[...b,{...b.at(-1),time:now,high:110,close:108,volume:300}];assert.deepEqual(adaptiveSignal(next.slice(0,-1)),adaptiveSignal(b));
});
test("identical entry costs for fixed and trailing and stop first on ambiguous candles",()=>{
 const b=bars(now+step);b.at(-1).high=120;b.at(-1).low=90;
 const p={side:1,atr:4,signalAt:now-step};
 for(const stress of [false,true]){const a=compareV7Exit(p,b,stress,false),t=compareV7Exit(p,b,stress,true);assert.equal(a.reason,"STOP");assert.equal(t.reason,"STOP");assert.equal(a.entry,t.entry);assert.equal(a.net,t.net);assert.ok(a.net<0);}
});
test("trailing stop changes only after close, never retroactively",()=>{
 const p={side:1,atr:4,signalAt:now-step},b=bars(now+2*step);
 b.at(-2).high=112;b.at(-2).close=110;b.at(-2).low=98;
 assert.equal(compareV7Exit(p,b.slice(0,-1),false,true).state,"PENDING");
 b.at(-1).open=110;b.at(-1).high=111;b.at(-1).low=103;b.at(-1).close=104;
 const x=compareV7Exit(p,b,false,true);assert.equal(x.reason,"STOP");assert.ok(x.net>0);
});
test("V7 persists separate state, never backfills initial signal, matches outcomes once and rejects stale bars",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v7-test-"));try{
 const v=await new V7AdaptiveResearch(dir,{clock:()=>now,fetcher:async(c,tf,n,opts)=>{assert.ok(V7_COINS.includes(c));assert.equal(tf,"30m");assert.equal(n,300);return bars(opts.now);}}).init();
 await v.scan();const a=v.report();assert.equal(a.current,8);assert.equal(a.signals,0);assert.equal(a.paperEntriesCreated,false);
 const persisted=JSON.parse(await readFile(join(dir,"v7-adaptive-research-v1.json"),"utf8"));assert.equal(persisted.mode,a.mode);
 const restored=await new V7AdaptiveResearch(dir,{clock:()=>now}).init();assert.equal(restored.report().current,8);
 const r=restored.state.rows.BTC;
 assert.throws(()=>advanceV7(r,bars(),now+step,signal),/STALE/);
 advanceV7(r,bars(now+step),now+step,signal);assert.equal(r.signals,1);assert.ok(r.pending);
 const next=bars(now+2*step);next.at(-1).high=120;next.at(-1).low=90;
 advanceV7(r,next,now+2*step,none);assert.equal(r.pending,null);assert.equal(r.cohorts.TREND_PULLBACK.matched,1);
 advanceV7(r,next,now+2*step,none);assert.equal(r.cohorts.TREND_PULLBACK.matched,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("V7 terminal labels research and clears private results at sign-in",async()=>{
 const html=await readFile(new URL("../public/active-v4.html",import.meta.url),"utf8"),js=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8");
 assert.ok(html.includes('id="v7Rows"'));assert.match(html,/not V4\/V5 PnL/);assert.ok(js.includes('renderV7(s.v7Research,s.v7InitError)'));assert.ok(js.includes('put("v7Status","Sign in to view")'));
});

test("partial exit uses one entry fee and two proportional exit fees, then cost breakeven",()=>{
 const p={side:1,atr:4,signalAt:now-step},b=bars(now+2*step);
 b.at(-2).high=108;b.at(-2).close=107;
 assert.equal(compareV7Exit(p,b.slice(0,-1),false,"PARTIAL").state,"PENDING");
 b.at(-1).open=107;b.at(-1).high=108;b.at(-1).low=99;b.at(-1).close=100;
 const x=compareV7Exit(p,b,false,"PARTIAL");
 assert.equal(x.state,"RESOLVED");assert.equal(x.reason,"STOP");assert.ok(x.net>0);
 const fixed=compareV7Exit(p,b,false,false);assert.equal(fixed.state,"PENDING");
});
test("new partial cohort migrates without resetting earlier V7 metrics",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v7-migrate-"));try{
 const {writeFile}=await import("node:fs/promises"),v=await new V7AdaptiveResearch(dir).init();
 const c=v.state.rows.BTC.cohorts.TREND_PULLBACK;c.matched=1;
 for(const k of ["fixed","trailing","stressFixed","stressTrailing"]){c[k].n=1;c[k].wins=1;c[k].net=.1;c[k].gain=.1;}
 for(const r of Object.values(v.state.rows))for(const c of Object.values(r.cohorts))for(const k of ["partialMatched","partialFixed","partial","stressPartialFixed","stressPartial"])delete c[k];
 await writeFile(join(dir,"v7-adaptive-research-v1.json"),JSON.stringify(v.state));
 const restored=await new V7AdaptiveResearch(dir).init();const x=restored.state.rows.BTC.cohorts.TREND_PULLBACK;
 assert.equal(x.matched,1);assert.equal(x.fixed.net,.1);assert.equal(x.partialMatched,0);assert.equal(x.partial.n,0);
 }finally{await rm(dir,{recursive:true,force:true});}
});
