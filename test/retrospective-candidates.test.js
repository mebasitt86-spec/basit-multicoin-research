import test from "node:test";
import assert from "node:assert/strict";
import {retrospectiveCandidates} from "../src/retrospective-candidates.js";
test("AAVE promising candidate stays post-hoc and cannot override saved coin settings",()=>{
 const a=retrospectiveCandidates("AAVE");assert.equal(a.length,2);
 assert.equal(a[0].strategy,"regime_adaptive");assert.equal(a[0].timeframe,"30m");
 assert.equal(a[0].exitMode,"atr_trail");assert.equal(a[0].trainTrades,24);
 assert.equal(a[0].reviewTrades,12);assert.equal(a[0].holdoutTrades,13);
 assert.equal(a[0].trainNetUSD,208.75);assert.equal(a[0].reviewNetUSD,84.05);
 assert.equal(a[0].holdoutNetUSD,168.4);
 assert.equal(a[0].foundByLookingAtHoldout,true);
 assert.equal(a[0].approvedForLivePaperPromotion,false);
 assert.equal(a[0].automaticallyApplied,false);
});
test("negative training performance is disclosed even if later paper subsets looked positive",()=>{
 for(const coin of ["DOGE","AVAX","PEPE","DOT"]){
  const r=retrospectiveCandidates(coin);assert.equal(r.length,1);
  assert.ok(r[0].trainNetUSD<0);
  assert.ok(r[0].reviewNetUSD>0&&r[0].holdoutNetUSD>0);
  assert.equal(r[0].noIndependentUnusedHoldout,true);
 }
 assert.deepEqual(retrospectiveCandidates("BTC"),[]);
 assert.deepEqual(retrospectiveCandidates("TON"),[]);
});
