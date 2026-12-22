import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {
  SharedEntryExecutionResearch,evaluateOneMinutePriceTrigger,
  evaluateFiveMinuteStructure,evaluateSharedEntryConfirmation,GOLD_CONTEXT_CONFIRMATION_REVISION
} from "../src/shared-entry-execution.js";
import {parseBitgetExecutionMessage,summarizeBitgetOneMinuteFlow} from "../src/bitget-entry-market-stream.js";
import {BinanceDepthObserver,parseBinanceDepth5Message} from "../src/binance-depth-observer.js";
import {sourceEntryCapacity} from "../src/shared-entry-capacity.js";

const now=Date.UTC(2026,11,14,12,0,0);
const makeBars=(step,count,lastTime)=>{
  const rows=[];
  for(let i=0;i<count;i++){
    const close=100+i*.2;
    rows.push({time:lastTime-(count-1-i)*step,open:close-.1,high:close+.15,
      low:close-.2,close,volume:100+i});
  }
  return rows;
};
const candidate=(eligibleAt=now-360000)=>({
  engine:"V4_ACTIVE",coin:"BTC",venue:"BINANCE_SPOT",timeframe:"30m",side:1,
  signalAt:eligibleAt-1800000,eligibleAt,expiresAt:eligibleAt+1800000,
  horizonMs:32*1800000,atr:1,stopAtr:1,targetAtr:3,maxSpreadBps:18,
  entryEnabled:true,policy:"TEST"
});
const quote=(at,coin="BTC",venue="BINANCE_SPOT")=>({
  coin,symbol:coin+"USDT",venue,bid:99.99,ask:100.01,bidQty:10,askQty:2,
  spreadBps:2,receivedAt:at,depthLevels:1,depthMode:"TEST_L1"
});
const bars1m=makeBars(60000,100,now-60000);
const bars5m=makeBars(300000,100,now-300000);
const bookSamples=[
  {receivedAt:now-2000,bidQty:10,askQty:2,depthLevels:5},
  {receivedAt:now-1000,bidQty:10,askQty:2,depthLevels:5},
  {receivedAt:now,bidQty:10,askQty:2,depthLevels:5}
];
const flow={status:"FLOW_CONFIRMED",windowStartAt:new Date(now-240000).toISOString()};

test("shared entry confirmation requires post-setup 1m price, 5m structure, flow and three book samples",()=>{
  const c=candidate();
  assert.equal(evaluateOneMinutePriceTrigger(c,bars1m,now).ok,true);
  assert.equal(evaluateFiveMinuteStructure(c,bars5m,now).ok,true);
  const gates=evaluateSharedEntryConfirmation(c,{oneMinuteBars:bars1m,
    fiveMinuteBars:bars5m,flow},bookSamples,now);
  assert.equal(gates.ok,true);
  assert.equal(gates.price.reason,"ONE_MINUTE_PRICE_TRIGGER");
  assert.equal(gates.structure.reason,"FIVE_MINUTE_STRUCTURE_CONFIRMED");
  assert.equal(gates.flow.reason,"ONE_MINUTE_TAKER_FLOW_CONFIRMED");
  assert.equal(gates.book.reason,"BOOK_IMBALANCE_CONFIRMED");
  const l1Only=bookSamples.map(x=>({...x,depthLevels:1}));
  const l1Gate=evaluateSharedEntryConfirmation(c,{oneMinuteBars:bars1m,
    fiveMinuteBars:bars5m,flow},l1Only,now);
  assert.equal(l1Gate.book.reason,"WAIT_THREE_BOOK_SAMPLES",
    "repeated L1 quotes must not qualify as five-level depth");
  assert.equal(evaluateSharedEntryConfirmation(c,{oneMinuteBars:bars1m,
    fiveMinuteBars:bars5m,flow:{...flow,windowStartAt:new Date(c.eligibleAt-1).toISOString()}},
    bookSamples,now).ok,false,"pre-setup flow must not confirm a later setup");
});

