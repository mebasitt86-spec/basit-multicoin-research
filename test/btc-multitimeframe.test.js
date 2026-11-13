import test from "node:test";
import assert from "node:assert/strict";
import {defaultCoinConfig} from "../src/config.js";
import {lastClosed4hIndex,btcOneHourSignals,evaluateBtcMultitimeframe,
 btcMultitimeframeTradeAudit,BTC_VARIANTS,BTC_EXITS} from "../src/btc-multitimeframe-research.js";
const DAY=86400000,base=Date.UTC(2026,10,14,16),hour=3600000;
function makeSeries(start,tf,n){
 let px=100;
 return Array.from({length:n},(_,i)=>{
  const next=Math.max(5,px+0.02+Math.sin(i*.19)*.18+Math.sin(i*.038)*.12);
  const bar={time:start+i*tf,open:px,close:next,
   high:Math.max(px,next)+.13,low:Math.min(px,next)-.13,volume:150+i%13};
  px=next;return bar;
 });
}
const hourBars=makeSeries(base-60*DAY,hour,1440);
const fourHour=makeSeries(base-240*DAY,4*hour,1440);
const profile={...defaultCoinConfig("BTC"),timeframe:"1h"};
test("4h trend confirmation never sees an unfinished 4h candle",()=>{
 const first=Date.UTC(2026,10,14,0);
 const bars=[{time:first},{time:first+4*hour},{time:first+8*hour}];
 assert.equal(lastClosed4hIndex(bars,first+hour),-1);
 assert.equal(lastClosed4hIndex(bars,first+4*hour),0);
 assert.equal(lastClosed4hIndex(bars,first+5*hour),0);
 assert.equal(lastClosed4hIndex(bars,first+8*hour),1);
});
test("every BTC candidate is strictly prefix-causal without any lookahead",()=>{
 for(const v of BTC_VARIANTS){
  const full=btcOneHourSignals(hourBars,fourHour,profile,v);
  const earlier=btcOneHourSignals(hourBars.slice(0,1050),fourHour,profile,v);
  assert.deepEqual(full.slice(0,1050),earlier);
  assert.ok(full.every(x=>[-1,0,1].includes(x)));
  assert.ok(full.slice(0,90).every(x=>x===0));
  const entryStart=hourBars[700].time;
  const later=btcOneHourSignals(hourBars,fourHour,profile,v,entryStart);
  assert.ok(later.slice(0,699).every(x=>x===0));
 }
});
test("BTC multitimeframe research keeps all six variants isolated with training-only selection",()=>{
 const original=JSON.stringify({hourBars,fourHour,profile});
 const out=evaluateBtcMultitimeframe(hourBars,fourHour,profile,{feeBps:10,slippageBps:5},
  {feeBps:10,slippageBps:15});
 assert.equal(out.candidates.length,BTC_VARIANTS.length*BTC_EXITS.length);
 assert.equal(out.baseline.variant,"BTC_BASE_1H_EMA21_55_PULLBACK");
 assert.equal(out.baseline.exitMode,"fixed");
 assert.equal(out.trainingSelectionOnly,true);
 assert.equal(out.autoPromotion,false);
 assert.equal(out.existingPaperLedgersModified,false);
 assert.equal(out.liveOrders,false);
 assert.ok(out.selectedOnTraining===null||BTC_VARIANTS.includes(out.selectedOnTraining.variant));
 assert.ok(out.candidates.every(c=>c.stress?.HOLDOUT));
 assert.equal(JSON.stringify({hourBars,fourHour,profile}),original);
});
test("every completed BTC audit trade reconciles with the same scenario metrics",()=>{
 const out=evaluateBtcMultitimeframe(hourBars,fourHour,profile);
 for(const model of [out.baseline,out.candidates.at(-1)]){
  const rows=btcMultitimeframeTradeAudit(hourBars,fourHour,profile,model.variant,model.exitMode);
  for(const [period,key] of [["TRAIN","train"],["REVIEW","review"],["HOLDOUT","holdout"]]){
   const tr=rows.filter(x=>x.period===period);
   assert.equal(tr.length,model[key].trades);
   assert.ok(Math.abs(tr.reduce((n,x)=>n+x.netPnL,0)-model[key].netPnl)<.0001);
  }
  assert.ok(rows.every(t=>t.simulated===true&&t.entryAt<=t.exitAt));
 }
});
