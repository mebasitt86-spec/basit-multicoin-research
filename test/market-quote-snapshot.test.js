import test from "node:test";
import assert from "node:assert/strict";
import {spotMarketQuoteSnapshot} from "../src/market-quote-snapshot.js";
const time=Date.UTC(2026,10,13,16);
test("read-only quote summaries expose bid and ask only when market event is fresh",()=>{
 const q=new Map([["BTC",{coin:"BTC",symbol:"BTCUSDT",bid:100,ask:101,
  receivedAt:time-200,spreadBps:99.5}],["ETH",{coin:"ETH",symbol:"ETHUSDT",
 bid:3,ask:3.1,receivedAt:time-5000,spreadBps:328}]]);
 const original=JSON.stringify([...q.entries()]);
 const d=spotMarketQuoteSnapshot(["BTC","ETH","TON"],q,time);
 assert.equal(d.markets,3);assert.equal(d.fresh,1);
 assert.equal(d.quotes.BTC.bid,100);assert.equal(d.quotes.BTC.ask,101);
 assert.equal(d.quotes.BTC.indicativeMid,100.5);
 assert.equal(d.quotes.BTC.notAnExecution,true);
 assert.equal(d.quotes.ETH,null);assert.equal(d.quotes.TON,null);
 assert.equal(d.liveOrders,false);
 assert.equal(JSON.stringify([...q.entries()]),original);
});

test("strict 1.5s quote coverage separates subscribed but quiet coins without stale prices",()=>{
 const q=new Map([
  ["BTC",{coin:"BTC",symbol:"BTCUSDT",bid:100,ask:101,receivedAt:time-200}],
  ["ETH",{coin:"ETH",symbol:"ETHUSDT",bid:200,ask:201,receivedAt:time-5000}],
  ["SOL",{coin:"SOL",symbol:"SOLUSDT",bid:300,ask:301,receivedAt:time-25000}],
  ["XRP",{coin:"XRP",symbol:"XRPUSDT",bid:2,ask:2.01,receivedAt:time-100000}],
  ["ADA",{coin:"ADA",symbol:"ADAUSDT",bid:1,ask:1.01,receivedAt:time+1000}]]);
 const r=spotMarketQuoteSnapshot(["BTC","ETH","SOL","XRP","ADA","BNB"],q,time);
 assert.deepEqual(r.coverage,{fresh:1,staleUnder10s:1,stale10To60s:1,staleOver60s:1,
  notObserved:1,invalid:1});
 assert.equal(r.qualityByCoin.ETH.state,"STALE_UNDER_10S");
 assert.equal(r.qualityByCoin.SOL.ageMs,25000);
 assert.equal(r.qualityByCoin.ADA.state,"INVALID_QUOTE_OR_TIME");
 assert.equal(r.quotes.ETH,null);assert.equal(r.quotes.XRP,null);
 assert.equal(r.quotes.ADA,null);assert.equal(r.quotes.BNB,null);
 assert.equal(r.strictFreshMs,1500);
 assert.equal(r.qualityByCoin.XRP.quoteIsBrokerFill,false);
});
