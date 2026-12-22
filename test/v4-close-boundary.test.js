import test from "node:test";
import assert from "node:assert/strict";
import {v4DueClosedBoundary,V4_CANDLE_MS,V4_CLOSE_GRACE_MS,bitgetGoldBoundaryAttempt} from "../src/v4-close-boundary.js";
const t=Date.UTC(2026,11,21,9,0,0),last=t-V4_CANDLE_MS;
test("boundary waits for closed candle publication grace",()=>{
  assert.equal(v4DueClosedBoundary(t-1,last),null);
  assert.equal(v4DueClosedBoundary(t+V4_CLOSE_GRACE_MS-1,last),null);
  assert.equal(v4DueClosedBoundary(t+V4_CLOSE_GRACE_MS,last),t);
});
test("one trigger per boundary; recovery skips previously missed timer ticks",()=>{
  assert.equal(v4DueClosedBoundary(t+10000,t),null);
  assert.equal(v4DueClosedBoundary(t+V4_CANDLE_MS+V4_CLOSE_GRACE_MS,t),t+V4_CANDLE_MS);
  assert.equal(v4DueClosedBoundary(t+3*V4_CANDLE_MS+10000,t),t+3*V4_CANDLE_MS);
  assert.equal(v4DueClosedBoundary(NaN,t),null);
});

test("gold runs only after publication grace and only for the next consecutive bar",()=>{
 const previousBar=t-2*V4_CANDLE_MS;
 assert.equal(bitgetGoldBoundaryAttempt(t+2499,previousBar),null);
 assert.deepEqual(bitgetGoldBoundaryAttempt(t+2500,previousBar),{boundary:t,attempts:1,at:t+2500});
 assert.equal(bitgetGoldBoundaryAttempt(t+3000,t-V4_CANDLE_MS),null,"already processed");
 assert.equal(bitgetGoldBoundaryAttempt(t+3000,t-3*V4_CANDLE_MS),null,"no catchup or replay");
 assert.equal(bitgetGoldBoundaryAttempt(t+3000,null),null,"normal probe establishes baseline");
 assert.equal(bitgetGoldBoundaryAttempt(t+45001,previousBar),null,"normal periodic probe remains fallback");
});
test("gold bounded retry only after six seconds and max three per boundary",()=>{
 const previousBar=t-2*V4_CANDLE_MS;
 const a=bitgetGoldBoundaryAttempt(t+2500,previousBar);
 assert.equal(bitgetGoldBoundaryAttempt(t+8499,previousBar,a),null);
 const b=bitgetGoldBoundaryAttempt(t+8500,previousBar,a);
 const c=bitgetGoldBoundaryAttempt(t+14500,previousBar,b);
 assert.equal(c.attempts,3);
 assert.equal(bitgetGoldBoundaryAttempt(t+20500,previousBar,c),null);
 assert.equal(bitgetGoldBoundaryAttempt(t+V4_CANDLE_MS+2500,t-V4_CANDLE_MS,c).attempts,1);
});
