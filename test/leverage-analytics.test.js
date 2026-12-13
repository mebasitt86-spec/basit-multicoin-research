import test from "node:test";
import assert from "node:assert/strict";
import {buildLeveragePortfolioAnalytics,buildCumulativePnlCurve} from "../public/leverage-analytics.js";

const now=Date.UTC(2026,11,11,12,0,0);
function close(id,net,entryAt,exitAt,margin=10){
 return {id,engine:"V4",coin:"BTC",side:"LONG",
  leverage:10,marginUSDT:margin,notionalUSDT:margin*10,qty:1,
  entryPrice:100,exitPrice:100+net,entryAt:new Date(entryAt).toISOString(),
  exitAt:new Date(exitAt).toISOString(),netPnlUSDT:net,
  entryFeeUSDT:.5,exitFeeUSDT:.5};
}
function position(overrides={}){
 return {id:"p1",engine:"V4",coin:"BTC",side:"LONG",leverage:10,
  marginUSDT:10,notionalUSDT:100,plannedStopLossUSDT:2.5,
  markStatus:"FRESH_SPOT_TOP_OF_BOOK_INDICATIVE",quoteAgeMs:100,
  indicativeNetPnlUSDT:4,indicativeGrossPnlUSDT:5,
  estimatedExitFeeUSDT:.1,entryFeeUSDT:.5,spotPrice:104,...overrides};
}

test("portfolio analytics reconcile realized, live and combined P&L with full quote coverage",()=>{
 const history=[close("a",100,now-300000,now-200000,10),
  close("b",-40,now-200000,now-100000,10),close("c",20,now-100000,now,20)];
 const positions=[position(),position({id:"p2",coin:"ETH",engine:"V8",side:"SHORT",
  marginUSDT:20,notionalUSDT:400,plannedStopLossUSDT:3,
  indicativeNetPnlUSDT:-2,indicativeGrossPnlUSDT:-1,estimatedExitFeeUSDT:.2})];
 const out=buildLeveragePortfolioAnalytics({positions,closed:history,
  snapshotReceivedAt:now,now,maximumQuoteAgeMs:1500});
 assert.equal(out.realizedNetPnl,80);
 assert.equal(out.realizedGrossPnl,80);
 assert.equal(out.closedFees,3);
 assert.equal(out.closedCount,3);
 assert.equal(out.winnerCount,2);
 assert.equal(out.loserCount,1);
 assert.ok(Math.abs(out.winRatePct-200/3)<1e-8);
 assert.equal(out.profitFactor,3);
 assert.equal(out.margin,30);
 assert.equal(out.notional,500);
 assert.ok(Math.abs(out.averageLeverage-500/30)<1e-8);
 assert.equal(out.unrealizedNetPnl,2);
 assert.equal(out.unrealizedGrossPnl,4);
 assert.equal(out.combinedNetPnl,82);
 assert.equal(out.unrealizedComplete,true);
 assert.equal(out.stopRisk,5.5);
 assert.equal(out.stopRiskComplete,true);
 assert.equal(out.stopRiskCoverageCount,2);
 assert.equal(out.openEntryFees,1);
 assert.ok(Math.abs(out.estimatedOpenExitFees-.3)<1e-8);
 assert.equal(out.byEngine.find(x=>x.key==="V8").notional,400);
 assert.equal(out.bySide.find(x=>x.key==="SHORT").notional,400);
 assert.equal(out.byCoin.find(x=>x.key==="BTC").notional,100);
 assert.equal(out.curve.length,3);
});

test("one stale open mark makes combined P&L unknown, not a misleading partial total",()=>{
 const positions=[position(),position({id:"stale",coin:"ETH",side:"SHORT",
  markStatus:"SPOT_QUOTE_STALE_OR_UNAVAILABLE",quoteAgeMs:2500,
  indicativeNetPnlUSDT:null,spotPrice:null})];
 const out=buildLeveragePortfolioAnalytics({positions,closed:[close("a",10,now-1000,now)],
  snapshotReceivedAt:now,now});
 assert.equal(out.unrealizedNetPnl,4);
 assert.equal(out.unpricedCount,1);
 assert.equal(out.unrealizedComplete,false);
 assert.equal(out.combinedNetPnl,null);
 assert.equal(out.freshCount,1);
});

