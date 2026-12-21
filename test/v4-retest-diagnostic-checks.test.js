import test from "node:test";
import assert from "node:assert/strict";
import {v4RetestSignals} from "../src/active-regime-v4-signals.js";

const step=1800000,start=Date.UTC(2026,11,15);
const fixture=(change={})=>{
 const bars=Array.from({length:170},(_,i)=>({time:start+i*step,open:101,high:102,low:100,close:100.5,volume:100}));
 bars[168]={...bars[168],open:101,close:99,low:98};
 bars[169]={...bars[169],high:100.1,open:100,close:99.7,low:99.5,volume:70,...change};
 return bars;
};
const model=(bars)=>{
 const i=bars.length-1,signals=Array(bars.length).fill(0),policies=Array(bars.length).fill("");
 signals[i-1]=-1;policies[i-1]="V4_TREND_RECLAIM_SHORT";
 const vol=bars[i].volume/100;
 return {signals,policies,atr:Array(bars.length).fill(1),minimumVolumeRatio:.75,
  latestDecision:{reason:vol<.75?"VOLATILITY_OR_VOLUME_GATE":"NO_TREND_RECLAIM_OR_SWEEP_SETUP",
   minimumVolumeRatio:.75,volumeVsMedian:vol,flags:{volumeTooLow:vol<.75}}};
};
const result=(change)=>v4RetestSignals(fixture(change),start,model);
test("raw 0.75 candidate fails but 0.5 retest volume passes and actual confirmation is unchanged",()=>{
 const r=result(),d=r.latestDecision;
 assert.equal(d.rawCandidateGate.minimumVolumeRatio,.75);
 assert.equal(d.rawCandidateGate.flags.volumeTooLow,true);
 assert.equal(d.retestDiagnostics.minimumVolumeRatio,.5);
 assert.equal(d.retestDiagnostics.volumeVsMedian,.7);
 assert.equal(d.retestDiagnostics.checks.volumePass,true);
 assert.equal(d.retestDiagnostics.status,"CONFIRMED");
 assert.deepEqual(d.retestDiagnostics.failedChecks,[]);
 assert.equal(r.signals.at(-1),-1);
});
test("a bearish retest with 0.708 volume fails only if it misses level, not raw volume",()=>{
 const r=result({volume:70.8,high:99.7,open:99.6,close:99.5,low:99.4}),d=r.latestDecision;
 assert.equal(d.rawCandidateGate.flags.volumeTooLow,true);
 assert.equal(d.retestDiagnostics.checks.volumePass,true);
 assert.ok(Math.abs(d.retestDiagnostics.highOffsetAtr+.3)<1e-10);
 assert.deepEqual(d.retestDiagnostics.failedChecks,["highReachedLevel"]);
 assert.equal(d.retestDiagnostics.status,"FAILED");
 assert.equal(r.signals.at(-1),0);
});
test("reports all failed confirmation conditions, including actual retest volume",()=>{
 const d=result({volume:49,high:102.5,open:99,close:100,low:98}).latestDecision;
 assert.deepEqual(d.retestDiagnostics.failedChecks,["highWithinUpperBand","closeBelowLevel","bearishCandle","rangeWithinLimit","volumePass"]);
 assert.equal(d.retestConfirmed,false);
});
test("missing prior short setup is explicit and never creates a signal",()=>{
 const b=fixture(),r=v4RetestSignals(b,start,bars=>{let raw=model(bars);raw.signals[168]=0;raw.policies[168]="";return raw;});
 assert.equal(r.latestDecision.retestDiagnostics.status,"NO_VALID_PRIOR_SHORT_SETUP");
 assert.equal(r.latestDecision.retestDiagnostics.checks,null);
 assert.equal(r.signals.at(-1),0);
});