test("source capacity mirrors the separate V8 original and expansion position limits",()=>{
  const base=["BTC","ETH","SOL","XRP","ADA","UNI","OP","DOGE"];
  const expansion=["LINK","LTC","AAVE","ETC","FIL","ATOM","BCH","NEAR"];
  const books={ATOM:{position:{side:-1}},NEAR:{pendingSignal:-1}};
  const blocked=sourceEntryCapacity({engine:"V8",coin:"NEAR",books,expanded:true,
    baseCoins:base,expansionCoins:expansion});
  assert.equal(blocked.available,false);
  assert.equal(blocked.reason,"V8_EXPANSION_ONE_POSITION_LIMIT");
  assert.equal(blocked.openPositions,1);
  assert.equal(blocked.maxOpenPositions,1);
  const baseBooks={BTC:{position:{side:-1}},ETH:{position:{side:1}},SOL:{pendingSignal:-1}};
  const baseBlocked=sourceEntryCapacity({engine:"V8",coin:"SOL",books:baseBooks,
    expanded:true,baseCoins:base,expansionCoins:expansion});
  assert.equal(baseBlocked.available,false);
  assert.equal(baseBlocked.reason,"V8_SHADOW_TWO_POSITION_LIMIT");
  assert.equal(baseBlocked.minimumNetReferenceR,1.3);
  const v5=sourceEntryCapacity({engine:"V5",coin:"SOL",books:{
    BTC:{position:{}},ETC:{position:{}},FIL:{pendingSignal:1}
  }});
  assert.equal(v5.available,false);
  assert.equal(v5.reason,"V5_SHADOW_TWO_POSITION_LIMIT");
  assert.equal(v5.minimumNetReferenceR,1.2);
});

test("shared admission mirrors V4 unlimited global capacity and historical policy gates",()=>{
 const manyShorts=Object.fromEntries(Array.from({length:10},(_,i)=>["COIN"+i,{position:{side:-1}}]));
 const third=sourceEntryCapacity({engine:"V4_ACTIVE",books:manyShorts,
  book:{coin:"NEAR",pendingSignal:-1,pendingSignalPolicy:"V4_SWEEP_RECLAIM_SHORT"}});
 assert.equal(third.available,true);
 assert.equal(third.maxOpenPositions,null);
 assert.equal(third.maxSameSidePositions,null);
 assert.equal(third.sameSideOpenPositions,10);
 assert.equal(third.scope,"V4_ACTIVE_PER_MARKET_ONLY");
 assert.equal(third.capacityBlocked,false);
 assert.equal(third.minimumNetReferenceR,1.45);
 const alreadyOpen=sourceEntryCapacity({engine:"V4_ACTIVE",coin:"BTC",
  books:{BTC:{position:{side:-1}},ETH:{position:{side:-1}}},
  book:{coin:"BTC",pendingSignal:-1,pendingSignalPolicy:"V4_TREND_RECLAIM_SHORT"}});
 assert.equal(alreadyOpen.available,false);
 assert.equal(alreadyOpen.capacityBlocked,false);
 assert.equal(alreadyOpen.reason,"V4_MARKET_ALREADY_OPEN");
 const ordinaryShort=sourceEntryCapacity({engine:"V4_ACTIVE",books:{},
  book:{coin:"BTC",pendingSignal:-1,pendingSignalPolicy:"V4_TREND_RECLAIM_SHORT"}});
 assert.equal(ordinaryShort.available,true);
 assert.equal(ordinaryShort.minimumNetReferenceR,1.3);
 const blockedLong=sourceEntryCapacity({engine:"V4_ACTIVE",books:{},
  book:{coin:"BTC",pendingSignal:1,pendingSignalPolicy:"V4_TREND_RECLAIM_LONG"}});
 assert.equal(blockedLong.available,false);
 assert.equal(blockedLong.capacityBlocked,false);
 assert.equal(blockedLong.reason,"V4_TREND_LONG_NEGATIVE_HISTORICAL_EVIDENCE");
});

test("shared admission mirrors every remaining global challenger position cap",()=>{
  const v4Freq=sourceEntryCapacity({engine:"V4_FREQ_LONG",books:{
    BTC:{position:{}},ETH:{position:{}},SOL:{position:{}},XRP:{position:{}}
  }});
  assert.equal(v4Freq.available,false);
  assert.equal(v4Freq.maxOpenPositions,4);
  assert.equal(v4Freq.minimumNetReferenceR,1.15);
  assert.equal(v4Freq.reason,"V4_FREQUENCY_MAX_OPEN_POSITIONS");
  const v3=sourceEntryCapacity({engine:"SELECTIVE_REVERSAL_V3",books:{
    LINK:{position:{}},DOGE:{position:{}},XRP:{pendingSignal:-1}
  }});
  assert.equal(v3.available,false);
  assert.equal(v3.maxOpenPositions,2);
  assert.equal(v3.minimumNetReferenceR,1);
  assert.equal(v3.reason,"V3_FORWARD_CAPACITY_REACHED");
  const failedLong=sourceEntryCapacity({engine:"FAILED_LONG_PILOT",books:{
    SOL:{position:{}},UNI:{position:{}},NEAR:{pendingSignal:-1}
  }});
  assert.equal(failedLong.available,false);
  assert.equal(failedLong.maxOpenPositions,2);
  assert.equal(failedLong.minimumNetReferenceR,1.25);
  assert.equal(failedLong.reason,"FAILED_LONG_PILOT_TWO_POSITION_LIMIT");
  const shortRegime=sourceEntryCapacity({engine:"STRICT_SHORT_REGIME",books:{
    LINK:{position:{}},NEAR:{position:{}}
  }});
  assert.equal(shortRegime.available,true);
  assert.equal(shortRegime.maxOpenPositions,null,
    "source has no portfolio-wide cap; per-market book position is checked separately");
});

