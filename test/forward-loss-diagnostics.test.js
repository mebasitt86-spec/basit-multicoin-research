import test from "node:test";
import assert from "node:assert/strict";
import {defaultState} from "../src/config.js";
import {buildForwardLossDiagnostics} from "../src/forward-loss-diagnostics.js";
const trade=(n,pnl,side="LONG",reason=pnl<0?"STOP":"TARGET",source="BINANCE_SPOT_BEST_BID_ASK")=>({
 entryTime:new Date(Date.UTC(2026,10,13,10,n)).toISOString(),
 exitTime:new Date(Date.UTC(2026,10,13,11,n)).toISOString(),
 side,entryPrice:100,exitPrice:101+n,reason,executionSource:source,netPnl:pnl});
test("diagnostics isolate original and challenger, categorize loss reasons and streaks",()=>{
 const original=defaultState();
 original.paper.BTC={trades:[trade(1,-3),trade(2,-2,"SHORT"),trade(3,7,"SHORT"),trade(4,-1)]};
 original.paper.ETH={trades:[trade(1,-4)]};
 const shadow={coins:{BTC:{book:{trades:[trade(1,-1),trade(2,-2),trade(3,6)]}}}};
 const before=JSON.stringify({original,shadow});
 const result=buildForwardLossDiagnostics(original,shadow,Date.UTC(2026,10,13,12));
 assert.equal(result.totals.baseline.closed,5);
 assert.equal(result.totals.baseline.net,-3);
 assert.equal(result.totals.challenger.closed,3);
 assert.equal(result.totals.challenger.net,3);
 assert.equal(result.perCoin.BTC.baseline.last10.stopExits,3);
 assert.equal(result.perCoin.BTC.baseline.maxLosingStreak,2);
 assert.equal(result.perCoin.BTC.baseline.recentLosingStreak,1);
 assert.equal(result.perCoin.BTC.baseline.bySide.SHORT.net,5);
 assert.equal(result.perCoin.BTC.baseline.conditions.byDirection.SHORT.net,5);
 assert.equal(result.perCoin.BTC.baseline.conditions.chronologicalHalves.status,"TOO_FEW_SAVED_FORWARD_EXITS");
 assert.equal(result.topLosingCoins.baseline[0].coin,"ETH");
 assert.equal(result.perCoin.XAU,undefined,"separate metals lab is never combined");
 assert.equal(result.liveOrders,false);
 assert.equal(result.autoStrategyPromotion,false);
 assert.equal(JSON.stringify({original,shadow}),before,"never mutate saved books");
});
test("duplicate and corrupt records are excluded, with fallback source clearly separated",()=>{
 const original=defaultState(),fallback=trade(1,-2,"LONG","STOP_BAR_CLOSE_FALLBACK","CLOSED_SPOT_OHLC_FALLBACK");
 original.paper.DOGE={trades:[fallback,{...fallback},trade(2,4,"LONG","TIME_EXIT","LEGACY_UNVERIFIED"),
  {...trade(3,0),netPnl:null},{...trade(4,1),exitTime:"invalid"}]};
 const row=buildForwardLossDiagnostics(original,{coins:{}}).perCoin.DOGE.baseline;
 assert.equal(row.trades,2);assert.equal(row.invalid,2);assert.equal(row.duplicates,1);
 assert.equal(row.exits.stops,1);assert.equal(row.exits.timeExits,1);
 assert.equal(row.evidence.candleFallback,1);assert.equal(row.evidence.unknownSource,1);
 assert.equal(row.net,2);
});
test("empty books do not invent trades, win rate or profitable strategies",()=>{
 const result=buildForwardLossDiagnostics(defaultState(),{coins:{}});
 assert.equal(result.perCoin.SOL.baseline.trades,0);
 assert.equal(result.perCoin.SOL.baseline.winRatePct,null);
 assert.equal(result.perCoin.SOL.challenger.last10.trades,0);
 assert.equal(result.totals.challenger.net,0);
 assert.equal(result.perCoin.TON.baseline.insufficientSample,true);
});

