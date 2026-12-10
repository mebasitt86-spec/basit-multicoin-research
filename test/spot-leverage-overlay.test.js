import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {SpotLeverageOverlay,chooseSpotLeverage} from "../src/spot-leverage-overlay.js";

const makeQuote=(coin,now,{bid=100,ask=100.02,bidQty=100000,askQty=100000,spreadBps=2}={})=>({
 coin,symbol:coin+"USDT",bid,ask,bidQty,askQty,spreadBps,
 receivedAt:now-100,updateId:1
});
const makeBook=(coin,entryTime,overrides={})=>({
 coin,timeframe:"30m",
 position:{side:1,entry:100,qty:.25,stop:99,target:104,
  entryTime,entryQuoteSource:"OBSERVED_SPOT_BOOK",entrySpreadBps:2,
  entryQuoteAgeMs:100,entryFee:.025,...overrides},
 trades:[]
});
async function withOverlay(fn){
 const dir=await mkdtemp(join(tmpdir(),"spot-leverage-overlay-"));
 try{
  const overlay=await new SpotLeverageOverlay(dir,{clock:()=>2_000_000}).init();
  await fn(overlay);
 }finally{await rm(dir,{recursive:true,force:true});}
}

test("dynamic selector returns integer 10x-50x and respects 25% planned margin stop-risk cap",()=>{
 const normal=chooseSpotLeverage({side:1,entryPrice:100,stopPrice:99,spreadBps:2});
 assert.equal(normal.ok,true);
 assert.equal(normal.leverage,18);
 assert.ok(normal.plannedStopRiskPctOfMargin<=25);
 const tight=chooseSpotLeverage({side:1,entryPrice:100,stopPrice:99.95,spreadBps:2});
 assert.equal(tight.leverage,50);
 const veryTight=chooseSpotLeverage({side:-1,entryPrice:100,stopPrice:100.1,spreadBps:2});
 assert.equal(veryTight.leverage,50);
 assert.ok(veryTight.plannedStopRiskPctOfMargin<=25);
});

test("wide stop is rejected instead of forcing leverage below 10x",()=>{
 const r=chooseSpotLeverage({side:-1,entryPrice:100,stopPrice:104,spreadBps:2});
 assert.equal(r.ok,false);
 assert.equal(r.reason,"STOP_TOO_WIDE_FOR_MIN_10X");
 assert.equal(r.maximumSupportedLeverage,5);
});

test("invalid stop direction and non-Spot spread fail closed",()=>{
 assert.equal(chooseSpotLeverage({side:1,entryPrice:100,stopPrice:101,spreadBps:2}).reason,
  "STOP_DIRECTION_INVALID");
 assert.equal(chooseSpotLeverage({side:1,entryPrice:100,stopPrice:99,spreadBps:19}).reason,
  "INVALID_LEVERAGE_INPUT");
});

test("V4 and V8 overlays are separate and never mutate source books",async()=>{
 await withOverlay(async overlay=>{
  const now=2_000_000,entryTime=now-500;
  const v4=makeBook("BTC",entryTime),v8=makeBook("ETH",entryTime,{side:-1,entry:100,qty:.2,stop:101,target:96});
  const originalV4=structuredClone(v4),originalV8=structuredClone(v8);
  const quotes=new Map([["BTC",makeQuote("BTC",now)],["ETH",makeQuote("ETH",now)]]);
  await overlay.sync({engines:{V4:{BTC:v4},V8:{ETH:v8}},quotes,now});
  assert.deepEqual(v4,originalV4);
  assert.deepEqual(v8,originalV8);
  const snap=overlay.snapshot({quotes,now});
  assert.equal(snap.mode,"ACTIVE_SPOT_PRICE_LEVERAGE_OVERLAY");
  assert.equal(snap.realOrders,false);
  assert.equal(snap.spotDataOnly,true);
  assert.equal(snap.futuresDataUsed,false);
  assert.equal(snap.open,2);
  assert.deepEqual(snap.positions.map(x=>x.engine).sort(),["V4","V8"]);
  assert.ok(snap.positions.every(x=>x.leverage>=10&&x.leverage<=50));
  assert.ok(snap.positions.every(x=>x.plannedStopRiskPctOfMargin<=25));
  assert.ok(snap.positions.every(x=>x.originalSpotEntryReused===true));
 });
});

