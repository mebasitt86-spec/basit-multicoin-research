import test from "node:test";
import assert from "node:assert/strict";
import {portfolioRiskRadar} from "../src/portfolio-risk-radar.js";
const at=Date.UTC(2026,10,13,15,30);
test("read-only radar flags one-sided simulated trades and incomplete market quotes",()=>{
 const a={positions:[{engine:"baseline",coin:"BTC",side:"LONG",notionalUSDT:100,estimatedRemainingStopLossUSDT:2},
 {engine:"baseline",coin:"ETH",side:"LONG",notionalUSDT:100,estimatedRemainingStopLossUSDT:3},
 {engine:"baseline",coin:"DOGE",side:"LONG",notionalUSDT:100,estimatedRemainingStopLossUSDT:4},
 {engine:"challenger",coin:"BTC",side:"SHORT",notionalUSDT:50,estimatedRemainingStopLossUSDT:1},
 {engine:"challenger",coin:"SOL",side:"LONG",notionalUSDT:50,estimatedRemainingStopLossUSDT:2},
 {engine:"challenger",coin:"XRP",side:"LONG",notionalUSDT:50,estimatedRemainingStopLossUSDT:3}]};
 const m={positions:a.positions.map((p,i)=>({...p,markStatus:i>=4?"STALE_OR_FUTURE_QUOTE":"FRESH_EXECUTABLE_SIDE_ESTIMATE"})),
 byEngine:{baseline:{netForMarkedOnlyUSDT:2},challenger:{netForMarkedOnlyUSDT:-1}}};
 const s=JSON.stringify({a,m});
 const v=portfolioRiskRadar(a,m,{blockedTouchCount:1,quoteUncertain:2},at);
 assert.equal(v.open,6);assert.equal(v.long,5);assert.equal(v.short,1);
 assert.equal(v.majorityPct,83.3);assert.equal(v.quoteMarked,4);assert.equal(v.quoteUnmarked,2);
 assert.equal(v.quoteCoveragePct,66.7);assert.equal(v.partialUnrealized,true);
 assert.equal(v.estimatedRecordedStopLossUSDT,15);assert.equal(v.grossNotionalAcrossIndependentLedgersUSDT,450);
 assert.equal(v.engine.baseline.markedOnlyUnrealizedUSDT,2);
 assert.equal(v.engine.challenger.markedOnlyUnrealizedUSDT,-1);
 assert.deepEqual(v.multipleLedgerCoins,[{coin:"BTC",count:2}]);
 assert.ok(v.warnings.includes("DIRECTION_CROWDING"));
 assert.ok(v.warnings.includes("TOUCHED_STOP_OR_TARGET_BLOCKED"));
 assert.ok(v.warnings.includes("PARTIAL_UNREALIZED_COVERAGE"));
 assert.equal(JSON.stringify({a,m}),s,"must not modify saved paper data");
});
test("zero positions never invents PnL or fills",()=>{
 const r=portfolioRiskRadar({positions:[]},{positions:[],byEngine:{}},{},at);
 assert.equal(r.quoteCoveragePct,100);assert.equal(r.engine.baseline.markedOnlyUnrealizedUSDT,null);
 assert.equal(r.engine.challenger.markedOnlyUnrealizedUSDT,null);
 assert.deepEqual(r.warnings,[]);assert.equal(r.liveOrders,false);
});

test("missing and extra marks fail closed even when provider counts accidentally match",()=>{
 const positions=[{engine:"baseline",coin:"BTC",side:"LONG",notionalUSDT:100},
  {engine:"baseline",coin:"ETH",side:"SHORT",notionalUSDT:100}];
 const a={positions};
 const m={positions:[
  {engine:"baseline",coin:"BTC",markStatus:"FRESH_EXECUTABLE_SIDE_ESTIMATE"},
  {engine:"challenger",coin:"BTC",markStatus:"FRESH_EXECUTABLE_SIDE_ESTIMATE"}],
  byEngine:{baseline:{netForMarkedOnlyUSDT:19.5},challenger:{netForMarkedOnlyUSDT:42}}};
 const original=JSON.stringify({a,m});
 const r=portfolioRiskRadar(a,m,{},at);
 assert.equal(r.open,2);
 assert.equal(r.quoteMarked,1);
 assert.equal(r.quoteUnmarked,1,"ETH missing quote mark is NOT zero unrealized");
 assert.equal(r.quoteCoveragePct,50);
 assert.equal(r.unmatchedProviderMarks,1);
 assert.equal(r.quoteUnknownByReason.MISSING_QUOTE_MARK,1);
 assert.ok(r.warnings.includes("MARK_COUNT_MISMATCH"));
 assert.ok(r.warnings.includes("PARTIAL_UNREALIZED_COVERAGE"));
 assert.equal(r.engine.baseline.markedOnlyUnrealizedUSDT,null,
  "do not display an aggregate that cannot be reconciled to underlying positions");
 assert.equal(JSON.stringify({a,m}),original);
});
test("duplicate marks cannot double-count paper PnL as verified coverage",()=>{
 const a={positions:[{engine:"baseline",coin:"BTC",side:"LONG",notionalUSDT:100}]};
 const m={positions:[
  {engine:"baseline",coin:"BTC",markStatus:"FRESH_EXECUTABLE_SIDE_ESTIMATE"},
  {engine:"baseline",coin:"BTC",markStatus:"FRESH_EXECUTABLE_SIDE_ESTIMATE"}],
  byEngine:{baseline:{netForMarkedOnlyUSDT:40}}};
 const r=portfolioRiskRadar(a,m,{},at);
 assert.equal(r.quoteMarked,0);assert.equal(r.quoteUnmarked,1);
 assert.equal(r.quoteCoveragePct,0);
 assert.equal(r.quoteUnknownByReason.DUPLICATE_QUOTE_MARK,1);
 assert.ok(r.warnings.includes("MARK_COUNT_MISMATCH"));
 assert.equal(r.engine.baseline.markedOnlyUnrealizedUSDT,null);
});
