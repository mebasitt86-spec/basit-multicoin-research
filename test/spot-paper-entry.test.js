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
