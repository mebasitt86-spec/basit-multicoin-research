import test from "node:test";
import assert from "node:assert/strict";
import {parseRestBookTicker,RestQuoteShadow,activeQuoteWatch} from "../src/rest-quote-shadow.js";
const now=Date.UTC(2026,10,13,9,0,0);
function valid(coin="BTC"){return {symbol:coin+"USDT",bidPrice:"100",
 bidQty:"20",askPrice:"100.01",askQty:"30"};}
test("REST quote parser validates exact coin, bid/ask, depth and timestamp",()=>{
 const q=parseRestBookTicker(valid(), "BTC",now);
 assert.equal(q.coin,"BTC");assert.equal(q.bidQty,20);
 assert.equal(q.source,"BINANCE_SPOT_REST_BOOK_TICKER");
 assert.equal(parseRestBookTicker(valid(),"ETH",now),null);
 assert.equal(parseRestBookTicker({...valid(),bidPrice:"xx"},"BTC",now),null);
 assert.equal(parseRestBookTicker({...valid(),askPrice:"99"},"BTC",now),null);
 assert.equal(parseRestBookTicker({...valid(),askQty:"-1"},"BTC",now),null);
 assert.equal(parseRestBookTicker(valid(),"BTC%0D",now),null);
});
test("only stale positions receive bounded REST comparisons; WebSocket quote stream is never modified",async()=>{
 let t=now,requested=[],requestOptions=[];
 const old={coin:"BTC",symbol:"BTCUSDT",bid:99.98,ask:100.02,bidQty:20,askQty:30,
  spreadBps:(100.02-99.98)/100*10000,receivedAt:now-5000};
 const ws=new Map([["BTC",old],["ETH",{...old,coin:"ETH",receivedAt:now-200}]]);
 const ref=JSON.stringify([...ws]);
 const study=new RestQuoteShadow({clock:()=>t,maxPerSweep:6,minIntervalMs:10000,
  fetcher:async(url,options)=>{requested.push(url);requestOptions.push(options);
   return {ok:true,status:200,json:async()=>valid("BTC")};}});
 const r=await study.sweep(["BTC","ETH","BTC"],ws);
 assert.deepEqual(r,{requested:1,successes:1,errors:0,results:r.results});
 assert.equal(requested.length,1);
 assert.ok(requested[0].endsWith("symbol=BTCUSDT"));
 assert.equal(requestOptions[0].cache,"no-store");
 assert.match(requestOptions[0].headers["Cache-Control"],/no-store/);
 assert.equal(requestOptions[0].headers.Pragma,"no-cache");
 const report=study.report(t);
 assert.equal(report.successes,1);assert.equal(report.rows[0].streamQuoteAgeMsAtComparison,5000);
 assert.ok(Math.abs(report.rows[0].midDifferenceFromLastStreamBps-0.5)<1e-6);
 assert.equal(report.canReplaceWebSocketQuotes,false);assert.equal(report.canWritePaperLedgers,false);
 assert.equal(JSON.stringify([...ws]),ref);
 const again=await study.sweep(["BTC"],ws);
 assert.equal(again.requested,0);
 t+=10100;
 const three=await study.sweep(["BTC"],ws);
 assert.equal(three.requested,1);assert.equal(study.report(t).successes,2);
});
test("REST 429 enforces cooldown instead of retrying aggressively",async()=>{
 let t=now,count=0;
 const study=new RestQuoteShadow({clock:()=>t,
  fetcher:async()=>{count++;return {ok:false,status:429};}});
 const ws=new Map();
 assert.equal((await study.sweep(["BTC"],ws)).errors,1);
 assert.equal(study.report(t).rateLimitEvents,1);
 t+=30000;
 assert.equal((await study.sweep(["BTC"],ws)).reason,"COOLDOWN");
 assert.equal(count,1);
 t+=32000;
 assert.equal((await study.sweep(["BTC"],ws)).requested,1);
 assert.equal(count,2);
});
test("invalid or cross-symbol snapshots never masquerade as fresh quotes",async()=>{
 const ws=new Map([["BTC",{receivedAt:now-6000,bid:10,ask:11}]]);
 const study=new RestQuoteShadow({clock:()=>now,
  fetcher:async()=>({ok:true,status:200,json:async()=>valid("ETH")})});
 const result=await study.sweep(["BTC"],ws);
 assert.equal(result.errors,1);assert.equal(study.report(now).comparedSymbols,0);
 assert.equal(study.report(now).failures,1);
});

