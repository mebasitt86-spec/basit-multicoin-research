import test from "node:test";
import assert from "node:assert/strict";
import {activeRegimeV4Signals} from "../src/active-regime-v4-signals.js";
import {ACTIVE_V4_COINS,ActiveRegimeV4Paper} from "../src/active-regime-v4-paper.js";
import {simulateV4OHLC,auditV4Coin} from "../scripts/v4-walkforward-audit.mjs";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
function synthetic(count=510){
 const begin=Date.UTC(2026,5,1);
 return Array.from({length:count},(_,i)=>{
  const close=150+i*.013+Math.sin(i/8)*1.6;
  return {time:begin+i*1800000,open:close-.07,
   high:close+.48,low:close-.51,close,volume:500+Math.sin(i/11)*52};
 });
}
test("V4 historical audit cannot create/modify saved paper ledger or fake completed trades",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v4-audit-isolate-"));
 try{
  const p=await new ActiveRegimeV4Paper(dir).init();
  const before=JSON.stringify(p.state);
  const b=synthetic();
  const row=auditV4Coin(b,p.state.profiles.BTC);
  assert.equal(JSON.stringify(p.state),before);
  assert.equal(row.coin,"BTC");
  assert.equal(row.candleCount,b.length);
  assert.equal(row.notLiveTradeEvidence,true);
  assert.equal(row.portfolioExposureNotModeled,true);
  assert.equal(row.spreadDepthUnobserved,true);
  assert.equal(row.fundingBorrowNotModeled,true);
  assert.equal(row.train.candles+row.review.candles+row.holdout.candles,b.length);
  assert.ok(row.train.exits>=0);
  assert.ok(row.stressHoldout.exits>=0);
  assert.equal(typeof row.historicalQualified,"boolean");
  assert.deepEqual(Object.keys(p.state.books).sort(),[...ACTIVE_V4_COINS].sort());
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("V4 walk-forward simulation excludes future data from earlier simulated trade outcomes",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v4-audit-future-"));
 try{
  const p=await new ActiveRegimeV4Paper(dir).init();
  const data=synthetic(),prev=JSON.stringify(data),profile=p.state.profiles.BTC;
  const short=simulateV4OHLC(data.slice(0,360),profile);
  const full=simulateV4OHLC(data,profile);
  const earlier=full.trades.filter(t=>t.exitBar<360);
  assert.deepEqual(earlier,short.trades.filter(t=>t.exitBar<360));
  assert.deepEqual(JSON.stringify(data),prev);
  assert.equal(short.noBrokerOrQuoteFills,true);
  assert.equal(full.quoteSpreadDepthNotModeled,true);
  assert.equal(full.portfolioConcurrencyNotModeled,true);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("untraded, low-sample historical periods cannot qualify an unproven candidate",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v4-audit-samples-"));
 try{
  const p=await new ActiveRegimeV4Paper(dir).init();
  const constant=Array.from({length:350},(_,i)=>({
    time:Date.UTC(2026,6,1)+i*1800000,open:100,high:100.1,
    low:99.9,close:100,volume:500}));
  const r=auditV4Coin(constant,p.state.profiles.BTC);
  assert.equal(r.historicalQualified,false);
  assert.equal(r.holdout.exits,0);
  assert.equal(r.review.exits,0);
  assert.equal(r.checks.holdoutSample,false);
 }finally{await rm(dir,{recursive:true,force:true});}
});