test("existing source position is adopted at current Spot price and is not backdated",async()=>{
 await withOverlay(async overlay=>{
  const now=3_000_000,oldEntry=now-20_000;
  const book=makeBook("FIL",oldEntry,{entry:10,stop:9.95,target:10.6,qty:2});
  const quote=makeQuote("FIL",now,{bid:10.1,ask:10.11,spreadBps:9});
  await overlay.sync({engines:{V4:{FIL:book}},quotes:new Map([["FIL",quote]]),now});
  const p=overlay.snapshot({quotes:new Map([["FIL",quote]]),now}).positions[0];
  assert.equal(p.adoptedAtActivation,true);
  assert.equal(p.sourceEntryAt,new Date(oldEntry).toISOString());
  assert.ok(p.entryAt!==p.sourceEntryAt);
  assert.equal(p.originalSpotEntryReused,false);
  assert.ok(p.entryPrice>quote.ask);
  assert.equal(p.spotPrice,quote.bid);
  assert.equal(p.exitPlanVersion,2);
  assert.notEqual(p.stopPrice,book.position.stop);
  assert.ok(p.stopPrice<p.entryPrice);
  assert.ok(p.targetPrice<book.position.target);
  assert.equal(p.riskRewardMultiple,2);
  assert.equal(p.breakEvenArmed,false);
 });

});

test("stale Spot quote creates no overlay and is shown as a denial",async()=>{
 await withOverlay(async overlay=>{
  const now=4_000_000,book=makeBook("SOL",now-300);
  const stale={...makeQuote("SOL",now),receivedAt:now-2000};
  await overlay.sync({engines:{V4:{SOL:book}},quotes:new Map([["SOL",stale]]),now});
  const snap=overlay.snapshot({quotes:new Map([["SOL",stale]]),now});
  assert.equal(snap.open,0);
  assert.equal(snap.denied[0].reason,"FRESH_SPOT_QUOTE_REQUIRED");
 });
});

test("live PnL is spot-only indicative, and insufficient top depth is disclosed",async()=>{
 await withOverlay(async overlay=>{
  const now=5_000_000,book=makeBook("BTC",now-500);
  const entryQuote=makeQuote("BTC",now);
  const quotes=new Map([["BTC",entryQuote]]);
  await overlay.sync({engines:{V4:{BTC:book}},quotes,now});
  const markQuote=makeQuote("BTC",now,{bid:100.5,ask:100.52,bidQty:1,askQty:1});
  const marked=overlay.snapshot({quotes:new Map([["BTC",markQuote]]),now});
  const p=marked.positions[0];
  assert.equal(p.markStatus,"FRESH_SPOT_TOP_OF_BOOK_INDICATIVE");
  assert.equal(p.topLevelDepthSufficient,false);
  assert.equal(p.executableFillProven,false);
  assert.ok(p.indicativeNetPnlUSDT>0);
  assert.equal(marked.futuresDataUsed,false);
 });
});

test("legacy version-1 saved overlays retain source-linked close behavior",async()=>{
 await withOverlay(async overlay=>{
  const now=6_000_000,entryTime=now-500,book=makeBook("BTC",entryTime);
  const quotes=new Map([["BTC",makeQuote("BTC",now)]]);
  await overlay.sync({engines:{V4:{BTC:book}},quotes,now});
  const key=Object.keys(overlay.state.positions)[0];
  delete overlay.state.positions[key].exitPlanVersion; // Simulate an existing v1 persisted overlay.
  const entryAt=new Date(entryTime).toISOString();
  const closedSource={coin:"BTC",side:"LONG",entryTime:entryAt,exitTime:new Date(now+1000).toISOString(),
    exitPrice:101,reason:"TARGET",executionSource:"BINANCE_SPOT_BEST_BID_ASK"};
  const closedBook={coin:"BTC",position:null,trades:[closedSource]};
  await overlay.sync({engines:{V4:{BTC:closedBook}},quotes,now:now+1100});
  const snap=overlay.snapshot({quotes,now:now+1100});
  assert.equal(snap.open,0);
  assert.equal(snap.closedCount,1);
  assert.equal(snap.closed[0].exitPrice,101);
  assert.equal(snap.closed[0].executionSource,"BINANCE_SPOT_BEST_BID_ASK");
  assert.equal(snap.closed[0].realOrders,false);
 });
});



