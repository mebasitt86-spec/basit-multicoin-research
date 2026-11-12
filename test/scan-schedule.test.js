import test from "node:test";
import assert from "node:assert/strict";
import {validateScanMinutes,hasUnprocessedClosedBar} from "../src/scan-schedule.js";

test("scheduler permits one minute but rejects impossible or too frequent settings",()=>{
  assert.equal(validateScanMinutes("1"),1);
  assert.equal(validateScanMinutes("15"),15);
  assert.equal(validateScanMinutes(1440),1440);
  for(const invalid of [0,-1,.5,1441,"abc",""])assert.throws(()=>validateScanMinutes(invalid),/1 to 1440/);
});

test("15-minute bars are not rescanned before their next close",()=>{
  const step=15*60000,previous=Date.UTC(2026,10,12,12,0,0);
  assert.equal(hasUnprocessedClosedBar(previous,"15m",previous+step-1),false);
  assert.equal(hasUnprocessedClosedBar(previous,"15m",previous+step),false,"the next candle has only opened");
  assert.equal(hasUnprocessedClosedBar(previous,"15m",previous+2*step),true,"the next candle has completed");
  assert.equal(hasUnprocessedClosedBar(previous+step,"15m",previous+2*step+2*60000),false);
});

test("timeframes preserve their own close boundaries and historical gaps remain detectable",()=>{
  const prior=Date.UTC(2026,10,12,12,0,0);
  assert.equal(hasUnprocessedClosedBar(prior,"30m",prior+20*60000),false);
  assert.equal(hasUnprocessedClosedBar(prior,"30m",prior+60*60000),true);
  assert.equal(hasUnprocessedClosedBar(prior,"1h",prior+60*60000),false);
  assert.equal(hasUnprocessedClosedBar(null,"4h",prior),true);
  assert.throws(()=>hasUnprocessedClosedBar("invalid","15m",prior),/Invalid saved/);
});
