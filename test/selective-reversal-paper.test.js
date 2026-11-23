import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {defaultCoinConfig} from "../src/config.js";
import {signalSeries} from "../src/strategy.js";
import {failedSignalReversalV3} from "../src/failed-signal-reversal-v3.js";
import {SelectiveReversalPaper,SELECTIVE_V3_COINS} from "../src/selective-reversal-paper.js";
const candles=(n=110)=>Array.from({length:n},(_,i)=>{
 const close=100+0.08*i+Math.sin(i/3)*1.5;
 return {time:Date.UTC(2026,10,1)+i*1800000,
  open:close-0.25,high:close+0.6,low:close-0.6,close,volume:120};
});
test("Failed-signal reverse decisions use only an actual prior ORIGINAL signal",()=>{
 const p=defaultCoinConfig("DOGE"),b=candles();
 const source=signalSeries(b,p).signals,r=failedSignalReversalV3(b,p);
 assert.equal(r.signals.length,b.length);
 assert.equal(r.policies.length,b.length);
 assert.ok(r.signals.every(x=>[-1,0,1].includes(x)));
 for(let i=0;i<r.signals.length;i++){
  if(!r.signals[i])continue;
  const prior=source.slice(Math.max(65,i-3),i).filter(Boolean);
  assert.ok(prior.length>0);
  assert.equal(r.signals[i],-prior.at(-1));
  assert.ok(r.policies[i].startsWith("V3_CONFIRMED_FAILED_"));
 }
 const prefix=failedSignalReversalV3(b.slice(0,100),p);
 assert.deepEqual(r.signals.slice(0,100),prefix.signals);
});
test("Independent V3 persistent paper pilot never alters ORIGINAL profile or imports exits",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"selective-v3-"));
 try{
  const originals=Object.fromEntries(SELECTIVE_V3_COINS.map(coin=>[coin,defaultCoinConfig(coin)]));
  const saved=JSON.stringify(originals);
  const pilot=await new SelectiveReversalPaper(dir).init(originals);
  const initial=pilot.snapshot();
  assert.equal(initial.coins.filter(x=>x.enabled).length,4);
  assert.ok(initial.coins.every(x=>x.closed===0));
  assert.ok(Object.values(pilot.state.books).every(x=>x===null));
  const bars=candles();
  const first=await pilot.scan("DOGE",bars,{},Date.UTC(2026,10,4));
  assert.equal(first.changed,true);
  assert.equal(pilot.state.books.DOGE.trades.length,0);
  assert.equal(pilot.state.books.DOGE.position,null);
  assert.equal(pilot.state.books.DOGE.lastProcessedTime,bars.at(-1).time);
  const again=await pilot.scan("DOGE",bars,{},Date.UTC(2026,10,4));
  assert.equal(again.changed,false);
  const reloaded=await new SelectiveReversalPaper(dir).init(originals);
  assert.equal(reloaded.state.books.DOGE.trades.length,0);
  assert.equal(reloaded.state.books.DOGE.lastProcessedTime,bars.at(-1).time);
  assert.equal(JSON.stringify(originals),saved);
  assert.equal(reloaded.snapshot().originalUntouched,true);
  assert.equal(reloaded.snapshot().liveOrders,false);
 }finally{await rm(dir,{recursive:true,force:true});}
});
