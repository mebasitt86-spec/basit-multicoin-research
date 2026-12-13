import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {atr,ema} from "../src/indicators.js";
import {ActiveRegimeV4Paper} from "../src/active-regime-v4-paper.js";
import {
 activeRegimeV4Signals,v4RetestSignals,
 v4TrendShortVolumeFrequencyCanary,
 V4_DEFAULT_MINIMUM_VOLUME_RATIO,V4_TREND_SHORT_VOLUME_FREQUENCY_CANARY
} from "../src/active-regime-v4-signals.js";
import {
 v4SweepShortQualityShadowEvidence,V4_SWEEP_SHORT_QUALITY_SHADOW
} from "../src/v4-sweep-short-quality-shadow.js";

const STEP=1800000;
function shortRetestFixture(){
 const bars=Array.from({length:200},(_,i)=>{
  const close=120-.05*i+.2*Math.sin(i*.9)+.1*Math.sin(i*.23);
  const open=close+.1;
  return {time:Date.UTC(2026,10,1)+i*STEP,
   open,high:close+.3,low:close-.2,close,volume:100};
 });
 const fast=ema(bars.map(x=>x.close),21),vol=atr(bars,14);
 const level=bars[197].low;
 bars[197]={...bars[197],high:fast[197]+.05*vol[197],
  open:bars[197].close-.2};
 bars[198]={...bars[198],open:level+.1,
  close:level-.2*vol[198],high:level+.25,
  low:level-.2*vol[198]-.2,volume:60};
 const revisedAtr=atr(bars,14);
 bars[199]={...bars[199],
  high:level+.1*revisedAtr[198],
  open:level-.08*revisedAtr[198],
  close:level-.2*revisedAtr[198],
  low:level-.3*revisedAtr[198]};
 return bars;
}

test("V4 production volume threshold remains 0.75 by default",()=>{
 const bars=shortRetestFixture();
 const before=JSON.stringify(bars);
 const implicit=activeRegimeV4Signals(bars);
 const explicit=activeRegimeV4Signals(bars,{minimumVolumeRatio:.75});
 assert.deepEqual(implicit.signals,explicit.signals);
 assert.deepEqual(implicit.policies,explicit.policies);
 assert.equal(implicit.minimumVolumeRatio,V4_DEFAULT_MINIMUM_VOLUME_RATIO);
 assert.equal(explicit.minimumVolumeRatio,.75);
 assert.equal(JSON.stringify(bars),before);
});

test("0.60 shadow canary detects an extra trend-short retest without changing baseline",()=>{
 const bars=shortRetestFixture(),before=JSON.stringify(bars);
 const revisionAt=bars.at(-1).time;
 const baseline=v4RetestSignals(bars,revisionAt);
 const result=v4TrendShortVolumeFrequencyCanary(bars,revisionAt,baseline);
 assert.equal(result.id,V4_TREND_SHORT_VOLUME_FREQUENCY_CANARY.id);
 assert.equal(result.baselineMinimumVolumeRatio,.75);
 assert.equal(result.candidateMinimumVolumeRatio,.60);
 assert.equal(result.baseline.side,0);
 assert.equal(result.candidate.side,-1);
 assert.equal(result.candidate.policy,"V4_TREND_RECLAIM_SHORT");
 assert.equal(result.additionalTrendShortSetup,true);
 assert.equal(result.priorSetupVolumeVsMedian,.60);
 assert.equal(result.priorSetupVolumeInRelaxedBand,true);
 assert.equal(result.mode,"SHADOW_CURRENT_CLOSED_BAR_ONLY");
 assert.equal(result.changesActiveSignals,false);
 assert.equal(result.createsTrades,false);
 assert.equal(result.modifiesLedgers,false);
 assert.equal(result.historyReplay,false);
 assert.equal(result.realOrders,false);
 assert.equal(JSON.stringify(bars),before);
});

test("V4 scan reports the 0.60 canary but saves only the unchanged 0.75 baseline",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v4-volume-frequency-canary-"));
 try{
  const bars=shortRetestFixture();
  const engine=await new ActiveRegimeV4Paper(dir,{retestEntries:true}).init();
  engine.state.entryRevisionAt=bars.at(-1).time;
  const now=bars.at(-1).time+STEP;
  const result=await engine.scan("BTC",bars,{},now);
  assert.equal(result.frequencyCanary.additionalTrendShortSetup,true);
  const saved=engine.state.books.BTC;
  assert.equal(saved.pendingSignal,0);
  assert.equal(saved.position,null);
  assert.equal(saved.trades.length,0);
  assert.equal(saved.events.some(x=>x.type==="CLOSED_BAR_SIGNAL"),false);
 }finally{
  await rm(dir,{recursive:true,force:true});
 }
});


