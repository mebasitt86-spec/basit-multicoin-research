import test from "node:test";
import assert from "node:assert/strict";
import {goldSweepConfirm} from "../src/gold-sweep-challenger.js";
import {GOLD_FUNNEL_STAGES,goldRegimeSnapshot,auditGoldSweepCandidate,
 recordGoldSignalAudit,emptyGoldSignalAudit,reviewRecentGoldCandleFunnel} from "../src/gold-signal-funnel.js";
import {GoldSweepForwardPaper} from "../src/gold-forward-paper.js";
import {mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
const M=1800000,T=Date.parse("2026-11-17T14:00:00Z");
function example(){
 const v=Array.from({length:80},(_,i)=>({t:T-(80-i)*M,
  o:3868,h:3871,l:3859,c:3867,v:500}));
 v[78]={t:T-2*M,o:3867,h:3870.71,l:3859.51,c:3864.09,v:12196.969};
 v[79]={t:T-M,o:3864.07,h:3864.07,l:3842.81,c:3857.21,v:28711.643};
 v.push({t:T,o:3857.21,h:3870.19,l:3856.88,c:3867.73,v:22368.569});
 return v;
}
test("auditor agrees with existing proven candle algorithm; no future-candle data",()=>{
 const bars=example(),rule=goldSweepConfirm(bars),audit=auditGoldSweepCandidate(bars);
 assert.equal(rule.side,"LONG");
 assert.equal(audit.stage,"QUALIFIED");
 assert.equal(audit.side,rule.side);
 assert.equal(audit.accepted,true);
 assert.equal(audit.orderBookObserved,false);
 assert.equal(audit.realOrders,false);
 const before=auditGoldSweepCandidate(bars.slice(0,-1));
 assert.notEqual(before.stage,"QUALIFIED");
 assert.deepEqual(auditGoldSweepCandidate(bars),audit);
});
test("differentiates sweep, rejection, no confirmation and unusable timestamps",()=>{
 const bars=example();
 const noSweep=example();noSweep[79].l=3859.75;noSweep[79].c=3861.5;
 assert.equal(auditGoldSweepCandidate(noSweep).stage,"NO_SWEEP");
 const noConfirm=example();noConfirm[80].c=3858;
 assert.equal(auditGoldSweepCandidate(noConfirm).stage,"NO_CONFIRMATION");
 const broken=example();broken[80].t+=61000;
 assert.equal(auditGoldSweepCandidate(broken).stage,"UNUSABLE_CANDLES");
 assert.ok(GOLD_FUNNEL_STAGES.includes(auditGoldSweepCandidate(bars).stage));
});
test("regime is descriptive and has no permission to open a paper position",()=>{
 const r=goldRegimeSnapshot(example());
 assert.ok(r);
 assert.ok(["STRONG_BEARISH","STRONG_BULLISH","MIXED_TREND"].includes(r.mode));
 assert.equal(r.signalPermission,false);
 assert.ok(r.atr>0);
});
test("forward audit counts exactly once per accepted closed bar and survives duplicate kline",async()=>{
 let now=T+M+1000;
 const folder=await mkdtemp(join(tmpdir(),"xau-audit-"));
 const e=await new GoldSweepForwardPaper(folder,{clock:()=>now}).init();
 const bars=example();e.bars=bars.slice(0,-1);
 e.state.lastBar=bars.at(-2).t;
 assert.equal(e.acceptClosedBar(bars.at(-1)),true);
 assert.equal(e.state.signalAudit.processed,1);
 assert.equal(e.state.signalAudit.stages.QUALIFIED,1);
 assert.equal(e.acceptClosedBar(bars.at(-1)),false);
 assert.equal(e.state.signalAudit.processed,1);
 const snap=e.snapshot();
 assert.equal(snap.lastSignalDecision.stage,"QUALIFIED");
 assert.equal(snap.signalAudit.processed,1);
 assert.equal(snap.realOrders,false);
 await e.persist();
 const recovered=await new GoldSweepForwardPaper(folder,{clock:()=>now}).init();
 assert.equal(recovered.state.signalAudit.processed,1);
 assert.equal(recovered.state.signalAudit.stages.QUALIFIED,1);
});
test("funnel accumulator is bounded and does not modify caller object",()=>{
 const original=emptyGoldSignalAudit();let cur=original;
 for(let i=0;i<60;i++)cur=recordGoldSignalAudit(cur,{
  stage:i%2?"NO_CONFIRMATION":"NO_SWEEP",side:"SHORT",
  candleAt:new Date(T+i*M).toISOString()});
 assert.equal(cur.processed,60);
 assert.equal(cur.stages.NO_CONFIRMATION,30);
 assert.equal(cur.stages.NO_SWEEP,30);
 assert.equal(cur.recent.length,24);
 assert.equal(original.processed,0);
});

test("historical candle attribution does not backfill or count invented paper trades",()=>{
 const bars=example(),review=reviewRecentGoldCandleFunnel(bars,160);
 assert.equal(review.paperTradesCreated,0);
 assert.equal(review.notPerformance,true);
 assert.equal(review.candles,2);
 assert.equal(review.stages.QUALIFIED,1);
 assert.ok(review.recent.some(x=>x.stage==="QUALIFIED"));
 assert.equal(review.realOrders,false);
 const fresh=reviewRecentGoldCandleFunnel(bars.slice(0,-1),160);
 assert.equal(fresh.stages.QUALIFIED,0);
});
test("large negative 20/50 EMA gap yields bearish descriptive market regime",()=>{
 const bars=Array.from({length:100},(_,i)=>{
  const price=4150-i*4;
  return {t:T-(100-i)*M,o:price+1,h:price+3,l:price-3,c:price,v:1000};
 });
 const regime=goldRegimeSnapshot(bars);
 assert.equal(regime.mode,"STRONG_BEARISH");
 assert.ok(regime.emaGapAtr<-1);
 assert.equal(regime.signalPermission,false);
});
