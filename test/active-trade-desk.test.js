import test from "node:test";
import assert from "node:assert/strict";
import {activeTradeDesk,deskIndicativeMark,deskLiveCoverage} from "../src/active-trade-desk.js";
import {readFile} from "node:fs/promises";
const now=Date.UTC(2026,10,28,17);
const p={side:-1,entry:100,qty:.5,stop:104,target:93,entryTime:now-60000,entryFee:.05,riskBudgetUSDT:2,signalPolicy:"V4_TREND_RECLAIM_SHORT"};
const q={coin:"UNI",symbol:"UNIUSDT",bid:97.99,ask:98,bidQty:2,askQty:2,spreadBps:1,receivedAt:now-100};
const b={coin:"UNI",timeframe:"30m",position:p,trades:[]};
const costs={feeBps:10,slippageBps:5};
test("desk separates same coin across engines and preserves exact identity from open to closed",()=>{
 const groups={V4:{books:{UNI:b},costs},V5:{books:{UNI:{...b,timeframe:"1h"}},costs}};
 const before=JSON.stringify(groups);
 const d=activeTradeDesk(groups,new Map([["UNI",q]]),now);
 assert.equal(d.open.length,2);assert.notEqual(d.open[0].id,d.open[1].id);
 assert.equal(d.engines[0].markedOpen,1);assert.ok(d.engines[0].unrealizedNetUSDT>0);
 assert.equal(d.engines[2].available,false);assert.equal(d.engines[2].realizedNetUSDT,null);
 assert.equal(JSON.stringify(groups),before);
 const trade={side:"SHORT",entryTime:new Date(p.entryTime).toISOString(),exitTime:new Date(now).toISOString(),entryPrice:p.entry,exitPrice:98,qty:p.qty,netPnl:.9,reason:"TARGET",savedStopAtExit:p.stop,savedTargetAtExit:p.target};
 const next=activeTradeDesk({V4:{books:{UNI:{...b,position:null,trades:[trade]}},costs}},new Map(),now);
 assert.equal(next.closed[0].id,d.open.find(x=>x.engine==="V4").id);
 assert.equal(next.engines[0].realizedNetUSDT,.9);
});
test("stale marks, invalid exits and duplicate rows never manufacture positive or zero PnL",()=>{
 const t={side:"SHORT",entryTime:new Date(p.entryTime-60000).toISOString(),exitTime:new Date(now-10000).toISOString(),entryPrice:100,exitPrice:101,qty:.5,netPnl:-.6};
 const d=activeTradeDesk({V4:{books:{UNI:{...b,trades:[t,t,{...t,netPnl:null}]}},costs}},new Map([["UNI",{...q,receivedAt:now-2000}]]),now);
 assert.equal(d.closed.length,1);assert.equal(d.invalidCount,2);
 assert.equal(d.engines[0].unrealizedNetUSDT,null);
 assert.equal(d.engines[0].realizedNetUSDT,-.6);
 assert.equal(d.open[0].mark.markStatus,"STALE_QUOTE");
});
test("protected route and local follow controls exist, and no live orders are routed",async()=>{
 const server=await readFile(new URL("../src/server.js",import.meta.url),"utf8"),html=await readFile(new URL("../public/active-v4.html",import.meta.url),"utf8"),js=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8");
 assert.ok(server.indexOf('if(!authorized(req))')<server.indexOf('url.pathname==="/api/paper/active-trade-desk"'));
 for(const tab of ["open","closed","watch"])assert.ok(html.includes('data-desk-tab="'+tab+'"'));
 assert.match(js,/localStorage.setItem\(FOLLOW_KEY/);
 assert.match(js,/authRequired\|\|seq!==deskSeq/);
 assert.doesNotMatch(js,/placeOrder|createOrder/);
});

test("open trade display hides marks older than the 1.5-second freshness limit",()=>{
 const stale={...q,receivedAt:now-1600};
 const d=activeTradeDesk({V4:{books:{UNI:b},costs}},new Map([["UNI",stale]]),now);
 assert.equal(d.open[0].mark.markStatus,"STALE_QUOTE");
 assert.equal(d.engines[0].unrealizedNetUSDT,null);
 assert.equal(d.open[0].displayMark,null);
 assert.equal(deskIndicativeMark("UNI",p,{...q,receivedAt:now-1500},null,costs,now).maxAgeMs,1500);
 assert.equal(deskIndicativeMark("UNI",p,{...q,receivedAt:now-1501},null,costs,now),null);
});
test("display chooses newest same-symbol observation and flags wide spread and shallow depth",()=>{
 const rest={...q,bid:97,ask:98,askQty:.01,receivedAt:now-50};
 const m=deskIndicativeMark("UNI",p,q,rest,costs,now);
 assert.equal(m.source,"SPOT_REST_SAMPLE");assert.equal(m.wideSpread,true);assert.equal(m.depthInsufficient,true);
 const expected=p.qty*(p.entry-rest.ask*1.0005)-p.entryFee-p.qty*rest.ask*1.0005*.001;
 assert.ok(Math.abs(m.netUnrealizedUSDT-expected)<1e-10);
 assert.equal(deskIndicativeMark("UNI",p,null,{...rest,coin:"BTC"},costs,now),null);
 assert.equal(deskIndicativeMark("UNI",p,null,{...rest,receivedAt:now+1},costs,now),null);
});

test("ledger realized totals are independent of retained history; combined totals require every open mark",()=>{
 const v4={...b,capital:1000,realizedEquity:1003.3273};
 const v5={...b,capital:1000,realizedEquity:1000,timeframe:"1h"};
 const groups={V4:{books:{UNI:v4},costs},V5:{books:{UNI:v5},costs},"FAILED LONG":{books:{},costs}};
 const d=activeTradeDesk(groups,new Map([["UNI",q]]),now);
 const a=d.engines[0],v=d.engines[1];
 assert.ok(Math.abs(a.ledgerRealizedNetUSDT-3.3273)<1e-10);
 assert.equal(a.realizedNetUSDT,0);assert.equal(v.ledgerRealizedNetUSDT,0);
 assert.ok(Math.abs(a.indicativeCombinedNetUSDT-(3.3273+a.indicativeUnrealizedNetUSDT))<1e-10);
 assert.equal(v.indicativeCombinedNetUSDT,v.indicativeUnrealizedNetUSDT);
 const missing=activeTradeDesk(groups,new Map(),now);
 assert.equal(missing.engines[0].indicativeUnrealizedNetUSDT,null);
 assert.equal(missing.engines[0].indicativeCombinedNetUSDT,null);
 assert.equal(missing.historyRevision,d.historyRevision);
 const closed={...v4,position:null,trades:[{side:"SHORT",entryTime:new Date(p.entryTime).toISOString(),exitTime:new Date(now).toISOString(),entryPrice:100,exitPrice:98,qty:.5,netPnl:.9}]};
 const changed=activeTradeDesk({...groups,V4:{books:{UNI:closed},costs}},new Map(),now);
 assert.notEqual(changed.historyRevision,d.historyRevision);
 assert.equal(changed.engines[0].indicativeUnrealizedNetUSDT,0);
});
test("trade desk front end parses and refreshes compact live data with all three PnL labels",async()=>{
 const js=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8");
 const html=await readFile(new URL("../public/active-v4.html",import.meta.url),"utf8");
 const server=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.doesNotThrow(()=>new Function(js));
 assert.match(html,/id="deskAllTotals"/);
 assert.ok(html.indexOf('id="deskAllTotals"')<html.indexOf('id="candleChart"'));
 for(const label of ["TOTAL REALIZED","TOTAL UNREALIZED","TOTAL NET PNL"])assert.ok(js.includes(label));
 assert.ok(js.includes('historyIncluded===false')&&js.includes('historyRevision===deskData.historyRevision'));
 assert.ok(js.includes('void loadDesk();}},1000)'));
 assert.ok(js.includes('deskRequestMs=deskReceipt-requestAt'));
 assert.ok(server.includes('historyIncluded:false')&&server.includes('historyIncluded:true'));
});

test("open cards show actual observed side price separately from estimated exit with slippage",async()=>{
 const long={...p,side:1},short={...p,side:-1};
 const l=deskIndicativeMark("UNI",long,q,null,costs,now),s=deskIndicativeMark("UNI",short,q,null,costs,now);
 assert.equal(l.observedSidePrice,q.bid);
 assert.equal(s.observedSidePrice,q.ask);
 assert.notEqual(l.observedSidePrice,l.indicativeExitPrice);
 assert.notEqual(s.observedSidePrice,s.indicativeExitPrice);
 const js=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8");
 assert.ok(js.includes("Exit-side quote · ")&&js.includes("px(m.observedSidePrice)"));
 assert.ok(js.includes("Est. exit incl. slippage")&&js.includes("px(m.indicativeExitPrice)"));
 assert.ok(js.includes('r.side==="SHORT"?"Spot ask":"Spot bid"'));
 assert.ok(js.includes("No recent valid quote"));
});

test("runtime desk audit uses indicative valuations without pretending strict marks are fresh",()=>{
 const groups={V4:{books:{UNI:{...b,capital:1000,realizedEquity:1003}},costs},V5:{books:{},costs},"FAILED LONG":{books:{},costs}};
 const before=JSON.stringify(groups),ws=new Map([["UNI",{...q,receivedAt:now-4000}]]);
 const r=deskLiveCoverage(activeTradeDesk(groups,ws,now));
 assert.equal(r.open,1);assert.equal(r.displayMarked,0);assert.equal(r.strictMarked,0);
 assert.equal(r.realized,3);assert.equal(r.unrealized,null);assert.equal(r.combined,null);
 assert.equal(r.rows[0].currentPrice,null);assert.equal(r.rows[0].strictStatus,"STALE_QUOTE");
 assert.equal(r.realOrders,false);assert.equal(JSON.stringify(groups),before);
 const stale=deskLiveCoverage(activeTradeDesk(groups,new Map(),now));
 assert.equal(stale.displayMarked,0);assert.equal(stale.unrealized,null);assert.equal(stale.combined,null);
});

test("research desk exposes overlapping cross-engine closed rows without merging isolated ledgers",()=>{
 const trade={side:"LONG",entryTime:new Date(now-60000).toISOString(),exitTime:new Date(now).toISOString(),
  entryPrice:100,exitPrice:102,qty:1,netPnl:1.8,reason:"TARGET",executionSource:"BINANCE_SPOT_BEST_BID_ASK"};
 const make=()=>({coin:"BTC",timeframe:"30m",capital:1000,realizedEquity:1001.8,position:null,trades:[{...trade}]});
 const costs={feeBps:10,slippageBps:5};
 const d=activeTradeDesk({V4:{books:{BTC:make()},costs},V8:{books:{BTC:make()},costs}},new Map(),now,null,{includeResearch:true});
 assert.equal(d.overlappingClosedGroups,1);
 assert.equal(d.overlapDetails.length,1);
 assert.deepEqual(d.overlapDetails[0].engines,["V4","V8"]);
 assert.equal(d.overlapDetails[0].records.length,2);
 assert.equal(d.engines.find(x=>x.engine==="V4").realizedNetUSDT,1.8);
 assert.equal(d.engines.find(x=>x.engine==="V8").realizedNetUSDT,1.8);
 assert.equal(d.overlapDetails[0].records.reduce((sum,x)=>sum+x.netPnl,0),3.6);
});


test("research performance separates observed quote exits from OHLC fallback and unknown exits",()=>{
 const makeTrade=(n,{source,entrySource="OBSERVED_SPOT_BOOK",netPnl})=>({
  side:"LONG",entryTime:new Date(now-(n+1)*60000).toISOString(),
  exitTime:new Date(now-n*60000).toISOString(),entryPrice:100,
  exitPrice:101,qty:1,netPnl,entryFee:.05,exitFee:.05,
  entryExecutionSource:entrySource,executionSource:source
 });
 const trades=[
  makeTrade(3,{source:"BINANCE_SPOT_BEST_BID_ASK",netPnl:.8}),
  makeTrade(2,{source:"CLOSED_SPOT_OHLC_FALLBACK",netPnl:-.4}),
  makeTrade(1,{source:"UNKNOWN",entrySource:"LEGACY_OR_UNVERIFIED_ENTRY",netPnl:-.1})
 ];
 const book={coin:"BTC",timeframe:"30m",capital:1000,realizedEquity:1000.3,position:null,trades};
 const d=activeTradeDesk({V4:{books:{BTC:book},costs:{feeBps:10,slippageBps:5}}},new Map(),now,null,{includeResearch:true});
 const breakdown=d.engines.find(x=>x.engine==="V4").performance.executionBreakdown;
 assert.equal(breakdown.observedQuoteExit.closed,1);
 assert.equal(breakdown.observedQuoteExit.netUSDT,.8);
 assert.equal(breakdown.observedQuoteExit.observedEntryCount,1);
 assert.equal(breakdown.candleFallbackExit.closed,1);
 assert.equal(breakdown.candleFallbackExit.netUSDT,-.4);
 assert.equal(breakdown.otherOrUnknownExit.closed,1);
 assert.equal(breakdown.otherOrUnknownExit.unverifiedEntryCount,1);
});


test("authenticated strategy desk exposes quote-vs-fallback execution evidence and deduplicated outcomes",async()=>{
 const html=await readFile(new URL("../public/active-v4.html",import.meta.url),"utf8");
 const js=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8");
 assert.ok(html.includes('id="strategyExecutionRows"'));
 assert.ok(html.includes('id="strategyDedupSummary"'));
 assert.match(js,/executionBreakdown/);
 assert.match(js,/duplicateNeutralizedOutcome/);
 assert.ok(html.includes("Candle-fallback exits are hypothetical OHLC outcomes"));
 assert.match(js,/This is a research comparison, not funded portfolio PnL/);
 assert.doesNotThrow(()=>new Function(js));
});


test("research desk separates WebSocket and paper-only REST fallback entry provenance",()=>{
 const makeTrade=(n,transport)=>({
  side:"SHORT",entryTime:new Date(now-(n+1)*60000).toISOString(),
  exitTime:new Date(now-n*60000).toISOString(),entryPrice:100,
  exitPrice:99,qty:1,netPnl:.5,entryFee:.05,exitFee:.05,
  entryExecutionSource:"OBSERVED_SPOT_BOOK",entryQuoteTransport:transport,
  entryQuoteDataSource:transport==="REST_FALLBACK"?
   "BINANCE_SPOT_REST_BOOK_TICKER":"BINANCE_SPOT_WEBSOCKET_BOOK_TICKER",
  executionSource:"BINANCE_SPOT_BEST_BID_ASK"
 });
 const trades=[makeTrade(2,"WEBSOCKET"),makeTrade(1,"REST_FALLBACK")];
 const book={coin:"BTC",timeframe:"30m",capital:1000,realizedEquity:1001,
  position:null,trades};
 const d=activeTradeDesk({V4:{books:{BTC:book},costs}},new Map(),now,null,{includeResearch:true});
 const perf=d.engines.find(x=>x.engine==="V4").performance.executionBreakdown.observedQuoteExit;
 assert.equal(perf.closed,2);
 assert.equal(perf.observedEntryCount,2);
 assert.equal(perf.websocketEntryCount,1);
 assert.equal(perf.restFallbackEntryCount,1);
 assert.equal(perf.unverifiedEntryCount,0);
});
