import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {v4AnchoredEntryPlan,anchoredEntryCohorts,V4_ANCHORED_ENTRY} from "../src/v4-anchored-entry.js";
import {applySpotPaperEntry} from "../src/spot-paper-entry.js";
import {applySpotPaperExit} from "../src/spot-paper-exit.js";
import {ActiveRegimeV4Paper} from "../src/active-regime-v4-paper.js";
import {ObservedStructuralExecution} from "../src/observed-structural-execution.js";
const t=Date.UTC(2026,11,1,12),step=1800000;
const profile={coin:"BTC",timeframe:"30m",riskPct:.075,maxExposurePct:2.5,stopAtr:1.7,targetAtr:3.1,exitMode:"fixed",maxHoldingBars:32};
const costs={feeBps:10,slippageBps:5};
const fixture=()=>{
 const bars=Array.from({length:22},(_,i)=>({time:t-(22-i)*step,open:102,close:102,high:103,low:96,volume:100}));
 Object.assign(bars[20],{open:101,close:100.4,high:101.1,low:100.1});
 Object.assign(bars[21],{open:100.5,close:100,high:100.7,low:99.9});
 const book={coin:"BTC",timeframe:"30m",pendingSignal:-1,pendingSignalTime:t-step,pendingSignalAtr:1.5,pendingSignalPolicy:"V4_TREND_RECLAIM_SHORT",realizedEquity:1000,position:null,trades:[],events:[]};
 const decision={side:-1,retestConfirmed:true,retestLevel:100.6};
 const plan=v4AnchoredEntryPlan(bars,decision,book,profile,t+1000);
 return {bars,book,decision,plan};
};
const q=(at,bid=100.04,ask=100.05)=>({coin:"BTC",symbol:"BTCUSDT",bid,ask,bidQty:100,askQty:100,spreadBps:10000*(ask-bid)/((bid+ask)/2),receivedAt:at});
test("fixed V4 plan is causal and takes an original structural stop and target",()=>{
 const {bars,book,decision,plan}=fixture();assert.ok(plan);
 assert.equal(plan.revision,V4_ANCHORED_ENTRY);assert.equal(plan.referenceClose,100);
 assert.ok(Math.abs(plan.stop-101.325)<1e-9);assert.equal(plan.target,96);
 assert.equal(v4AnchoredEntryPlan(bars,decision,book,profile,t-1),null);
 assert.equal(v4AnchoredEntryPlan(bars,{...decision,retestConfirmed:false},book,profile,t+1000),null);
 const bad=bars.map((b,i)=>i===0?{...b,low:0}:b);
 assert.equal(v4AnchoredEntryPlan(bad,decision,book,profile,t+1000),null);
});
test("entry waits for planned price, refuses retrospective and invalidated quotes, and retains fixed levels at actual fill",()=>{
 const {book,plan}=fixture(),lim={requireAnchoredPlan:true,anchoredEntryPlan:plan,minNetReferenceR:1.3,maxAgeMs:1500,maxSpreadBps:18};
 const now=t+2000;
 assert.equal(applySpotPaperEntry(book,q(t+900),profile,costs,now,lim).reason,"ANCHOR_QUOTE_BEFORE_OBSERVATION");
 assert.equal(applySpotPaperEntry(book,q(now,99.4,99.41),profile,costs,now,lim).reason,"ANCHOR_WAIT_PRICE");
 assert.equal(applySpotPaperEntry(book,q(now,95.8,95.81),profile,costs,now,lim).reason,"ANCHOR_STRUCTURE_INVALIDATED");
 assert.equal(applySpotPaperEntry(book,q(now),profile,costs,now,{...lim,anchoredEntryPlan:{...plan,invalidatedAt:t+1500}}).reason,"ANCHOR_PLAN_INVALID");
 const r=applySpotPaperEntry(book,q(now),profile,costs,now,lim);
 assert.equal(r.changed,true,JSON.stringify(r));assert.equal(r.position.stop,plan.stop);assert.equal(r.position.target,plan.target);assert.equal(r.position.entryDelayMs,1000);
 assert.equal(book.position,null);assert.ok(r.position.qty>0);
 const later=now+1000,exit=applySpotPaperExit(r.book,q(later,95.98,95.99),costs,later,{maxAgeMs:1500,maxSpreadBps:18});
 assert.equal(exit.changed,true);assert.equal(exit.trade.entryPlan.revision,V4_ANCHORED_ENTRY);assert.ok(exit.trade.netPnl>0);
 const c=anchoredEntryCohorts({BTC:exit.book},t);assert.equal(c.cohorts[1].closed,1);assert.equal(c.cohorts[0].closed,0);
 const old=applySpotPaperEntry(book,q(now),profile,costs,now,{minNetReferenceR:1});
 assert.equal(old.changed,true);assert.notEqual(old.position.stop,plan.stop);assert.equal(old.position.entryPlan,undefined);
});
test("production migration preserves existing ledger; empty execution study persists its original start",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"anchor-entry-"));try{
 const a=await new ActiveRegimeV4Paper(dir,{retestEntries:true}).init(),prior=structuredClone(a.state.books);
 const b=await new ActiveRegimeV4Paper(dir,{retestEntries:true,anchoredEntries:true}).init();
 assert.deepEqual(b.state.books,prior);assert.ok(b.state.anchoredEntryAt>=a.state.entryRevisionAt);
 const c=await new ActiveRegimeV4Paper(dir,{retestEntries:true,anchoredEntries:true}).init();assert.equal(c.state.anchoredEntryAt,b.state.anchoredEntryAt);
 const s=await new ObservedStructuralExecution(dir,{clock:()=>t}).init();
 const r=await new ObservedStructuralExecution(dir,{clock:()=>t+step}).init();assert.equal(r.state.startedAt,s.state.startedAt);
 }finally{await rm(dir,{recursive:true,force:true});}
});


test("V4 expansion anchored target is 2R from the structural stop unless the prior range caps it",()=>{
 const {bars,book,decision}=fixture();
 const expansionProfile={...profile,targetR:2};
 const plan=v4AnchoredEntryPlan(bars,decision,book,expansionProfile,t+1000);
 assert.ok(plan);
 const risk=Math.abs(plan.referenceClose-plan.stop);
 const reward=Math.abs(plan.target-plan.referenceClose);
 assert.ok(Math.abs(reward/risk-2)<1e-10);
 assert.equal(plan.targetR,2);
 assert.equal(plan.targetKind,"MEASURED_2R_RISK_PROJECTION");
});
