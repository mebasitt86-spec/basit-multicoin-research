import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {v4SignalFunnel} from "../src/v4-signal-funnel.js";
const t=(hh,mm=0)=>Date.UTC(2026,10,24,hh,mm);
const signal=(hh,mm,more={})=>({
 type:"CLOSED_BAR_SIGNAL",time:new Date(t(hh,mm)).toISOString(),
 signalPolicy:"V4_SWEEP_RECLAIM_LONG",side:"LONG",...more
});
test("Saved UNI repeated closed signal while position already open is not a second entry",()=>{
 const book={coin:"UNI",position:{side:1,entryTime:t(11,0)},trades:[],events:[
  signal(11,0,{positionAlreadyOpenAtClose:false}),
  {type:"PAPER_ENTRY",time:new Date(t(11,0)+9000).toISOString()},
  signal(12,0)]};
 const result=v4SignalFunnel({UNI:book},new Map(),null,t(12,30));
 assert.equal(result.total.signals,2);
 assert.equal(result.total.signalsWhilePositionOpen,1);
 assert.equal(result.total.signalsWithoutPositionAtClose,1);
 assert.equal(result.total.signalsOccupancyUnknown,0);
 assert.equal(result.total.paperEntries,1);
 assert.equal(result.total.unfilled,0);
 assert.equal(result.total.open,1);
 assert.equal(result.coins.UNI.last24h.signalsWhilePositionOpen,1);
 assert.equal(result.coins.UNI.latestSignal.alreadyInPositionAtClose,true);
 assert.equal(result.speculativeMissedTradeClaims,false);
});
test("Saved closed V4 trades can prove the coin was occupied during an earlier signal",()=>{
 const trades=[{coin:"BTC",entryTime:new Date(t(9,30)).toISOString(),
  exitTime:new Date(t(10,30)).toISOString(),netPnl:-.2}];
 const report=v4SignalFunnel({BTC:{trades,events:[signal(10,0)]}},null,null,t(11,0));
 assert.equal(report.total.signalsWhilePositionOpen,1);
 assert.equal(report.coins.BTC.latestSignal.alreadyInPositionAtClose,true);
 assert.equal(report.total.open,0);
});
test("A 300-trade retention boundary without explicit occupancy remains UNKNOWN",()=>{
 const history=Array.from({length:300},(_,i)=>({
  entryTime:new Date(t(10,0)+i*1000).toISOString(),
  exitTime:new Date(t(10,0)+i*1000+500).toISOString()
 }));
 const report=v4SignalFunnel({BTC:{trades:history,events:[signal(9,30)]}},null,null,t(11,0));
 assert.equal(report.total.signalsOccupancyUnknown,1);
 assert.equal(report.total.signalsWhilePositionOpen,0);
 assert.equal(report.total.signalsWithoutPositionAtClose,0);
});
test("Source event captures occupancy at close without altering quote entry or stop logic",async()=>{
 const paper=await readFile(new URL("../src/paper.js",import.meta.url),"utf8");
 const js=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8");
 const server=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.match(paper,/positionAlreadyOpenAtClose:!!book\.position/);
 assert.match(js,/Signals while coin occupied/);
 assert.match(js,/already had an open position \(not a new entry\)/);
 assert.match(server,/last24hSignalsDuringExistingPosition/);
 assert.doesNotMatch(js,/\/api\/paper\/original\/overview/);
});
