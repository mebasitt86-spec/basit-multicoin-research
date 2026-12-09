import test from "node:test";
import assert from "node:assert/strict";
import {sizeObservedPaperPosition} from "../src/forward-risk.js";
import {applySpotPaperEntry} from "../src/spot-paper-entry.js";
import {applySpotPaperExit} from "../src/spot-paper-exit.js";

const start=Date.UTC(2026,10,13,9,0,0),tf=1800000;
const profile=(side="normal")=>({coin:"BTC",timeframe:"30m",riskPct:0.1,maxExposurePct:25,
 stopAtr:0.5,targetAtr:2.8,exitMode:"fixed",maxHoldingBars:32,direction:side});
const pending=s=>({coin:"BTC",timeframe:"30m",realizedEquity:1000,pendingSignal:s,
 pendingSignalTime:start-tf,pendingSignalAtr:1,position:null,trades:[],events:[]});
const quote=(bid,ask,t=start+1000)=>({coin:"BTC",symbol:"BTCUSDT",bid,ask,
 spreadBps:(ask-bid)/((ask+bid)/2)*10000,
 bidQty:50,askQty:50,receivedAt:t});

test("fee-aware stop sizing limits a LONG's estimated stop loss to its percentage budget",()=>{
 const a=sizeObservedPaperPosition({side:1,entry:100.15,stopDistance:.5,
 equity:1000,riskPct:.1,maxExposurePct:25,feeBps:10,slippageBps:5});
 assert.ok(a);
 assert.ok(a.plannedStopLossAtEntryUSDT<=1.00000001);
 assert.ok(a.notional<=250);
 const naiveQty=Math.min(250/100.15,1/.5);
 assert.ok(a.qty<naiveQty,"old sizing omitted both fees and stop exit slippage");
 const expected=a.qty*((a.stopQuote-a.simulatedStopExit)+.5+
   .001*(100.15+a.simulatedStopExit));
 assert.ok(Math.abs(expected-a.plannedStopLossAtEntryUSDT)<1e-9);
});
test("fee-aware stop sizing limits a SHORT without assuming profitable Spot borrowing",()=>{
 const a=sizeObservedPaperPosition({side:-1,entry:100,stopDistance:.5,
 equity:1000,riskPct:.1,maxExposurePct:25,feeBps:10,slippageBps:5});
 assert.ok(a);assert.ok(a.plannedStopLossAtEntryUSDT<=1+1e-8);
 assert.ok(a.simulatedStopExit>a.stopQuote);
 assert.ok(a.entryFee>0);
});
test("new LONG entry -> stop exactly touched: realized simulated loss within modeled budget",()=>{
 const costs={feeBps:10,slippageBps:5};
 const opened=applySpotPaperEntry(pending(1),quote(100,100.1),profile(),costs,start+1000);
 assert.equal(opened.changed,true);
 const p=opened.position;
 assert.equal(p.feeAwareRiskSizing,true);
 assert.ok(p.plannedStopLossAtEntryUSDT<=p.riskBudgetUSDT+1e-8);
 assert.ok(p.plannedStopLossPct<=profile().riskPct+1e-8);
 const closeQuote=quote(p.stop,p.stop+0.01,start+7000);
 const closed=applySpotPaperExit(opened.book,closeQuote,costs,start+7000);
 assert.equal(closed.changed,true);
 assert.equal(closed.trade.riskBudgetBreachedAtExit,false);
 assert.ok(-closed.trade.netPnl<=p.riskBudgetUSDT+1e-8);
 assert.equal(closed.trade.plannedStopLossAtEntryUSDT,p.plannedStopLossAtEntryUSDT);
 assert.equal(opened.book.trades.length,0,"no mutation to input book");
});
test("new SHORT entry -> stop exactly touched: modeled risk budget preserved",()=>{
 const costs={feeBps:10,slippageBps:5};
 const opened=applySpotPaperEntry(pending(-1),quote(100,100.1),profile(),costs,start+1000);
 assert.equal(opened.changed,true);
 const p=opened.position,closeQuote=quote(p.stop-0.01,p.stop,start+7000);
 const closed=applySpotPaperExit(opened.book,closeQuote,costs,start+7000);
 assert.equal(closed.changed,true);
 assert.ok(-closed.trade.netPnl<=p.riskBudgetUSDT+1e-8);
 assert.equal(closed.trade.riskBudgetBreachedAtExit,false);
});
test("a gapped quote is not silently labeled safe when it breaches the modeled stop risk",()=>{
 const costs={feeBps:10,slippageBps:5};
 const opened=applySpotPaperEntry(pending(1),quote(100,100.1),profile(),costs,start+1000);
 assert.equal(opened.changed,true);
 const closed=applySpotPaperExit(opened.book,quote(97,97.01,start+6000),costs,start+6000);
 assert.equal(closed.changed,true);
 assert.equal(closed.trade.riskBudgetBreachedAtExit,true);
 assert.ok(-closed.trade.netPnl>opened.position.riskBudgetUSDT);
});
test("invalid costs and zero risk produce no position",()=>{
 assert.equal(sizeObservedPaperPosition({side:1,entry:100,stopDistance:1,equity:1000,
 riskPct:0,maxExposurePct:25,feeBps:10,slippageBps:5}),null);
 assert.equal(sizeObservedPaperPosition({side:1,entry:100,stopDistance:101,equity:1000,
 riskPct:.1,maxExposurePct:25,feeBps:10,slippageBps:5}),null);
});

test("forward sizing reserves 10 percent of risk budget for unmodeled stop gaps",()=>{
 const input={side:1,entry:100,stopDistance:.5,equity:1000,riskPct:.1,maxExposurePct:25,feeBps:10,slippageBps:5};
 const reserved=sizeObservedPaperPosition(input);
 const full=sizeObservedPaperPosition({...input,riskReservePct:0});
 assert.ok(reserved&&full);
 assert.equal(reserved.riskReservePct,10);
 assert.ok(Math.abs(reserved.riskBudgetUSDT-1)<1e-10);
 assert.ok(Math.abs(reserved.effectiveRiskBudgetUSDT-.9)<1e-10);
 assert.ok(reserved.plannedStopLossAtEntryUSDT<=.9+1e-8);
 assert.ok(reserved.qty<full.qty);
 assert.match(reserved.riskModelNote,/10% unused gap reserve/);
});
