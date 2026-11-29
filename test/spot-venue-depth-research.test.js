import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {COINS,VENUES,normalizeSpotBook,assessSpotBook,compareSpotVenues,SpotVenueObserver} from "../src/spot-venue-depth-research.js";
const now=Date.UTC(2026,10,29,12),bids=[["99","0.2"],["98","2"]],asks=[["101","0.1"],["102","2"]];
const fixture=(venue,coin)=>venue==="BINANCE"?{bids,asks}:venue==="BITGET"?{code:"00000",data:{bids,asks,ts:String(now)}}:venue==="BYBIT"?{retCode:0,result:{s:coin+"USDT",b:bids,a:asks,ts:now}}:{code:"0",data:[{bids,asks,ts:String(now)}]};
test("four public spot formats preserve comparable bid and ask depth",()=>{
 for(const venue of VENUES){
 const x=assessSpotBook(normalizeSpotBook(venue,"LINK",fixture(venue,"LINK"),now),{now,referenceUSDT:50});
 assert.equal(x.spreadBps,200);assert.equal(x.depthComplete,true);assert.equal(x.quantity,.5);
 assert.ok(Math.abs(x.buy.vwap-101.8)<1e-8);assert.ok(Math.abs(x.sell.vwap-98.4)<1e-8);
 assert.ok(x.modeledImmediateRoundTripBps>x.spreadBps);
 assert.equal(x.freshness,venue==="BINANCE"?"SOURCE_TIME_UNVERIFIED":"FRESH_SNAPSHOT");
 }
});
test("insufficient depth is not a fill and old snapshots are not fresh",()=>{
 const j={bids:[["99",".01"]],asks:[["101",".01"]]};
 const x=assessSpotBook(normalizeSpotBook("BINANCE","ETC",j,now),{now:now+5000});
 assert.equal(x.depthComplete,false);assert.equal(x.buy.vwap,null);
 assert.equal(x.modeledImmediateRoundTripBps,null);assert.equal(x.freshness,"STALE_OR_CLOCK_ERROR");
 const z=fixture("BYBIT","ETC");z.result.ts=now-5000;
 assert.equal(assessSpotBook(normalizeSpotBook("BYBIT","ETC",z,now),{now}).freshness,"STALE_OR_CLOCK_ERROR");
});
test("reject crossed books, invalid quantity, wrong market and missing venue time",()=>{
 assert.throws(()=>normalizeSpotBook("BINANCE","FIL",{bids:[[101,2]],asks:[[100,2]]},now),/CROSSED/);
 assert.throws(()=>normalizeSpotBook("BINANCE","FIL",{bids:[[99,true]],asks},now),/INVALID_LEVEL/);
 assert.throws(()=>normalizeSpotBook("BYBIT","FIL",fixture("BYBIT","LINK"),now),/BYBIT_RESPONSE_ERROR/);
 assert.throws(()=>normalizeSpotBook("OKX","FIL",{code:"0",data:[{bids,asks}]},now),/MISSING_SOURCE_TIME/);
 assert.throws(()=>normalizeSpotBook("BINANCE","XAU",{bids,asks},now),/UNAPPROVED/);
 assert.throws(()=>normalizeSpotBook("BINANCE","FIL",{bids:[[98,1],[99,1]],asks},now),/UNSORTED/);
});
test("only fixed public GET routes, and one provider failure does not block peers",async()=>{
 const seen=[];
 const fetcher=async(url,opts)=>{
 assert.equal(opts.method,"GET");assert.equal(opts.redirect,"error");assert.equal(opts.headers.Authorization,undefined);
 seen.push(url.hostname);
 if(url.hostname==="api.bybit.com")return {ok:false,status:429};
 const venue=url.hostname==="data-api.binance.vision"?"BINANCE":url.hostname==="api.bitget.com"?"BITGET":"OKX";
 return {ok:true,json:async()=>fixture(venue,"FIL")};
 };
 const r=await compareSpotVenues({coins:["FIL"],clock:()=>now,fetcher});
 assert.equal(seen.length,4);assert.equal(r.rows.length,4);
 assert.equal(r.rows.find(x=>x.venue==="BYBIT").error,"HTTP_429");
 assert.equal(r.rows.filter(x=>x.depthComplete).length,3);
 assert.equal(r.realOrders,false);assert.equal(r.paperEntriesCreated,false);
 assert.equal(COINS.length,4);
});

test("rotating observer bounds requests, exposes sample age and handles provider cooldown",async()=>{
 let t=now,requests=0;
 const observer=new SpotVenueObserver({clock:()=>t,fetcher:async url=>{
 requests++;
 if(url.hostname==="api.bybit.com")return {ok:false,status:429};
 const venue=url.hostname==="data-api.binance.vision"?"BINANCE":url.hostname==="api.bitget.com"?"BITGET":"OKX";
 const coin=url.searchParams.get("symbol")?.slice(0,-4)??url.searchParams.get("instId").split("-")[0];
 return {ok:true,json:async()=>fixture(venue,coin)};
 }});
 assert.equal(await observer.scan(),true);assert.equal(requests,4);
 assert.equal(await observer.scan(),false);
 t+=15000;assert.equal(await observer.scan(),true);assert.equal(requests,7);
 const r=observer.report();assert.equal(r.coverage,7);assert.equal(r.expected,16);
 assert.equal(r.venueCooldowns[0].venue,"BYBIT");
 assert.equal(r.rows.find(x=>x.coin==="LINK").sampleAgeMs,15000);
 assert.ok(r.rows.every(x=>x.liveExecutable===false));
 assert.equal(r.automaticRouting,false);assert.equal(r.paperEntriesCreated,false);
});
test("venue observer forbids too-fast interval and concurrent scans",async()=>{
 assert.throws(()=>new SpotVenueObserver({intervalMs:1000}),/INVALID_SCAN_INTERVAL/);
 let release;const gate=new Promise(r=>release=r);
 const o=new SpotVenueObserver({clock:()=>now,fetcher:async()=>{await gate;return {ok:false,status:503}}});
 const first=o.scan();assert.equal(await o.scan(),false);release();await first;assert.equal(o.report().sweeps,1);
});

test("venue dashboard is authenticated, reset at sign-in and explicitly research only",async()=>{
 const h=await readFile(new URL("../public/active-v4.html",import.meta.url),"utf8");
 const j=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8");
 const server=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.ok(h.includes('id="venueRows"'));assert.match(h,/not live executable quotes/);
 assert.ok(j.includes('put("venueStatus","Sign in to view")'));
 assert.ok(j.includes("renderSpotVenues(s.spotVenueResearch)"));
 assert.ok(server.indexOf('if(!authorized(req))')<server.indexOf('url.pathname==="/api/research/spot-venue-depth"'));
 assert.ok(server.includes("spotVenueObserver?.report()"));
});
