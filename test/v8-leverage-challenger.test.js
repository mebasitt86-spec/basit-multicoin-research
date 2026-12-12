import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {V8SpotStructureLeverageChallenger} from "../src/v8-leverage-challenger.js";

const start=Date.UTC(2026,11,12,12);
const quote=(coin,at,bid,ask)=>({coin,symbol:coin+"USDT",bid,ask,
 bidQty:1e9,askQty:1e9,spreadBps:(ask-bid)/((ask+bid)/2)*10000,
 receivedAt:at,updateId:1});
const footprint=(coin,at,side)=>{
 const signal=side===1?"BUY_PRESSURE":"SELL_PRESSURE";
 const make=()=>({complete:true,signal,deltaPct:side*40,priceChangePct:side*.15,
  tradeCount:50,totalNotionalUSDT:25000});
 return {coin,status:"FRESH",source:"BINANCE_SPOT_AGGTRADE",spotOnly:true,
  futuresDataUsed:false,lastReceivedAt:new Date(at).toISOString(),
  windows:{"5m":make(),"15m":make(),"60m":make()}};
};
const source=(coin,entryAt,side=-1)=>({coin,timeframe:"30m",position:{
 side,entry:100,qty:1,stop:side===1?98:102,target:side===1?104:96,
 entryTime:entryAt,entryQuoteSource:"OBSERVED_SPOT_BOOK",
 entrySpreadBps:2,entryQuoteAgeMs:100},trades:[]});