test("source direction pause is not mislabeled as a position capacity limit",()=>{
  const longOnly=sourceEntryCapacity({engine:"UNLIMITED_MARKET",book:{pendingSignal:-1},
    allowedSides:[1]});
  assert.equal(longOnly.available,false);
  assert.equal(longOnly.capacityBlocked,false);
  assert.equal(longOnly.reason,"SOURCE_ENGINE_DIRECTION_NOT_ALLOWED");
});

test("source-admission-blocked setup censors both comparison legs and excludes PnL",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"shared-entry-admission-test-"));
  try{
    const c=candidate(),observer=await new SharedEntryExecutionResearch(dir,{clock:()=>now-420000}).init();
    const makeData=at=>({BTC:{BINANCE_SPOT:{quote:quote(at),
      book:{...quote(at),depthLevels:5,bidNotional:10000,askNotional:2000},
      oneMinuteBars:bars1m,fiveMinuteBars:bars5m,flowBySide:{LONG:flow}}}});
    await observer.tick([c],makeData(now),now);
    const key=Object.keys(observer.state.cases)[0];
    assert.equal(observer.state.cases[key].legs.market.status,"OPEN");
    await observer.tick([{...c,sourceAdmissionBlocked:true,
      sourceAdmissionReason:"SOURCE_ENTRY_PLAN_MISSING",
      sourceAdmission:{scope:"ANCHORED_ENTRY_PLAN"}}],{},now+1000);
    const row=observer.state.cases[key];
    assert.equal(row.status,"INVALIDATED");
    assert.equal(row.censorReason,"SOURCE_ENGINE_ADMISSION_BLOCKED");
    assert.equal(row.sourceAdmissionReason,"SOURCE_ENTRY_PLAN_MISSING");
    assert.equal(row.legs.market.status,"INVALIDATED");
    assert.equal(row.legs.confirmed.status,"INVALIDATED");
    const report=observer.report(now+1000);
    assert.equal(report.sourceAdmissionInvalidated,1);
    assert.equal(report.sourceCapacityInvalidated,0);
    assert.equal(report.byEngine.V4_ACTIVE.market.closed,0);
    assert.equal(report.byEngine.V4_ACTIVE.market.invalidated,1);
    assert.equal(report.realOrders,false);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test("dynamic SUI/NIGHT spread budget is enforced by both comparison legs",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"shared-entry-dynamic-spread-test-"));
  try{
    const c={...candidate(),maxSpreadBps:25,
      dynamicSpread:{multiplier:800,floorBps:4,capBps:25}};
    const observer=await new SharedEntryExecutionResearch(dir,{clock:()=>now-420000}).init();
    const q={...quote(now),spreadBps:9};
    const data={BTC:{BINANCE_SPOT:{quote:q,
      book:{...q,depthLevels:5,bidNotional:10000,askNotional:2000},
      oneMinuteBars:bars1m,fiveMinuteBars:bars5m,flowBySide:{LONG:flow}}}};
    await observer.tick([c],data,now);
    const row=Object.values(observer.state.cases)[0];
    assert.equal(row.legs.market.status,"WAITING");
    assert.equal(row.legs.market.lastReason,"SPREAD_TOO_WIDE");
    assert.equal(row.legs.confirmed.status,"WAITING");
    assert.equal(row.gateCounts.SPREAD_TOO_WIDE,1);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test("server collector exposes all-engine admission exclusions without changing source entry methods",async()=>{
  const source=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
  assert.match(source,/sourceAdmissionBlocked:true/);
  assert.match(source,/entryPausedByEngine/);
  assert.match(source,/SOURCE_ENTRY_PLAN_MISSING/);
  assert.match(source,/engine==="V5"&&v5Shadow\?\.reclaim===true/);
  assert.match(source,/signalAt\+step>v5Shadow\.state\.reclaimAt/);
  assert.match(source,/minimumNetReferenceR:admission\?\.minimumNetReferenceR\?\?1/);
  assert.match(source,/SOURCE_EXIT_MODEL_UNSUPPORTED_ATR_TRAIL/);
  assert.match(source,/dynamicSpread:\{multiplier:800,floorBps:4,capBps:25\}/);
  assert.match(source,/SOURCE_FUNDING_RESERVE_MODEL_UNSUPPORTED/);
  assert.match(source,/XAU_DAILY_RISK_LIMIT/);
  assert.match(source,/goldState\?\.position/);
  assert.match(source,/goldPositionMatchesSignal/);
  assert.match(source,/goldState\.lastBar===candidate\.signalAt/);
  assert.match(source,/priorGold!==null/);
  assert.match(source,/latestGold\.time-priorGold===1800000/);
  assert.match(source,/BITGET_GOLD_MAX_CANDLE_LATENESS_MS/);
  assert.match(source,/v4FrequencyChallenger\?\.allowedSides/);
  assert.match(source,/bitgetSilverPaper\?\.state\?\.position/);
  assert.match(source,/candidates\.filter\(c=>!c\.sourceCapacityBlocked&&!c\.sourceAdmissionBlocked\)/);
  assert.match(source,/activeV4Paper\.observedQuote/);
});

test("source-capacity-blocked setup censors both comparison legs without counting a trade",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"shared-entry-capacity-test-"));
  try{
    const c=candidate(),observer=await new SharedEntryExecutionResearch(dir,{clock:()=>now-420000}).init();
    const makeData=at=>({BTC:{BINANCE_SPOT:{quote:quote(at),
      book:{...quote(at),depthLevels:5,bidNotional:10000,askNotional:2000},
      oneMinuteBars:bars1m,fiveMinuteBars:bars5m,flowBySide:{LONG:flow}}}});
    await observer.tick([c],makeData(now),now);
    const key=Object.keys(observer.state.cases)[0];
    assert.equal(observer.state.cases[key].legs.market.status,"OPEN");
    assert.equal(observer.state.cases[key].legs.confirmed.status,"WAITING");
    await observer.tick([{...c,sourceCapacityBlocked:true,
      capacityReason:"V8_EXPANSION_ONE_POSITION_LIMIT",
      sourceCapacity:{scope:"V8_EXPANSION_COHORT",openPositions:1,maxOpenPositions:1}}],
      {},now+1000);
    const row=observer.state.cases[key];
    assert.equal(row.status,"INVALIDATED");
    assert.equal(row.censorReason,"SOURCE_ENGINE_CAPACITY_BLOCKED");
    assert.equal(row.sourceCapacity.scope,"V8_EXPANSION_COHORT");
    assert.equal(row.legs.market.status,"INVALIDATED");
    assert.equal(row.legs.confirmed.status,"INVALIDATED");
    assert.equal(row.legs.market.reason,"SOURCE_ENGINE_CAPACITY_BLOCKED");
    const report=observer.report(now+1000);
    assert.equal(report.sourceCapacityInvalidated,1);
    assert.equal(report.byEngine.V4_ACTIVE.market.open,0);
    assert.equal(report.byEngine.V4_ACTIVE.market.closed,0);
    assert.equal(report.byEngine.V4_ACTIVE.market.invalidated,1);
    assert.equal(report.byEngine.V4_ACTIVE.confirmed.invalidated,1);
    assert.equal(report.realOrders,false);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test("source-capacity-blocked setup is not registered when no prior research case exists",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"shared-entry-capacity-skip-"));
  try{
    const c=candidate(),observer=await new SharedEntryExecutionResearch(dir,{clock:()=>now-420000}).init();
    await observer.tick([{...c,sourceCapacityBlocked:true,
      capacityReason:"V8_EXPANSION_ONE_POSITION_LIMIT",
      sourceCapacity:{scope:"V8_EXPANSION_COHORT",openPositions:1,maxOpenPositions:1}}],{},now);
    assert.equal(Object.keys(observer.state.cases).length,0);
    assert.equal(observer.report(now).opportunities,0);
    assert.equal(observer.state.counters.registered,0);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test("server collector applies source capacity to V5 and V8 and logs candidate exclusions",async()=>{
  const source=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
  assert.match(source,/sourceEntryCapacity\(/);
  assert.match(source,/expanded:name==="V8"/);
  assert.match(source,/capacityBlockedMarkets/);
  assert.match(source,/collector:sharedEntryCollectorDiagnostics/);
});

test("1m trigger tolerates one delayed closed candle but rejects two-bar stale data",()=>{
  const c=candidate();
  const oneBarLate=makeBars(60000,100,now-120000);
  const accepted=evaluateOneMinutePriceTrigger(c,oneBarLate,now);
  assert.equal(accepted.ok,true);
  assert.equal(accepted.barLagBars??accepted.lagBars,1);
  assert.equal(accepted.barAgeMs,60000);
  const twoBarsLate=makeBars(60000,100,now-180000);
  const rejected=evaluateOneMinutePriceTrigger(c,twoBarsLate,now);
  assert.equal(rejected.ok,false);
  assert.equal(rejected.reason,"ONE_MINUTE_BARS_STALE");
  assert.equal(rejected.lagBars,2);
});

test("five-minute structure retains exact latest-closed-candle freshness",()=>{
  const c=candidate();
  assert.equal(evaluateFiveMinuteStructure(c,bars5m,now).ok,true);
  const oneBarLate5m=makeBars(300000,100,now-600000);
  assert.equal(evaluateFiveMinuteStructure(c,oneBarLate5m,now).reason,
    "FIVE_MINUTE_BARS_UNAVAILABLE");
});

test("shared candle loader isolates 1m and 5m fetch failures",async()=>{
  const source=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
  assert.match(source,/Promise\.allSettled\(requests\)/);
  assert.match(source,/oneMinuteError/);
  assert.match(source,/fiveMinuteError/);
});

test("shared observer compares first acceptable quote with confirmation-gated quote without touching strategy books",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"shared-entry-test-"));
  try{
    const c=candidate(now-360000),engineBook={pendingSignal:1,pendingSignalTime:c.signalAt,position:null};
    const observer=await new SharedEntryExecutionResearch(dir,{clock:()=>now-420000}).init();
    const makeData=at=>({BTC:{BINANCE_SPOT:{quote:quote(at),
      book:{...quote(at),depthLevels:5,bidNotional:10000,askNotional:2000},
      oneMinuteBars:bars1m,fiveMinuteBars:bars5m,flowBySide:{LONG:flow}}}});
    const early=await observer.tick([c],makeData(c.eligibleAt-1),c.eligibleAt-1);
    assert.equal(early.changed,true);
    assert.equal(observer.state.cases[Object.keys(observer.state.cases)[0]].legs.market.status,"WAITING",
      "no quote may fill before the setup candle closes");
    const first=await observer.tick([c],makeData(now),now);
    assert.equal(first.changed,true);
    assert.equal(observer.state.cases[Object.keys(observer.state.cases)[0]].legs.market.status,"OPEN",
      JSON.stringify({counters:observer.state.counters,row:observer.state.cases[Object.keys(observer.state.cases)[0]]}));
    assert.equal(observer.state.cases[Object.keys(observer.state.cases)[0]].legs.confirmed.status,"WAITING");
    await observer.tick([c],makeData(now+1000),now+1000);
    await observer.tick([c],makeData(now+2000),now+2000);
    const row=Object.values(observer.state.cases)[0];
    assert.equal(row.legs.confirmed.status,"OPEN");
    assert.equal(row.legs.market.entryKind,"market");
    assert.equal(row.legs.confirmed.entryKind,"confirmed");
    assert.equal(engineBook.pendingSignal,1,"research observer must not mutate source strategy book");
    assert.equal(observer.report(now+2000).realOrders,false);
    assert.equal(observer.report(now+2000).paperEntriesCreated,false);
    const liveDiagnostic=observer.report(now+2000).recentCases[0];
    assert.equal(liveDiagnostic.engine,"V4_ACTIVE");
    assert.equal(liveDiagnostic.lastConfirmation.ok,true);
    assert.equal(liveDiagnostic.bookSamples,3);
    assert.equal(liveDiagnostic.lastBookSample.depthLevels,5);
    assert.equal(liveDiagnostic.legs.confirmed.status,"OPEN");
    assert.equal(liveDiagnostic.legs.confirmed.depthMode,"TEST_L1");
    const exitData=makeData(now+3000);
    exitData.BTC.BINANCE_SPOT.quote={...quote(now+3000),bid:103.1,ask:103.12};
    exitData.BTC.BINANCE_SPOT.book={...exitData.BTC.BINANCE_SPOT.quote,
      depthLevels:5,bidNotional:12000,askNotional:2000};
    await observer.tick([],exitData,now+3000);
    const report=observer.report(now+3000);
    assert.equal(report.byEngine.V4_ACTIVE.market.closed,1);
    assert.equal(report.byEngine.V4_ACTIVE.confirmed.closed,1);
    assert.ok(Number.isFinite(Object.values(observer.state.cases)[0].legs.market.netUSDT),
      "closed observed research fills must record a numeric net result");
    assert.equal(Object.values(observer.state.cases)[0].legs.market.depthLevels,5);
    assert.ok(report.byEngine.V4_ACTIVE.market.feesUSDT>0);
    assert.ok(report.byEngine.V4_ACTIVE.market.slippageCostUSDT>0);
    assert.ok(report.byEngine.V4_ACTIVE.market.winRatePct>0,
      JSON.stringify({market:report.byEngine.V4_ACTIVE.market,confirmed:report.byEngine.V4_ACTIVE.confirmed,
        row:observer.state.cases[Object.keys(observer.state.cases)[0]]}));
    assert.ok(report.byEngineAndMarket["V4_ACTIVE|BINANCE_SPOT|BTC"]);
    const restarted=await new SharedEntryExecutionResearch(dir,{clock:()=>now+4000}).init();
    assert.equal(restarted.report(now+4000).byEngine.V4_ACTIVE.market.closed,1,
      "the independent research ledger must survive a restart");
  }finally{await rm(dir,{recursive:true,force:true});}
});


