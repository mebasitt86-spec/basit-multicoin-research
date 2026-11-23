import test from "node:test";
import assert from "node:assert/strict";
import {selectiveReversalV3} from "../src/selective-reversal-v3.js";
const bars=(dir,n=100)=>Array.from({length:n},(_,i)=>{
 const close=dir==="UP"?100+i*1:dir==="DOWN"?200-i*1:100+0.01*Math.sin(i);
 return {time:Date.UTC(2026,10,1)+i*1800000,open:close+(dir==="DOWN"?0.2:-0.2),
  high:close+0.4,low:close-0.4,close,volume:100};});
test("V3 confirms an aligned LONG using only completed bullish candles",()=>{
 const b=bars("UP"),signals=Array(b.length).fill(0);signals.at(-1);signals[99]=1;
 const r=selectiveReversalV3(b,signals);
 assert.equal(r.signals[99],1);
 assert.equal(r.policies[99],"V3_KEEP_CONFIRMED_LONG");
 assert.equal(r.counts.kept,1);
});
test("V3 selectively reverses a LONG only after a strong confirmed bearish breakout",()=>{
 const b=bars("DOWN"),base=Array(b.length).fill(0);base[99]=1;
 const r=selectiveReversalV3(b,base);
 assert.equal(r.signals[99],-1);
 assert.equal(r.policies[99],"V3_SELECTIVE_REVERSE_LONG_TO_SHORT");
 assert.equal(r.counts.reversed,1);
});
test("V3 rejects contradictory SHORT when no bullish breakout is confirmed",()=>{
 const b=bars("UP");b[99]={...b[99],open:b[99].close+0.2};
 const base=Array(b.length).fill(0);base[99]=-1;
 const r=selectiveReversalV3(b,base);
 assert.equal(r.signals[99],0);
 assert.equal(r.counts.rejected,1);
});
test("V3 is prefix-causal and never changes source candles or past decisions",()=>{
 const b=bars("DOWN",101),base=Array(b.length).fill(0);
 base[99]=1;base[100]=1;
 const before=JSON.stringify([b,base]),all=selectiveReversalV3(b,base),
  prefix=selectiveReversalV3(b.slice(0,100),base.slice(0,100));
 assert.deepEqual(all.signals.slice(0,100),prefix.signals);
 assert.deepEqual(all.policies.slice(0,100),prefix.policies);
 assert.equal(JSON.stringify([b,base]),before);
});
test("V3 input validation rejects missing or invented signal series",()=>{
 assert.throws(()=>selectiveReversalV3(bars("UP"),[1]),/Invalid V3/);
 assert.throws(()=>selectiveReversalV3([], [2]),/Invalid V3/);
});