test("existing V4 FIL version-1 leverage overlay migrates once without changing entry or size",async()=>{
 await withOverlay(async overlay=>{
  const now=7_500_000,entryTime=now-500;
  const book=makeBook("FIL",entryTime,{side:-1,entry:100,qty:.2,stop:101.48,target:96});
  const originalBook=structuredClone(book);
  const firstQuote=makeQuote("FIL",now);
  await overlay.sync({engines:{V4:{FIL:book}},quotes:new Map([["FIL",firstQuote]]),now});
  const key=Object.keys(overlay.state.positions)[0];
  const created=overlay.state.positions[key];
  const legacy={...created,stopPrice:book.position.stop,targetPrice:book.position.target};
  for(const field of ["exitPlanVersion","initialStopPrice","sourceStopPrice","sourceTargetPrice",
   "stopDistancePct","sourceStopDistancePct","targetDistancePct","riskRewardMultiple",
   "breakEvenTriggerPrice","breakEvenStopPrice","breakEvenArmed","breakEvenArmedAt",
   "modeledCostBps","modeledCostPct","effectiveStopPct","riskCapExceededAtUpgrade",
   "legacyExitPlanMigratedAt","legacyExitPlanMigration","marginStopRiskCapPct"])
   delete legacy[field];
  legacy.exitPlanVersion=1;
  overlay.state.positions[key]=legacy;
  const preserved={entryPrice:legacy.entryPrice,qty:legacy.qty,marginUSDT:legacy.marginUSDT,
   notionalUSDT:legacy.notionalUSDT,leverage:legacy.leverage,entryFeeUSDT:legacy.entryFeeUSDT};
  const later=now+1000;
  const quote=makeQuote("FIL",later,{bid:100.02,ask:100.04,spreadBps:2});
  quote.receivedAt=later-100;
  await overlay.sync({engines:{V4:{FIL:book}},quotes:new Map([["FIL",quote]]),now:later});
  const snap=overlay.snapshot({quotes:new Map([["FIL",quote]]),now:later});
  const p=snap.positions.find(x=>x.coin==="FIL"&&x.engine==="V4");
  assert.ok(p,"the existing FIL overlay remains open");
  assert.equal(p.exitPlanVersion,2);
  assert.equal(p.entryPrice,preserved.entryPrice);
  assert.equal(p.qty,preserved.qty);
  assert.equal(p.marginUSDT,preserved.marginUSDT);
  assert.equal(p.notionalUSDT,preserved.notionalUSDT);
  assert.equal(p.leverage,preserved.leverage);
  assert.ok(p.stopPrice>p.entryPrice,"short FIL stop must be above entry");
  assert.ok(p.targetPrice<p.entryPrice,"short FIL target must be below entry");
  assert.ok(Math.abs(p.riskRewardMultiple-2)<1e-8);
  assert.ok(p.stopDistancePct>p.sourceStopDistancePct);
  assert.equal(p.breakEvenArmed,false);
  assert.ok(p.legacyExitPlanMigratedAt);
  assert.equal(overlay.state.events.some(e=>e.type==="SPOT_LEVERAGE_LEGACY_FIL_EXIT_PLAN_UPGRADED"),true);
  assert.deepEqual(book,originalBook,"source V4 FIL position must remain byte-for-byte equivalent");
 });
});

test("independent leverage TP closes its overlay without closing or changing the source Spot trade",async()=>{
 await withOverlay(async overlay=>{
  const now=8_000_000,book=makeBook("BTC",now-500);
  const entryQuote=makeQuote("BTC",now);
  await overlay.sync({engines:{V4:{BTC:book}},quotes:new Map([["BTC",entryQuote]]),now});
  const opened=overlay.snapshot({quotes:new Map([["BTC",entryQuote]]),now}).positions[0];
  const later=now+5000;
  const targetQuote=makeQuote("BTC",later,{bid:opened.targetPrice+0.01,ask:opened.targetPrice+0.03,spreadBps:2});
  await overlay.sync({engines:{V4:{BTC:book}},quotes:new Map([["BTC",targetQuote]]),now:later});
  let snap=overlay.snapshot({quotes:new Map([["BTC",targetQuote]]),now:later});
  assert.equal(snap.open,0);
  assert.equal(snap.closedCount,1);
  assert.equal(snap.closed[0].sourceExitReason,"OVERLAY_TARGET_TOUCH");
  assert.equal(snap.closed[0].executionSource,"BINANCE_SPOT_BEST_BID_ASK");
  assert.equal(snap.closed[0].realOrders,false);
  assert.ok(book.position,"source V4 position must stay open");
  // A closed overlay must not reopen while the source trade remains open.
  const freshAfterClose=makeQuote("BTC",later+1000,{bid:100.1,ask:100.12,spreadBps:2});
  await overlay.sync({engines:{V4:{BTC:book}},quotes:new Map([["BTC",freshAfterClose]]),now:later+1000});
  snap=overlay.snapshot({quotes:new Map([["BTC",freshAfterClose]]),now:later+1000});
  assert.equal(snap.open,0);
 });
});