test("Binance Spot parser accepts only valid sorted five-level combined book snapshots",()=>{
  const bids=[["100","5"],["99.9","4"],["99.8","3"],["99.7","2"],["99.6","1"]];
  const asks=[["100.1","2"],["100.2","3"],["100.3","4"],["100.4","5"],["100.5","6"]];
  const parsed=parseBinanceDepth5Message({stream:"btcusdt@depth5@100ms",
    data:{lastUpdateId:123,bids,asks}},now,["BTC"]);
  assert.equal(parsed.coin,"BTC");
  assert.equal(parsed.depthLevels,5);
  assert.equal(parsed.source,"BINANCE_SPOT_DEPTH5");
  assert.ok(parsed.bidNotional>0&&parsed.askNotional>0);
  const observer=new BinanceDepthObserver({coins:["BTC"],WebSocketClass:null,clock:()=>now});
  assert.equal(observer.receive({stream:"btcusdt@depth5@100ms",
    data:{lastUpdateId:123,bids,asks}},now),true);
  assert.ok(observer.snapshot("BTC",now));
  assert.equal(observer.snapshot("BTC",now+2000),null,"stale L2 depth must fail closed");
  assert.equal(observer.receive({stream:"btcusdt@depth5@100ms",
    data:{lastUpdateId:122,bids,asks}},now+200),false,"older depth updates must be ignored");
  assert.equal(parseBinanceDepth5Message({stream:"ethusdt@depth5@100ms",
    data:{lastUpdateId:123,bids,asks}},now,["BTC"]),null);
  assert.equal(parseBinanceDepth5Message({stream:"btcusdt@depth5@100ms",
    data:{lastUpdateId:123,bids:[...bids].reverse(),asks}},now,["BTC"]),null,
    "unsorted book levels must not be treated as depth evidence");
});