test("retained unfilled closed-candle signals are counted without claiming missed executable orders",()=>{
 const base=defaultState();
 base.paper.BTC={trades:[],events:[
  {type:"CLOSED_SIGNAL_UNFILLED",time:"2026-11-13T11:00:00Z"},
  {type:"CLOSED_BAR_SIGNAL",time:"2026-11-13T11:00:00Z"},
  {type:"CLOSED_SIGNAL_UNFILLED",time:"2026-11-13T11:30:00Z"}]};
 const shadow={coins:{BTC:{book:{trades:[],events:[{type:"CLOSED_SIGNAL_UNFILLED"}]}}}};
 const a=buildForwardLossDiagnostics(base,shadow);
 assert.equal(a.totals.baseline.unfilledSignals,2);
 assert.equal(a.totals.challenger.unfilledSignals,1);
 assert.equal(a.perCoin.BTC.baseline.trades,0);
 assert.equal(a.perCoin.BTC.baseline.unfilledSignals,2);
 assert.ok(a.notes.some(x=>x.includes("NOT proof")));
});

test("numeric saved sides 1 and -1 are credited to actual long and short cohorts",()=>{
 const state=defaultState();
 state.paper.BTC={trades:[{...trade(1,-3),side:-1},{...trade(2,7),side:1}]};
 const result=buildForwardLossDiagnostics(state,{coins:{}});
 assert.equal(result.perCoin.BTC.baseline.bySide.SHORT.net,-3);
 assert.equal(result.perCoin.BTC.baseline.bySide.LONG.net,7);
 assert.equal(result.perCoin.BTC.baseline.bySide.UNKNOWN.trades,0);
});


test("saved price movement is reconciled against modeled fees without double-counting slippage",()=>{
 const state=defaultState();
 const long={...trade(1,-4.396),qty:2,entryPrice:100,exitPrice:98,
  entryFee:0.2,exitFee:0.196};
 const short={...trade(2,3.604,"SHORT"),qty:2,entryPrice:100,exitPrice:98,
  entryFee:0.2,exitFee:0.196};
 const corrupt={...trade(3,5),qty:2,entryPrice:100,exitPrice:98,
  entryFee:0.2,exitFee:0.196};
 const missing={...trade(4,-1),qty:2,entryPrice:100,exitPrice:98,
  entryFee:null,exitFee:0.196};
 state.paper.BTC={trades:[long,short,corrupt,missing]};
 const before=JSON.stringify(state.paper.BTC);
 const d=buildForwardLossDiagnostics(state,{coins:{}});
 const costs=d.perCoin.BTC.baseline.costAttribution;
 assert.equal(costs.reconciledTrades,2);
 assert.equal(costs.inconsistentTrades,1);
 assert.equal(costs.missingFields,1);
 assert.equal(costs.pricePnlAfterSlippage,0);
 assert.equal(costs.modeledFeesUSDT,0.792);
 assert.equal(costs.reconciledNetUSDT,-0.792);
 assert.equal(d.totals.baseline.costAttribution.reconciledTrades,2);
 assert.equal(d.totals.challenger.costAttribution.reconciledTrades,0);
 assert.equal(d.perCoin.BTC.baseline.trades,4,"the original trade sample must stay complete");
 assert.equal(d.perCoin.BTC.baseline.net,3.208,"saved PnL is not recomputed or overwritten");
 assert.equal(JSON.stringify(state.paper.BTC),before);
});

test("unverified legacy fills do not invent modeled execution costs",()=>{
 const state=defaultState();
 state.paper.ETH={trades:[trade(1,-2),trade(2,1,"SHORT")]};
 const r=buildForwardLossDiagnostics(state,{coins:{}}).perCoin.ETH.baseline;
 assert.equal(r.costAttribution.reconciledTrades,0);
 assert.equal(r.costAttribution.missingFields,2);
 assert.equal(r.costAttribution.modeledFeesUSDT,0);
 assert.equal(r.net,-1);
 assert.equal(r.costAttribution.slippageIncludedInPrices,true);
});


