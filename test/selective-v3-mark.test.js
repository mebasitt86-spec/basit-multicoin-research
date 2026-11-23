import test from "node:test";
import assert from "node:assert/strict";
import {selectiveV3Mark} from "../src/selective-v3-mark.js";
const now=Date.UTC(2026,10,23,14,30);
const position={side:-1,qty:2,entry:100,entryFee:0.2,stop:104,target:96};
const quote={coin:"LINK",symbol:"LINKUSDT",bid:98.95,ask:99,bidQty:50,
 askQty:50,spreadBps:5.05,receivedAt:now-400};
test("V3 short mark uses executable ask and includes entry/exit modeled costs",()=>{
 const m=selectiveV3Mark("LINK",position,quote,{feeBps:10,slippageBps:5},now);
 assert.equal(m.markStatus,"FRESH_EXECUTABLE_SIDE_ESTIMATE");
 const fill=99*(1+.0005),expected=2*(100-fill)-.2-2*fill*.001;
 assert.ok(Math.abs(m.netUnrealizedUSDT-expected)<.00001);
});
test("V3 mark cannot price stale, wrong-symbol, insufficient depth or wide spread",()=>{
 assert.equal(selectiveV3Mark("LINK",position,{...quote,receivedAt:now-2500},{},now).netUnrealizedUSDT,null);
 assert.equal(selectiveV3Mark("LINK",position,{...quote,symbol:"DOGEUSDT"},{},now).markStatus,"WRONG_QUOTE_SYMBOL");
 assert.equal(selectiveV3Mark("LINK",position,{...quote,askQty:1},{},now).markStatus,"INSUFFICIENT_TOP_BOOK_DEPTH");
 assert.equal(selectiveV3Mark("LINK",position,{...quote,spreadBps:16},{},now).markStatus,"WIDE_SPREAD");
});
test("V3 zero when no position means NO OPEN POSITION, not zero unrealized profit",()=>{
 const m=selectiveV3Mark("LINK",null,quote,{},now);
 assert.equal(m.markStatus,"NO_OPEN_POSITION");assert.equal(m.netUnrealizedUSDT,null);
});
test("V3 unknown saved entry fee cannot be treated as zero",()=>{
 const m=selectiveV3Mark("LINK",{...position,entryFee:null},quote,{},now);
 assert.equal(m.netUnrealizedUSDT,null);
 assert.equal(m.markStatus,"INVALID_SAVED_POSITION");
});