test("Bitget parser accepts XAU/XAG UTA books5 snapshots and incremental trade updates only",()=>{
  const book=parseBitgetExecutionMessage({arg:{instType:"usdt-futures",topic:"books5",symbol:"XAUUSDT"},
    action:"snapshot",data:[{ts:String(now),seq:"123",a:[["2700","2"],["2701","1"]],
      b:[["2699","3"],["2698","1"]]}]},now);
  assert.equal(book.kind,"BOOK");
  assert.equal(book.quote.venue,"BITGET");
  assert.equal(book.quote.depthLevels,5);
  assert.equal(book.quote.bid,2699);
  assert.equal(book.quote.ask,2700);
  assert.equal(book.quote.bidQty,4);
  assert.equal(book.quote.askQty,3);
  const trades=Array.from({length:8},(_,i)=>({p:String(2700+i),v:"0.1",S:"buy",
    T:String(now-50000+i*6000),i:String(i+1)}));
  const update=parseBitgetExecutionMessage({arg:{instType:"usdt-futures",
    topic:"publicTrade",symbol:"XAUUSDT"},action:"update",data:trades},now);
  assert.equal(update.kind,"TRADES");
  assert.equal(update.rows.length,8);
  const snapshot=parseBitgetExecutionMessage({arg:{instType:"usdt-futures",
    topic:"publicTrade",symbol:"XAUUSDT"},action:"snapshot",data:trades},now);
  assert.equal(snapshot.kind,"IGNORED_TRADE_SNAPSHOT");
  assert.equal(parseBitgetExecutionMessage({arg:{instType:"spot",topic:"publicTrade",
    symbol:"XAUUSDT"},action:"update",data:trades},now),null);
});

