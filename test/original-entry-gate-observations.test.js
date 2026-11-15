import test from "node:test";
import assert from "node:assert/strict";
import {OriginalEntryGateObservations} from "../src/original-entry-gate-observations.js";

const book=(time,side=1)=>({pendingSignalTime:time,pendingSignal:side,position:null});
test("Original quote-gate audit samples observed reasons without touching saved books",()=>{
 const r=new OriginalEntryGateObservations({sampleIntervalMs:1000,maxWindows:2,maxSamples:3});
 const b=book(1700000000000),before=JSON.stringify(b);
 assert.equal(r.observe("DOGE",b,"SPREAD_TOO_WIDE",1700000010000),true);
 assert.equal(r.observe("DOGE",b,"SPREAD_TOO_WIDE",1700000010200),false);
 assert.equal(r.observe("DOGE",b,"NO_FRESH_SPOT_QUOTE",1700000012000),true);
 assert.equal(r.observe("DOGE",b,"INSUFFICIENT_TOP_OF_BOOK_DEPTH",1700000014000),true);
 assert.equal(r.observe("DOGE",b,"ENTRY_GATE_ELIGIBLE",1700000017000),false);
 const s=r.snapshot().rows[0].windows[0];
 assert.deepEqual(s.reasonSamples,{SPREAD_TOO_WIDE:1,NO_FRESH_SPOT_QUOTE:1,
  INSUFFICIENT_TOP_OF_BOOK_DEPTH:1});
 assert.equal(s.samples,3);assert.equal(s.capped,true);
 assert.equal(JSON.stringify(b),before,"pure telemetry must never change saved paper books");
});
test("SUI/no pending positions are ignored and cannot create gate histories",()=>{
 const r=new OriginalEntryGateObservations();
 assert.equal(r.observe("BTC",{position:{side:1},pendingSignal:1,pendingSignalTime:1700000000000},
  "ALREADY_OPEN",1700000000100),false);
 assert.equal(r.observe("BTC",{position:null,pendingSignal:0,pendingSignalTime:null},
  "NO_VERIFIED_CLOSED_SIGNAL",1700000000200),false);
 assert.equal(r.snapshot().rows.length,0);
});
test("Original gate windows roll forward; saved fill marking does not invent a historical trade",()=>{
 const r=new OriginalEntryGateObservations({maxWindows:2});
 const a=1700000000000;
 for(let i=0;i<3;i++)r.observe("DOGE",book(a+i*1800000),"ENTRY_GATE_ELIGIBLE",a+i*1800000+10);
 assert.equal(r.snapshot().rows[0].windows.length,2);
 assert.equal(r.saved("DOGE",a+3600000,a+3600020),true);
 assert.equal(r.snapshot().rows[0].windows.at(-1).savedEntryAt,a+3600020);
 assert.equal(r.observe("DOGE",book(a+3600000),"SPREAD_TOO_WIDE",a+3600080),false);
 assert.equal(r.saved("DOGE",a,a+5),false);
 assert.equal(r.snapshot().liveOrders,false);
});
