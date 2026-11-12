import test from "node:test";
import assert from "node:assert/strict";
import {trailingUpdateEvent} from "../src/trailing-audit.js";
import {exitDecision,updateTrailAfterClose} from "../src/exits.js";

const t=Date.UTC(2026,10,13,12,0),tf=1800000;
test("long trailing stop improves only after candle closes and is eligible on NEXT bar",()=>{
  const p={side:1,entry:100,stop:98,target:105,exitMode:"atr_trail",
    trailActive:false,riskDistance:2,trailAtr:1,trailActivateR:1};
  const closed={time:t,open:102,high:105,low:103,close:104};
  assert.equal(exitDecision(p,closed),null,"original stop does not trigger");
  const prior=p.stop;
  updateTrailAfterClose(p,closed,1,{});
  const e=trailingUpdateEvent(p,prior,t,tf);
  assert.equal(p.trailActive,true);
  assert.equal(e.side,"LONG");
  assert.equal(e.previousStop,98);
  assert.ok(e.newStop>98);
  assert.equal(e.effectiveFrom,new Date(t+tf).toISOString());
  const next={time:t+tf,open:104,high:104.5,low:103,close:103.5};
  assert.equal(exitDecision(p,next)?.reason,"TRAIL_STOP");
});
test("short trailing stop only moves down, never raises risk",()=>{
  const p={side:-1,entry:100,stop:102,target:96,exitMode:"atr_trail",
    trailActive:false,riskDistance:2,trailAtr:1,trailActivateR:1};
  const bar={time:t,open:98,high:98,low:95,close:96};
  updateTrailAfterClose(p,bar,1,{});
  const improved=trailingUpdateEvent(p,102,t,tf);
  assert.equal(improved.side,"SHORT");assert.ok(p.stop<102);
  const previous=p.stop;
  updateTrailAfterClose(p,{time:t+tf,open:99,high:99,low:97,close:98},1,{});
  assert.equal(p.stop,previous,"trailing stop must never become worse");
  assert.equal(trailingUpdateEvent(p,previous,t+tf,tf),null);
});
test("fixed exit, unchanged stop, invalid clock and unarmed trail do not claim updates",()=>{
 const p={side:1,stop:100,exitMode:"fixed",trailActive:true};
 assert.equal(trailingUpdateEvent(p,99,t,tf),null);
 p.exitMode="atr_trail";p.trailActive=false;
 assert.equal(trailingUpdateEvent(p,99,t,tf),null);
 p.trailActive=true;
 assert.equal(trailingUpdateEvent(p,100,t,tf),null);
 assert.equal(trailingUpdateEvent(p,99,t,-1),null);
});
