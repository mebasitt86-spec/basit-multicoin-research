import test from "node:test";
import assert from "node:assert/strict";
import {buildChallengerNotifierSnapshot} from "../src/challenger-notifier-snapshot.js";

test("challenger notifier reads separate recorded books, never invents orders",()=>{
 const stamp=Date.UTC(2026,10,13,12);
 const state={coins:{
  BTC:{profile:{strategy:"regime_adaptive",timeframe:"30m",direction:"reverse",exitMode:"atr_trail"},
   book:{position:{side:1,entry:100,stop:98,target:105,qty:1,entryTime:stamp},
    pendingSignal:1,pendingSignalTime:stamp,trades:[{netPnl:-2,exitTime:new Date(stamp).toISOString()}],
    events:[{type:"PAPER_ENTRY"}],lastScanAt:new Date(stamp).toISOString()}},
  ETH:{profile:{timeframe:"30m"},book:{position:null,pendingSignal:-1,pendingSignalTime:stamp,
   trades:Array.from({length:120},(_,i)=>({id:i})),events:Array.from({length:200},(_,i)=>({id:i}))}}
 }};
 const before=JSON.stringify(state),out=buildChallengerNotifierSnapshot(state);
 assert.equal(out.mode,"PAPER_ONLY");assert.equal(out.engine,"challenger");
 assert.equal(out.liveOrderIntegration,false);assert.equal(out.canPlaceOrders,false);
 assert.equal(out.coins.length,2);assert.equal(out.books.BTC.pending,null,"open position takes priority");
 assert.equal(out.books.ETH.pending.side,"SHORT");
 assert.equal(out.books.ETH.pending.eligibleAt,new Date(stamp+1800000).toISOString());
 assert.equal(out.books.ETH.trades.length,100);assert.equal(out.books.ETH.trades[0].id,20);
 assert.equal(out.books.ETH.events.length,120);
 assert.equal(out.profiles.BTC.strategy,"regime_adaptive");
 assert.equal(JSON.stringify(state),before,"never mutate original challenger books");
});
test("challenger-only feed excludes unsupported metals and uninitialized candidates",()=>{
 const x=buildChallengerNotifierSnapshot({coins:{
  XAU:{profile:{timeframe:"30m"},book:{position:{entry:1}}},
  SOL:{profile:{timeframe:"30m"},book:null},
  LTC:{profile:{timeframe:"1h"},book:{position:null,trades:[]}}
 }});
 assert.deepEqual(x.coins,["LTC"]);
 assert.equal(x.books.LTC.trades.length,0);
 assert.equal(x.canModifyLedgers,false);
});
