import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {silverRotationSignal,parseSilverInstrument,advanceSilver,BitgetSilverPaper,fetchSilverInstrument} from "../src/bitget-silver-paper.js";
import {advanceBitgetGold} from "../src/bitget-gold-paper.js";
const t=Date.UTC(2026,11,1,12),step=900000;
const candles=(step,base,slope=0)=>Array.from({length:100},(_,i)=>{const c=base+i*slope;return {time:t-(100-i)*step,open:c-.01,high:c+.1,low:c-.1,close:c,volume:100};});
const instrument={symbol:"XAGUSDT",category:"USDT-FUTURES",quoteCoin:"USDT",baseCoin:"XAG",type:"perpetual",status:"online",minOrderQty:".01",quantityMultiplier:".01",minOrderAmount:"5",quantityPrecision:"2",fundInterval:"8"};
const quote=(at,bid=30,ask=30.01,depth=10)=>({symbol:"XAGUSDT",venue:"BITGET",source:"BITGET_PUBLIC_WEBSOCKET",state:"SAMPLE_VERIFIED",receivedAt:at,quoteAt:new Date(at).toISOString(),bid,ask,bidQty:depth,askQty:depth});
test("silver relative compression break and retest uses aligned completed gold context",()=>{
 const b=candles(step,30,.015),g=candles(2*step,2500),h=Math.max(...b.slice(86,98).map(v=>v.high));
 Object.assign(b[98],{open:h-.04,high:h+.13,low:h-.06,close:h+.07,volume:150});
 Object.assign(b[99],{open:h+.015,high:h+.12,low:h-.01,close:h+.06});
 const r=silverRotationSignal(b,g,t);assert.equal(r.side,1,JSON.stringify(r));assert.ok(r.target>r.reference&&r.stop<r.reference);
 assert.equal(silverRotationSignal(b,g.slice(0,-1),t).reason,"MISSING_ALIGNED_METAL_CANDLES");
 assert.notEqual(silverRotationSignal(b.map((v,i)=>i===99?{...v,open:h+.12,low:h+.11,high:h+.2,close:h+.18}:v),g,t).side,1);
});
test("silver contract validation is strict and public instrument fetch is scoped",async()=>{
 const m=parseSilverInstrument(instrument,t);assert.equal(m.step,.01);
 assert.equal(parseSilverInstrument({...instrument,status:"offline"},t),null);
 assert.equal(parseSilverInstrument({...instrument,quantityMultiplier:""},t),null);
 const r=await fetchSilverInstrument({clock:()=>t,fetcher:async u=>{assert.equal(u.searchParams.get("symbol"),"XAGUSDT");return {ok:true,json:async()=>({code:"00000",data:[instrument]})};}});assert.deepEqual(r,m);
});
test("silver wallet requires forward quote, structural levels, contract steps, visible exit depth and funding reserve",()=>{
 const b=candles(step,30),g=candles(2*step,2500),m=parseSilverInstrument(instrument,t);
 const d={startedAt:t-2*step,lastBar:t-2*step,pending:null,position:null,initialCapital:1000,equity:1000,signals:0,trades:[],decisions:[]};
 const sig=()=>({side:1,policy:"SILVER_GOLD_RELATIVE_RETEST",atr:.3,reference:30.1,stop:29.8,target:31.5,evidence:{}});
 assert.equal(advanceSilver(d,b,g,quote(t-1),m,t,sig),true);assert.ok(d.pending);assert.equal(d.position,null);
 assert.equal(advanceSilver(d,null,null,quote(t+100),null,t+100,sig),false);
 assert.equal(advanceSilver(d,null,null,quote(t+200),m,t+200,sig),true);
 assert.ok(d.position);assert.equal(d.position.stop,29.8);assert.equal(d.position.target,31.5);assert.ok(d.position.qty>=.01);assert.ok(Math.abs(d.position.qty/.01-Math.round(d.position.qty/.01))<1e-9);
 assert.equal(advanceSilver(d,null,null,quote(t+300,31.6,31.61,.01),m,t+300),false);
 assert.ok(d.position);assert.equal(advanceSilver(d,null,null,quote(t+400,31.6,31.61),m,t+400),true);
 assert.equal(d.position,null);assert.equal(d.trades.length,1);const x=d.trades[0];assert.ok(x.net>x.stressNet&&x.stressNet>x.stressAfterFundingReserve);assert.ok(x.venueFeeNet>x.net);assert.ok(Math.abs(d.equity-1000-x.net)<1e-9);
});
test("silver initialization never imports historical signals and keeps own durable file",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"silver-paper-"));try{const a=await new BitgetSilverPaper(dir,{clock:()=>t}).init();await a.observe(candles(step,30),candles(2*step,2500),quote(t),t);assert.equal(a.report(t).signals,0);
 const d=JSON.parse(await readFile(join(dir,"bitget-xag-relative-paper.json"),"utf8"));assert.equal(d.symbol,"XAGUSDT");assert.equal(d.realOrders,false);
 assert.equal((await new BitgetSilverPaper(dir,{clock:()=>t}).init()).report(t).trades.length,0);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("gold cannot close without enough displayed quantity or new quote",()=>{
 const p={side:1,entry:2500,qty:.02,entryFee:.05,entryAt:t-1000,entryQuoteAt:new Date(t-1000).toISOString(),stop:2490,target:2510};
 const g={position:p,initialCapital:1000,equity:1000,trades:[],decisions:[]};
 const q={symbol:"XAUUSDT",venue:"BITGET",state:"SAMPLE_VERIFIED",bid:2511,ask:2512,bidQty:.01,askQty:.01,quoteAt:new Date(t).toISOString()};
 assert.equal(advanceBitgetGold(g,null,q,t),false);assert.equal(g.position,p);
 assert.equal(advanceBitgetGold(g,null,{...q,bidQty:.1,quoteAt:p.entryQuoteAt},t),false);
 assert.equal(advanceBitgetGold(g,null,{...q,bidQty:.1},t),true);assert.equal(g.trades.length,1);
});
