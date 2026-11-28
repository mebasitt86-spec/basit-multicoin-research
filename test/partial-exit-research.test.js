import test from "node:test";
import assert from "node:assert/strict";
import {replayExit,summarizePartialExits} from "../src/partial-exit-research.js";
const bars=(first,second)=>[first,second,...Array.from({length:30},()=>({open:99,high:99.5,low:98.5,close:99}))];
test("stop-first avoids optimistic partial exits within ambiguous candles",()=>{
 const b=bars({open:100,high:103,low:95,close:99},{open:99,high:99,low:98,close:98});
 const out=replayExit(b,0,100,2,1,.001,.0005,true);
 assert.equal(out.legs.length,1);assert.equal(out.legs[0].reason,"STOP");assert.equal(out.legs[0].fraction,1);
 assert.ok(out.pnl< -2);
});
test("partial exit uses exact fractions and only tightens stop on next candle",()=>{
 const b=bars({open:100,high:100,low:97.9,close:98},{open:100.2,high:100.4,low:97,close:98});
 const out=replayExit(b,0,100,2,1,.001,.0005,true);
 assert.deepEqual(out.legs.map(x=>x.reason),["TP1","TP2","STOP"]);
 assert.ok(Math.abs(out.legs.reduce((a,x)=>a+x.fraction,0)-1)<1e-9);
 assert.equal(out.legs[2].bar,1);assert.ok(out.legs[2].price>100.2);
 assert.ok(out.pnl>0);
});
test("fixed and scaled use full target, with smaller scaled profit when all targets hit",()=>{
 const b=bars({open:100,high:100.1,low:96,close:97},{open:97,high:97,low:96,close:96});
 const fixed=replayExit(b,0,100,2,1,.001,.0005,false);
 const partial=replayExit(b,0,100,2,1,.001,.0005,true);
 assert.equal(fixed.legs.length,1);assert.equal(partial.legs.length,3);
 assert.ok(fixed.pnl>partial.pnl);assert.equal(summarizePartialExits([{fixed,partial}]).qualifiedForTrading,false);
});
