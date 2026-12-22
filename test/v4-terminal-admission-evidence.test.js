import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {ActiveRegimeV4Paper} from "../src/active-regime-v4-paper.js";
import {recordV4QuoteGate,v4SignalFunnel} from "../src/v4-signal-funnel.js";
import {v4AnnotateUnfilledFirstDenial} from "../src/v4-unfilled-denial-evidence.js";
import {selectV4SpotRestRefresh} from "../src/spot-quotes.js";
const signal=Date.UTC(2026,11,22,12),step=1800000,now=signal+step+2000;
const book={coin:"BTC",timeframe:"30m",pendingSignal:-1,pendingSignalTime:signal,
 pendingSignalPolicy:"V4_TREND_RECLAIM_SHORT",pendingSignalAtr:1.5,
 pendingEntryPlan:{revision:"V4_ANCHORED_RETEST_20261201",side:-1,signalAt:signal,
 observedAt:signal+step+500,referenceClose:100,stop:102,target:95,atr:1.5,maxChase:.225,
 invalidatedAt:now-1000},position:null,realizedEquity:1000,events:[],trades:[]};
const q={coin:"BTC",symbol:"BTCUSDT",bid:100,ask:100.01,bidQty:100,askQty:100,spreadBps:1,receivedAt:now-700};
test("terminal invalidated anchor skips repeated quote admission and remains saved until expiry",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v4-terminal-anchor-"));
 try{
  const a=await new ActiveRegimeV4Paper(dir,{retestEntries:true,anchoredEntries:true}).init();
  a.state.books.BTC=structuredClone(book);
  const before=structuredClone(a.state.books.BTC);
  for(let i=0;i<10;i++){
   const r=await a.observedQuote("BTC",{...q,receivedAt:now+i}, {feeBps:10,slippageBps:5},now+i);
   assert.equal(r.changed,false);assert.equal(r.reason,"ANCHOR_PLAN_INVALID");assert.equal(r.terminal,true);
  }
  assert.deepEqual(a.state.books.BTC,before);
  assert.equal(a.gateStats.size,0);
  assert.equal(a.lastGate.get("BTC").reason,"ANCHOR_STRUCTURE_INVALIDATED");
  const f=v4SignalFunnel(a.state.books,a.gateStats,null,now);
  assert.equal(f.total.pending,0);assert.equal(f.total.invalidatedAwaitingExpiry,1);
  assert.equal(f.coins.BTC.phase,"INVALIDATED_AWAITING_EXPIRY");
  assert.equal(f.total.actionableSignals,0);
  assert.deepEqual(selectV4SpotRestRefresh(["BTC"],a.state.books,new Map([["BTC",q]]),now),{requested:[],priority:[]});
  const valid={...book,pendingEntryPlan:{...book.pendingEntryPlan,invalidatedAt:null}};
  assert.deepEqual(selectV4SpotRestRefresh(["BTC"],{BTC:valid},new Map([["BTC",q]]),now),{requested:["BTC"],priority:["BTC"]});
  assert.equal(v4SignalFunnel({BTC:valid},new Map(),null,now).total.pending,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("only distinct sampled cost R observations stay scoped to exact signal and persist on its expiry",()=>{
 const a={...book,pendingEntryPlan:{...book.pendingEntryPlan,invalidatedAt:null}};
 const stats=new Map();
 const add=(at,netR)=>recordV4QuoteGate(stats,"BTC","NET_REFERENCE_REWARD_BELOW_STOP_RISK",now+1000,a,{netR,minimumNetR:1.3,quoteAt:at,bid:100,ask:100.01});
 add(now,.4);add(now,.9);add(now-100,.99);add(now+100,.7);add(now+200,.1);
 const seen=stats.get("BTC").windows[0].costReferenceR;
 assert.equal(seen.sampleCount,3);assert.equal(seen.best.netR,.7);assert.equal(seen.worst.netR,.1);
 const after={events:[{time:new Date(signal+2*step).toISOString(),signalCandleAt:new Date(signal).toISOString(),side:"SHORT",type:"CLOSED_SIGNAL_UNFILLED"}]};
 v4AnnotateUnfilledFirstDenial(after,a,stats.get("BTC"));
 assert.deepEqual(after.events[0].observedCostReferenceR,seen);
 const report=v4SignalFunnel({BTC:after},new Map(),null,signal+2*step);
 assert.deepEqual(report.coins.BTC.mostRecentUnfilled.observedCostReferenceR,seen);
 const missing={events:[{time:new Date(signal+2*step).toISOString(),signalCandleAt:new Date(signal).toISOString(),side:"SHORT",type:"CLOSED_SIGNAL_UNFILLED"}]};
 v4AnnotateUnfilledFirstDenial(missing,a,null);
 assert.equal(missing.events[0].observedCostReferenceR,undefined);
});
