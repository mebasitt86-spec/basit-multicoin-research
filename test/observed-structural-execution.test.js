import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {buildExecutionCase,advanceExecutionCase,executionSummary,ObservedStructuralExecution} from "../src/observed-structural-execution.js";
import {STRUCTURAL_PROFILES,fetchFastBars} from "../src/fast-market-research.js";
import {parseGoldTicker} from "../src/bitget-gold-stream.js";
import {assessExactExitDepth} from "../src/spot-venue-depth-research.js";
const t=Date.UTC(2026,11,1,12),p=STRUCTURAL_PROFILES.find(x=>x.coin==="BTC"&&x.tf==="15m");
const signal={side:1,signalAt:t-p.step,observedAt:t+1000,atr:2,referenceClose:100,structuralStop:99,structuralTarget:105,flow:{takerBuyFraction:.6}};
const quote=(at,bid=99.99,ask=100.01,depth=1)=>({symbol:"BTCUSDT",coin:"BTC",bid,ask,bidQty:depth,askQty:depth,spreadBps:10000*(ask-bid)/((ask+bid)/2),receivedAt:at});
test("observed execution never uses pre-registration quotes, requires depth and compares same levels and quantity",()=>{
 let c=buildExecutionCase(p,signal,t,t+2000);assert.ok(c);
 assert.equal(c.limit,99.6);assert.equal(c.quantity,.2);
 assert.equal(advanceExecutionCase(c,quote(t+1999),t+2000),c);
 c=advanceExecutionCase(c,quote(t+2100),t+2100);assert.equal(c.market.state,"OPEN");assert.equal(c.priceSpecific.state,"WAITING");
 c=advanceExecutionCase(c,quote(t+2200,99.50,99.53,.1),t+2200);assert.equal(c.priceSpecific.state,"WAITING");
 c=advanceExecutionCase(c,quote(t+2300,99.50,99.53),t+2300);assert.equal(c.priceSpecific.state,"OPEN");assert.ok(c.priceSpecific.entry<=c.limit);
 c=advanceExecutionCase(c,quote(t+2400,105.1,105.12,.1),t+2400);assert.equal(c.market.state,"OPEN");
 c=advanceExecutionCase(c,quote(t+2500,105.1,105.12),t+2500);assert.equal(c.market.state,"CLOSED");assert.equal(c.priceSpecific.state,"CLOSED");assert.ok(c.market.normalNet>c.market.stressNet);assert.ok(c.priceSpecific.normalNet>c.market.normalNet);
 assert.equal(executionSummary([c]).pairedClosed,1);
});
test("missed entry and invalidated structure are not invented fills",()=>{
 const c=buildExecutionCase(p,signal,t,t+2000);
 assert.equal(buildExecutionCase(p,signal,t+2000,t+2000),null);
 assert.equal(advanceExecutionCase(c,null,c.expiresAt).market.state,"MISSED");
 assert.equal(advanceExecutionCase(c,quote(t+2100,98.5,98.6),t+2100).priceSpecific.reason,"STRUCTURE_INVALIDATED_BEFORE_ENTRY");
});
test("durable study retains only new registered opportunities and deduplicates across restart",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"observed-exec-"));try{
 let now=t;const a=await new ObservedStructuralExecution(dir,{clock:()=>now}).init();
 now=t+2000;const source={rows:{[p.id]:{cohorts:{MOMENTUM:{pending:signal}}}}};
 await a.tick([p],source,()=>null,now);assert.equal(a.report().opportunities,1);
 const b=await new ObservedStructuralExecution(dir,{clock:()=>now}).init();
 await b.tick([p],source,()=>quote(now+100),now+100);
 assert.equal(b.report().opportunities,1);assert.equal(b.report().legs.market.open,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("Bitget gold hourly uses uppercase interval, silver stream remains separate and timestamp checked",async()=>{
 const gold=STRUCTURAL_PROFILES.find(x=>x.coin==="XAU");
 const bars=Array.from({length:100},(_,i)=>[t-(100-i)*gold.step,100,101,99,100,100]);
 await fetchFastBars(gold,t,async u=>{assert.equal(u.searchParams.get("interval"),"1H");return {ok:true,json:async()=>({code:"00000",data:bars})};});
 const m={arg:{instType:"usdt-futures",topic:"ticker",symbol:"XAGUSDT"},action:"snapshot",ts:t,data:[{bid1Price:"44",ask1Price:"44.01",bid1Size:"5",ask1Size:"6",markPrice:"44"}]};
 assert.equal(parseGoldTicker(m,t),null);assert.equal(parseGoldTicker(m,t,"XAGUSDT").receivedAt,t);assert.equal(parseGoldTicker(m,t+4000,"XAGUSDT"),null);
});
test("multi-level depth uses exact saved quantity and never declares snapshot executable",()=>{
 const j={bids:[[100,.1],[99,.2]],asks:[[101,.1],[102,.3]]};
 const r=assessExactExitDepth("FIL",1,.2,j,t);
 assert.equal(r.complete,true);assert.ok(Math.abs(r.vwap-99.5)<1e-9);assert.equal(r.executionEligible,false);
 assert.equal(assessExactExitDepth("FIL",1,.4,j,t).complete,false);
 assert.ok(Math.abs(assessExactExitDepth("FIL",-1,.2,j,t).vwap-101.5)<1e-9);
});
