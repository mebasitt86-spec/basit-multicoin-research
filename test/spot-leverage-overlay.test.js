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
function makeFootprint(coin,now,side=1){
 const signal=side===1?"BUY_PRESSURE":"SELL_PRESSURE";
 const w=()=>({complete:true,signal,deltaPct:side*35,priceChangePct:side*.12,
  tradeCount:40,totalNotionalUSDT:5000});
 return {coin,status:"FRESH",source:"BINANCE_SPOT_AGGTRADE",spotOnly:true,
  futuresDataUsed:false,lastReceivedAt:new Date(now-100).toISOString(),
  windows:{"5m":w(),"15m":w()},
  assessment:{
   LONG:{status:side===1?"FLOW_CONFIRMED":"FLOW_CONFLICT"},
   SHORT:{status:side===-1?"FLOW_CONFIRMED":"FLOW_CONFLICT"}
  }};
}
async function withOverlay(fn){
 const dir=await mkdtemp(join(tmpdir(),"spot-leverage-overlay-"));
 try{
  const overlay=await new SpotLeverageOverlay(dir,{clock:()=>2_000_000}).init();
  const originalSync=overlay.sync.bind(overlay);
  overlay.sync=({engines={},quotes=new Map(),footprints,now=2_000_000}={})=>{
   if(footprints===undefined){
    footprints=new Map();
    for(const bookSet of Object.values(engines))for(const [coin,book] of Object.entries(bookSet??{}))
     if(book?.position)footprints.set(coin,makeFootprint(coin,now,Number(book.position.side)));
   }
   return originalSync({engines,quotes,footprints,now});
  };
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
  assert.ok(snap.positions.every(x=>Math.abs(x.targetDistancePct/x.stopDistancePct-2)<1e-9),
   "leverage overlay baseline target must be exactly 2R from its buffered stop");
  assert.ok(snap.positions.every(x=>x.originalSpotEntryReused===true));
 });
});

test("new leverage overlays wait for complete aligned Spot flow and enter at the current quote",async()=>{
 await withOverlay(async overlay=>{
  const now=2_500_000,entryTime=now-20_000;
  const book=makeBook("FIL",entryTime,{entry:10,qty:2,stop:9.95,target:10.2});
  const quotes=new Map([["FIL",makeQuote("FIL",now,{bid:10.1,ask:10.11})]]);
  await overlay.sync({engines:{V4:{FIL:book}},quotes,footprints:new Map(),now});
  let snap=overlay.snapshot({quotes,now});
  assert.equal(snap.open,0);
  assert.equal(snap.denied[0].reason,"FOOTPRINT_CONFIRMATION_REQUIRED");

  const later=now+1000;
  const currentQuote=makeQuote("FIL",later,{bid:10.12,ask:10.13});
  const currentQuotes=new Map([["FIL",currentQuote]]);
  const footprints=new Map([["FIL",makeFootprint("FIL",later,1)]]);
  await overlay.sync({engines:{V4:{FIL:book}},quotes:currentQuotes,footprints,now:later});
  snap=overlay.snapshot({quotes:currentQuotes,now:later});
  assert.equal(snap.open,1);
  const p=snap.positions[0];
  assert.equal(p.adoptedAtActivation,true);
  assert.equal(p.entryFootprint5mDeltaPct,35);
  assert.equal(p.entryFootprint15mDeltaPct,35);
  assert.equal(p.entryAt,new Date(later).toISOString());
  assert.ok(p.entryPrice>currentQuote.ask);
  assert.equal(snap.executionMode,"PAPER_ONLY");
  assert.equal(snap.liveExecutionEnabled,false);
 });
});

