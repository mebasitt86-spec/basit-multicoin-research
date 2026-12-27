import test from "node:test";import assert from "node:assert/strict";
import {OIReversalObserver} from "../src/oi-reversal-observer.js";
import {SpotQuoteObserver} from "../src/spot-quotes.js";
const BASE=Date.parse("2026-12-27T10:00:00Z"),STEP=300000;
const iso=t=>new Date(t).toISOString();
function row(t,mark,oi,price15=-1.5,oi15=-.3){return {symbol:"BTCUSDT",state:"CURRENT",at:iso(t),markPrice:mark,openInterestProviderUnits:oi,priceChange15mPct:price15,oiChange15mPct:oi15,comparisonAgeSeconds:900};}
function trade(id,t,p,m=true,q=100){return {s:"BTCUSDT",e:"aggTrade",T:t,a:id,p:String(p),q:String(q),m};}
function setup(){
 const events=[];let now=BASE+1000;const o=new OIReversalObserver({clock:()=>now,emit:e=>events.push(e)});
 function scan(t,mark,oi){now=t+1000;return o.scan({asOf:iso(t+500),rows:[row(t,mark,oi)]},now);}
 function tick(id,t,p,m=true,q=100){now=t+100;return o.observeTrade(trade(id,t,p,m,q),now);}
 assert.equal(scan(BASE,100,1000),0);assert.equal(scan(BASE+STEP,100.2,1001),1);
 return {o,events,tick,scan,start:BASE+2*STEP,setNow:t=>now=t};
}
test("candidate is causal, uses prior/current derivative reports and never orders",()=>{
 const {o,events,start}=setup();assert.equal(events[0].kind,"CANDIDATE_OBSERVED");assert.equal(events[0].windowStart,start);assert.equal(o.health().createsTrades,false);assert.equal(o.health().realOrders,false);assert.equal(o.health().pending,1);
});
test("strict actual opposing trade-through after delay, not a touch or fill claim",()=>{
 const {o,events,tick,start}=setup();
 tick(10,start-100,100);tick(11,start+100,100);
 assert.equal(events.at(-1).kind,"REFERENCE_TRADE_OBSERVED");
 tick(12,start+500,99.8);tick(13,start+2000,99.9);tick(14,start+3000,99.8,false);
 assert.equal(o.health().counts.penetrated,0);
 tick(15,start+4000,99.8,true);assert.equal(events.at(-1).kind,"PASSIVE_PENETRATION_OBSERVED");
 assert.equal(events.at(-1).realOrders,false);assert.equal(o.health().pending,0);
});
test("unobserved start and tape gaps are unknown not modeled success",()=>{
 const a=setup();a.tick(10,a.start+100,100);assert.equal(a.events.at(-1).kind,"UNKNOWN_FIRST_TRADE_COVERAGE");
 const b=setup();b.tick(10,b.start-100,100);b.tick(12,b.start+100,100);assert.equal(b.events.at(-1).kind,"UNKNOWN_TRADE_SEQUENCE_GAP");
});
test("anchor touch invalidates and no queue assumption on expiration",()=>{
 const a=setup();a.tick(10,a.start-100,100);a.tick(11,a.start+100,100);a.tick(12,a.start+2000,98);assert.equal(a.events.at(-1).kind,"ANCHOR_CROSSED_BEFORE_PENETRATION");
 const b=setup();b.tick(10,b.start-100,100);b.tick(11,b.start+100,100);b.tick(12,b.start+STEP+100,100);assert.equal(b.events.at(-1).kind,"NO_PENETRATION");
 const c=setup();c.setNow(c.start+STEP+4000);c.o.tick();assert.equal(c.events.at(-1).kind,"UNKNOWN_WINDOW_END_COVERAGE");
});
test("duplicate report does not generate duplicate candidate",()=>{const {o,scan}=setup();assert.equal(scan(BASE+STEP,100.2,1001),0);assert.equal(o.health().counts.candidates,1);});
test("failed callback never interrupts existing accepted spot feed",()=>{
 const o=new SpotQuoteObserver({coins:["BTC"],observeAggTrade:()=>{throw Error("observer failure");}});
 assert.equal(o.receive(JSON.stringify(trade(1,BASE,100)),BASE+10),true);assert.equal(o.aggTradeCount,1);
});
