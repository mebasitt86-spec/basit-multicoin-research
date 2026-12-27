import test from "node:test";import assert from "node:assert/strict";
import {v4PortfolioOverlapResearch as report} from "../src/v4-portfolio-overlap-research.js";
const t=(entryTime,exitTime,netPnl)=>({side:"SHORT",entryTime,exitTime,netPnl,plannedStopLossAtEntryUSDT:1,signalPolicy:"V4_TREND_RECLAIM_SHORT",executionSource:"BINANCE_SPOT_BEST_BID_ASK"});
test("chronological shadow uses retained position occupancy, not all actual positions",()=>{
 const b={A:{trades:[t(1,5,2)]},B:{trades:[t(2,8,-1)]},C:{trades:[t(6,9,2)]}};const before=JSON.stringify(b),r=report(b,10);
 assert.equal(r.status,"CURRENT");assert.equal(r.overlapping.losses,1);assert.equal(r.overlapping.wins,1);assert.equal(r.oneAtATimeShadow.kept.wins,2);assert.equal(r.oneAtATimeShadow.skipped.losses,1);assert.equal(JSON.stringify(b),before);assert.equal(r.changesProductionRules,false);
});
test("open outcome pending, next short overlaps",()=>{
 const r=report({A:{trades:[],position:{side:-1,signalPolicy:"V4_SWEEP_RECLAIM_SHORT",entryTime:2}},B:{trades:[t(3,5,-1)]}},6);
 assert.equal(r.currentShorts,1);assert.equal(r.nextShortWouldOverlap,true);assert.equal(r.oneAtATimeShadow.kept.pending,1);assert.equal(r.oneAtATimeShadow.skipped.losses,1);
});
test("unknown, duplicate, ties, fallback, truncation cannot manufacture results",()=>{
 for(const b of [{A:{trades:[{...t(1,2,1),plannedStopLossAtEntryUSDT:null}]}},{A:{trades:[t(1,2,1),t(1,2,1)]}},{A:{trades:[t(1,2,1)]},B:{trades:[t(1,3,-1)]}},{A:{trades:[{...t(1,2,1),executionSource:"CLOSED_SPOT_OHLC_FALLBACK"}]}},{A:{trades:Array.from({length:300},(_,i)=>t(i*2,i*2+1,1))}}])assert.equal(report(b,1000).status,"INCOMPLETE");
});
