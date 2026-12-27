import test from "node:test";import assert from "node:assert/strict";
import {v4TelegramEntryText,v4TelegramRecoveredEntryText,v4SavedShortOverlap,v4TelegramFollowLines} from "../src/v4-telegram-paper-alerts.js";
const start=1730000000000;
const p={side:"SHORT",policy:"V4_SWEEP_RECLAIM_SHORT",enteredAt:start+100,entry:2,qty:1,stop:2.01,target:1.8};
test("only verified solo paper sweep is demo watch; nothing is qualified for live copying",()=>{
 assert.match(v4TelegramEntryText("BTC",p,"V4",null,0),/DEMO WATCH ONLY/);
 for(const [entry,engine,n] of [[p,"V4",null],[p,"V4",1],[{...p,policy:"V4_TREND_RECLAIM_SHORT"},"V4",0],[p,"V5",0]]){
  const s=v4TelegramEntryText("BTC",entry,engine,null,n);assert.match(s,/RESEARCH ONLY/);assert.match(s,/REAL-MONEY COPY STATUS: NOT VALIDATED/);
 }
 assert.match(v4TelegramRecoveredEntryText("BTC",{...p,entryTime:start}),/ALREADY CLOSED/);
});
test("entry-time overlap considers actual closed interval and live position, not later opens",()=>{
 const rows=[{coin:"BTC",open:p},{coin:"ADA",open:{side:"SHORT",enteredAt:start+50}},{coin:"ETH",open:{side:"SHORT",enteredAt:start+200}},{coin:"SOL",open:null}];
 const b={BTC:{trades:[]},ADA:{trades:[]},ETH:{trades:[]},SOL:{trades:[{side:"SHORT",entryTime:start+20,exitTime:start+150}]}};
 assert.equal(v4SavedShortOverlap("BTC",p,rows,b),2);
 assert.equal(v4SavedShortOverlap("BTC",p,rows,{...b,SOL:{trades:[]}}),1);
 rows[1].open.enteredAt=start+100;assert.equal(v4SavedShortOverlap("BTC",p,rows,b),null);
 assert.equal(v4SavedShortOverlap("BTC",p,rows,{...b,SOL:null}),null);
});
