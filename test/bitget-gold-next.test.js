import test from "node:test";
import assert from "node:assert/strict";
import {goldTelegramEvents,V4TelegramPaperAlerts} from "../src/v4-telegram-paper-alerts.js";
import {parseGoldTicker,BitgetGoldStream} from "../src/bitget-gold-stream.js";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
const now=Date.UTC(2026,10,29,12),p={symbol:"XAUUSDT",venue:"BITGET",side:1,policy:"GOLD_TEST",entry:3600,qty:.01,stop:3500,target:3800,entryAt:now};
const snapshot=(position=null,trades=[])=>({venue:"BITGET",symbol:"XAUUSDT",paperOnly:true,realOrders:false,position,trades});
test("gold alerts validate venue and never replay baseline or duplicate saved entries",()=>{
 assert.deepEqual(goldTelegramEvents(snapshot(p),{},now+1),[]);
 const [entry]=goldTelegramEvents(snapshot(p),{},now);assert.equal(entry.kind,"ENTRY");assert.match(entry.message,/BITGET GOLD PAPER/);
 const t={...p,exit:3800,exitAt:now+1000,net:1.8,reason:"TARGET"};
 const events=goldTelegramEvents(snapshot(null,[t]),{},now);assert.deepEqual(events.map(x=>x.kind),["RECOVERED_ENTRY","EXIT"]);
 assert.deepEqual(goldTelegramEvents(snapshot(null,[t]),{[entry.key]:true},now).map(x=>x.kind),["EXIT"]);
 assert.throws(()=>goldTelegramEvents({...snapshot(p),venue:"BINANCE"},{},now),/ISOLATION/);
});
test("gold alert baseline and acknowledgements survive restart",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"gold-tg-"));try{
 let clock=now,g=snapshot();const build=()=>new V4TelegramPaperAlerts({dir,getSnapshot:()=>null,getBooks:()=>null,getGoldSnapshot:()=>g,clock:()=>clock});
 const a=await build().init();let sent=[];a.send=async m=>sent.push(m);
 await a.scanGold();assert.equal(sent.length,0);g=snapshot({...p,entryAt:now+1});clock+=1000;
 await a.scanGold();await a.scanGold();assert.equal(sent.length,1);
 const b=await build().init();b.send=async m=>sent.push(m);await b.scanGold();assert.equal(sent.length,1);assert.equal(b.health().goldTradeAlertsSent,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
const msg={arg:{instType:"usdt-futures",topic:"ticker",symbol:"XAUUSDT"},action:"snapshot",ts:now,data:[{bid1Price:"3600",ask1Price:"3600.01",bid1Size:"1",ask1Size:"2",markPrice:"3600"}]};
test("public ticker rejects wrong market, stale, future and crossed books",()=>{
 assert.equal(parseGoldTicker(msg,now).source,"BITGET_PUBLIC_WEBSOCKET");assert.equal(parseGoldTicker(msg,now+3001),null);assert.equal(parseGoldTicker(msg,now-1),null);
 assert.equal(parseGoldTicker({...msg,arg:{...msg.arg,symbol:"BTCUSDT"}},now),null);
 assert.equal(parseGoldTicker({...msg,data:[{...msg.data[0],ask1Price:"3599"}]},now),null);
 const x=new BitgetGoldStream({clock:()=>now});x.quote=parseGoldTicker(msg,now);assert.equal(x.fresh(),null);x.connected=true;assert.ok(x.fresh());assert.equal(x.fresh(now+3001),null);
});
