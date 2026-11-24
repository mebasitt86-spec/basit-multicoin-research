import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {v4SignalFunnel,recordV4QuoteGate} from "../src/v4-signal-funnel.js";
test("V4 funnel counts only saved forward closed-bar signal, unfilled and actual entries",()=>{
 const now=Date.UTC(2026,10,24,12);
 const e=(type,minutes,more={})=>({type,
  time:new Date(now-minutes*60000).toISOString(),...more});
 const books={BTC:{coin:"BTC",pendingSignal:1,pendingSignalTime:now-1800000,
   pendingSignalPolicy:"V4_SWEEP_RECLAIM_LONG",position:null,events:[
    e("CLOSED_BAR_SIGNAL",30,{side:"LONG",signalPolicy:"V4_SWEEP_RECLAIM_LONG"}),
    e("CLOSED_SIGNAL_UNFILLED",20,{side:"SHORT"}),
    e("PAPER_ENTRY",15),e("PAPER_EXIT",10),
    e("CLOSED_BAR_SIGNAL",1500,{side:"LONG",signalPolicy:"V4_TREND_RECLAIM_LONG"}),
    e("PAPER_ENTRY",1500)]},
  ETH:null};
 const gates=new Map();
 recordV4QuoteGate(gates,"BTC","SPREAD_TOO_WIDE",now);
 recordV4QuoteGate(gates,"BTC","NO_VERIFIED_CLOSED_SIGNAL",now);
 recordV4QuoteGate(gates,"BTC","INSUFFICIENT_TOP_OF_BOOK_DEPTH",now);
 const q=new Map([["BTC",{receivedAt:now-100,spreadBps:1.23}]]);
 const z=v4SignalFunnel(books,gates,q,now);
 assert.equal(z.mode,"V4_SAVED_FORWARD_SIGNAL_FUNNEL");
 assert.equal(z.total.signals,1);
 assert.equal(z.total.unfilled,1);
 assert.equal(z.total.paperEntries,1);
 assert.equal(z.total.paperExits,1);
 assert.equal(z.total.pending,1);
 assert.equal(z.total.freshSpotQuotes,1);
 assert.equal(z.coins.BTC.quoteFresh,true);
 assert.equal(z.coins.BTC.latestSignal.policy,"V4_SWEEP_RECLAIM_LONG");
 assert.equal(z.coins.BTC.quoteDenials.SPREAD_TOO_WIDE,1);
 assert.equal(z.coins.BTC.quoteDenials.NO_VERIFIED_CLOSED_SIGNAL,undefined);
 assert.equal(z.coins.BTC.lastMeaningfulQuoteGate.reason,"INSUFFICIENT_TOP_OF_BOOK_DEPTH");
 assert.equal(z.coins.ETH.phase,"WAITING_FIRST_CLOSED_BAR");
 assert.equal(z.olderStrategiesIncluded,false);
 assert.equal(z.historicalBacktestSignalsIncluded,false);
 assert.equal(z.speculativeMissedTradeClaims,false);
});
test("funnel ignores old engine histories, malformed and future-dated records",()=>{
 const now=Date.UTC(2026,10,24,12);
 const z=v4SignalFunnel({LINK:{events:[
  {type:"CLOSED_BAR_SIGNAL",time:"invalid"},
  {type:"CLOSED_BAR_SIGNAL",time:new Date(now+600000).toISOString()},
  {type:"ARCHIVED_STRATEGY_TRADE",time:new Date(now).toISOString()},
  {type:"PAPER_EXIT",time:new Date(now).toISOString()}]}},new Map(),null,now);
 assert.equal(z.total.signals,0);
 assert.equal(z.total.paperExits,1);
 assert.equal(z.total.freshSpotQuotes,0);
});
test("V4 live UI renders actual forward signal funnel separately from historical research",async()=>{
 const html=await readFile(new URL("../public/active-v4.html",import.meta.url),"utf8");
 const js=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8");
 const src=await readFile(new URL("../src/active-regime-v4-paper.js",import.meta.url),"utf8");
 assert.match(html,/id="v4SignalFunnel"/);
 assert.match(js,/V4_SAVED_FORWARD_SIGNAL_FUNNEL/);
 assert.match(js,/renderV4SignalFunnel\(\)/);
 assert.match(src,/forwardSignalFunnel:v4SignalFunnel/);
 assert.match(src,/recordV4QuoteGate/);
 assert.match(js,/An unfilled window is not proof/);
});
