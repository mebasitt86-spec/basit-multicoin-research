import test from "node:test";
import assert from "node:assert/strict";
import {defaultCoinConfig} from "../src/config.js";
import {advancePaper} from "../src/paper.js";
import {selectiveReversalV3} from "../src/selective-reversal-v3.js";
const fixtures=()=>Array.from({length:100},(_,i)=>{
 const c=200-i;
 return {time:Date.UTC(2026,10,1)+i*1800000,open:c+0.2,
  high:c+0.4,low:c-0.4,close:c,volume:100};
});
test("V3 overlay creates only a future pending SHORT, never a retroactive fill",()=>{
 const bars=fixtures(),profile=defaultCoinConfig("BTC"),original=Array(bars.length).fill(0);
 original[99]=1;
 const v3=selectiveReversalV3(bars,original);
 const initial=JSON.stringify(bars);
 const result=advancePaper(null,bars,profile,{},{
  quoteDrivenEntries:true,signals:v3.signals,signalPolicies:v3.policies});
 assert.equal(result.newCandles,1);
 assert.equal(result.book.position,null);
 assert.equal(result.book.trades.length,0);
 assert.equal(result.book.pendingSignal,-1);
 assert.equal(result.book.pendingSignalPolicy,"V3_SELECTIVE_REVERSE_LONG_TO_SHORT");
 assert.ok(result.book.events.some(e=>e.type==="CLOSED_BAR_SIGNAL"&&
  e.signalPolicy==="V3_SELECTIVE_REVERSE_LONG_TO_SHORT"));
 assert.equal(JSON.stringify(bars),initial);
});
test("V3 overlay cannot erase existing position or saved completed trade",()=>{
 const bars=fixtures(),profile=defaultCoinConfig("BTC"),original=Array(bars.length).fill(0);
 original[99]=1;
 const v3=selectiveReversalV3(bars,original);
 const earlier={
  coin:"BTC",timeframe:"30m",capital:1000,realizedEquity:992,
  lastProcessedTime:bars[98].time,pendingSignal:0,
  position:{side:-1,qty:0.05,entry:110,entryFee:0.01,
    entryTime:bars[97].time,entryBarTime:bars[97].time,
    stop:125,target:90,exitMode:"fixed",riskDistance:15,maxHoldingBars:32},
  trades:[{coin:"BTC",netPnl:-8,exitTime:new Date(bars[95].time).toISOString()}],
  events:[]};
 const snapshot=JSON.stringify(earlier);
 const result=advancePaper(earlier,bars,profile,{},{
  quoteDrivenEntries:true,signals:v3.signals,signalPolicies:v3.policies});
 assert.deepEqual(result.book.trades,earlier.trades);
 assert.ok(result.book.position);
 assert.equal(result.book.position.entry,110);
 assert.equal(JSON.stringify(earlier),snapshot);
});
test("V3 refuses malformed signal-policy attribution",()=>{
 const b=fixtures(),p=defaultCoinConfig("BTC");
 assert.throws(()=>advancePaper(null,b,p,{},{
   quoteDrivenEntries:true,signalPolicies:["V3"]}),/Invalid selective signal attribution/);
});
