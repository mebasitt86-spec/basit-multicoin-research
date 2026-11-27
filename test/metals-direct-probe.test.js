import test from "node:test";
import assert from "node:assert/strict";
import {probeDirectMetals} from "../src/metals-direct-probe.js";
const now=Date.UTC(2026,10,27,12,10),start=Date.UTC(2026,10,27,11,30);
function mock({fail=false,stale=false,mismatch=false}={}){
 return async(url,opts)=>{
  assert.equal(url.origin,"https://fapi.binance.com");
  assert.equal(opts.method,"GET");assert.equal(opts.headers.Accept,"application/json");
  const symbol=url.searchParams.get("symbol");
  assert.ok(["XAUUSDT","XAGUSDT"].includes(symbol));
  if(fail&&symbol==="XAGUSDT")return {ok:false,status:451};
  const time=stale?now-60000:now-100;
  const raw=url.pathname.endsWith("bookTicker")?{symbol:mismatch?"BTCUSDT":symbol,
   bidPrice:"100",askPrice:"100.01",bidQty:"20",askQty:"20",time}:
   url.pathname.endsWith("premiumIndex")?{symbol,markPrice:"100.005",time}:
   [[start,"100","101","99","100","10",start+1800000-1],
    [start+1800000,"100","101","99","100","10",start+3600000-1]];
  return {ok:true,json:async()=>raw};
 };
}
test("direct metals reads separate fresh public quotes and completed candles only",async()=>{
 const s=await probeDirectMetals({fetcher:mock(),clock:()=>now});
 assert.equal(s.rows.length,2);assert.equal(s.tradeLedgerAvailable,false);
 assert.equal(s.realOrders,false);assert.ok(s.rows.every(x=>x.state==="FEED_VERIFIED"));
 assert.ok(s.rows.every(x=>x.lastClosedAt===new Date(start+1800000).toISOString()));
});
test("direct metals does not fake available price or paper history on regional API rejection",async()=>{
 const s=await probeDirectMetals({fetcher:mock({fail:true}),clock:()=>now});
 assert.equal(s.rows[0].state,"FEED_VERIFIED");assert.equal(s.rows[1].state,"UNAVAILABLE");
 assert.equal(s.rows[1].error,"BINANCE_FUTURES_HTTP_451");assert.equal(s.rows[1].bid,undefined);
});
test("stale or wrong symbol quotes fail closed",async()=>{
 for(const opts of [{stale:true},{mismatch:true}]){
  const s=await probeDirectMetals({fetcher:mock(opts),clock:()=>now});
  assert.ok(s.rows.every(x=>x.state==="UNAVAILABLE"));
  assert.ok(s.rows.every(x=>x.ordersEnabled===false&&x.tradeLedgerAvailable===false));
 }
});
