import test from "node:test";import assert from "node:assert/strict";
import {v4ObservedAnchorEvidence} from "../src/v4-anchored-entry.js";
import {applySpotPaperEntry} from "../src/spot-paper-entry.js";
const t=Date.UTC(2026,11,26,17),now=t+22*60000;
const plan={revision:"V4_ANCHORED_RETEST_20261201",side:-1,signalAt:t-1800000,observedAt:t,referenceClose:5.707,stop:5.734072136778368,target:5.684,atr:.02815893071648361,maxChase:.15*.02815893071648361,retestLevel:5.721,retestHigh:5.715,retestLow:5.701,invalidatedAt:null};
const quote={coin:"AVAX",symbol:"AVAXUSDT",bid:5.73,ask:5.731,bidQty:100,askQty:100,receivedAt:now,spreadBps:1.745};
const book={coin:"AVAX",timeframe:"30m",pendingSignal:-1,pendingSignalTime:plan.signalAt,pendingSignalAtr:plan.atr,pendingSignalPolicy:"V4_TREND_RECLAIM_SHORT",realizedEquity:1000,position:null,events:[],trades:[]};
const profile={coin:"AVAX",timeframe:"30m",riskPct:.075,maxExposurePct:2.5,stopAtr:1.7,targetAtr:3.1,exitMode:"fixed",maxHoldingBars:32};
test("actual AVAX-like quote is admitted unchanged but evidence flags structure",()=>{
 const q=applySpotPaperEntry(book,quote,profile,{feeBps:10,slippageBps:5},now,{requireAnchoredPlan:true,anchoredEntryPlan:plan,minNetReferenceR:1.3,maxAgeMs:1500,maxSpreadBps:18});
 assert.equal(q.changed,true);const e=v4ObservedAnchorEvidence(plan,quote,now,q.position);
 assert.equal(e.retestStructurePass,false);assert.equal(e.terminalCross,null);assert.equal(e.entrySideQuote,5.73);assert.equal(e.exitSideQuote,5.731);assert.equal(e.modeledEntry,q.position.entry);assert.ok(e.modeledNetReferenceR>=1.3);assert.equal(e.delayMs,22*60000);assert.equal(e.changesEntryRules,false);
 assert.equal(book.position,null);
});
test("evidence distinguishes stop and target using executable opposite side",()=>{
 assert.equal(v4ObservedAnchorEvidence(plan,{...quote,bid:5.733,ask:plan.stop},now).terminalCross,"STOP_CROSSED");
 assert.equal(v4ObservedAnchorEvidence(plan,{...quote,bid:5.683,ask:plan.target},now).terminalCross,"TARGET_CROSSED");
 assert.equal(v4ObservedAnchorEvidence(plan,{...quote,bid:5.683,ask:5.685},now).terminalCross,null);
});
test("legacy plan high unknown, does not manufacture a classification",()=>{const old={...plan};delete old.retestHigh;assert.equal(v4ObservedAnchorEvidence(old,quote,now).retestStructurePass,null);assert.equal(v4ObservedAnchorEvidence(null,quote,now),null);});
test("persisted entry and one terminal invalidation report exactly saved quotes",async()=>{
 const {ActiveRegimeV4Paper}=await import("../src/active-regime-v4-paper.js");const {mkdtemp,rm}=await import("node:fs/promises");const {tmpdir}=await import("node:os");const {join}=await import("node:path");
 const dir=await mkdtemp(join(tmpdir(),"v4-structural-observation-"));try{
 const a=await new ActiveRegimeV4Paper(dir,{retestEntries:true,anchoredEntries:true}).init();
 a.state.entryRevisionAt=t-7200000;a.state.anchoredEntryAt=t-3600000;
 a.state.books.AVAX={...structuredClone(book),pendingEntryPlan:structuredClone(plan)};
 const r=await a.observedQuote("AVAX",quote,{feeBps:10,slippageBps:5},now);
 assert.equal(r.kind,"ENTRY");assert.equal(r.anchorEvidence.retestStructurePass,false);
 assert.deepEqual(a.state.books.AVAX.events.at(-1).anchorEvidence,r.anchorEvidence);
 const reload=await new ActiveRegimeV4Paper(dir,{retestEntries:true,anchoredEntries:true}).init();
 assert.deepEqual(reload.state.books.AVAX.events.at(-1).anchorEvidence,r.anchorEvidence);
 a.state.books.AVAX={...structuredClone(book),pendingEntryPlan:structuredClone(plan)};
 const crossing={...quote,bid:5.733,ask:plan.stop};
 const crossed=await a.observedQuote("AVAX",crossing,{feeBps:10,slippageBps:5},now);
 assert.equal(crossed.kind,"ENTRY_PLAN_INVALIDATED");assert.equal(crossed.anchorEvidence.terminalCross,"STOP_CROSSED");
 assert.deepEqual(a.state.books.AVAX.events.at(-1).anchorEvidence,crossed.anchorEvidence);
 const before=structuredClone(a.state.books.AVAX);const repeated=await a.observedQuote("AVAX",crossing,{feeBps:10,slippageBps:5},now+1);
 assert.equal(repeated.changed,false);assert.deepEqual(a.state.books.AVAX,before);
 }finally{await rm(dir,{recursive:true,force:true});}
});