test("engine-wide forward diagnosis pools observed exits only, never original with challengers",()=>{
 const original=defaultState();
 original.paper.BTC={trades:[trade(1,-3),trade(2,-2,"SHORT"),trade(3,7,"SHORT"),trade(4,-1)]};
 original.paper.ETH={trades:[trade(1,-4)]};
 const challenger={coins:{BTC:{book:{trades:[trade(1,-1),trade(2,-2),{
  ...trade(3,6),entryExecutionSource:"OBSERVED_SPOT_BOOK"}]}}}};
 const before=JSON.stringify([original,challenger]);
 const d=buildForwardLossDiagnostics(original,challenger);
 assert.equal(d.aggregateCohorts.baseline.count,5);
 assert.equal(d.aggregateCohorts.baseline.byDirection.SHORT.net,5);
 assert.equal(d.aggregateCohorts.baseline.byExitReason.STOP.trades,4);
 assert.equal(d.aggregateCohorts.challenger.count,3);
 assert.equal(d.aggregateCohorts.challenger.byDirection.LONG.net,3);
 assert.equal(d.aggregateCohorts.challenger.verifiedRoundTrips,1);
 assert.equal(d.aggregateCohorts.challenger.eligibility,"DESCRIPTIVE_ONLY_NOT_A_FORWARD_TRADING_APPROVAL");
 assert.equal(JSON.stringify([original,challenger]),before);
});
test("per-ledger deduplication never erases a different coin's same-time exit",()=>{
 const original=defaultState(),row=trade(1,-2);
 original.paper.BTC={trades:[row,{...row}]};
 original.paper.ETH={trades:[{...row}]};
 const d=buildForwardLossDiagnostics(original,{coins:{}});
 assert.equal(d.totals.baseline.closed,2);
 assert.equal(d.perCoin.BTC.baseline.duplicates,1);
 assert.equal(d.aggregateCohorts.baseline.count,2);
 assert.equal(d.aggregateCohorts.baseline.byExitReason.STOP.net,-4);
});

test("blank and whitespace P&L are incomplete records, never zero-valued paper wins",()=>{
 const state=defaultState();
 state.paper.ETH={trades:[trade(1,-2),{...trade(2,0),netPnl:""},{
  ...trade(3,0),netPnl:"  "}]};
 const a=buildForwardLossDiagnostics(state,{coins:{}});
 assert.equal(a.totals.baseline.closed,1);
 assert.equal(a.perCoin.ETH.baseline.invalid,2);
 assert.equal(a.perCoin.ETH.baseline.flat,0);
 assert.equal(a.aggregateCohorts.baseline.count,1);
 assert.equal(a.aggregateCohorts.baseline.byExitReason.STOP.net,-2);
});

test("V3 closed forward policy cohorts remain separate from legacy original and Challenger",()=>{
 const original=defaultState();
 original.paper.BTC={trades:[
  {...trade(1,-2),signalPolicy:"V3_SELECTIVE_REVERSE_LONG_TO_SHORT"},
  {...trade(2,4),signalPolicy:"V3_KEEP_CONFIRMED_LONG"},
  trade(3,-1)
 ]};
 const challenger={coins:{BTC:{book:{trades:[trade(4,7)]}}}};
 const saved=JSON.stringify({original,challenger});
 const result=buildForwardLossDiagnostics(original,challenger);
 const v3=result.entryPolicyCohorts.baseline;
 assert.equal(v3.V3_SELECTIVE_REVERSE_LONG_TO_SHORT.trades,1);
 assert.equal(v3.V3_SELECTIVE_REVERSE_LONG_TO_SHORT.net,-2);
 assert.equal(v3.V3_KEEP_CONFIRMED_LONG.net,4);
 assert.equal(v3.ORIGINAL_OR_LEGACY_UNKNOWN.net,-1);
 assert.equal(result.entryPolicyCohorts.challenger.ORIGINAL_OR_LEGACY_UNKNOWN.net,7);
 assert.equal(JSON.stringify({original,challenger}),saved);
});