function sweepQualityFixture(retestVolume=60){
 const bars=Array.from({length:200},(_,i)=>({
  time:Date.UTC(2026,10,1)+i*STEP,
  open:100,high:101,low:99,close:100,volume:100
 }));
 bars[198]={...bars[198],open:99,high:104,low:98,close:99,volume:100};
 bars[199]={...bars[199],open:101,high:102,low:98,close:99,volume:retestVolume};
 const signals=Array(200).fill(0),policies=Array(200).fill("");
 signals[199]=-1;policies[199]="V4_SWEEP_RECLAIM_SHORT";
 const result={
  signals,policies,atr:Array(200).fill(2),
  latestDecision:{priorSetupPolicy:"V4_SWEEP_RECLAIM_SHORT",
   retestConfirmed:true,retestLevel:100}
 };
 return {bars,result};
}

test("V4 sweep-short 0.75 retest-volume quality candidate is shadow-only",()=>{
 const {bars,result}=sweepQualityFixture(60),before=JSON.stringify(bars);
 const evidence=v4SweepShortQualityShadowEvidence(bars,result);
 assert.equal(evidence.id,V4_SWEEP_SHORT_QUALITY_SHADOW.id);
 assert.equal(evidence.baselineMinimumRetestVolumeRatio,.5);
 assert.equal(evidence.candidateMinimumRetestVolumeRatio,.75);
 assert.equal(evidence.retestVolumeVsMedian,.6);
 assert.equal(evidence.candidatePass,false);
 assert.equal(evidence.candidateDecision,"WOULD_FILTER_BELOW_075_RETEST_VOLUME");
 assert.equal(evidence.setupUpperWickFromCloseFraction,.8333);
 assert.equal(evidence.changesActiveSignals,false);
 assert.equal(evidence.createsTrades,false);
 assert.equal(evidence.modifiesLedgers,false);
 assert.equal(evidence.realOrders,false);
 assert.equal(JSON.stringify(bars),before);
});

test("V4 sweep-short 0.75 candidate passes a high-volume retest without altering baseline",()=>{
 const {bars,result}=sweepQualityFixture(90);
 const evidence=v4SweepShortQualityShadowEvidence(bars,result);
 assert.equal(evidence.retestVolumeVsMedian,.9);
 assert.equal(evidence.candidatePass,true);
 assert.equal(evidence.candidateDecision,"WOULD_PASS_075_RETEST_VOLUME");
 assert.equal(result.signals.at(-1),-1);
 assert.equal(result.policies.at(-1),"V4_SWEEP_RECLAIM_SHORT");
});

test("V4 sweep quality report keeps old untagged outcomes separate",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v4-sweep-quality-shadow-"));
 try{
  const engine=await new ActiveRegimeV4Paper(dir,{retestEntries:true}).init();
  const base={coin:"BTC",signalPolicy:"V4_SWEEP_RECLAIM_SHORT"};
  engine.state.books.BTC={coin:"BTC",timeframe:"30m",trades:[
   {...base,netPnl:1,sweepShortQualityShadow:{id:V4_SWEEP_SHORT_QUALITY_SHADOW.id,candidatePass:true}},
   {...base,netPnl:-.5,sweepShortQualityShadow:{id:V4_SWEEP_SHORT_QUALITY_SHADOW.id,candidatePass:false}},
   {...base,netPnl:-.2}
  ]};
  const report=engine.sweepShortQualityShadowReport();
  assert.equal(report.actualForwardSweepShortClosed,3);
  assert.equal(report.taggedForwardClosed,2);
  assert.equal(report.unclassifiedForwardClosed,1);
  assert.equal(report.candidatePass.closed,1);
  assert.equal(report.candidatePass.netUSDT,1);
  assert.equal(report.candidateWouldFilter.closed,1);
  assert.equal(report.candidateWouldFilter.netUSDT,-.5);
  assert.equal(report.changesActiveSignals,false);
  assert.equal(report.createsTrades,false);
  assert.equal(report.realOrders,false);
 }finally{
  await rm(dir,{recursive:true,force:true});
 }
});
