import test from "node:test";
import assert from "node:assert/strict";
import {activeRegimeV4Signals} from "../src/active-regime-v4-signals.js";

const bars=()=>Array.from({length:200},(_,i)=>({
 time:Date.UTC(2026,10,1)+i*1800000,open:100,high:100.2,low:99.8,close:100,volume:100
}));
test("V4 explains large-range rejection without changing the raw signal",()=>{
 const b=bars();
 b[199]={...b[199],high:100.2,low:95,close:95.1,volume:1000};
 const s=activeRegimeV4Signals(b);
 assert.equal(s.signals.at(-1),0);
 assert.equal(s.latestDecision.reason,"VOLATILITY_OR_VOLUME_GATE");
 assert.equal(s.latestDecision.flags.rangeTooLarge,true);
 assert.equal(s.latestDecision.flags.volumeTooLow,false);
 assert.equal(s.latestDecision.side,0);
 assert.ok(s.latestDecision.rangeAtr>2.65);
});
test("V4 distinguishes absence of setup from volatility rejection",()=>{
 const s=activeRegimeV4Signals(bars());
 assert.equal(s.latestDecision.reason,"NO_TREND_RECLAIM_OR_SWEEP_SETUP");
 assert.equal(s.latestDecision.side,s.signals.at(-1));
 assert.equal(s.latestDecision.pullbackShort,false);
 assert.equal(s.latestDecision.reclaimShort,false);
});
