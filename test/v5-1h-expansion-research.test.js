import test from "node:test";
import assert from "node:assert/strict";
import {v5ExpansionSignals,simulateV5OHLC,v5ResearchAudit,V5_PROFILE} from "../src/v5-1h-expansion-research.js";
function bars(count=650){
 const time=Date.UTC(2026,1,1),out=[];
 for(let i=0;i<count;i++){
  const close=100+i*.02+Math.sin(i/9)*1.4;
  out.push({time:time+i*3600000,open:close-.15,
   high:close+.65,low:close-.61,close,volume:500+Math.sin(i/5)*80});
 }
 return out;
}
test("V5 1h research emits only close-confirmed causal signals with no mutations",()=>{
 const a=bars(),before=JSON.stringify(a);
 const s=v5ExpansionSignals(a);
 assert.equal(s.side.length,a.length);
 assert.deepEqual(s.side.slice(0,215),Array(215).fill(0));
 assert.equal(s.closedBarsOnly,true);
 assert.equal(s.noLookahead,true);
 assert.equal(s.forwardPaperEntriesCreated,false);
 assert.deepEqual(JSON.stringify(a),before);
 for(const dir of s.side)assert.ok([-1,0,1].includes(dir));
});
test("V5 research is causal: extending historical data cannot rewrite completed earlier trades",()=>{
 const a=bars(),c=simulateV5OHLC(a.slice(0,420)),f=simulateV5OHLC(a);
 assert.deepEqual(c.trades.filter(x=>x.exitIndex<420),f.trades.filter(x=>x.exitIndex<420));
 assert.equal(c.neverTreatedAsSavedForwardPaper,true);
 assert.equal(f.fundingBorrowAndSpreadDepthNotModeled,true);
 assert.equal(f.singleCoinHistoricalNoPortfolioContention,true);
 assert.equal(V5_PROFILE.timeframe,"1h");
});
test("V5 results are not auto-promoted; no low-sample or negative research qualifies",()=>{
 const a=bars();
 const report=v5ResearchAudit(a);
 assert.equal(report.noPaperLedgerMutation,true);
 assert.equal(report.noBrokerOrders,true);
 assert.equal(report.notProvenProfitable,true);
 assert.equal(report.train.exits>=0,true);
 assert.equal(report.qualified,false);
 assert.equal(report.historicalReviewIsModelDevelopmentData,true);
 assert.equal(report.train.exits+report.review.exits+report.holdout.exits<=
   simulateV5OHLC(a).trades.length,true);
});
test("V5 input rejects incomplete 1h bars and fake 30m cadence",()=>{
 const a=bars(),bad=structuredClone(a);
 bad[221].time+=1800000;
 assert.throws(()=>simulateV5OHLC(bad),/Missing 1h candle|timestamps/);
 const none=bars(225);
 assert.throws(()=>v5ExpansionSignals(none),/230 completed/);
});
