import test from "node:test";
import assert from "node:assert/strict";
import {INTERVAL_MS,defaultCoinConfig} from "../src/config.js";
import {multifactorSignals,evaluateMultifactor,multifactorTradeAudit,FACTOR_FILTERS} from "../src/multifactor-research.js";
import {parseMultiOptions,timeframePlan} from "../scripts/multifactor-audit.mjs";
const STEP=INTERVAL_MS["1h"],START=Date.UTC(2026,0,1);
function bars(n=1440,scale=1){
 let p=100*scale;const result=[];
 for(let i=0;i<n;i++){
  const next=Math.max(2,p+scale*(.01+.12*Math.sin(i*.14)+.03*Math.sin(i*.023)));
  result.push({time:START+i*STEP,open:p,high:Math.max(p,next)+.15*scale,
   low:Math.min(p,next)-.15*scale,close:next,volume:100+i%27});
  p=next;
 }
 return result;
}
const p={...defaultCoinConfig("ETH"),timeframe:"1h"};
test("all six non-BTC multifactors are causal and never rewrite past signals",()=>{
 const full=bars(),btc=bars(1440,1.02);
 for(const filter of FACTOR_FILTERS){
  const a=multifactorSignals(full,"1h",p,filter,btc,"channel_breakout");
  const b=multifactorSignals(full.slice(0,1000),"1h",p,filter,btc.slice(0,1000),"channel_breakout");
  assert.deepEqual(a.signals.slice(0,1000),b.signals);
  assert.ok(a.signals.slice(0,260).every(x=>x===0));
  assert.ok(a.signals.every(x=>[-1,0,1].includes(x)));
  assert.ok(a.passed>=0);
 }
});
test("BTC confirmation rejects missing or unsynchronized 1h market evidence",()=>{
 const alt=bars();
 assert.throws(()=>multifactorSignals(alt,"1h",p,"BTC_TREND_1H"),/synchronized/);
 assert.throws(()=>multifactorSignals(alt,"1h",{...p,coin:"BTC"},"BTC_TREND_1H",bars()),/altcoin/);
 const shifted=bars().map(x=>({...x,time:x.time+STEP}));
 const a=multifactorSignals(alt,"1h",p,"BTC_TREND_1H",shifted).signals;
 const b=multifactorSignals(alt,"1h",p,"BTC_TREND_1H",bars()).signals;
 // Exact matching closed 1h timestamps are required; cannot use tomorrow's BTC candle.
 assert.equal(a.length,b.length);
 assert.ok(a.slice(0,260).every(x=>x===0));
});
test("multifactor research chooses training only, reports unchanged baseline, never auto promotes",()=>{
 const data=bars(),btc=bars(1440,1.2),snapshot=JSON.stringify(data);
 const report=evaluateMultifactor("ETH","1h",data,p,btc);
 assert.equal(report.candidateCount,28);
 assert.equal(report.selection,"TRAIN_ONLY");
 assert.equal(report.autoPromotion,false);
 assert.equal(report.currentPaperTradesUnchanged,true);
 assert.ok(report.candidates.some(c=>c.filter==="UNCHANGED"));
 assert.ok(report.candidates.some(c=>c.filter==="BTC_TREND_1H"));
 assert.ok(["UNQUALIFIED","HISTORICAL_CONSISTENCY_ONLY_FORWARD_PROOF_REQUIRED"].includes(report.historicalStatus));
 const baseline={strategy:"trend_pullback",filter:"UNCHANGED",exitMode:"fixed"};
 const trades=multifactorTradeAudit("ETH","1h",data,p,baseline,btc);
 const same=report.candidates.find(x=>x.strategy===baseline.strategy&&x.filter==="UNCHANGED"&&x.exitMode==="fixed");
 assert.equal(trades.filter(x=>x.period==="HOLDOUT").length,same.holdout.trades);
 assert.ok(Math.abs(trades.filter(x=>x.period==="HOLDOUT").reduce((a,x)=>a+x.netPnL,0)-same.holdout.netPnl)<.00001);
 assert.equal(JSON.stringify(data),snapshot);
});
test("multifactor timeframes respect calendar and metal symbols are excluded from Spot research",()=>{
 assert.deepEqual(parseMultiOptions([]).coins,["BTC"]);
 assert.throws(()=>parseMultiOptions(["--coins=XAU"]),/Spot/);
 assert.throws(()=>parseMultiOptions(["--coins=BTC,BTC"]),/unique/);
 const short=timeframePlan("1h",Date.UTC(2026,10,14,16));
 const long=timeframePlan("4h",Date.UTC(2026,10,14,16));
 assert.equal(short.days,60);
 assert.equal(long.days,240);
 assert.equal(short.range.endExclusive,long.range.endExclusive);
});
