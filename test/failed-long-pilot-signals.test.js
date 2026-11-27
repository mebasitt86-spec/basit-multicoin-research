import test from "node:test";
import assert from "node:assert/strict";
import {confirmedFailedLong,failedLongSignals} from "../src/failed-long-pilot-signals.js";
test("failed LONG pilot requires next closed bearish break; never blindly reverses",()=>{
 const p={low:100},b={open:101,high:101.2,low:98.8,close:99};
 assert.equal(confirmedFailedLong(p,b,1,1,"V4_TREND_RECLAIM_LONG"),true);
 assert.equal(confirmedFailedLong(p,{...b,close:100},1,1,"V4_TREND_RECLAIM_LONG"),false);
 assert.equal(confirmedFailedLong(p,b,1,1,"UNKNOWN"),false);
 assert.equal(confirmedFailedLong(p,b,1,-1,"V4_TREND_RECLAIM_SHORT"),false);
 assert.equal(confirmedFailedLong(p,b,.5,1,"V4_SWEEP_RECLAIM_LONG"),false);
});
test("failed LONG signals are causal and never emit LONG",()=>{
 const start=Date.UTC(2026,10,1),step=1800000;
 const b=Array.from({length:300},(_,i)=>{const c=100+i*.02+Math.sin(i/4);return {time:start+i*step,open:c+.1,close:c,high:c+.5,low:c-.5,volume:100};});
 const before=JSON.stringify(b),all=failedLongSignals(b),part=failedLongSignals(b.slice(0,250));
 assert.deepEqual(all.side.slice(0,250),part.side);
 assert.deepEqual(all.policies.slice(0,250),part.policies);
 assert.ok(all.side.every(x=>x===0||x===-1));assert.equal(JSON.stringify(b),before);
});
