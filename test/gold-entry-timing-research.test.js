import test from "node:test";
import assert from "node:assert/strict";
import {entryTiming} from "../src/gold-entry-timing-research.js";
const long={side:1,bar:{h:102,l:98,c:101}};
const short={side:-1,bar:{h:102,l:98,c:99}};
test("break baseline needs strict break; next-open uses open independent of later high",()=>{
 assert.equal(entryTiming(long,{o:101,h:102,l:99},"BREAK_BASELINE"),null);
 assert.deepEqual(entryTiming(long,{o:101,h:102,l:99},"NEXT_OPEN_CHASE_CAP"),{raw:101});
 assert.deepEqual(entryTiming(long,{o:101,h:500,l:1},"NEXT_OPEN_CHASE_CAP"),{raw:101});
});
test("no chase on adverse gap from setup close or trigger",()=>{
 assert.equal(entryTiming(long,{o:104,h:105},"BREAK_CHASE_CAP").reason,"ADVERSE_CHASE_OVER_QUARTER_R");
 assert.equal(entryTiming(long,{o:102,h:103},"NEXT_OPEN_CHASE_CAP").reason,"ADVERSE_CHASE_OVER_QUARTER_R");
 assert.equal(entryTiming(short,{o:96,l:95},"BREAK_CHASE_CAP").reason,"ADVERSE_CHASE_OVER_QUARTER_R");
 assert.equal(entryTiming(short,{o:98,l:97},"NEXT_OPEN_CHASE_CAP").reason,"ADVERSE_CHASE_OVER_QUARTER_R");
});
test("strict short break and favorable opening gap are distinct",()=>{
 assert.deepEqual(entryTiming(short,{o:99,l:97},"BREAK_BASELINE"),{raw:98});
 assert.deepEqual(entryTiming(short,{o:100,l:97},"NEXT_OPEN_CHASE_CAP"),{raw:100});
});
