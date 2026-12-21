import test from "node:test";
import assert from "node:assert/strict";
import {v4DueClosedBoundary,V4_CANDLE_MS,V4_CLOSE_GRACE_MS} from "../src/v4-close-boundary.js";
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
