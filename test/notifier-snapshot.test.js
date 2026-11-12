import test from "node:test";
import assert from "node:assert/strict";
import {defaultState} from "../src/config.js";
import {buildNotifierSnapshot} from "../src/notifier-snapshot.js";

test("one snapshot covers enabled crypto only and cannot route orders",()=>{
  const state=defaultState();
  state.coins.ETH.enabled=false;
  const before=JSON.stringify(state),snap=buildNotifierSnapshot(state);
  assert.equal(snap.mode,"PAPER_ONLY");
  assert.equal(snap.liveOrderIntegration,false);
  assert.equal(snap.coins.includes("BTC"),true);
  assert.equal(snap.coins.includes("ETH"),false);
  assert.equal(snap.coins.includes("XAU"),false);
  assert.equal(snap.coins.includes("XAG"),false);
  assert.deepEqual(Object.keys(snap.books).sort(),[...snap.coins].sort());
  assert.equal(JSON.stringify(state),before,"snapshot must never change stored data");
});

test("converts only a verified saved pending closed candle to notification",()=>{
  const state=defaultState(),at=Date.UTC(2026,10,13,0,0);
  state.paper.BTC={position:null,pendingSignal:1,pendingSignalTime:at,
    trades:Array.from({length:200},(_,i)=>({id:i})),
    events:Array.from({length:200},(_,i)=>({id:i})),
    lastScanAt:new Date(at).toISOString()};
  const snap=buildNotifierSnapshot(state),b=snap.books.BTC;
  assert.equal(b.pending.side,"LONG");
  assert.equal(b.pending.source,"SAVED_CLOSED_CANDLE_SIGNAL_NOT_EXECUTED");
  assert.equal(b.pending.eligibleAt,new Date(at+1800000).toISOString());
  assert.equal(b.pending.expiresAt,new Date(at+3600000).toISOString());
  assert.equal(b.trades.length,100);
  assert.equal(b.trades[0].id,100);
  assert.equal(b.events.length,120);
  state.paper.BTC.pendingSignalTime=null;
  assert.equal(buildNotifierSnapshot(state).books.BTC.pending,null);
});

test("open position is preserved without creating a conflicting pending alert",()=>{
  const state=defaultState(),at=Date.UTC(2026,10,13,0,0);
  state.paper.BTC={position:{side:1,entry:100,stop:98,target:104,entryTime:at},pendingSignal:-1,pendingSignalTime:at};
  const b=buildNotifierSnapshot(state).books.BTC;
  assert.equal(b.position.stop,98);
  assert.equal(b.pending,null);
});
