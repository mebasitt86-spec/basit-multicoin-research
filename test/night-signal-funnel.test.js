import test from "node:test";
import assert from "node:assert/strict";
import {nightSignalFunnel} from "../src/night-signal-funnel.js";
test("NIGHT reports retained signals and observed paper entries without changing the book",()=>{
 const b={pendingSignal:-1,position:null,events:[
  {time:"2026-11-14T00:00:00Z",type:"CLOSED_BAR_SIGNAL",side:"LONG"},
  {time:"2026-11-14T04:00:00Z",type:"CLOSED_SIGNAL_UNFILLED"},
  {time:"2026-11-14T08:00:00Z",type:"CLOSED_BAR_SIGNAL",side:"SHORT"},
  {time:"2026-11-14T08:00:01Z",type:"PAPER_ENTRY"},
  {time:"2026-11-14T08:23:00Z",type:"PAPER_EXIT"}
 ]};
 const before=JSON.stringify(b),s=nightSignalFunnel(b);
 assert.equal(s.closedSignals,2);
 assert.equal(s.unfilledNextBarSignals,1);
 assert.equal(s.observedPaperEntries,1);
 assert.equal(s.savedPaperExits,1);
 assert.equal(s.latestClosedSignalSide,"SHORT");
 assert.equal(s.pendingClosedSignal,"SHORT");
 assert.equal(s.coverage,"RETAINED_EVENTS_ONLY");
 assert.equal(JSON.stringify(b),before);
});
test("empty or truncated NIGHT journal does not invent missing trade totals",()=>{
 assert.equal(nightSignalFunnel(null).closedSignals,0);
 assert.equal(nightSignalFunnel({events:Array(800).fill({type:"IGNORED"})}).historyAtCapacity,true);
 assert.equal(nightSignalFunnel({events:Array(800).fill({type:"IGNORED"})}).observedPaperEntries,0);
});
