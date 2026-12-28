import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {sampledTrade,TransportPairAudit,EventTransportProbe} from '../src/event-transport-probe.js';
const d={e:'aggTrade',s:'BTCUSDT',a:32,T:10000,E:10001};
test('samples fixed exact IDs only for BTC/ETH public trades',()=>{
 assert(sampledTrade(d,10020));assert.equal(sampledTrade({...d,a:33},10020),null);
 assert.equal(sampledTrade({...d,s:'SOLUSDT'},10020),null);assert.equal(sampledTrade({...d,E:undefined},10020),null)
});
test('pairs by ID regardless of IPC order; measures original callback times',()=>{
 const a=new TransportPairAudit(),main=sampledTrade(d,11700),worker=sampledTrade(d,10100);
 a.observe('worker',worker,12000);a.observe('main',main,12001);
 const r=a.report(12001);assert.equal(r.matched,1);assert.equal(r.mainOnlyLate,1);assert.equal(r.largestMainMinusWorkerMs,1600);assert.equal(r.worstPair.workerAgeMs,100);
 assert.equal(r.pending,0);
});
test('timestamp mismatch and missing samples never count as paired',()=>{
 const a=new TransportPairAudit();a.observe('main',sampledTrade(d,10010),10010);
 a.observe('worker',sampledTrade({...d,T:9999},10011),10011);
 a.observe('main',sampledTrade({...d,a:48},10100),10100);
 const x=a.report(26000);assert.equal(x.matched,0);assert.equal(x.mismatch,1);assert.equal(x.mainExpired,1);assert.equal(x.pending,0)
});
test('bounded map evicts without silently claiming continuity',()=>{
 const a=new TransportPairAudit();for(let i=0;i<4100;i++)a.observe('main',sampledTrade({...d,a:16*i},10100),10100);
 const x=a.report(10100);assert.equal(x.pending,4096);assert.equal(x.evicted,4);
});
test('worker failure is isolated and the probe never enables orders',()=>{
 const w=new EventEmitter();let now=10000;const p=new EventTransportProbe({clock:()=>now,workerFactory:()=>w});
 w.emit('message',{kind:'status',status:'CONNECTED'});p.observe(d,10100);w.emit('message',{kind:'samples',rows:[sampledTrade(d,10040)],dropped:0,bad:0});
 let h=p.report(10100);assert.equal(h.matched,1);assert.equal(h.realOrders,false);assert.equal(h.changesPrimary,false);
 w.emit('error',new Error('test'));h=p.report(10200);assert.equal(h.status,'ERROR:Error')
});
test('very late IPC sample remains unmatched rather than retroactively scoring',()=>{
 const a=new TransportPairAudit();a.observe('main',sampledTrade(d,10010),10010);
 a.observe('worker',sampledTrade(d,10012),30000);
 const h=a.report(30001);assert.equal(h.matched,0);assert.equal(h.mainExpired,1);assert.equal(h.pending,1);
});
test('expired A/B experiment never opens another socket',()=>{
 let calls=0;const p=new EventTransportProbe({clock:()=>Date.parse('2026-12-28T09:45:00Z'),workerFactory:()=>{calls++;throw Error()}});
 assert.equal(calls,0);assert.equal(p.report().status,'EXPIRED');
});
