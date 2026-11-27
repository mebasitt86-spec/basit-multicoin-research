import test from "node:test";
import assert from "node:assert/strict";
import {assertLatestClosedBars,candleCoverage,expectedClosedStart} from "../src/candle-coverage.js";
const now=Date.UTC(2026,10,27,12,10),step=1800000;
const expected=Date.UTC(2026,10,27,11,30);
test("latest closed candle start and end are not confused",()=>{
 assert.equal(expectedClosedStart("30m",now),expected);
 assert.equal(expectedClosedStart("1h",now),Date.UTC(2026,10,27,11));
 assert.equal(expectedClosedStart("30m",expected+step-1),expected-step);
 assert.equal(expectedClosedStart("30m",expected+step),expected);
 assert.equal(assertLatestClosedBars([{time:expected}],"30m",now).length,1);
});
test("continuous but stale, future, incomplete and misaligned candles fail closed",()=>{
 for(const bars of [[{time:expected-step}],[{time:expected+step}],[{time:expected+1}],[]])
  assert.throws(()=>assertLatestClosedBars(bars,"30m",now),/LATEST_CLOSED_CANDLE_MISMATCH/);
});
test("coverage identifies each lagging or invalid ledger rather than counting it up to date",()=>{
 const a=candleCoverage(["BTC","ETH","SOL","DOT","LTC"],{
  BTC:{lastProcessedTime:expected},ETH:{lastProcessedTime:expected-2*step},
  SOL:{lastProcessedTime:expected+step},DOT:null,LTC:{lastProcessedTime:expected+1}},
  "30m",now,new Map([["BTC",{receivedAt:now-100}],["ETH",{receivedAt:now-2000}]]),
  {ETH:"STALE_PROVIDER"});
 assert.equal(a.current,1);assert.equal(a.lagging,1);assert.equal(a.invalid,2);
 assert.equal(a.uninitialized,1);assert.equal(a.freshQuotes,1);
 assert.equal(a.rows[1].missingCandles,2);
 assert.equal(a.rows[1].scanError,"STALE_PROVIDER");
 assert.equal(a.rows[0].lastProcessedClosedAt,new Date(expected+step).toISOString());
});
