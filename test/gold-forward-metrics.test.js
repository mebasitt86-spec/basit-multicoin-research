import test from "node:test";
import assert from "node:assert/strict";
import {summarizeGoldForwardEvidence} from "../src/gold-forward-metrics.js";

const day=Date.parse("2026-11-17T10:00:00Z"),event=(i,net,side="LONG")=>({
 side,netPnl:net,fees:0.22,reason:net>=0?"TARGET":"STOP",
 entryTime:new Date(day+i*60000).toISOString(),
 exitTime:new Date(day+i*60000+30000).toISOString(),
 entryOrderflow:i%2===0?{taker60s:{evidenceReady:true,aggressiveDelta:.32}}:null
});
test("saved gold exits have transparent forward expectancy, fee sum and independent side cohorts",()=>{
 const trades=[event(0,3),event(1,-2),event(2,3,"SHORT"),event(3,-4,"SHORT")];
 const m=summarizeGoldForwardEvidence({tradeCount:4,trades});
 assert.equal(m.historyComplete,true);assert.equal(m.overall.netUSDT,0);
 assert.equal(m.overall.feesUSDT,.88);
 assert.equal(m.bySide.LONG.trades,2);
 assert.equal(m.bySide.SHORT.trades,2);
 assert.equal(m.byTakerFlow.BUYER_TAKER_DOMINANCE.trades,2);
 assert.equal(m.evidenceStatus,"INSUFFICIENT_FORWARD_SAMPLE");
 assert.equal(m.provenProfitable,false);
 assert.equal(m.autoPromote,false);
});
test("missing full history or fee values cannot be promoted as complete performance",()=>{
 const one=event(0,2);
 const a=summarizeGoldForwardEvidence({tradeCount:400,trades:[one]});
 assert.equal(a.historyComplete,false);
 assert.equal(a.evidenceStatus,"INCOMPLETE_TAIL");
 const noFee=summarizeGoldForwardEvidence({tradeCount:1,trades:[{...one,fees:null}]});
 assert.equal(noFee.historyComplete,false);
 assert.equal(noFee.invalidOrUnverified,1);
});
test("even 40 positive paper trades do not auto-promote or prove profits",()=>{
 const trades=Array.from({length:40},(_,i)=>event(i,i%3===0?-1:2));
 const r=summarizeGoldForwardEvidence({tradeCount:40,trades});
 assert.equal(r.evidenceStatus,"FORWARD_SAMPLE_AVAILABLE_NOT_PROVEN");
 assert.equal(r.provenProfitable,false);
 assert.equal(r.autoPromote,false);
 assert.ok(r.overall.profitFactor>1);
});
