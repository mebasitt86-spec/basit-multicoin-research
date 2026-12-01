import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {v4RetestSignals,V4_RETEST_REVISION} from "../src/active-regime-v4-signals.js";
import {ActiveRegimeV4Paper} from "../src/active-regime-v4-paper.js";
import {STRUCTURAL_PROFILES,FastResearch,structuralSignals,fastOutcome} from "../src/fast-market-research.js";
const step=1800000,start=Date.UTC(2026,10,25);
test("V4 structural retest delays original setup and only admits next closed rejecting bar",()=>{
 const b=Array.from({length:172},(_,i)=>({time:start+i*step,open:100.5,high:101,low:100,close:100.4,volume:100}));
 Object.assign(b[170],{open:100.4,high:100.5,low:99,close:99.5});
 Object.assign(b[171],{open:99.9,high:100.1,low:99.2,close:99.4});
 const model=bars=>({signals:bars.map((_,i)=>i===170?-1:0),policies:bars.map((_,i)=>i===170?"V4_TREND_RECLAIM_SHORT":""),atr:bars.map(()=>1),latestDecision:{reason:"RAW_TEST"}});
 const r=v4RetestSignals(b,start,model);
 assert.equal(r.signals[170],0);assert.equal(r.signals[171],-1);assert.equal(r.latestDecision.revision,V4_RETEST_REVISION);
 assert.equal(v4RetestSignals(b.slice(0,-1),start,model).signals[170],0);
 assert.equal(v4RetestSignals(b.map((x,i)=>i===171?{...x,high:99.6,open:99.5}:x),start,model).signals[171],0);
 assert.equal(v4RetestSignals(b,start+172*step,model).signals[170],-1);
 assert.equal(v4RetestSignals(b,start+172*step,model).signals[171],0);
});
test("V4 revision initialization retains old ledger and activation boundary",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v4-ret-"));try{
 const old=await new ActiveRegimeV4Paper(dir).init(),books=structuredClone(old.state.books);
 const next=await new ActiveRegimeV4Paper(dir,{retestEntries:true}).init();
 assert.deepEqual(next.state.books,books);assert.ok(Number.isSafeInteger(next.state.entryRevisionAt));
 assert.equal(next.snapshot().entryRevision.id,V4_RETEST_REVISION);
 const reload=await new ActiveRegimeV4Paper(dir,{retestEntries:true}).init();
 assert.equal(reload.state.entryRevisionAt,next.state.entryRevisionAt);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("structural sweep anchors targets to prior range, rejects gap beyond target, retains stress costs",()=>{
 const p=STRUCTURAL_PROFILES.find(x=>x.coin==="XAU"),now=Date.UTC(2026,11,1,12);
 const b=Array.from({length:100},(_,i)=>({time:now-(100-i)*p.step,open:100,high:101,low:99,close:100,volume:100}));
 b[90].high=108;
 Object.assign(b[98],{open:100,high:100.5,low:98,close:99.6,volume:150});
 Object.assign(b[99],{open:99.6,high:100.5,low:99.05,close:100.3});
 const r=structuralSignals(p,b),s=r.signals[0];
 assert.ok(s,JSON.stringify(r));assert.equal(s.side,1);assert.equal(s.structuralTarget,108);assert.ok(s.structuralStop<98);
 const signal={...s,signalAt:b.at(-1).time};
 const out=[...b,{time:now,open:100.3,high:109,low:99.9,close:108.5}];
 const base=fastOutcome(p,signal,out),stress=fastOutcome(p,signal,out,true);
 assert.equal(base.state,"RESOLVED");assert.equal(stress.state,"RESOLVED");assert.equal(base.reason,"TARGET");
 assert.ok(base.net>stress.net);assert.equal(fastOutcome(p,signal,[...b,{time:now,open:109,high:110,low:108,close:109}]).state,"REJECTED");
 assert.equal(structuralSignals(p,b.map((x,i)=>i===99?{...x,low:99.9,open:100}:x)).signals.length,0);
});
test("structural research retains a separate file and initializes all nine approved profiles",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"struct-cost-"));try{
 const now=Date.UTC(2026,11,1,12),fetcher=async u=>{const p=STRUCTURAL_PROFILES.find(p=>u.searchParams.get("symbol")===p.coin+"USDT"&&u.searchParams.get("interval")===(p.venue==="BITGET"&&p.tf==="1h"?"1H":p.tf));const data=Array.from({length:100},(_,i)=>[now-(100-i)*p.step,100,101,99,100,100]);return {ok:true,json:async()=>p.venue==="BITGET"?{code:"00000",data}:data};};
 const r=await new FastResearch(dir,{structural:true,clock:()=>now,fetcher}).init();await r.scan();
 assert.equal(r.report().current,9);assert.equal(r.report().signals,0);assert.equal(r.report().mode,"STRUCTURAL_COST_RESEARCH_ONLY");
 assert.equal(JSON.parse(await readFile(join(dir,"structural-cost-research.json"),"utf8")).mode,"STRUCTURAL_COST_RESEARCH_ONLY");
 }finally{await rm(dir,{recursive:true,force:true});}
});
