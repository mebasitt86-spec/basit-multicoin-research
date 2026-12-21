import test from "node:test";
import assert from "node:assert/strict";
import {feeAdjustedBreakEven,initialSwingTrigger,updateProtectiveStop,frozenSwingTargetsAtClose} from "../src/gold-structural-exit-research.js";
const M=60000,fee=.0006,exec=.0003;
test("fee-adjusted break even models both sides including exit slippage",()=>{
 for(const s of [1,-1]){const entry=100,raw=feeAdjustedBreakEven(entry,s,fee,exec),fill=raw*(1-s*exec);
 assert.ok(Math.abs(s*(fill-entry)-fee*(entry+fill))<1e-10);}
});
test("structural stop waits for closed break, not intrabar wick, and never loosens",()=>{
 const p={side:1,entry:100,stop:99,at:0,initialRiskDistance:1,swingTrigger:102,trailDone:false};
 assert.equal(updateProtectiveStop(p,{t:0,c:104},fee,exec,"CONFIRMED_M5_SWING"),false);
 assert.equal(updateProtectiveStop(p,{t:M,h:104,c:101},fee,exec,"CONFIRMED_M5_SWING"),false);
 assert.equal(updateProtectiveStop(p,{t:2*M,c:103},fee,exec,"CONFIRMED_M5_SWING"),true);
 assert.ok(p.stop>100); const frozen=p.stop;
 assert.equal(updateProtectiveStop(p,{t:3*M,c:99},fee,exec,"CONFIRMED_M5_SWING"),false);assert.equal(p.stop,frozen);
});
test("no known swing is not invented; nearest pre-target level selected",()=>{
 assert.equal(initialSwingTrigger({highs:[104,102,105]},1,100,103),102);
 assert.equal(initialSwingTrigger({lows:[96,98,97]},-1,100,97),98);
 assert.equal(initialSwingTrigger({highs:[110]},1,100,104),null);
});
test("M5 pivot waits right candle close, clears on gaps and never rewrites earlier state",()=>{
 const make=(start,h,l)=>Array.from({length:5},(_,i)=>({t:(start+i)*M,h,l,c:(h+l)/2,o:(h+l)/2}));
 const bars=[...make(0,100,90),...make(5,110,80),...make(10,105,85)];
 const x=frozenSwingTargetsAtClose(bars);
 assert.deepEqual(x.get(13*M),{highs:[],lows:[]});assert.deepEqual(x.get(14*M),{highs:[110],lows:[80]});
 const y=frozenSwingTargetsAtClose([...bars,{t:17*M,h:100,l:95}]);
 assert.deepEqual(y.get(14*M),x.get(14*M));assert.deepEqual(y.get(17*M),{highs:[],lows:[]});
});
