import test from "node:test";
import assert from "node:assert/strict";
import {applySpotPaperEntry} from "../src/spot-paper-entry.js";
const tf=30*60000,close=Date.UTC(2026,10,13,10,0);
const p={coin:"BTC",timeframe:"30m",stopAtr:1.8,targetAtr:2.8,riskPct:.75,
 maxExposurePct:15,exitMode:"atr_trail",trailAtr:2.2,trailActivateR:1.5,maxHoldingBars:32};
const book=()=>({coin:"BTC",timeframe:"30m",realizedEquity:1000,position:null,
 pendingSignal:1,pendingSignalTime:close-tf,pendingSignalAtr:1,trades:[],events:[]});
const q=(bid=100,ask=100.1,at=close+1000)=>({coin:"BTC",symbol:"BTCUSDT",
 bid,ask,bidQty:100,askQty:100,spreadBps:(ask-bid)/((bid+ask)/2)*10000,receivedAt:at});
test("entry occurs only after finished signal candle using observed ask and fee",()=>{
 const b=book(),quote=q();
 const r=applySpotPaperEntry(b,quote,p,{feeBps:10,slippageBps:5},quote.receivedAt);
 assert.equal(r.changed,true);
 assert.ok(r.position.entry>quote.ask);
 assert.equal(r.position.entryTime,quote.receivedAt);
 assert.equal(r.position.entryBarTime,close);
 assert.ok(r.position.entryFee>0);
 assert.ok(r.position.stop<r.position.entry);
 assert.equal(r.book.pendingSignal,0);
 assert.equal(b.position,null);
 assert.equal(applySpotPaperEntry(r.book,quote,p,{},quote.receivedAt).changed,false);
});
test("short uses observed bid and stop above entry",()=>{
 const b=book();b.pendingSignal=-1;const quote=q();
 const r=applySpotPaperEntry(b,quote,p,{},quote.receivedAt);
 assert.equal(r.changed,true);
 assert.ok(r.position.entry<quote.bid);
 assert.ok(r.position.stop>r.position.entry);
 assert.ok(r.position.target<r.position.entry);
});
test("a closed-bar signal is never retrospectively entered",()=>{
 const b=book();
 assert.equal(applySpotPaperEntry(b,q(100,100.1,close-1),p,{},close-1).reason,"SIGNAL_CANDLE_STILL_OPEN");
 assert.equal(applySpotPaperEntry(b,q(100,100.1,close+tf),p,{},close+tf).reason,"SIGNAL_EXPIRED");
 b.pendingSignalAtr=null;
 assert.equal(applySpotPaperEntry(b,q(),p,{},close+1000).reason,"NO_VERIFIED_CLOSED_SIGNAL");
});
test("matching symbol, liquidity and spread are required",()=>{
 const b=book(),good=q(),tooWide=q(97,100),depth={...good,askQty:.00001};
 assert.equal(applySpotPaperEntry(b,{...good,coin:"ETH"},p,{},close+1000).reason,"QUOTE_SYMBOL_MISMATCH");
 assert.equal(applySpotPaperEntry(b,tooWide,p,{},close+1000).reason,"SPREAD_TOO_WIDE");
 assert.equal(applySpotPaperEntry(b,depth,p,{},close+1000).reason,"INSUFFICIENT_TOP_OF_BOOK_DEPTH");
 assert.equal(b.events.length,0);
});

