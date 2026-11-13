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