test("Bitget one-minute flow is directional and waits for a complete forward-only window",()=>{
  const startedAt=now-120000;
  const trades=Array.from({length:8},(_,i)=>({time:now-50000+i*6000,receivedAt:now,
    price:2700+i,size:.1,side:"buy",notional:(2700+i)*.1,id:String(i)}));
  const long=summarizeBitgetOneMinuteFlow(trades,startedAt,now,1);
  const short=summarizeBitgetOneMinuteFlow(trades,startedAt,now,-1);
  assert.equal(long.status,"FLOW_CONFIRMED");
  assert.equal(long.signal,"BUY_PRESSURE");
  assert.equal(short.status,"FLOW_CONFLICT");
  assert.equal(summarizeBitgetOneMinuteFlow(trades,now-30000,now,1).status,"WARMING");
});

test("shared execution server collector has no unresolved default coin helper",async()=>{
  const source=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
  assert.equal(source.includes("defaultCoinConfig("),false);
});

test("shared execution health log exposes Binance depth5 and Bitget books5 stream status",async()=>{
  const source=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
  assert.match(source,/binanceDepth:binanceDepthObserver\.health\(feedHealthAt\)/);
  assert.match(source,/bitget:bitgetEntryStream\.health\(feedHealthAt\)/);
  assert.match(source,/feedHealthAt:new Date\(feedHealthAt\)\.toISOString\(\)/);
  assert.match(source,/sharedEntryHealthLogLines\(sharedEntryExecution\.report\(now\),\{/);
  const {sharedEntryHealthLogLines}=await import("../src/shared-entry-health-log.js");
  const asOf="2026-12-22T12:00:00.000Z";
  const binanceDepth={depthMode:"BINANCE_PARTIAL_BOOK_DEPTH5",healthy:true};
  const bitget={depthMode:"BITGET_UTA_BOOKS5",healthy:true};
  const lines=sharedEntryHealthLogLines({asOf,realOrders:false},{feedHealthAt:asOf,binanceDepth,bitget});
  assert.ok(lines[0].startsWith("SHARED_ENTRY_EXECUTION_HEALTH "));
  const summary=JSON.parse(lines[0].slice(lines[0].indexOf("{")));
  assert.equal(summary.feedHealthAt,asOf);
  assert.equal(summary.realOrders,false);
  for(const [section,expected] of Object.entries({binanceDepth,bitget})){
    const records=lines.slice(1).map(line=>JSON.parse(line.slice(line.indexOf("{")))).filter(x=>x.section===section);
    assert.ok(records.length>0);
    assert.ok(records.every(x=>x.asOf===asOf));
    assert.deepEqual(Object.fromEntries(records.flatMap(x=>x.entries)),expected);
  }
});

test("shared entry confirmation diagnostics freeze after expiry but market exit remains live",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"shared-entry-expiry-diagnostic-"));
  try{
    const c=candidate(),observer=await new SharedEntryExecutionResearch(dir,{clock:()=>now-420000}).init();
    const data=(at,price=100)=>({BTC:{BINANCE_SPOT:{quote:{...quote(at),bid:price-.01,ask:price+.01},
      book:{...quote(at),depthLevels:5,bidNotional:10000,askNotional:2000},
      oneMinuteBars:[],fiveMinuteBars:[],flowBySide:{LONG:flow}}}});
    await observer.tick([c],data(now),now);
    const id=Object.keys(observer.state.cases)[0],row=()=>observer.state.cases[id];
    assert.equal(row().legs.market.status,"OPEN");
    assert.equal(row().legs.confirmed.status,"WAITING");
    assert.ok(Object.values(row().gateCounts).some(n=>n>0));
    const counts=structuredClone(row().gateCounts),last=structuredClone(row().lastConfirmation);
    await observer.tick([],data(c.expiresAt),c.expiresAt);
    assert.equal(row().legs.confirmed.status,"EXPIRED");
    assert.equal(row().legs.market.status,"OPEN");
    for(let i=1;i<=3;i++)await observer.tick([],data(c.expiresAt+i*1000),c.expiresAt+i*1000);
    assert.deepEqual(row().gateCounts,counts);
    assert.deepEqual(row().lastConfirmation,last);
    assert.deepEqual(observer.report(c.expiresAt+3000).gateReasonCounts,counts);
    await observer.tick([],data(c.expiresAt+4000,104),c.expiresAt+4000);
    assert.equal(row().legs.market.status,"CLOSED");
    assert.equal(row().legs.market.exitReason,"TARGET");
    assert.deepEqual(row().gateCounts,counts);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test("legacy shared entry poll counts remain independently visible and persisted",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"shared-entry-legacy-diagnostic-"));
  try{
    const c=candidate(),observer=await new SharedEntryExecutionResearch(dir,{clock:()=>now-420000}).init();
    const data=at=>({BTC:{BINANCE_SPOT:{quote:quote(at),
      book:{...quote(at),depthLevels:5,bidNotional:10000,askNotional:2000},
      oneMinuteBars:bars1m,fiveMinuteBars:bars5m,flowBySide:{LONG:flow}}}});
    await observer.tick([c],data(now),now);
    const next=structuredClone(observer.state),id=Object.keys(next.cases)[0],row=next.cases[id];
    delete row.gateCountVersion;
    row.gateCounts={ONE_MINUTE_PRICE_CONFLICT:123};
    row.lastConfirmation={ok:false,reason:"ONE_MINUTE_PRICE_CONFLICT"};
    const savedMarket=structuredClone(row.legs.market);
    await observer.save(next);
    const restarted=await new SharedEntryExecutionResearch(dir,{clock:()=>now}).init();
    assert.deepEqual(restarted.report(now).gateReasonCounts,{});
    assert.deepEqual(restarted.report(now).legacyGateReasonCounts,{ONE_MINUTE_PRICE_CONFLICT:123});
    await restarted.tick([],data(c.expiresAt),c.expiresAt);
    const report=restarted.report(c.expiresAt);
    assert.deepEqual(report.gateReasonCounts,{});
    assert.deepEqual(report.legacyGateReasonCounts,{ONE_MINUTE_PRICE_CONFLICT:123});
    assert.deepEqual(restarted.state.cases[id].legs.market,savedMarket);
    assert.equal(restarted.state.cases[id].legs.confirmed.status,"EXPIRED");
    const again=await new SharedEntryExecutionResearch(dir,{clock:()=>now}).init();
    assert.deepEqual(again.report(now).legacyGateReasonCounts,{ONE_MINUTE_PRICE_CONFLICT:123});
    assert.deepEqual(again.report(now).gateReasonCounts,{});
  }finally{await rm(dir,{recursive:true,force:true});}
});

