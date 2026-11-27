import test from "node:test";
import assert from "node:assert/strict";
import {parseChartBars,spotChartProvenance,fetchChartCandles} from "../src/chart-market.js";
const T=Date.UTC(2026,10,27,14,30),S=300000;
const row=t=>[t,"100","102","98","101","100"];
test("Spot chart identity and current/closed/stale status are explicit",()=>{
 const bars=parseChartBars([row(T-S),row(T)],"5m",T+1000);
 const now=spotChartProvenance("BTC","5m",bars,T+1000);
 assert.equal(now.marketType,"SPOT");assert.equal(now.symbol,"BTCUSDT");
 assert.equal(now.usesFutures,false);assert.equal(now.state,"CURRENT_PROVISIONAL");
 assert.equal(now.latestClosedAt,new Date(T).toISOString());
 assert.equal(spotChartProvenance("BTC","5m",bars,T+S+1).state,"LATEST_CLOSED_ONLY");
 assert.equal(spotChartProvenance("BTC","5m",bars,T+2*S+1).state,"STALE");
 assert.equal(spotChartProvenance("BTC","5m",bars,T+2*S+1,true).state,"HISTORICAL");
});
test("reject unaligned or future candles",()=>{
 assert.throws(()=>parseChartBars([row(T-S+1),row(T+1)],"5m",T+1000));
 assert.throws(()=>parseChartBars([row(T),row(T+S)],"5m",T+1000));
});
test("chart adapter asks only Binance Spot kline endpoint; does not convert candles to mark prices",async()=>{
 let request;
 const result=await fetchChartCandles("BTC","5m",100,{now:T+1000,noCache:true,fetcher:async url=>{
  request=new URL(url);return {ok:true,json:async()=>[row(T-S),row(T)]};
 }});
 assert.equal(request.hostname,"data-api.binance.vision");
 assert.equal(request.pathname,"/api/v3/klines");
 assert.equal(request.searchParams.get("symbol"),"BTCUSDT");
 assert.equal(result.at(-1).close,101);
 assert.equal(result.at(-1).provisional,true);
});
