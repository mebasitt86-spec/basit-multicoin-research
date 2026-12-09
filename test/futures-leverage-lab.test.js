import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
import {fileURLToPath} from "node:url";

async function lab(){
 const source=await readFile(new URL("../public/futures-leverage-lab.js",import.meta.url),"utf8");
 const window={};
 runInNewContext(source,{window,Number,Math,Object,Array,TypeError,RangeError});
 return window.BasitFuturesLeverageLab;
}

test("fixed-notional leverage changes required margin, not stop loss or wallet risk",async()=>{
 const {calculate}=await lab();
 const r=calculate({equityUSDT:1000,marginBudgetUSDT:25,entryPrice:100,stopPrice:98.5});
 assert.equal(r.paperOnly,true);
 assert.equal(r.realOrders,false);
 assert.equal(r.liquidationEstimateAvailable,false);
 assert.equal(r.stopDistancePct,1.5);
 assert.deepEqual(Array.from(r.scenarios,x=>x.leverage),[1,2,3,5,10]);
 const losses=Array.from(r.scenarios,x=>x.fixedNotional.totalStopLossUSDT);
 assert.ok(losses.every(x=>Math.abs(x-.375)<1e-12));
 assert.ok(Math.abs(r.scenarios[4].fixedNotional.initialMarginUSDT-2.5)<1e-12);
 assert.ok(Math.abs(r.scenarios[4].fixedNotional.equityLossPct-.0375)<1e-12);
});

test("fixed-margin aggressive leverage scales notional and stop loss linearly",async()=>{
 const {calculate}=await lab();
 const r=calculate({equityUSDT:1000,marginBudgetUSDT:25,entryPrice:100,stopPrice:101.5});
 assert.equal(r.stopDistancePct,1.5);
 assert.deepEqual(Array.from(r.scenarios,x=>x.fixedMargin.notionalUSDT),[25,50,75,125,250]);
 assert.deepEqual(Array.from(r.scenarios,x=>x.fixedMargin.initialMarginUSDT),[25,25,25,25,25]);
 const losses=Array.from(r.scenarios,x=>x.fixedMargin.grossStopLossUSDT);
 assert.deepEqual(losses,[.375,.75,1.125,1.875,3.75]);
 assert.equal(r.scenarios[4].fixedMargin.equityLossPct,.375);
});

test("round-trip fees and holding funding are explicit inputs and scale with notional",async()=>{
 const {calculate}=await lab();
 const r=calculate({equityUSDT:1000,marginBudgetUSDT:25,entryPrice:100,stopPrice:98,
  roundTripFeeBps:8,holdingFundingBps:2});
 assert.equal(r.allInCostBps,10);
 assert.ok(Math.abs(r.scenarios[4].fixedMargin.estimatedCostsUSDT-.25)<1e-12);
 assert.ok(Math.abs(r.scenarios[4].fixedMargin.totalStopLossUSDT-5.25)<1e-12);
 assert.equal(r.liquidationPrice,null);
});

test("invalid or over-budget inputs fail closed",async()=>{
 const {calculate}=await lab();
 assert.throws(()=>calculate({equityUSDT:1000,marginBudgetUSDT:1001,entryPrice:100,stopPrice:99}),RangeError);
 assert.throws(()=>calculate({equityUSDT:1000,marginBudgetUSDT:10,entryPrice:0,stopPrice:99}),RangeError);
 assert.throws(()=>calculate({equityUSDT:1000,marginBudgetUSDT:10,entryPrice:100,stopPrice:99,roundTripFeeBps:-1}),RangeError);
});