test("REST quote freshness expires instead of remaining permanently true after a successful probe",async()=>{
 let t=now;
 const study=new RestQuoteShadow({clock:()=>t,fetcher:async()=>({
  ok:true,status:200,json:async()=>valid("BTC")})});
 await study.sweep(["BTC"],new Map());
 assert.equal(study.report(t).rows[0].freshRestNow,true);
 t+=1500;assert.equal(study.report(t).rows[0].freshRestNow,true);
 t+=1;assert.equal(study.report(t).rows[0].freshRestNow,false);
 assert.equal(study.report(t).rows[0].restAgeMs,1501);
});

test("active quote watch prioritizes open positions, deduplicates and excludes retired engines after V4 cutover",()=>{
 const args={subscribed:["BTC","ETH","SOL","UNI","ICP","FIL"],books:[
  {BTC:{pendingSignal:-1},ETH:{position:{side:1}},SOL:{pendingSignal:0}},
  {BTC:{position:{side:-1}},UNI:{pendingSignal:1},XAU:{position:{side:1}}},
  {ICP:{pendingSignal:-1},UNI:{pendingSignal:1}}
 ],legacyBooks:[{FIL:{position:{side:1}},SOL:{pendingSignal:1}}],cutover:true};
 assert.deepEqual(activeQuoteWatch(args),["ETH","BTC","UNI","ICP"]);
 assert.deepEqual(activeQuoteWatch({...args,cutover:false}),["ETH","BTC","FIL","UNI","ICP","SOL"]);
 assert.deepEqual(activeQuoteWatch({subscribed:["BTC"],books:[null,{BTC:{pendingSignal:"-1"}}]}),[]);
});

test("open positions get faster bounded REST refresh while pending markets remain throttled",async()=>{
 let t=now;const requests=[];
 const s=new RestQuoteShadow({clock:()=>t,maxPerSweep:2,fetcher:async url=>{const coin=new URL(url).searchParams.get("symbol").slice(0,-4);requests.push(coin);return {ok:true,status:200,json:async()=>valid(coin)};}});
 const ws=new Map(),opts={openCoins:["UNI"]};
 await s.sweep(["BTC","FIL","UNI"],ws,opts);
 assert.equal(requests[0],"UNI");
 t+=5000;await s.sweep(["BTC","FIL","UNI"],ws,opts);
 assert.deepEqual(requests,["UNI","BTC","UNI","FIL"]);
 t+=1000;assert.equal((await s.sweep(["BTC","FIL","UNI"],ws,opts)).requested,0);
 t+=4000;await s.sweep(["BTC","FIL","UNI"],ws,opts);
 assert.deepEqual(requests.slice(-2),["UNI","BTC"]);
 assert.equal(ws.size,0);
});

test("REST timely receipts during stale streams are counted but never eligible for execution",async()=>{
 let t=now;const ws=new Map([["BTC",{bid:100,ask:100.01,receivedAt:t-5000}]]);
 const study=new RestQuoteShadow({clock:()=>t,fetcher:async()=>{t+=600;return {ok:true,status:200,json:async()=>valid()};}});
 await study.sweep(["BTC"],ws);
 const a=study.report(t);
 assert.equal(a.recoveryEvidence.totals.observations,1);
 assert.equal(a.recoveryEvidence.totals.timelyReceiptWhileWsStale,1);
 assert.equal(a.recoveryEvidence.totals.contemporaneousPairs,0);
 assert.equal(a.recoveryEvidence.sourceTimestampVerified,false);
 assert.equal(a.recoveryEvidence.executionEligible,false);
 assert.equal(a.canWritePaperLedgers,false);
 assert.equal(ws.get("BTC").receivedAt,now-5000);
});
test("only contemporaneous stream and timely REST pairs count toward quote agreement",async()=>{
 let t=now;const ws=new Map();
 const study=new RestQuoteShadow({clock:()=>t,fetcher:async()=>{
  t+=500;ws.set("BTC",{bid:100,ask:100.01,receivedAt:t-50});
  return {ok:true,status:200,json:async()=>valid()};
 }});
 await study.sweep(["BTC"],ws);
 const a=study.report(t).recoveryEvidence.totals;
 assert.equal(a.contemporaneousPairs,1);
 assert.equal(a.pairedMidWithin5Bps,1);
 assert.equal(a.timelyReceiptWhileWsStale,0);
});
test("slow REST response cannot count as timely evidence despite recent local receipt",async()=>{
 let t=now;
 const study=new RestQuoteShadow({clock:()=>t,fetcher:async()=>{t+=1900;return {ok:true,status:200,json:async()=>valid()};}});
 await study.sweep(["BTC"],new Map());
 const a=study.report(t);
 assert.equal(a.rows[0].freshRestNow,true);
 assert.equal(a.recoveryEvidence.totals.restTimelyReceipts,0);
 assert.equal(a.recoveryEvidence.totals.timelyReceiptWhileWsStale,0);
 assert.equal(a.recoveryEvidence.executionEligible,false);
});


