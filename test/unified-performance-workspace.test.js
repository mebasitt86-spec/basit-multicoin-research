import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {activeTradeDesk,deskIndicativeMark} from "../src/active-trade-desk.js";
import {FAST_PROFILES,EXTENDED_PROFILES,FastResearch,extendedSignals,fetchFastBars} from "../src/fast-market-research.js";
const now=Date.UTC(2026,10,30,12),costs={feeBps:10,slippageBps:5};
test("unified desk preserves legacy scope, shows new wallets, recognizes duplicated trades and reconciles retained fees",()=>{
 const trade={side:"SHORT",entryTime:new Date(now-3600000).toISOString(),exitTime:new Date(now-1000).toISOString(),entryPrice:100,exitPrice:102,qty:1,netPnl:-2.2,entryFee:.1,exitFee:.1};
 const book={coin:"DOGE",timeframe:"30m",capital:1000,realizedEquity:997.8,position:null,trades:[trade]};
 const groups={V4:{books:{},costs},V9:{books:{DOGE:book},costs},V10:{books:{DOGE:{...book,trades:[{...trade,entryTime:new Date(now-3599999).toISOString()}]}},costs}};
 const before=JSON.stringify(groups),legacy=activeTradeDesk(groups,new Map(),now),all=activeTradeDesk(groups,new Map(),now,null,{includeResearch:true});
 assert.equal(legacy.engines.length,3);assert.equal(legacy.closed.length,0);
 assert.equal(all.engines.length,9);assert.equal(all.closed.length,2);assert.equal(all.overlappingClosedGroups,1);
 assert.ok(["V8","V8A","V8B","V9","V10","V11"].every(name=>all.engines.some(x=>x.engine===name)));
 const v=all.engines.find(x=>x.engine==="V10");assert.equal(v.performance.recordedFeesUSDT,.2);assert.equal(v.performance.historyReconciled,true);
 assert.equal(v.performance.closedDrawdownUSDT,2.2);assert.equal(v.performance.expectancyUSDT,-2.2);assert.equal(v.performance.qualified,false);
 assert.equal(JSON.stringify(groups),before);
});
test("slow REST response cannot replace a valid stream display sample",()=>{
 const p={side:1,entry:100,qty:1,entryFee:.1},ws={coin:"BTC",symbol:"BTCUSDT",bid:101,ask:101.1,bidQty:2,askQty:2,receivedAt:now-1000};
 const rest={...ws,receivedAt:now-100,restLatencyMs:2200};
 assert.equal(deskIndicativeMark("BTC",p,ws,rest,costs,now).source,"SPOT_WEBSOCKET");
 assert.equal(deskIndicativeMark("BTC",p,null,rest,costs,now),null);
});
const bars=p=>Array.from({length:100},(_,i)=>{const c=100+i*.2;return {time:now-(100-i)*p.step,open:c-.05,high:c+.4,low:c-.4,close:c,volume:100};});
test("swing retest requires a separate completed retest, distinct from initial breakout",()=>{
 const p=EXTENDED_PROFILES.find(x=>x.coin==="BTC"&&x.tf==="1h"),b=bars(p);
 Object.assign(b[98],{open:119.6,close:120.05,high:120.2,low:119.4,volume:150});
 Object.assign(b[99],{open:119.85,close:120.2,high:120.3,low:119.75});
 assert.equal(extendedSignals(p,b).signals[0]?.side,1);
 const m=b.map(x=>({...x,open:250-x.open,close:250-x.close,high:250-x.low,low:250-x.high}));assert.equal(extendedSignals(p,m).signals[0]?.side,-1);
 assert.equal(extendedSignals(p,b.map((x,i)=>i===99?{...x,open:120.5,close:120.6,low:120.4,high:120.8}:x)).signals.length,0);
});
test("gold fixed UTC range retest differs from silver directional trend retest",()=>{
 const p=EXTENDED_PROFILES.find(x=>x.coin==="XAU"),b=bars(p).map(x=>({...x,open:100,close:100,high:100.4,low:99.6}));
 Object.assign(b[98],{open:100.2,close:100.8,high:100.9,low:100.1,volume:150});
 Object.assign(b[99],{open:100.45,close:100.7,high:100.8,low:100.35});
 assert.equal(extendedSignals(p,b).signals[0]?.side,1);
 assert.equal(extendedSignals(p,b.map(x=>({...x,time:x.time+8*3600000}))).reason,"OUTSIDE_UTC_REFERENCE_WINDOW");
 assert.equal(EXTENDED_PROFILES.find(x=>x.coin==="XAG").family,"SILVER_IMPULSE_RETEST");
});
test("extended scanner retains independent state and validates all 11 current markets without importing signals",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"extended-market-"));try{
 const profiles=[...FAST_PROFILES,...EXTENDED_PROFILES];
 const fetcher=async url=>{const p=profiles.find(p=>url.searchParams.get("symbol")===p.coin+"USDT"&&url.searchParams.get("interval")===p.tf);const data=bars(p).map(x=>[x.time,x.open,x.high,x.low,x.close,x.volume]);return {ok:true,json:async()=>p.venue==="BITGET"?{code:"00000",data}:data};};
 const a=await new FastResearch(dir,{clock:()=>now,fetcher}).init();await a.scan();
 const z=await new FastResearch(dir,{clock:()=>now,fetcher,extended:true}).init();await z.scan();
 assert.equal(z.report().profiles,11);assert.equal(z.report().current,11);assert.equal(z.report().signals,0);assert.equal(a.report().current,12);
 const saved=JSON.parse(await readFile(join(dir,"extended-swing-research-v1.json"),"utf8"));assert.equal(saved.mode,"EXTENDED_SWING_RESEARCH_ONLY");
 assert.equal((await new FastResearch(dir,{clock:()=>now,extended:true}).init()).report().current,11);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("new protected UI panels and all-engine scope exist with sign-out cleanup",async()=>{
 const html=await readFile(new URL("../public/active-v4.html",import.meta.url),"utf8"),js=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8");
 assert.doesNotThrow(()=>new Function(js));for(const id of ["strategyCompetitionRows","v10Rows","v11Rows","exitStudyRows","extendedRows"])assert.ok(html.includes('id="'+id+'"'));
 assert.ok(js.includes("scope=all"));assert.ok(js.includes('put("extendedStatus","Sign in to view")'));
});
