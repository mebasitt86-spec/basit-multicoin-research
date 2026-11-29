import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {SpotVenueEvidence} from "../src/spot-venue-evidence.js";
const now=Date.UTC(2026,10,29,12);
const row=(venue,cost,overrides={})=>({coin:"OP",venue,bid:99.99,ask:100.01,depthComplete:true,referenceUSDT:50,modeledFeeBpsPerSide:10,modeledImmediateRoundTripBps:cost,latencyMs:600,receiptAgeMs:0,freshness:venue==="BINANCE"?"SOURCE_TIME_UNVERIFIED":"FRESH_SNAPSHOT",...overrides});
test("paired cost evidence persists exact counts and stresses alternative fees without implying profit",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"venue-evidence-"));try{
 const a=await new SpotVenueEvidence(dir,{clock:()=>now}).init();
 await a.observe("OP",[row("BINANCE",40),row("BITGET",25),row("OKX",35)]);
 await a.observe("OP",[row("BINANCE",40),row("BITGET",45),row("OKX",30)]);
 const b=await new SpotVenueEvidence(dir,{clock:()=>now}).init(),r=b.report();
 const x=r.rows.find(x=>x.coin==="OP"&&x.venue==="BITGET");
 assert.equal(x.matched,2);assert.equal(x.cheaper,1);assert.equal(x.cheaperStress,1);
 assert.equal(x.meanSavingBps,5);assert.equal(x.meanStressSavingBps,-5);
 assert.equal(r.qualified,false);assert.equal(r.automaticRouting,false);
 assert.equal(r.sourceTimeVerifiedForBinance,false);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("missing, stale, shallow, slow or divergent quotes are excluded rather than assigned savings",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"venue-evidence-"));try{
 const a=await new SpotVenueEvidence(dir,{clock:()=>now}).init();
 for(const bad of [{depthComplete:false},{freshness:"STALE_OR_CLOCK_ERROR"},{latencyMs:1600},{receiptAgeMs:1200},{bid:105,ask:106},{modeledImmediateRoundTripBps:null}]){
 await a.observe("OP",[row("BINANCE",40),row("BITGET",20,bad)]);
 }
 const r=a.report().rows.find(x=>x.coin==="OP"&&x.venue==="BITGET");
 assert.equal(r.attempts,6);assert.equal(r.matched,0);assert.equal(r.excluded,6);assert.equal(r.meanSavingBps,null);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("corrupt persisted evidence fails closed without resetting prior file",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"venue-evidence-"));try{
 await writeFile(join(dir,"spot-venue-paired-research-v1.json"),JSON.stringify({version:1,rows:{}}));
 await assert.rejects(()=>new SpotVenueEvidence(dir).init(),/INVALID_VENUE_EVIDENCE_STATE/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
