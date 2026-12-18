import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {ActiveRegimeV4Paper} from "../src/active-regime-v4-paper.js";
import {v4SignalFunnel} from "../src/v4-signal-funnel.js";
const stamp=Date.UTC(2026,10,25,7);
const signal=(side=-1)=>({coin:"LINK",position:null,
 pendingSignal:side,pendingSignalPolicy:side===-1?"V4_TREND_RECLAIM_SHORT":"V4_SWEEP_RECLAIM_LONG",
 pendingSignalTime:stamp-1800000,pendingSignalAtr:.04,realizedEquity:1000,
 trades:[],events:[]});
const make=(otherPositions=[])=>{
 const p=new ActiveRegimeV4Paper("/tmp/v4-admission-telemetry-test");
 p.state={books:{LINK:signal(),
  ...Object.fromEntries(otherPositions.map(([coin,side])=>[coin,{position:{side,entry:10,qty:1},events:[],trades:[]}]))},
  profiles:{LINK:{coin:"LINK",timeframe:"30m",stopAtr:1.7,targetAtr:3.1,riskPct:.15,maxExposurePct:5}}};
 return p;
};
const quote={coin:"LINK",symbol:"LINKUSDT",bid:10,ask:10.01,
 bidQty:100,askQty:100,spreadBps:10,receivedAt:stamp};
test("V4 same-direction occupancy is not a global quote-denial reason",async()=>{
 const p=make([["BTC",-1],["ETH",-1],["SOL",-1]]);
 const before=JSON.stringify(p.state);
 const r=await p.observedQuote("LINK",quote,{},stamp);
 assert.notEqual(r.reason,"V4_SAME_SIDE_CONCENTRATION_LIMIT");
 assert.equal(p.gateStats.get("LINK")?.counts?.V4_SAME_SIDE_CONCENTRATION_LIMIT,undefined);
 assert.equal(JSON.stringify(p.state),before,
  "Any unrelated risk/quote rejection must leave unrelated markets untouched");
});
test("V4 has no global four-position cap",async()=>{
 const p=make([["BTC",-1],["ETH",1],["SOL",1],["DOGE",-1]]);
 const before=JSON.stringify(p.state);
 const r=await p.observedQuote("LINK",quote,{},stamp);
 assert.notEqual(r.reason,"V4_PORTFOLIO_POSITION_LIMIT");
 assert.equal(p.gateStats.get("LINK")?.counts?.V4_PORTFOLIO_POSITION_LIMIT,undefined);
 assert.equal(JSON.stringify(p.state),before);
});
test("An idle coin with no saved signal does not create misleading missed-trade gate counts",async()=>{
 const p=make([["BTC",-1],["ETH",1],["SOL",1],["DOGE",-1]]);
 p.state.books.LINK.pendingSignal=0;
 const r=await p.observedQuote("LINK",quote,{},stamp);
 assert.equal(r.reason,"NO_VERIFIED_CLOSED_SIGNAL");
 assert.equal(p.gateStats.has("LINK"),false,
  "An idle quote must not become a fake signal rejection");
});
test("Forward summary includes saved policy trade results and quote attempts, excludes archived books",async()=>{
 const server=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 const ui=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8");
 assert.match(server,/summary\.savedV4ClosedPerformance=/);
 assert.match(server,/attribution\.retainedClosedCount/);
 assert.match(server,/summary\.quoteAdmissionDenialsSinceRestart=/);
 assert.match(server,/sampleQualifiedForProfitClaims/);
 assert.match(ui,/Quote checks rejected/);
});