test("paper execution prefers fresh WebSocket and only accepts a fresh corroborated REST fallback",async()=>{
 let t=now;
 const stale={coin:"BTC",symbol:"BTCUSDT",bid:100,ask:100.01,
  bidQty:20,askQty:30,spreadBps:(100.01-100)/100.005*10000,
  receivedAt:now-2500};
 const ws=new Map([["BTC",stale]]);
 const original=JSON.stringify([...ws]);
 const s=new RestQuoteShadow({clock:()=>t,fetcher:async()=>({
  ok:true,status:200,headers:{get:()=>null},json:async()=>valid("BTC")
 })});
 await s.sweep(["BTC"],ws);
 const fallback=s.paperExecutionQuote("BTC",stale,now+250);
 assert.equal(fallback.executionSource,"REST_FALLBACK");
 assert.equal(fallback.paperExecutionFallback,true);
 assert.equal(fallback.sourceTimestampVerified,false);
 assert.equal(fallback.leverageOverlayEligible,false);
 assert.equal(fallback.websocketReferenceAgeMs,2500);
 assert.equal(fallback.receivedAt,now);
 assert.equal(JSON.stringify([...ws]),original,"REST fallback must never overwrite WebSocket state");
 const fresh={...stale,receivedAt:now+200,bid:100.1,ask:100.11};
 assert.equal(s.paperExecutionQuote("BTC",fresh,now+300),fresh,
  "fresh WebSocket always takes priority");
 assert.equal(s.paperExecutionQuote("BTC",stale,now+501),null,
  "REST quote expires after 500 ms");
});

test("REST fallback fails closed without a recent matching WebSocket reference or tight price agreement",async()=>{
 let t=now;
 const noReference=new RestQuoteShadow({clock:()=>t,fetcher:async()=>({
  ok:true,status:200,headers:{get:()=>null},json:async()=>valid("BTC")
 })});
 await noReference.sweep(["BTC"],new Map());
 assert.equal(noReference.paperExecutionQuote("BTC",null,now),null);

 const stale={coin:"BTC",symbol:"BTCUSDT",bid:100,ask:100.01,
  bidQty:20,askQty:30,spreadBps:(100.01-100)/100.005*10000,
  receivedAt:now-2500};
 const mismatch=new RestQuoteShadow({clock:()=>t,fetcher:async()=>({
  ok:true,status:200,headers:{get:()=>null},
  json:async()=>({...valid("BTC"),bidPrice:"100.20",askPrice:"100.21"})
 })});
 await mismatch.sweep(["BTC"],new Map([["BTC",stale]]));
 assert.equal(mismatch.paperExecutionQuote("BTC",stale,now),null,
  "REST mid-price deviation above 5 bps must be rejected");
});

test("REST fallback rejects cached responses and slow request receipts",async()=>{
 let t=now;
 const cached=new RestQuoteShadow({clock:()=>t,fetcher:async()=>({
  ok:true,status:200,headers:{get:name=>name==="age"?"1":null},json:async()=>valid("BTC")
 })});
 const stale={coin:"BTC",symbol:"BTCUSDT",bid:100,ask:100.01,
  bidQty:20,askQty:30,spreadBps:(100.01-100)/100.005*10000,
  receivedAt:now-2500};
 await cached.sweep(["BTC"],new Map([["BTC",stale]]));
 assert.equal(cached.report(t).failures,1);
 assert.equal(cached.paperExecutionQuote("BTC",stale,t),null);

 const slow=new RestQuoteShadow({clock:()=>t,fetcher:async()=>{
  t+=900;
  return {ok:true,status:200,headers:{get:()=>null},json:async()=>valid("BTC")};
 }});
 const reference={...stale,receivedAt:t-2500};
 await slow.sweep(["BTC"],new Map([["BTC",reference]]));
 assert.equal(slow.paperExecutionQuote("BTC",reference,t),null,
  "REST request latency above 700 ms must not be used for paper fills");
});
