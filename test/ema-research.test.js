import test from "node:test";
import assert from "node:assert/strict";
import {defaultCoinConfig,INTERVAL_MS} from "../src/config.js";
import {emaResearchSignals,evaluateEmaResearch,EMA_VARIANTS} from "../src/ema-research.js";
import {signalSeries} from "../src/strategy.js";
import {backtest} from "../src/backtest.js";

const start=Date.UTC(2026,0,1),tf="30m",step=INTERVAL_MS[tf];
function candles(count=1440){
 const bars=[];let prev=100;
 for(let i=0;i<count;i++){
  const next=Math.max(5,prev+0.035+Math.sin(i*.29)*.28+Math.sin(i*.073)*.18);
  bars.push({time:start+i*step,open:prev,high:Math.max(prev,next)+.15,
   low:Math.min(prev,next)-.15,close:next,volume:150+i%19});
  prev=next;
 }
 return bars;
}
const profile={...defaultCoinConfig("BTC"),timeframe:tf};
test("EMA signal hypotheses cannot observe a future candle or act on the signal bar",()=>{
 const bars=candles();
 for(const variant of EMA_VARIANTS){
  const full=emaResearchSignals(bars,tf,profile,variant);
  const prefix=emaResearchSignals(bars.slice(0,950),tf,profile,variant);
  assert.deepEqual(full.slice(0,950),prefix);
  assert.ok(full.every(x=>[-1,0,1].includes(x)));
  assert.ok(full.slice(0,250).every(x=>x===0));
  const eligibleAt=bars[900].time;
  const later=emaResearchSignals(bars,tf,profile,variant,eligibleAt);
  assert.ok(later.slice(0,899).every(x=>x===0));
 }
});
test("ordinary backtests unchanged by validated explicit identical signal arrays",()=>{
 const bars=candles(800),original=backtest(bars,tf,profile);
 const explicit=backtest(bars,tf,profile,{},{signals:signalSeries(bars,profile).signals});
 assert.deepEqual(original,explicit);
 assert.throws(()=>backtest(bars,tf,profile,{},{signals:[1]}),/Invalid research/);
 assert.throws(()=>backtest(bars,tf,profile,{},{signals:Array(bars.length).fill(2)}),/Invalid research/);
});
test("EMA comparison is six fixed models, no live modification or automatic promotion",()=>{
 const bars=candles(),snapshot=JSON.stringify(bars),pf=JSON.stringify(profile);
 const r=evaluateEmaResearch("BTC",tf,bars,profile);
 assert.equal(r.candidates.length,6);
 assert.equal(r.baseline.variant,"UNCHANGED_21_55_PULLBACK");
 assert.equal(r.selection,"TRAIN_ONLY_NO_HOLDOUT_SELECTION");
 assert.ok(r.trainingSelected===null||EMA_VARIANTS.includes(r.trainingSelected));
 assert.equal(r.autoPromotion,false);
 assert.equal(r.liveOrders,false);
 assert.equal(r.existingPaperLedgersModified,false);
 assert.ok(r.reviewStart<r.holdoutStart);
 for(const x of r.candidates){
  assert.equal(x.trainingScore===-Infinity||Number.isFinite(x.trainingScore),true);
  assert.ok(x.train.trades>=0&&x.review.trades>=0&&x.holdout.trades>=0);
  assert.ok(x.train.trades<=x.signals.train);
 }
 assert.equal(JSON.stringify(bars),snapshot);
 assert.equal(JSON.stringify(profile),pf);
});
test("EMA study refuses inadequate history, mismatched coin and unsupported variants",()=>{
 assert.throws(()=>evaluateEmaResearch("BTC",tf,candles(700),profile),/1100/);
 assert.throws(()=>evaluateEmaResearch("ETH",tf,candles(),profile),/mismatch/);
 assert.throws(()=>emaResearchSignals(candles(),tf,profile,"FAKE"),/Invalid EMA/);
});