test("gold five-minute context is feasible within unchanged five-minute window; legacy remains unchanged",()=>{
 const setup=now,at=setup+120000;
 const c={...candidate(setup),engine:"XAU_BITGET_GOLD",coin:"XAU",venue:"BITGET",
  expiresAt:setup+300000,confirmationRevision:GOLD_CONTEXT_CONFIRMATION_REVISION};
 const five=makeBars(300000,100,setup-300000),one=makeBars(60000,100,at-60000);
 const depth=[at-2000,at-1000,at].map(receivedAt=>({receivedAt,bidQty:10,askQty:2,depthLevels:5}));
 const f={status:"FLOW_CONFIRMED",windowStartAt:new Date(setup+30000).toISOString()};
 assert.equal(evaluateFiveMinuteStructure(c,five,at).ok,true);
 assert.equal(evaluateFiveMinuteStructure({...c,confirmationRevision:undefined},five,at).reason,"FIVE_MINUTE_BAR_PRE_SETUP");
 assert.equal(evaluateFiveMinuteStructure({...c,engine:"V4_ACTIVE"},five,at).reason,"FIVE_MINUTE_BAR_PRE_SETUP");
 assert.equal(evaluateFiveMinuteStructure(c,makeBars(300000,100,setup-600000),at).ok,false);
 const gate=evaluateSharedEntryConfirmation(c,{oneMinuteBars:one,fiveMinuteBars:five,flow:f},depth,at);
 assert.equal(gate.ok,true);
 assert.equal(gate.structure.contextAtSetupClose,true);
 assert.equal(evaluateSharedEntryConfirmation(c,{oneMinuteBars:makeBars(60000,100,setup-60000),fiveMinuteBars:five,flow:f},depth,at).ok,false);
 assert.equal(evaluateSharedEntryConfirmation(c,{oneMinuteBars:one,fiveMinuteBars:five,flow:{...f,windowStartAt:new Date(setup-1000).toISOString()}},depth,at).ok,false);
 assert.equal(evaluateSharedEntryConfirmation(c,{oneMinuteBars:one,fiveMinuteBars:five,flow:f},depth.slice(0,2),at).ok,false);
});
test("new gold comparison cohort is labeled while legacy retained cases are not migrated or re-opened",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"gold-context-revision-test-"));
 try{
  const setup=now,at=setup+120000;
  const c={...candidate(setup),engine:"XAU_BITGET_GOLD",coin:"XAU",venue:"BITGET",expiresAt:setup+300000};
  const o=await new SharedEntryExecutionResearch(dir,{clock:()=>setup-3600000}).init();
  await o.tick([c],{},at);
  const row=Object.values(o.state.cases)[0];
  assert.equal(row.confirmationRevision,GOLD_CONTEXT_CONFIRMATION_REVISION);
  assert.equal(row.expiresAt,setup+300000);
  const legacy={...structuredClone(row),id:"legacy-gold",signalAt:row.signalAt-1800000,eligibleAt:setup-1800000,expiresAt:setup-1500000,
    status:"EXPIRED",legs:{market:{status:"EXPIRED"},confirmed:{status:"EXPIRED"}}};
  delete legacy.confirmationRevision;o.state.cases[legacy.id]=legacy;
  const report=o.report(at);
  assert.equal(report.goldLegacyInfeasibleWindows,1);
  assert.equal(report.goldConfirmationCohorts.POST_SETUP_5M_V1.fiveMinuteContextFeasible,false);
  assert.equal(report.goldConfirmationCohorts[GOLD_CONTEXT_CONFIRMATION_REVISION].fiveMinuteContextFeasible,true);
  assert.equal(report.goldConfirmationCohorts.POST_SETUP_5M_V1.confirmed.expired,1);
  assert.equal(legacy.confirmationRevision,undefined);
  assert.equal(report.activeEntryRulesChanged,false);
  await o.tick([],{},setup+300000);
  assert.equal(Object.values(o.state.cases).find(x=>x.id!==legacy.id).legs.confirmed.status,"EXPIRED");
  assert.equal(o.state.cases[legacy.id].status,"EXPIRED");
 }finally{await rm(dir,{recursive:true,force:true});}
});
