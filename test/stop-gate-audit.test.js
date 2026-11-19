import test from "node:test";
import assert from "node:assert/strict";
import {auditPaperStopGates} from "../src/stop-gate-audit.js";
const now=Date.UTC(2026,10,13,10,30,0);
function pos(side=1,stop=99,target=103,mode="fixed"){
 return {side,qty:2,entry:100,entryTime:now-30000,entryBarTime:now-60000,
  stop,target,entryFee:.2,exitMode:mode,trailActive:false};
}
function book(position){return {coin:"BTC",timeframe:"30m",capital:1000,realizedEquity:1000,
 position,pendingSignal:0,trades:[],events:[]};}
function state(baseline,challenger){return {
 main:{coins:{BTC:{enabled:true}},paper:baseline?{BTC:book(baseline)}:{}},
 challenger:{coins:challenger?{BTC:{profile:{},book:book(challenger)}}:{}}
};}
function q(bid,ask,age=0,bidQty=50,askQty=50){
 return {symbol:"BTCUSDT",coin:"BTC",receivedAt:now-age,bid,ask,bidQty,askQty,
  spreadBps:(ask-bid)/((ask+bid)/2)*10000};
}
test("untouched stop shows safe observation without inventing a trade",()=>{
 const s=state(pos(),null);
 const a=auditPaperStopGates(s.main,s.challenger,new Map([["BTC",q(100,100.01)]]),{},now);
 assert.equal(a.openPositions,1);assert.equal(a.untouched,1);
 assert.equal(a.readyTouchCount,0);assert.equal(a.blockedTouchCount,0);
 assert.equal(s.main.paper.BTC.trades.length,0);
});
test("stale quotes and no quote do not assert any stop or target touched",()=>{
 const s=state(pos(),pos());
 const a=auditPaperStopGates(s.main,s.challenger,new Map([["BTC",q(95,95.01,4000)]]),{},now);
 assert.equal(a.quoteUncertain,2);assert.equal(a.blockedTouchCount,0);
 assert.equal(a.readyTouchCount,0);
 assert.ok(a.quoteUncertainPositions.every(x=>x.observedExitQuote===null));
 const b=auditPaperStopGates(s.main,s.challenger,new Map(),{},now);
 assert.equal(b.quoteUncertain,2);assert.equal(b.freshQuotes,0);
});
test("a touched stop is marked BLOCKED if the simulated execution has insufficient top-of-book depth",()=>{
 const s=state(pos(),pos());
 const input=JSON.stringify(s);
 const a=auditPaperStopGates(s.main,s.challenger,new Map([["BTC",q(98.9,99,0,0.5,0.5)]]),
  {feeBps:10,slippageBps:5},now);
 assert.equal(a.blockedTouchCount,2);
 assert.ok(a.blockedTouches.every(x=>x.reason==="INSUFFICIENT_TOP_OF_BOOK_DEPTH"));
 assert.equal(a.readyTouchCount,0);
 assert.equal(JSON.stringify(s),input);
});
test("wide spread touched STOP appears ready under both engines, not blocked by spread only",()=>{
 const s=state(pos(),pos());
 const quote=q(98.9,99.4);
 const a=auditPaperStopGates(s.main,s.challenger,new Map([["BTC",quote]]),{},now);
 assert.equal(a.openPositions,2);
 assert.equal(a.blockedTouchCount,0);
 assert.equal(a.readyTouchCount,2);
 assert.ok(a.touchesReadyButNotConfirmedSaved.some(x=>x.engine==="baseline"));
 assert.ok(a.touchesReadyButNotConfirmedSaved.some(x=>x.engine==="challenger"));
 assert.equal(s.main.paper.BTC.position.side,1);
});
test("reference-only ATR target is not an active TP stop gate",()=>{
 const s=state(pos(1,99,101,"atr_trail"),null);
 const a=auditPaperStopGates(s.main,s.challenger,new Map([["BTC",q(103,103.01)]]),{},now);
 assert.equal(a.untouched,1);assert.equal(a.readyTouchCount,0);
 assert.equal(a.positions[0].targetActive,false);
});

test("wide spread touches a TARGET but challenger still blocks voluntary take profit",()=>{
 const p=pos(1,99,101,"fixed"),s=state(p,p);
 const quote=q(102,102.5);
 const a=auditPaperStopGates(s.main,s.challenger,new Map([["BTC",quote]]),{},now);
 assert.equal(a.readyTouchCount,1);
 assert.equal(a.blockedTouchCount,1);
 assert.equal(a.blockedTouches[0].engine,"challenger");
 assert.equal(a.blockedTouches[0].reason,"SPREAD_TOO_WIDE");
 assert.equal(a.touchesReadyButNotConfirmedSaved[0].engine,"baseline");
});