test("an existing source setup remains eligible for current-price adoption up to four hours",async()=>{
 await withOverlay(async overlay=>{
  const now=20_000_000,oldEntry=now-3.5*60*60*1000;
  const book=makeBook("ATOM",oldEntry,{
   side:-1,entry:0.992504,qty:25.17906059,stop:1.002791,target:0.967814
  });
  const quote=makeQuote("ATOM",now,{
   bid:0.9918,ask:0.9919,bidQty:100000,askQty:100000,spreadBps:1
  });
  const quotes=new Map([["ATOM",quote]]);
  const footprints=new Map([["ATOM",makeFootprint("ATOM",now,-1)]]);
  await overlay.sync({engines:{V8:{ATOM:book}},quotes,footprints,now});
  const snap=overlay.snapshot({quotes,now});
  assert.equal(snap.open,1);
  const p=snap.positions[0];
  assert.equal(p.engine,"V8");
  assert.equal(p.coin,"ATOM");
  assert.equal(p.side,"SHORT");
  assert.equal(p.adoptedAtActivation,true);
  assert.equal(p.originalSpotEntryReused,false);
  const saved=Object.values(overlay.state.positions)[0];
  assert.equal(saved.sourceEntryPrice,0.992504);
  assert.equal(p.entryAt,new Date(now).toISOString());
  assert.notEqual(p.entryPrice,p.sourceEntryPrice,
   "late adoption must use today's Spot quote, never the old source entry");
  assert.ok(p.plannedStopRiskPctOfMargin<=25);
  assert.equal(snap.realOrders,false);
 });
});

test("late adoption still expires after four hours",async()=>{
 await withOverlay(async overlay=>{
  const now=20_000_000,oldEntry=now-4*60*60*1000-1;
  const book=makeBook("FIL",oldEntry);
  const quotes=new Map([["FIL",makeQuote("FIL",now)]]);
  const footprints=new Map([["FIL",makeFootprint("FIL",now,1)]]);
  await overlay.sync({engines:{V4:{FIL:book}},quotes,footprints,now});
  const snap=overlay.snapshot({quotes,now});
  assert.equal(snap.open,0);
  assert.equal(snap.denied[0].reason,"SOURCE_SETUP_EXPIRED");
 });
});

test("late adoption is blocked when current Spot has crossed the saved source stop",async()=>{
 await withOverlay(async overlay=>{
  const now=20_000_000,oldEntry=now-2*60*60*1000;
  const book=makeBook("ATOM",oldEntry,{
   side:-1,entry:0.992504,qty:25.17906059,stop:1.002791,target:0.967814
  });
  const quote=makeQuote("ATOM",now,{
   bid:1.0040,ask:1.0041,bidQty:100000,askQty:100000,spreadBps:1
  });
  const quotes=new Map([["ATOM",quote]]);
  const footprints=new Map([["ATOM",makeFootprint("ATOM",now,-1)]]);
  await overlay.sync({engines:{V8:{ATOM:book}},quotes,footprints,now});
  const snap=overlay.snapshot({quotes,now});
  assert.equal(snap.open,0);
  assert.equal(snap.denied[0].reason,"SPOT_ALREADY_OUTSIDE_SOURCE_LEVELS");
 });
});

