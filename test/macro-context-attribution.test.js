import test from "node:test";
import assert from "node:assert/strict";
import {parseBroadDollar,readBroadDollar} from "../src/daily-macro-context.js";
import {DerivativeContext,parseDerivativeTicker} from "../src/derivative-context.js";
import {summarizeContextOutcomes,advanceExpansion,EXPANSION_PROFILES} from "../src/expansion-observer.js";
const now=Date.UTC(2026,10,28,18);
test("daily broad dollar reference is dated, not ICE DXY, ignores invalid/future rows",()=>{
 const csv="observation_date,DTWEXBGS\n2026-11-25,120\n2026-11-26,.\n2026-11-27,121.2\n2026-11-29,999\n";
 const r=parseBroadDollar(csv,now);assert.equal(r.value,121.2);assert.equal(r.observationDate,"2026-11-27");assert.equal(r.previousObservationDate,"2026-11-25");assert.ok(Math.abs(r.changePct-1)<1e-9);assert.equal(r.isDXY,false);assert.equal(r.tradeSignal,false);
 assert.throws(()=>parseBroadDollar("observation_date,DXY\n2026-11-27,100",now),/COLUMNS/);
 assert.equal(parseBroadDollar("DATE,DTWEXBGS\n2026-11-01,120",now).status,"STALE_DAILY_REFERENCE");
});
test("daily provider failure does not fabricate a macro quote",async()=>{
 const r=await readBroadDollar(async()=>({ok:false,status:503}),()=>now);
 assert.equal(r.value,null);assert.equal(r.status,"DAILY_PROVIDER_NOT_AVAILABLE");
});
const ticker={symbol:"FETUSDT",category:"USDT-FUTURES",ts:String(now-60000),markPrice:"1",indexPrice:"1",fundingRate:"-0.0001",openInterest:"100"};
test("context excludes late receipt, future provider time and legacy rows without receipt",()=>{
 const c=new DerivativeContext("/unused"),sample=parseDerivativeTicker(ticker,"FETUSDT",now-30000);
 c.state={rows:{FETUSDT:[sample,{...sample,at:now-1000,receivedAt:now+1000,funding:1}]}};
 const x=c.contextAt("FETUSDT",now);assert.equal(x.fundingRatePct,-.01);assert.equal(x.cutoff,new Date(now).toISOString());
 assert.equal(c.contextAt("FETUSDT",now-50000),null);
 c.state={rows:{FETUSDT:[{...sample,receivedAt:undefined}]}};
 assert.equal(c.contextAt("FETUSDT",now),null);
});
test("new candidate stores only pre-close context and never treats it as automatic promotion",()=>{
 const p=EXPANSION_PROFILES.find(x=>x.id==="FET_30m"),step=p.step;
 const bars=at=>Array.from({length:500},(_,i)=>({time:at-(500-i)*step,open:100,high:101,low:99,close:100,volume:1}));
 const r={lastClosedAt:null,signals:0,skippedBusy:0,missedWindows:0,pending:null,recent:[],base:{n:0,wins:0,losses:0,net:0,gain:0,loss:0,rejected:0},stress:{n:0,wins:0,losses:0,net:0,gain:0,loss:0,rejected:0},unavailable:0};
 const signal=b=>({signals:b.map(()=>-1),policies:b.map(()=>"V4_SWEEP_RECLAIM_SHORT"),atr:b.map(()=>2)});
 let called=0;const contextAt=(symbol,cutoff)=>{called++;assert.equal(symbol,"FETUSDT");assert.equal(cutoff,now+step);return {state:"CURRENT",cutoff:new Date(cutoff).toISOString(),at:new Date(cutoff-60000).toISOString(),fundingRatePct:-.01,interpretation:"PRICE_DOWN_OI_UP"};};
 advanceExpansion(p,r,bars(now),now,signal,contextAt);assert.equal(called,0);
 advanceExpansion(p,r,bars(now+step),now+step,signal,contextAt);assert.equal(called,1);
 const good={...r.pending,base:{state:"RESOLVED",net:.5},stress:{state:"RESOLVED",net:-.1}};
 const out=summarizeContextOutcomes([good,{...good,context:null},{...good,context:{...good.context,at:new Date(now+step+1000).toISOString()}}]);
 assert.equal(out.matched,1);assert.equal(out.missing,2);assert.equal(out.qualified,false);
 assert.equal(out.cohorts["NEG_FUNDING / PRICE_DOWN_OI_UP"].stressNet,-.1);
});