async function withChallenger(fn){
 const dir=await mkdtemp(join(tmpdir(),"v8-lev-challenger-"));
 try{
  const challenger=await new V8SpotStructureLeverageChallenger(dir,{clock:()=>start}).init();
  await fn(challenger);
 }finally{await rm(dir,{recursive:true,force:true});}
}
test("challenger never adopts a source trade older than three minutes",async()=>{
 await withChallenger(async c=>{
  const old=source("BTC",start-181000,-1),q=quote("BTC",start,99.99,100.01);
  await c.sync({books:{BTC:old},quotes:new Map([["BTC",q]]),
   footprints:new Map([["BTC",footprint("BTC",start,-1)]]),now:start});
  const s=c.snapshot({quotes:new Map([["BTC",q]]),now:start});
  assert.equal(s.open,0);assert.equal(s.pending.length,0);
  assert.equal(s.denied[0].reason,"SOURCE_SETUP_TOO_OLD_NO_LATE_ADOPTION");
 });
});
test("entry waits for pullback, reclaim and aligned complete 5m/15m/60m Spot flow",async()=>{
 await withChallenger(async c=>{
  const b=source("BTC",start-1000,-1),books={BTC:b};
  const q0=quote("BTC",start,99.99,100.01),qs=new Map([["BTC",q0]]);
  await c.sync({books,quotes:qs,footprints:new Map([["BTC",footprint("BTC",start,-1)]]),now:start});
  assert.equal(c.snapshot({quotes:qs,now:start}).pending[0].phase,"WAIT_PULLBACK");
  const pull=quote("BTC",start+1000,100.18,100.20),pullQs=new Map([["BTC",pull]]);
  await c.sync({books,quotes:pullQs,footprints:new Map([["BTC",footprint("BTC",start+1000,-1)]]),now:start+1000});
  assert.equal(c.snapshot({quotes:pullQs,now:start+1000}).pending[0].phase,"WAIT_RECLAIM");
  const reclaim=quote("BTC",start+2000,99.96,99.98),reclaimQs=new Map([["BTC",reclaim]]);
  await c.sync({books,quotes:reclaimQs,footprints:new Map([["BTC",footprint("BTC",start+2000,-1)]]),now:start+2000});
  const snap=c.snapshot({quotes:reclaimQs,now:start+2000});
  assert.equal(snap.open,1);assert.equal(snap.pending.length,0);
  const p=snap.positions[0];
  assert.equal(p.side,"SHORT");assert.equal(p.lateAdoption,false);
  assert.ok(p.stopPrice>100.20,"stop must be above the observed pullback high");
  assert.ok(p.targetPrice<p.entryPrice);
  assert.ok(p.leverage>=10&&p.leverage<=20);
  assert.ok(p.plannedStopRiskPctOfMargin<=15);
  assert.equal(p.entryFootprint60mDeltaPct,-40);
  assert.equal(snap.futuresDataUsed,false);assert.equal(snap.realOrders,false);
  assert.ok(b.position,"source V8 book remains open and unchanged");
 });
});
test("opposite Spot flow alone cannot close a challenger; it also needs 60 seconds and adverse price structure",async()=>{
 await withChallenger(async c=>{
  const b=source("ETH",start-1000,-1),books={ETH:b};
  let q=quote("ETH",start,99.99,100.01);
  await c.sync({books,quotes:new Map([["ETH",q]]),footprints:new Map([["ETH",footprint("ETH",start,-1)]]),now:start});
  q=quote("ETH",start+1000,100.18,100.20);
  await c.sync({books,quotes:new Map([["ETH",q]]),footprints:new Map([["ETH",footprint("ETH",start+1000,-1)]]),now:start+1000});
  q=quote("ETH",start+2000,99.96,99.98);
  await c.sync({books,quotes:new Map([["ETH",q]]),footprints:new Map([["ETH",footprint("ETH",start+2000,-1)]]),now:start+2000});
  let snap=c.snapshot({quotes:new Map([["ETH",q]]),now:start+2000});
  assert.equal(snap.open,1);
  q=quote("ETH",start+3000,100.02,100.04);
  await c.sync({books,quotes:new Map([["ETH",q]]),footprints:new Map([["ETH",footprint("ETH",start+3000,1)]]),now:start+3000});
  snap=c.snapshot({quotes:new Map([["ETH",q]]),now:start+3000});
  assert.equal(snap.open,1,"flow change alone is not an exit");
  q=quote("ETH",start+65000,100.11,100.13);
  await c.sync({books,quotes:new Map([["ETH",q]]),footprints:new Map([["ETH",footprint("ETH",start+65000,1)]]),now:start+65000});
  snap=c.snapshot({quotes:new Map([["ETH",q]]),now:start+65000});
  assert.equal(snap.open,0);
  assert.equal(snap.closed[0].sourceExitReason,"CONFIRMED_FLOW_AND_PRICE_STRUCTURE_EXIT");
  assert.equal(snap.closed[0].realOrders,false);
 });
});
test("hard stop remains the first loss-control exit and is calculated from the pullback extreme",async()=>{
 await withChallenger(async c=>{
  const b=source("SOL",start-1000,-1),books={SOL:b};
  let q=quote("SOL",start,99.99,100.01);
  await c.sync({books,quotes:new Map([["SOL",q]]),footprints:new Map([["SOL",footprint("SOL",start,-1)]]),now:start});
  q=quote("SOL",start+1000,100.18,100.20);
  await c.sync({books,quotes:new Map([["SOL",q]]),footprints:new Map([["SOL",footprint("SOL",start+1000,-1)]]),now:start+1000});
  q=quote("SOL",start+2000,99.96,99.98);
  await c.sync({books,quotes:new Map([["SOL",q]]),footprints:new Map([["SOL",footprint("SOL",start+2000,-1)]]),now:start+2000});
  const opened=c.snapshot({quotes:new Map([["SOL",q]]),now:start+2000}).positions[0];
  q=quote("SOL",start+3000,opened.stopPrice+0.01,opened.stopPrice+0.03);
  await c.sync({books,quotes:new Map([["SOL",q]]),footprints:new Map([["SOL",footprint("SOL",start+3000,1)]]),now:start+3000});
  const snap=c.snapshot({quotes:new Map([["SOL",q]]),now:start+3000});
  assert.equal(snap.open,0);
  assert.equal(snap.closed[0].sourceExitReason,"OVERLAY_STOP_TOUCH");
 });
});
