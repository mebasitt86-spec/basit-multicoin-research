import test from "node:test";
import assert from "node:assert/strict";
import {opposingLevelsAtClose,hasRoom} from "../src/gold-opposing-level-research.js";
const M=60000;
const bars=(start,h,l)=>Array.from({length:15},(_,i)=>({t:(start+i)*M,o:(h+l)/2,c:(h+l)/2,h,l}));
const source=[...bars(0,100,90),...bars(15,110,80),...bars(30,105,85)];
test("15m pivot only becomes knowable after third full candle closes",()=>{
 const levels=opposingLevelsAtClose(source);
 assert.deepEqual(levels.get(43*M),{highs:[],lows:[]});
 assert.deepEqual(levels.get(44*M),{highs:[110],lows:[80]});
});
test("later prices do not rewrite earlier levels, and breached levels disappear",()=>{
 const more=[...source,{t:45*M,h:111,l:95,o:100,c:105}];
 const levels=opposingLevelsAtClose(more);
 assert.deepEqual(levels.get(44*M),opposingLevelsAtClose(source).get(44*M));
 assert.deepEqual(levels.get(45*M),{highs:[],lows:[80]});
});
test("gap invalidates level context",()=>{
 assert.deepEqual(opposingLevelsAtClose([...source,{t:47*M,h:101,l:95,o:100,c:100}]).get(47*M),{highs:[],lows:[]});
});
test("nearest opposing level caps available room; unknown level rejects",()=>{
 assert.equal(hasRoom({highs:[112,106]},1,100,107),false);
 assert.equal(hasRoom({highs:[112,108]},1,100,107),true);
 assert.equal(hasRoom({lows:[88,94]},-1,100,93),false);
 assert.equal(hasRoom({lows:[88,92]},-1,100,93),true);
 assert.equal(hasRoom({highs:[]},1,100,107),false);
});