test("quote freshness ages forward from receipt and rejects a stale snapshot",()=>{
 const out=buildLeveragePortfolioAnalytics({positions:[position({quoteAgeMs:1490})],
  snapshotReceivedAt:now,now:now+20});
 assert.equal(out.freshCount,0);
 assert.equal(out.unrealizedNetPnl,null);
 assert.equal(out.combinedNetPnl,null);
});

test("cumulative realized P&L sorts by exit time and measures peak-to-trough drawdown",()=>{
 const rows=[close("late",20,now-1000,now+2000),
  close("first",100,now-4000,now-3000),
  close("middle",-40,now-3000,now-1000)];
 const curve=buildCumulativePnlCurve(rows);
 assert.deepEqual(curve.map(x=>x.cumulativeNetPnlUSDT),[100,60,80]);
 assert.deepEqual(curve.map(x=>x.drawdown),[0,40,20]);
});

test("empty portfolio stays numeric where zero is known and null where no sample exists",()=>{
 const out=buildLeveragePortfolioAnalytics({positions:[],closed:[],snapshotReceivedAt:now,now});
 assert.equal(out.margin,0);
 assert.equal(out.notional,0);
 assert.equal(out.realizedNetPnl,0);
 assert.equal(out.unrealizedNetPnl,0);
 assert.equal(out.combinedNetPnl,0);
 assert.equal(out.winRatePct,null);
 assert.equal(out.profitFactor,null);
 assert.equal(out.closedReturnOnMargin,null);
 assert.equal(out.stopRiskComplete,true);
});

test("drawdown uses realized close results and ignores records with invalid timestamps",()=>{
 const curve=buildCumulativePnlCurve([
  {exitAt:"invalid",netPnlUSDT:-999},
  {exitAt:new Date(now).toISOString(),netPnlUSDT:5}
 ]);
 assert.equal(curve.length,1);
 assert.equal(curve[0].cumulativeNetPnlUSDT,5);
});
test("engine P&L breakdown isolates V4 and V8 realized and unrealized totals",()=>{
 const history=[
  close("v4-close",12,now-3000,now-2000),
  {...close("v8-close",-3,now-2000,now-1000),engine:"V8"}
 ];
 const positions=[
  position({id:"v4-open",engine:"V4",indicativeNetPnlUSDT:4}),
  position({id:"v8-open",engine:"V8",side:"SHORT",indicativeNetPnlUSDT:-2})
 ];
 const out=buildLeveragePortfolioAnalytics({positions,closed:history,
  snapshotReceivedAt:now,now});
 const v4=out.byEngine.find(row=>row.key==="V4");
 const v8=out.byEngine.find(row=>row.key==="V8");
 assert.equal(v4.realizedNetPnl,12);
 assert.equal(v4.unrealizedNetPnl,4);
 assert.equal(v4.closedCount,1);
 assert.equal(v4.openCount,1);
 assert.equal(v4.unrealizedComplete,true);
 assert.equal(v8.realizedNetPnl,-3);
 assert.equal(v8.unrealizedNetPnl,-2);
 assert.equal(v8.closedCount,1);
 assert.equal(v8.openCount,1);
 assert.equal(v8.unrealizedComplete,true);
});

test("engine unrealized P&L stays NOT PRICED when one of that engine's marks is stale",()=>{
 const positions=[
  position({id:"v4-stale",engine:"V4",markStatus:"SPOT_QUOTE_STALE_OR_UNAVAILABLE",
   quoteAgeMs:5000,indicativeNetPnlUSDT:null,spotPrice:null}),
  position({id:"v8-fresh",engine:"V8",indicativeNetPnlUSDT:2})
 ];
 const out=buildLeveragePortfolioAnalytics({positions,closed:[],
  snapshotReceivedAt:now,now,maximumQuoteAgeMs:1500});
 const v4=out.byEngine.find(row=>row.key==="V4");
 const v8=out.byEngine.find(row=>row.key==="V8");
 assert.equal(v4.unrealizedNetPnl,null);
 assert.equal(v4.unrealizedComplete,false);
 assert.equal(v4.freshCount,0);
 assert.equal(v4.unpricedCount,1);
 assert.equal(v8.unrealizedNetPnl,2);
 assert.equal(v8.unrealizedComplete,true);
});
