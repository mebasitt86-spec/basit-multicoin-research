import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {v5RangeReclaimSignals,V5_RECLAIM_REVISION} from "../src/v5-range-reclaim.js";
import {V5ForwardShadow} from "../src/v5-forward-shadow.js";
import {V4TelegramPaperAlerts,goldTelegramEvents} from "../src/v4-telegram-paper-alerts.js";
const H=3600000,t=Date.UTC(2026,11,1,12);
function candles(end,side=1){
 const b=Array.from({length:260},(_,i)=>({time:end-(260-i)*H,open:100,close:100,high:100.5,low:99.5,volume:1000}));
 b[250].high=102;b[251].low=98;
 if(side===1)Object.assign(b[259],{open:98.1,high:98.9,low:97.7,close:98.65});
 if(side===-1)Object.assign(b[259],{open:101.9,high:102.3,low:101.1,close:101.35});
 return b;
}
const q=(at,bid=98.64,ask=98.65)=>({coin:"BTC",symbol:"BTCUSDT",bid,ask,bidQty:100,askQty:100,spreadBps:10000*(ask-bid)/((ask+bid)/2),receivedAt:at});
test("V5 reclaim finds both failed-breakout directions from only completed bars",()=>{
 for(const side of [1,-1]){
  const r=v5RangeReclaimSignals(candles(t,side));
  assert.equal(r.side.at(-1),side,JSON.stringify(r.decision));
  assert.ok(side*(r.decision.target-r.decision.referenceClose)>0);
  assert.ok(side*(r.decision.referenceClose-r.decision.stop)>0);
 }
 assert.equal(v5RangeReclaimSignals(candles(t,0)).side.at(-1),0);
});
test("V5 migration preserves prior books and uses observed quote after fixed one-hour plan",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v5-range-"));try{
 let now=t;const clock=()=>now;const old=await new V5ForwardShadow(dir,{clock}).init();await old.scan("BTC",candles(now,0));
 const before=structuredClone(old.state.books);
 const e=await new V5ForwardShadow(dir,{clock,reclaim:true}).init();assert.deepEqual(e.state.books,before);
 now+=H;const end=now;now+=100;const r=await e.scan("BTC",candles(end,1));assert.equal(r.pending,1,JSON.stringify(r));
 assert.equal((await e.observedQuote("BTC",q(now-1))).reason,"ANCHOR_QUOTE_BEFORE_OBSERVATION");
 now+=100;const fill=await e.observedQuote("BTC",q(now));assert.equal(fill.kind,"ENTRY",JSON.stringify(fill));
 const p=e.state.books.BTC.position;assert.equal(p.entryPlan.revision,V5_RECLAIM_REVISION);assert.equal(p.target,102);assert.equal(p.riskBudgetUSDT,.5);
 now+=1000;const exit=await e.observedQuote("BTC",q(now,102.1,102.11));assert.equal(exit.kind,"EXIT");
 assert.equal(e.snapshot().entryRevision.cohorts[1].closed,1);assert.equal(e.snapshot().entryRevision.cohorts[0].closed,0);
 const reload=await new V5ForwardShadow(dir,{clock,reclaim:true}).init();assert.equal(reload.state.reclaimAt,t);assert.equal(reload.snapshot().closed,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("independent research alert baseline avoids old replay and sends new saved entry and exit once",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"new-alerts-"));try{
 const markets=["BTC","ETH","SOL","XRP","ADA","UNI","OP","DOGE"];
 let now=t,open=null;const sent=[];
 const books=Object.fromEntries(markets.map(c=>[c,{position:null,trades:[]}]));
 const snapshot=()=>({mode:"V10_ADAPTIVE_FORWARD_PAPER",paperOnly:true,realOrders:false,historyImported:false,autoPromoted:false,coins:markets.map(coin=>({coin,open:coin==="BTC"?open:null}))});
 const a=await new V4TelegramPaperAlerts({dir,getSnapshot:()=>null,getBooks:()=>null,getResearchSnapshots:()=>({V10:snapshot()}),getResearchBooks:()=>({V10:books}),clock:()=>now}).init();
 a.send=async msg=>{sent.push(msg);};
 await a.scanResearch("V10");assert.equal(sent.length,0);
 now+=1000;open={side:"LONG",entry:100,stop:98,target:105,qty:.2,enteredAt:new Date(now).toISOString()};books.BTC.position={signalPolicy:"V10_COMPRESSION_BREAKOUT_LONG",riskBudgetUSDT:.5};
 await a.scanResearch("V10");await a.scanResearch("V10");assert.equal(sent.length,1);assert.match(sent[0],/V10 PAPER TRADE OPENED/);
 const opened=now;now+=1000;books.BTC.position=null;open=null;books.BTC.trades.push({side:"LONG",entryTime:new Date(opened).toISOString(),exitTime:new Date(now).toISOString(),entryPrice:100,exitPrice:105,qty:.2,netPnl:.9,reason:"TARGET"});
 await a.scanResearch("V10");await a.scanResearch("V10");assert.equal(sent.length,2);assert.match(sent[1],/V10 PAPER TRADE CLOSED/);assert.equal(a.health().researchTradeAlertsSent.V10,2);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("silver event identity and labeling stay independent of gold",()=>{
 const g={symbol:"XAGUSDT",venue:"BITGET",paperOnly:true,realOrders:false,trades:[],position:{symbol:"XAGUSDT",venue:"BITGET",side:1,entryAt:t+1000,entry:30,qty:.1,stop:29,target:32}};
 const e=goldTelegramEvents(g,{},t,"SILVER");assert.equal(e.length,1);assert.equal(e[0].coin,"XAG");assert.match(e[0].message,/BITGET SILVER/);assert.match(e[0].key,/BITGET_SILVER/);
});