test("confirmed opposite Spot flow exits an overlay after 15 seconds and leaves source trade untouched",async()=>{
 await withOverlay(async overlay=>{
  const now=10_000_000,book=makeBook("BTC",now-500);
  const original=structuredClone(book);
  const quotes=new Map([["BTC",makeQuote("BTC",now)]]);
  await overlay.sync({engines:{V4:{BTC:book}},quotes,now});
  const candidateAt=now+2000;
  const candidateQuote=makeQuote("BTC",candidateAt,{bid:100,ask:100.02});
  const candidateQuotes=new Map([["BTC",candidateQuote]]);
  const candidateFlow=new Map([["BTC",makeFootprint("BTC",candidateAt,-1)]]);
  await overlay.sync({engines:{V4:{BTC:book}},quotes:candidateQuotes,
   footprints:candidateFlow,now:candidateAt});
  let snap=overlay.snapshot({quotes:candidateQuotes,now:candidateAt});
  assert.equal(snap.open,1);
  assert.equal(snap.positions[0].flowExitState,"REVERSAL_CONFIRMING");

  const exitAt=candidateAt+16_000;
  const exitQuote=makeQuote("BTC",exitAt,{bid:100,ask:100.02});
  const exitQuotes=new Map([["BTC",exitQuote]]);
  const exitFlow=new Map([["BTC",makeFootprint("BTC",exitAt,-1)]]);
  await overlay.sync({engines:{V4:{BTC:book}},quotes:exitQuotes,
   footprints:exitFlow,now:exitAt});
  snap=overlay.snapshot({quotes:exitQuotes,now:exitAt});
  assert.equal(snap.open,0);
  assert.equal(snap.closedCount,1);
  assert.equal(snap.closed[0].sourceExitReason,"FLOW_REVERSAL_EXIT");
  assert.equal(snap.closed[0].flowExitConfirmMs,15_000);
  assert.equal(snap.closed[0].realOrders,false);
  assert.deepEqual(book,original);
 });
});

