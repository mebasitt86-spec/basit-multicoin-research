import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {defaultCoinConfig} from "../src/config.js";
import {buildCoinHistory} from "../src/coin-terminal-history.js";
import {SelectiveReversalPaper,SELECTIVE_V3_COINS} from "../src/selective-reversal-paper.js";

const now=Date.UTC(2026,10,23,14,45);
const closed=(engine,net,entryAt)=>({
 coin:"LINK",engine,side:"SHORT",entryAt:new Date(entryAt).toISOString(),
 exitAt:new Date(entryAt+1800000).toISOString(),
 entryPrice:100,exitPrice:99,quantity:1,netPnl:net,
 reason:"TARGET",signalPolicy:engine==="selective_v3_forward"?
   "V3_CONFIRMED_FAILED_LONG_TO_SHORT":null
});
test("Selected LINK V3 realized equity stays independent of ORIGINAL and Challenger",()=>{
 const at=Date.UTC(2026,10,20,0);
 const rows=[closed("baseline",-12,at),
   closed("challenger",3,at+3600000),
   closed("selective_v3_forward",1,at+7200000)];
 const summary=buildCoinHistory("LINK",rows,{
   initialCapitalByEngine:{baseline:1000,challenger:1000,selective_v3_forward:1000},
   realizedEquityByEngine:{baseline:988,challenger:1003,selective_v3_forward:1001}
 });
 assert.equal(summary.records,3);
 const b=summary.engines.find(e=>e.engine==="baseline");
 const c=summary.engines.find(e=>e.engine==="challenger");
 const v3=summary.engines.find(e=>e.engine==="selective_v3_forward");
 assert.equal(b.realizedNetFromEquityUSDT,-12);
 assert.equal(c.realizedNetFromEquityUSDT,3);
 assert.equal(v3.realizedNetFromEquityUSDT,1);
 assert.equal(v3.equityReconciliation,"MATCHED");
 assert.equal(summary.trades.filter(x=>x.engine==="selective_v3_forward").length,1);
 assert.equal(summary.trades.find(x=>x.engine==="selective_v3_forward").signalPolicy,
   "V3_CONFIRMED_FAILED_LONG_TO_SHORT");
 assert.equal(buildCoinHistory("DOGE",rows).records,0);
});
test("V3 snapshot prices open SHORT only from a new sufficient matching quote",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v3-terminal-"));
 try{
  const profiles=Object.fromEntries(SELECTIVE_V3_COINS.map(c=>[c,defaultCoinConfig(c)]));
  const pilot=await new SelectiveReversalPaper(dir).init(profiles);
  const book={coin:"LINK",timeframe:"30m",capital:1000,realizedEquity:1000,
   position:{side:-1,entry:100,entryFee:0.2,qty:2,stop:103,target:97,
    entryTime:now-1800000,signalPolicy:"V3_CONFIRMED_FAILED_LONG_TO_SHORT"},
   trades:[],events:[]};
  pilot.state.books.LINK=book;
  const good={coin:"LINK",symbol:"LINKUSDT",bid:98.98,ask:99,
    bidQty:100,askQty:100,spreadBps:2,receivedAt:now-300};
  const before=JSON.stringify(pilot.state);
  const snap=pilot.snapshot(now,new Map([["LINK",good]]));
  const link=snap.coins.find(x=>x.coin==="LINK");
  assert.equal(link.mark.markStatus,"FRESH_EXECUTABLE_SIDE_ESTIMATE");
  assert.ok(link.mark.netUnrealizedUSDT>0);
  assert.equal(link.realizedNetUSDT,0);
  assert.equal(link.open.policy,"V3_CONFIRMED_FAILED_LONG_TO_SHORT");
  const stale=pilot.snapshot(now,new Map([["LINK",{...good,receivedAt:now-9000}]]));
  assert.equal(stale.coins.find(x=>x.coin==="LINK").mark.netUnrealizedUSDT,null);
  assert.equal(JSON.stringify(pilot.state),before,"quote reads must not mutate saved books");
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("V3 notifier reports actual saved exit quantity and modeled costs, no invented rows",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v3-alert-data-"));
 try{
  const profiles=Object.fromEntries(SELECTIVE_V3_COINS.map(c=>[c,defaultCoinConfig(c)]));
  const pilot=await new SelectiveReversalPaper(dir).init(profiles);
  const one={coin:"DOGE",side:"LONG",entryTime:new Date(now-3600000).toISOString(),
   exitTime:new Date(now-1800000).toISOString(),
   entryPrice:0.15,exitPrice:0.148,qty:400,initialStop:0.145,
   entryFee:.06,exitFee:.0592,netPnl:-.9192,reason:"STOP",
   executionSource:"BINANCE_SPOT_BEST_BID_ASK",
   signalPolicy:"V3_CONFIRMED_FAILED_SHORT_TO_LONG"};
  const book={coin:"DOGE",timeframe:"30m",capital:1000,realizedEquity:999.0808,
   position:null,trades:[one],events:[]};
  pilot.state.books.DOGE=book;
  const before=JSON.stringify(pilot.state);
  const snap=pilot.snapshot(now);
  const out=snap.coins.find(x=>x.coin==="DOGE");
  assert.equal(out.closed,1);
  assert.equal(out.lastExits.length,1);
  assert.equal(out.lastExits[0].qty,400);
  assert.equal(out.lastExits[0].entryFee,.06);
  assert.equal(out.lastExits[0].exitFee,.0592);
  assert.equal(out.lastExits[0].stopAtEntry,.145);
  assert.equal(out.lastExits[0].netPnl,-.9192);
  assert.equal(out.lastExits[0].policy,"V3_CONFIRMED_FAILED_SHORT_TO_LONG");
  assert.equal(snap.liveOrders,false);
  assert.equal(JSON.stringify(pilot.state),before);
 }finally{await rm(dir,{recursive:true,force:true});}
});
