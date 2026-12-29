import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {parseManualPaperCloseRequest} from '../src/v4-manual-paper-close.js';
import {applySpotPaperExit,applyManualSpotPaperExit} from '../src/spot-paper-exit.js';
import {ActiveRegimeV4Paper} from '../src/active-regime-v4-paper.js';
const now=Date.UTC(2026,11,29,10,45),entryAt=now-60000,expiresAt=now+600000;
const request={coin:'LTC',entryAt,expiresAt,paperOnly:true,realOrders:false};
const book={coin:'LTC',timeframe:'30m',position:{side:-1,entry:39.74,stop:40.03,target:39.08,qty:.628,entryTime:entryAt,entryFee:.0249,exitMode:'fixed'},pendingSignal:0,realizedEquity:1000,trades:[],events:[]};
const quote={coin:'LTC',symbol:'LTCUSDT',bid:39.86,ask:39.87,bidQty:5,askQty:5,receivedAt:now,spreadBps:(39.87-39.86)/39.865*1e4};
const costs={feeBps:10,slippageBps:5};
test('only explicit unexpired paper-only identity; malformed or other requests rejected',()=>{
 assert.deepEqual(parseManualPaperCloseRequest(JSON.stringify(request),now,['LTC']),request);
 for(const x of [{...request,realOrders:true},{...request,paperOnly:false},{...request,coin:'BTC'},{...request,entryAt:now+1},{...request,expiresAt:now-1},{...request,expiresAt:now+1800001},{...request,unexpected:true}])assert.equal(parseManualPaperCloseRequest(JSON.stringify(x),now,['LTC']),null);
});
test('manual paper estimate exact ask, fees, history and no modification before persisted commit',()=>{
 assert.equal(applySpotPaperExit(book,quote,costs,now).changed,false);
 const r=applyManualSpotPaperExit(book,quote,costs,now,{maxAgeMs:1500,maxSpreadBps:18},entryAt);
 assert(r.changed);assert.equal(r.trade.reason,'MANUAL_PAPER_CLOSE');assert.equal(r.trade.manualPaperClose,true);assert.equal(r.trade.exitPrice,quote.ask*1.0005);assert.equal(r.trade.simulated,true);assert.equal(r.book.position,null);assert.equal(book.position.entryTime,entryAt);
 assert.equal(r.trade.savedStopAtExit,book.position.stop);assert.equal(r.trade.savedTargetAtExit,book.position.target);
 assert.equal(applyManualSpotPaperExit(book,quote,costs,now,{},entryAt-1).changed,false);
});
test('stale quote, insufficient depth, wide spread and wrong symbol cannot authorize a paper exit',()=>{
 for(const q of [{...quote,receivedAt:now-1501},{...quote,askQty:.1},{...quote,spreadBps:19},{...quote,symbol:'BTCUSDT'}])assert.equal(applyManualSpotPaperExit(book,q,costs,now,{maxAgeMs:1500,maxSpreadBps:18},entryAt).changed,false);
});
test('natural stop and target retain original reason under manual request',()=>{
 let r=applyManualSpotPaperExit(book,{...quote,bid:40.04,ask:40.05},costs,now,{maxSpreadBps:18},entryAt);assert.equal(r.trade.reason,'STOP');assert.equal(r.trade.manualPaperClose,undefined);
 r=applyManualSpotPaperExit(book,{...quote,bid:39.06,ask:39.07},costs,now,{maxSpreadBps:18},entryAt);assert.equal(r.trade.reason,'TARGET');
});
test('serialized exact position close, durable once, no other ledger changes, expiry and wrong ID fail',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'v4-manual-close-'));try{
  const a=await new ActiveRegimeV4Paper(dir,{retestEntries:true,anchoredEntries:true}).init();a.state.books.LTC=structuredClone(book);a.state.books.BTC={...structuredClone(book),coin:'BTC'};
  const pre=structuredClone(a.state.books.BTC);
  assert.equal((await a.closeRequestedPaperPosition({...request,entryAt:entryAt-1},'LTC',quote,costs,()=>now)).changed,false);
  assert.equal((await a.closeRequestedPaperPosition(request,'LTC',quote,costs,()=>expiresAt+1)).changed,false);
  assert.equal((await a.closeRequestedPaperPosition(request,'BTC',quote,costs,()=>now)).changed,false);
  const q=await Promise.all([a.closeRequestedPaperPosition(request,'LTC',quote,costs,()=>now),a.closeRequestedPaperPosition(request,'LTC',quote,costs,()=>now)]);
  assert.equal(q.filter(x=>x.changed).length,1);assert.equal(a.state.books.LTC.trades.length,1);assert.equal(a.state.books.LTC.trades[0].reason,'MANUAL_PAPER_CLOSE');assert.deepEqual(a.state.books.BTC,pre);
  const b=await new ActiveRegimeV4Paper(dir,{retestEntries:true,anchoredEntries:true}).init();assert.equal(b.state.books.LTC.position,null);assert.equal(b.state.books.LTC.trades.length,1);assert.deepEqual(b.state.books.BTC,pre);
 }finally{await rm(dir,{recursive:true,force:true})}
});
