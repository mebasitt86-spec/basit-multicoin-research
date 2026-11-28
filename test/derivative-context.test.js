import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {parseDerivativeTicker,contextRow,DerivativeContext,CONTEXT_SYMBOLS} from "../src/derivative-context.js";
const now=Date.UTC(2026,10,28,18,45);
const ticker=(symbol="BTCUSDT",at=now)=>({symbol,category:"USDT-FUTURES",ts:String(at),markPrice:"100",indexPrice:"99",openInterest:"1000",fundingRate:"-0.0001"});
test("strict futures identity, freshness, negative and zero funding, missing OI",()=>{
 const x=parseDerivativeTicker(ticker(),"BTCUSDT",now);assert.equal(x.funding,-.0001);
 assert.equal(parseDerivativeTicker({...ticker(),fundingRate:"0"},"BTCUSDT",now).funding,0);
 for(const patch of [{category:"SPOT"},{symbol:"ETHUSDT"},{ts:String(now-31000)},{ts:String(now+1001)},{fundingRate:""},{openInterest:"0"},{indexPrice:""}])assert.equal(parseDerivativeTicker({...ticker(),...patch},"BTCUSDT",now),null);
});
test("15 minute comparison is same-symbol observed history; no interpolation or stale price",()=>{
 const first=parseDerivativeTicker(ticker("BTCUSDT",now-900000),"BTCUSDT",now-900000);
 const last=parseDerivativeTicker({...ticker(),markPrice:"101",openInterest:"1100"},"BTCUSDT",now);
 const r=contextRow("BTCUSDT",[first,last],now);
 assert.ok(Math.abs(r.oiChange15mPct-10)<1e-9);assert.ok(Math.abs(r.priceChange15mPct-1)<1e-9);assert.equal(r.interpretation,"PRICE_UP_OI_UP");assert.equal(r.fundingRatePct,-.01);
 assert.equal(contextRow("BTCUSDT",[last],now).oiChange15mPct,null);
 assert.equal(contextRow("BTCUSDT",[first,last],now+331000).state,"UNAVAILABLE");
});
test("read-only polling and bounded state persist without paper ledger writes",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"derivatives-"));let at=now,calls=0;
 try{
 const fetcher=async url=>{calls++;assert.equal(url.hostname,"api.bitget.com");assert.equal(url.pathname,"/api/v3/market/tickers");assert.equal(url.searchParams.get("category"),"USDT-FUTURES");return {ok:true,json:async()=>({code:"00000",data:[ticker(url.searchParams.get("symbol"),at)]})};};
 const c=await new DerivativeContext(dir,{clock:()=>at,fetcher}).init();
 await c.scan();assert.equal(c.report().current,CONTEXT_SYMBOLS.length);assert.equal(c.report().with15m,0);
 await c.scan();assert.ok(c.report().rows.every(r=>r.samples===1));
 at+=900000;await c.scan();assert.equal(c.report().with15m,CONTEXT_SYMBOLS.length);
 const d=await new DerivativeContext(dir,{clock:()=>at,fetcher}).init();assert.equal(d.report().with15m,CONTEXT_SYMBOLS.length);
 assert.equal(d.report().canChangeRisk,false);assert.equal(d.report().paperEntriesCreated,false);assert.equal(calls,3*CONTEXT_SYMBOLS.length);
 }finally{await rm(dir,{recursive:true,force:true});}
});
