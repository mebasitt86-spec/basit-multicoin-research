// Isolated research; no network, orders, saved ledger writes, or strategy changes.
// Run node research/fast-cost-feasibility-20261222/atr-floor.mjs .
import assert from "node:assert/strict";
import {sizeObservedPaperPosition} from "../../src/forward-risk.js";
import {evaluatePaperEntryQuality} from "../../src/entry-quality.js";
const floor=1.3;
function quality(side,atrFraction,slippageBps){
 const entry=1, stopDistance=1.7*atrFraction, feeBps=10;
 const size=sizeObservedPaperPosition({side,entry,stopDistance,equity:1000,riskPct:.05,maxExposurePct:2,feeBps,slippageBps});
 return evaluatePaperEntryQuality({side,entry,qty:size.qty,entryFee:size.entryFee,
  referenceDistance:3.1*atrFraction,plannedStopLossAtEntryUSDT:size.plannedStopLossAtEntryUSDT,
  feeBps,slippageBps,referenceKind:"FIXED_TARGET"}).referenceRewardRisk;
}
const results=[];
for(const slippageBps of [8,19])for(const side of [1,-1]){
 let lo=.0005,hi=.035;
 assert.ok(quality(side,lo,slippageBps)<floor);
 assert.ok(quality(side,hi,slippageBps)>floor);
 for(let i=0;i<60;i++){const m=(lo+hi)/2;if(quality(side,m,slippageBps)>=floor)hi=m;else lo=m;}
 assert.ok(quality(side,hi-.00000001,slippageBps)<floor);
 assert.ok(quality(side,hi+.00000001,slippageBps)>=floor);
 results.push({side:side===1?"LONG":"SHORT",slippageBps,atrPctFloor:100*hi,
  exampleNetR:[.0025,.005,.01].map(a=>({atrPct:100*a,netR:quality(side,a,slippageBps)}))});
}
console.log(JSON.stringify(results,null,2));