test("independent leverage SL closes at the Spot executable side only",async()=>{
 await withOverlay(async overlay=>{
  const now=8_500_000,book=makeBook("SOL",now-500);
  const entryQuote=makeQuote("SOL",now);
  await overlay.sync({engines:{V4:{SOL:book}},quotes:new Map([["SOL",entryQuote]]),now});
  const opened=overlay.snapshot({quotes:new Map([["SOL",entryQuote]]),now}).positions[0];
  const later=now+5000;
  const stopQuote=makeQuote("SOL",later,{bid:opened.stopPrice-0.01,ask:opened.stopPrice+0.01,spreadBps:2});
  await overlay.sync({engines:{V4:{SOL:book}},quotes:new Map([["SOL",stopQuote]]),now:later});
  const snap=overlay.snapshot({quotes:new Map([["SOL",stopQuote]]),now:later});
  assert.equal(snap.open,0);
  assert.equal(snap.closed[0].sourceExitReason,"OVERLAY_STOP_TOUCH");
  assert.equal(snap.closed[0].executionSource,"BINANCE_SPOT_BEST_BID_ASK");
  assert.ok(book.position,"source V4 trade must remain untouched");
 });
});

test("independent stop moves to fee-aware break-even after +1R",async()=>{
 await withOverlay(async overlay=>{
  const now=9_000_000,book=makeBook("ETH",now-500);
  const entryQuote=makeQuote("ETH",now);
  await overlay.sync({engines:{V4:{ETH:book}},quotes:new Map([["ETH",entryQuote]]),now});
  const opened=overlay.snapshot({quotes:new Map([["ETH",entryQuote]]),now}).positions[0];
  const favorableAt=now+5000;
  const favorable=makeQuote("ETH",favorableAt,{bid:opened.breakEvenTriggerPrice+0.02,
   ask:opened.breakEvenTriggerPrice+0.04,spreadBps:2});
  await overlay.sync({engines:{V4:{ETH:book}},quotes:new Map([["ETH",favorable]]),now:favorableAt});
  let snap=overlay.snapshot({quotes:new Map([["ETH",favorable]]),now:favorableAt});
  assert.equal(snap.open,1);
  assert.equal(snap.positions[0].breakEvenArmed,true);
  assert.ok(Math.abs(snap.positions[0].stopPrice-opened.breakEvenStopPrice)<1e-8);
  assert.ok(snap.positions[0].stopPrice>opened.entryPrice);
  const retraceAt=now+7000;
  const retrace=makeQuote("ETH",retraceAt,{bid:opened.breakEvenStopPrice-0.01,
   ask:opened.breakEvenStopPrice+0.01,spreadBps:2});
  await overlay.sync({engines:{V4:{ETH:book}},quotes:new Map([["ETH",retrace]]),now:retraceAt});
  snap=overlay.snapshot({quotes:new Map([["ETH",retrace]]),now:retraceAt});
  assert.equal(snap.open,0);
  assert.equal(snap.closed[0].sourceExitReason,"OVERLAY_BREAKEVEN_STOP");
 });
});

test("future-dated Spot entries and exits are never consumed",async()=>{
 await withOverlay(async overlay=>{
  const now=7_000_000;
  const futureBook=makeBook("SOL",now+10_000);
  const quote=makeQuote("SOL",now);
  await overlay.sync({engines:{V4:{SOL:futureBook}},quotes:new Map([["SOL",quote]]),now});
  let snap=overlay.snapshot({quotes:new Map([["SOL",quote]]),now});
  assert.equal(snap.open,0);
  assert.equal(snap.denied[0].reason,"SOURCE_ENTRY_TIMESTAMP_IN_FUTURE");

  const entryTime=now-500,openBook=makeBook("BTC",entryTime),btcQuote=makeQuote("BTC",now);
  await overlay.sync({engines:{V4:{BTC:openBook}},quotes:new Map([["BTC",btcQuote]]),now});
  const futureExit={coin:"BTC",side:"LONG",entryTime:new Date(entryTime).toISOString(),
   exitTime:new Date(now+10_000).toISOString(),exitPrice:101,
   reason:"TARGET",executionSource:"BINANCE_SPOT_BEST_BID_ASK"};
  const closedBook={coin:"BTC",position:null,trades:[futureExit]};
  await overlay.sync({engines:{V4:{BTC:closedBook}},quotes:new Map([["BTC",btcQuote]]),now:now+1000});
  snap=overlay.snapshot({quotes:new Map([["BTC",btcQuote]]),now:now+1000});
  assert.equal(snap.open,1);
  assert.equal(snap.closedCount,0);
 });
});
