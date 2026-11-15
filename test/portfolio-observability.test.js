import test from "node:test";
import assert from "node:assert/strict";
import {defaultState} from "../src/config.js";
import {paperPortfolioSnapshot} from "../src/portfolio-observability.js";

test("portfolio read-only audit distinguishes open trail, fixed TP and pending setups",()=>{
 const s=defaultState(),now=Date.UTC(2026,10,13,14,0);
 s.paper.BTC={realizedEquity:1003,trades:[{netPnl:3}],lastScanAt:new Date(now-2000).toISOString(),
  position:{side:1,entry:100,stop:99,target:105,exitMode:"atr_trail",trailActive:true,entryTime:now-30000}};
 s.paper.ETH={realizedEquity:997,trades:[{netPnl:-3}],lastScanAt:new Date(now-5000).toISOString(),
  position:{side:-1,entry:100,stop:102,target:96,exitMode:"fixed",trailActive:false,entryTime:now-30000}};
 s.paper.SOL={realizedEquity:1000,trades:[],pendingSignal:1,pendingSignalTime:now-1800000};
 const before=JSON.stringify(s),x=paperPortfolioSnapshot(s,now);
 assert.equal(x.openCount,2);assert.equal(x.trailArmedCount,1);
 assert.equal(x.atrTrailPositions,1);assert.equal(x.pendingCount,1);
 assert.equal(x.closedTradeRecords,2);assert.equal(x.simulatedRealizedDelta,0);
 assert.equal(x.open.find(p=>p.coin==="BTC").targetActive,false);
 assert.equal(x.open.find(p=>p.coin==="ETH").targetActive,true);
 assert.equal(x.oldestRecordedScanAgeSeconds,5);
 assert.equal(x.activeMarkets,27); // default TON is enabled, SUI/NIGHT dedicated excluded
 assert.equal(JSON.stringify(s),before,"must not mutate positions, stops or trade history");
});
test("empty active ledgers do not fabricate trade history",()=>{
 const s=defaultState(),r=paperPortfolioSnapshot(s,Date.UTC(2026,10,13));
 assert.equal(r.existingLedgers,0);assert.equal(r.openCount,0);assert.equal(r.pendingCount,0);
 assert.equal(r.oldestRecordedScanAgeSeconds,null);assert.equal(r.paperOnly,true);
});

test("retired SUI Original records are preserved but never inflate active Original scanner totals",()=>{
 const s=defaultState(),now=Date.UTC(2026,10,15,17,0);
 s.paper.SUI={capital:1000,realizedEquity:800,trades:[
  {netPnl:-50},{netPnl:-60},{netPnl:-50},{netPnl:-40}],
  lastScanAt:new Date(now-114000000).toISOString(),position:null};
 s.paper.DOGE={capital:1000,realizedEquity:1002,trades:[{netPnl:2}],
  lastScanAt:new Date(now-120000).toISOString(),
  position:{side:1,entry:.2,stop:.19,target:.23,entryTime:now-300000}};
 const before=JSON.stringify(s);
 const audit=paperPortfolioSnapshot(s,now);
 assert.equal(audit.closedTradeRecords,1);
 assert.equal(audit.simulatedRealizedDelta,2);
 assert.equal(audit.openCount,1);
 assert.equal(audit.oldestRecordedScanAgeSeconds,120);
 assert.equal(audit.activeMarkets,27);
 assert.equal(JSON.stringify(s),before,"no old strategies, books or trades altered");
});
