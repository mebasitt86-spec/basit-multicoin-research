import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {advanceBitgetGold,BitgetGoldPaper,BITGET_GOLD_H1_ENGINE,parseGoldInstrument} from "../src/bitget-gold-paper.js";
import {fetchGoldH1Bars,GoldH1Forward} from "../src/bitget-gold-h1-forward.js";
const H=3600000,T=Date.UTC(2026,11,21,20);
const bars=(now,step=H)=>Array.from({length:99},(_,i)=>({time:Math.floor(now/step)*step-(99-i)*step,open:3600,high:3610,low:3590,close:3600,volume:100}));
const quote=(at,bid=3600,ask=3600.01)=>({symbol:"XAUUSDT",venue:"BITGET",state:"SAMPLE_VERIFIED",bid,ask,bidQty:20,askQty:20,quoteAt:new Date(at).toISOString()});
const seed=()=>({version:1,venue:"BITGET",symbol:"XAUUSDT",paperOnly:true,realOrders:false,initialCapital:1000,equity:1000,lastBar:null,position:null,trades:[],decisions:[],signals:0});
const sig=()=>({side:1,atr:35,policy:"TEST"});
const meta=(now)=>parseGoldInstrument({symbol:"XAUUSDT",category:"USDT-FUTURES",baseCoin:"XAU",quoteCoin:"USDT",symbolType:"metal",instrumentType:"metal",type:"perpetual",status:"online",minOrderQty:"0.01",maxOrderQty:"2700",pricePrecision:"2",quantityPrecision:"2",priceMultiplier:"0.01",quantityMultiplier:"0.01",minOrderAmount:"5",maxMarketOrderQty:"500",fundInterval:"4",makerFeeRate:"0.0002",takerFeeRate:"0.0006",feeRateUpRatio:"0.005"},now);
const api=(now,step=H)=>bars(now,step).map(b=>[b.time,b.open,b.high,b.low,b.close,b.volume]);
test("hourly baseline does not replay, only next closed hour may open, existing risk and contract gates hold",()=>{
 const g=seed();assert.ok(advanceBitgetGold(g,bars(T),quote(T),T,sig,meta(T),true,H));assert.equal(g.position,null);
 assert.equal(advanceBitgetGold(g,bars(T+H/2,H/2),quote(T+H/2),T+H/2,sig,meta(T+H/2),true,H),false);
 assert.equal(g.lastBar,T-H);
 assert.ok(advanceBitgetGold(g,bars(T+H),quote(T+H),T+H,sig,meta(T+H),true,H));const p=g.position;
 assert.ok(p);assert.equal(p.qty,.01);assert.ok(p.netR>=1.3);assert.ok(p.qty*p.entry<=50);
 assert.equal(g.signals,1);assert.equal(advanceBitgetGold(g,bars(T+H),quote(T+H),T+H,sig,meta(T+H),true,H),false);
 assert.equal(advanceBitgetGold(g,null,quote(T+9*H-1),T+9*H-1,sig,meta(T+9*H-1),true,H),false);
 assert.ok(advanceBitgetGold(g,null,quote(T+9*H),T+9*H,sig,meta(T+9*H),true,H));assert.equal(g.trades[0].reason,"TIME");
});
test("missing or late H1 close is a baseline; no hindsight entry, no unsupported timeframe",()=>{
 const g=seed();advanceBitgetGold(g,bars(T),quote(T),T,sig,meta(T),true,H);
 advanceBitgetGold(g,bars(T+2*H),quote(T+2*H),T+2*H,sig,meta(T+2*H),true,H);assert.equal(g.position,null);assert.equal(g.decisions.at(-1).reason,"BASELINE_OR_MISSED_WINDOW");
 const late=T+3*H+13*60000;advanceBitgetGold(g,bars(late),quote(late),late,sig,meta(late),true,H);assert.equal(g.position,null);assert.equal(g.signals,0);
 assert.throws(()=>advanceBitgetGold(g,bars(T),quote(T),T,sig,meta(T),true,240000),/UNSUPPORTED/);
});
test("isolated H1 file and state marker, default 30m file not modified, wrong copied schema rejected",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"gold-h1-isolation-"));try{
  const legacy=await new BitgetGoldPaper(dir).init(),h1=await new GoldH1Forward(dir,{clock:()=>T}).init();
  await legacy.observe(bars(T,H/2),quote(T),T);const old=await readFile(join(dir,"bitget-xau-paper-v1.json"),"utf8");
  await h1.engine.observe(bars(T),quote(T),T);
  assert.equal(await readFile(join(dir,"bitget-xau-paper-v1.json"),"utf8"),old);
  const saved=JSON.parse(await readFile(join(dir,"bitget-xau-h1-forward-v1.json"),"utf8"));assert.equal(saved.engine,BITGET_GOLD_H1_ENGINE);assert.equal(saved.timeframe,"1h");assert.equal(saved.autoPromotion,false);assert.equal(saved.realOrders,false);
  const restored=await new GoldH1Forward(dir,{clock:()=>T}).init();assert.equal(restored.report().lastBar,T-H);assert.equal(restored.report().qualified,false);
  await writeFile(join(dir,"bitget-xau-h1-forward-v1.json"),old);await assert.rejects(()=>new GoldH1Forward(dir).init(),/TIMEFRAME_LEDGER/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("public H1 endpoint exact symbol/interval, rejects gapped, M30, stale candles",async()=>{
 let data=api(T);const fetcher=async u=>{assert.equal(u.hostname,"api.bitget.com");assert.equal(u.pathname,"/api/v3/market/candles");assert.equal(u.searchParams.get("symbol"),"XAUUSDT");assert.equal(u.searchParams.get("interval"),"1H");assert.equal(u.searchParams.get("category"),"USDT-FUTURES");return {ok:true,json:async()=>({code:"00000",data})}};
 let r=await fetchGoldH1Bars({fetcher,clock:()=>T});assert.equal(r.length,99);assert.equal(r.at(-1).time,T-H);
 data=api(T).filter((_,i)=>i!==85);await assert.rejects(()=>fetchGoldH1Bars({fetcher,clock:()=>T}),/INCOMPLETE/);
 data=api(T,H/2);await assert.rejects(()=>fetchGoldH1Bars({fetcher,clock:()=>T}),/INCOMPLETE/);
 data=api(T-H);await assert.rejects(()=>fetchGoldH1Bars({fetcher,clock:()=>T}),/INCOMPLETE/);
});
test("bounded retries near H1 boundary and one baseline; no quote fetch or duplicate processing",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"gold-h1-retry-"));let t=T+1000,calls=0,ok=false;
 try{
  const h=await new GoldH1Forward(dir,{clock:()=>t,fetcher:async u=>{calls++;assert.equal(u.searchParams.get("interval"),"1H");return ok?{ok:true,json:async()=>({code:"00000",data:api(t)})}:{ok:false,status:503}}}).init();
  await h.tick(quote(t),meta(t));assert.equal(calls,0);
  t=T+5000;await h.tick(quote(t),meta(t));await h.fetchPromise;assert.equal(calls,1);
  t=T+10000;await h.tick(quote(t),meta(t));assert.equal(calls,1);
  t=T+60000;await h.tick(quote(t),meta(t));await h.fetchPromise;assert.equal(calls,2);
  ok=true;t=T+180000;await h.tick(quote(t),meta(t));await h.fetchPromise;assert.equal(calls,3);
  await h.tick(quote(t),meta(t));assert.equal(h.report().lastBar,T-H);assert.equal(h.report().signals,0);
  t=T+190000;await h.tick(quote(t),meta(t));assert.equal(calls,3);assert.equal(h.report().lastBar,T-H);
  t=T+H+5000;await h.tick(quote(t),meta(t));await h.fetchPromise;await h.tick(quote(t),meta(t));assert.equal(calls,4);assert.equal(h.report().lastBar,T);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("missing quote retains pending candle until verified new quote and serializes overlapping ticks",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"gold-h1-queue-"));let t=T+5000,calls=0;
 try{
  const h=await new GoldH1Forward(dir,{clock:()=>t,fetcher:async()=>{calls++;return {ok:true,json:async()=>({code:"00000",data:api(t)})}}}).init();
  await h.tick(null,meta(t));await h.fetchPromise;await h.tick(null,meta(t));assert.equal(h.report().lastBar,null);
  await Promise.all([h.tick(quote(t),meta(t)),h.tick(quote(t),meta(t)),h.tick(quote(t),meta(t))]);assert.equal(h.report().lastBar,T-H);assert.equal(h.report().decisions.length,1);assert.equal(calls,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