import {advancePaper} from "../src/paper.js";
import {defaultCoinConfig} from "../src/config.js";
const t0=Date.UTC(2026,10,1);
function bars(n=183){
 return Array.from({length:n},(_,i)=>({time:t0+i*tf,open:100,high:101,low:99,close:100,volume:20}));
}
test("quote-driven paper scan never fabricates the previous candle-open entry",()=>{
 const b=bars(),profile=defaultCoinConfig("BTC");
 const first=advancePaper(null,b.slice(0,180),profile,{}, {quoteDrivenEntries:true}).book;
 first.pendingSignal=1;first.pendingSignalTime=b[179].time;first.pendingSignalAtr=1;
 const next=advancePaper(first,b.slice(0,181),profile,{}, {quoteDrivenEntries:true}).book;
 assert.equal(next.position,null);
 assert.equal(next.lastProcessedTime,b[180].time);
});
test("quote entry during a candle cannot be stopped by its pre-entry OHLC range",()=>{
 const b=bars(),profile=defaultCoinConfig("BTC");
 const first=advancePaper(null,b.slice(0,180),profile,{}, {quoteDrivenEntries:true}).book;
 b[180]={...b[180],high:105,low:95};
 first.position={side:1,qty:1,entry:100,entryFee:0.10,
   entryTime:b[180].time+60000,entryBarTime:b[180].time,
   stop:99,target:102,riskDistance:1,exitMode:"fixed",maxHoldingBars:32,
   entryQuoteSource:"OBSERVED_SPOT_BOOK"};
 const next=advancePaper(first,b.slice(0,181),profile,{}, {quoteDrivenEntries:true}).book;
 assert.ok(next.position);
 assert.equal(next.trades.length,0);
 assert.ok(next.events.some(e=>e.type==="ENTRY_BAR_OHLC_NOT_REPLAYED"));
 const after=advancePaper(next,b.slice(0,182),profile,{}, {quoteDrivenEntries:true}).book;
 assert.equal(after.position,null);
 assert.equal(after.trades[0].reason,"STOP_BAR_CLOSE_FALLBACK");
 assert.equal(after.trades[0].exitTime,new Date(b[181].time+tf).toISOString());
});

test("forward paper entry saves quote source, spread and local receipt age for future audit",()=>{
 const b=book(),quote=q(),at=quote.receivedAt+100;
 const out=applySpotPaperEntry(b,quote,p,{feeBps:10,slippageBps:5},at);
 assert.equal(out.changed,true);
 assert.equal(out.position.entryQuoteSource,"OBSERVED_SPOT_BOOK");
 assert.equal(out.position.entrySpreadBps,quote.spreadBps);
 assert.equal(out.position.entryQuoteAgeMs,100);
 assert.equal(b.position,null);
});


test("paper entry records REST fallback provenance without changing Spot-book identity",()=>{
 const b=book(),quote={...q(),source:"BINANCE_SPOT_REST_BOOK_TICKER",
  executionSource:"REST_FALLBACK",paperExecutionFallback:true,
  sourceTimestampVerified:false};
 const r=applySpotPaperEntry(b,quote,p,{feeBps:10,slippageBps:5},quote.receivedAt);
 assert.equal(r.changed,true);
 assert.equal(r.position.entryQuoteSource,"OBSERVED_SPOT_BOOK");
 assert.equal(r.position.entryQuoteTransport,"REST_FALLBACK");
 assert.equal(r.position.entryQuoteDataSource,"BINANCE_SPOT_REST_BOOK_TICKER");
 assert.equal(r.position.entryQuoteSourceTimestampVerified,false);
 assert.equal(r.book.events.at(-1).entryQuoteTransport,"REST_FALLBACK");
 assert.equal(b.position,null);
});


test("V4 expansion uses an exact 2R target from the actual stop distance",()=>{
 const b=book(),quote=q(),profile={...p,exitMode:"fixed",stopAtr:1.7,
  targetAtr:3.1,targetR:2,entryCohort:"V4_EXPANSION_TREND_SHORT_2R_PILOT"};
 const r=applySpotPaperEntry(b,quote,profile,{feeBps:10,slippageBps:5},quote.receivedAt);
 assert.equal(r.changed,true,JSON.stringify(r));
 const risk=Math.abs(r.position.entry-r.position.stop);
 const reward=Math.abs(r.position.target-r.position.entry);
 assert.ok(Math.abs(reward/risk-2)<1e-10);
 assert.equal(r.position.entryCohort,"V4_EXPANSION_TREND_SHORT_2R_PILOT");
 assert.ok(r.position.entryQuality.referenceRewardRisk>1.4,
  "the after-cost reference reward must still clear a meaningful R multiple");
});
