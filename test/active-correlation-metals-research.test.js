import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {activeCorrelationRisk,pearson} from "../src/active-correlation-risk.js";
import {advanceMetalResearch,metalOutcome,MetalsResearchObserver} from "../src/metals-research-observer.js";
const now=Date.UTC(2026,10,28,18),step=1800000;
const series=(at=now,dir=1)=>Array.from({length:100},(_,i)=>({time:at-(100-i)*step,close:100*Math.exp(dir*(.001*i+.005*Math.sin(i)))}));
const book=(coin,side)=>({coin,position:{side,entry:100,qty:1}});
test("cross-engine correlation uses matched returns and preserves position identity",()=>{
 const groups={V4:{UNI:book("UNI",-1)},V5:{UNI:book("UNI",-1),FIL:book("FIL",1)},"FAILED LONG":{}};
 const data=new Map([["BTC",series()],["UNI",series()],["FIL",series(now,-1)]]);
 const before=JSON.stringify(groups),r=activeCorrelationRisk(groups,data,now);
 assert.equal(r.open,3);assert.equal(r.short,2);assert.equal(r.long,1);assert.equal(r.grossNotional,300);
 assert.equal(r.pricedCorrelation,3);assert.equal(r.pairs.length,3);assert.equal(r.pairsWithHighConcentration,3);
 assert.equal(r.rows.find(x=>x.coin==="FIL").btcCorrelation,-1);
 assert.equal(r.canChangeRisk,false);assert.equal(JSON.stringify(groups),before);
});
test("missing, constant or nonaligned returns are unavailable, not zero",()=>{
 const groups={V4:{UNI:book("UNI",-1)},V5:{},"FAILED LONG":{}};
 const r=activeCorrelationRisk(groups,new Map([["BTC",series()],["UNI",series(now-step)]]),now);
 assert.equal(r.rows[0].btcCorrelation,null);assert.equal(r.pricedCorrelation,0);
 assert.equal(pearson([1,1,1],[1,2,3]),null);assert.equal(pearson(null,[1,2]),null);
});
const bars=(at=now)=>Array.from({length:99},(_,i)=>({time:at-(99-i)*step,open:100,high:101,low:99,close:100,volume:1000}));
const blank=()=>({last:null,signals:0,missed:0,busy:0,pending:null,resolved:0,unavailable:0,baseNet:0,stressNet:0,baseWins:0,stressWins:0,recent:[]});
const signal=()=>({side:1,atr:2,policy:"GOLD_TREND_CHANNEL"}),none=()=>null;
test("metals baseline never creates historical signals, outcomes use future complete bars and stop first",()=>{
 const r=blank();advanceMetalResearch("XAUUSDT",r,bars(),now,signal);
 assert.equal(r.signals,0);assert.equal(r.pending,null);
 advanceMetalResearch("XAUUSDT",r,bars(now+step),now+step,signal);
 assert.equal(r.signals,1);assert.equal(metalOutcome("XAUUSDT",r.pending,bars(now+step)).state,"PENDING");
 const b=bars(now+2*step);b.at(-1).high=110;b.at(-1).low=90;
 advanceMetalResearch("XAUUSDT",r,b,now+2*step,none);
 assert.equal(r.resolved,1);assert.equal(r.recent[0].base.reason,"STOP");assert.ok(r.baseNet<0&&r.stressNet<0);
 advanceMetalResearch("XAUUSDT",r,b,now+2*step,none);assert.equal(r.resolved,1);
 assert.throws(()=>advanceMetalResearch("XAUUSDT",r,b,now+3*step,signal),/INVALID/);
});
test("metals research isolated state survives restart without historical imports",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"metals-research-"));
 try{
 const o=await new MetalsResearchObserver(dir).init();await o.observe({XAUUSDT:{bars:bars(),now}});
 const x=await new MetalsResearchObserver(dir).init(),r=x.report(now);
 assert.equal(r.rows[0].state,"CURRENT");assert.equal(r.rows[0].signals,0);assert.equal(r.rows[1].state,"INITIALIZING");assert.equal(r.paperEntriesCreated,false);
 }finally{await rm(dir,{recursive:true,force:true});}
});