test("an absorption candidate alone cannot trigger a paper flow exit",async()=>{
 await withOverlay(async overlay=>{
  const now=11_000_000,book=makeBook("ETH",now-500);
  const quotes=new Map([["ETH",makeQuote("ETH",now)]]);
  await overlay.sync({engines:{V4:{ETH:book}},quotes,now});
  const candidateAt=now+2000;
  const q=makeQuote("ETH",candidateAt,{bid:100,ask:100.02});
  const flow=makeFootprint("ETH",candidateAt,-1);
  flow.windows["15m"].signal="BUYERS_ABSORBED_CANDIDATE";
  flow.assessment.SHORT.status="WAIT_FOR_FLOW";
  const updatedQuotes=new Map([["ETH",q]]);
  await overlay.sync({engines:{V4:{ETH:book}},quotes:updatedQuotes,
   footprints:new Map([["ETH",flow]]),now:candidateAt});
  const snap=overlay.snapshot({quotes:updatedQuotes,now:candidateAt});
  assert.equal(snap.open,1);
  assert.equal(snap.positions[0].flowExitState,"MONITORING");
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



test("versionless legacy FIL overlay migrates from persisted source refs and verifies actual margin risk",async()=>{
 await withOverlay(async overlay=>{
  const now=7_500_000,entryTime=now-500;
  const book=makeBook("FIL",entryTime,{side:-1,entry:100,qty:.2,stop:101.48,target:96});
  const originalBook=structuredClone(book);
  const firstQuote=makeQuote("FIL",now);
  await overlay.sync({engines:{V4:{FIL:book}},quotes:new Map([["FIL",firstQuote]]),now});
  const key=Object.keys(overlay.state.positions)[0];
  const created=overlay.state.positions[key];
  const legacy={...created,stopPrice:book.position.stop,targetPrice:book.position.target};
  for(const field of ["exitPlanVersion","initialStopPrice","stopDistancePct",
   "sourceStopDistancePct","targetDistancePct","riskRewardMultiple",
   "breakEvenTriggerPrice","breakEvenStopPrice","breakEvenArmed","breakEvenArmedAt",
   "modeledCostBps","modeledCostPct","effectiveStopPct","riskCapExceededAtUpgrade",
   "legacyExitPlanMigratedAt","legacyExitPlanMigration","marginStopRiskCapPct"])
   delete legacy[field];
  assert.equal(legacy.exitPlanVersion,undefined,
   "legacy records have no version property at all");
  const preserved={entryPrice:legacy.entryPrice,qty:legacy.qty,marginUSDT:legacy.marginUSDT,
   notionalUSDT:legacy.notionalUSDT,leverage:legacy.leverage,entryFeeUSDT:legacy.entryFeeUSDT};
  overlay.state.positions[key]=legacy;
  const later=now+1000;
  const quote=makeQuote("FIL",later,{bid:100.02,ask:100.04,spreadBps:2});
  quote.receivedAt=later-100;
  const rotatedBook=makeBook("FIL",entryTime+60_000,
   {side:-1,entry:102,qty:.2,stop:103.48,target:98});
  const originalRotatedBook=structuredClone(rotatedBook);
  await overlay.sync({engines:{V4:{FIL:rotatedBook}},quotes:new Map([["FIL",quote]]),now:later});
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
  assert.equal(p.sourceStopPrice,book.position.stop,
   "migration must retain the saved source stop, not the rotated source stop");
  assert.equal(p.sourceTargetPrice,book.position.target,
   "migration must retain the saved source target, not the rotated source target");
  assert.ok(Math.abs(p.riskRewardMultiple-2)<1e-8);
  assert.ok(p.stopDistancePct>p.sourceStopDistancePct);
  assert.equal(p.breakEvenArmed,false);
  assert.ok(p.legacyExitPlanMigratedAt);
  assert.equal(p.riskCapExceededAtUpgrade,false);
  assert.ok(p.plannedStopLossUSDT<=p.marginUSDT*0.25+1e-8,
   "planned stop loss must fit the actual 25% margin cap");
  assert.ok(p.plannedStopRiskPctOfMargin<=25,
   "actual stop-risk percentage must stay inside the cap");
  assert.ok(Math.abs(p.plannedStopRiskPctOfMargin-
   (p.plannedStopLossUSDT/p.marginUSDT*100))<0.001);
  assert.equal(overlay.state.events.some(e=>
   e.type==="SPOT_LEVERAGE_LEGACY_FIL_EXIT_PLAN_UPGRADED"),true);
  assert.deepEqual(book,originalBook,"original source V4 FIL position remains untouched");
  assert.deepEqual(rotatedBook,originalRotatedBook,"rotated source V4 FIL position remains untouched");
 });
});

test("legacy snapshot derives stop risk from planned loss divided by actual margin",async()=>{
 await withOverlay(async overlay=>{
  const now=5_750_000,book=makeBook("FIL",now-500,
   {side:-1,entry:100,qty:.2,stop:101,target:96});
  const quote=makeQuote("FIL",now);
  await overlay.sync({engines:{V4:{FIL:book}},quotes:new Map([["FIL",quote]]),now});
  const key=Object.keys(overlay.state.positions)[0],saved=overlay.state.positions[key];
  saved.plannedStopLossUSDT=8.6634;
  saved.plannedStopRiskPctOfMargin=25; // stale, incorrect legacy value
  const p=overlay.snapshot({quotes:new Map([["FIL",quote]]),now}).positions[0];
  const actual=saved.plannedStopLossUSDT/saved.marginUSDT*100;
  assert.ok(actual>25);
  assert.ok(Math.abs(p.plannedStopRiskPctOfMargin-actual)<0.001);
  assert.equal(p.riskCapExceeded,true);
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


test("V4 expansion source cohort is visible on the separate leverage overlay",async()=>{
 await withOverlay(async overlay=>{
  const now=9_500_000,book=makeBook("ZEC",now-500,{side:-1,entry:100,qty:.25,stop:101,target:96});
  book.position.entryCohort="V4_EXPANSION_TREND_SHORT_2R_PILOT";
  const quote=makeQuote("ZEC",now);
  const quotes=new Map([["ZEC",quote]]);
  const footprints=new Map([["ZEC",makeFootprint("ZEC",now,-1)]]);
  await overlay.sync({engines:{V4:{ZEC:book}},quotes,footprints,now});
  const position=overlay.snapshot({quotes,now}).positions[0];
  assert.equal(position.engine,"V4");
  assert.equal(position.coin,"ZEC");
  assert.equal(position.sourceCohort,"V4_EXPANSION_TREND_SHORT_2R_PILOT");
  assert.equal(position.paperOnly,true);
  assert.equal(position.realOrders,false);
  assert.ok(book.position,"the source V4 trade must remain unchanged");
 });
});
