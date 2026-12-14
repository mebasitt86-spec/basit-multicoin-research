import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {V8ForwardShadow,evaluateV8BOrderBookConfirmation,evaluateV8BShortTermTrend} from "../src/v8-forward-paper.js";
import {V8_STEP} from "../src/v8-market-retest.js";
import {fetchCandles} from "../src/market.js";
import {TIMEFRAMES} from "../src/config.js";

const start=Date.UTC(2026,10,25),step=V8_STEP,FIVE=300000;
function thirtyMinuteBars(){
 const b=Array.from({length:180},(_,i)=>{
  const close=100+i*.1;
  return {time:start+i*step,open:close-.08,close,high:close+.2,low:close-1.2,volume:100};
 });
 const x=b.at(-1);x.close+=.35;x.high=x.close+.15;x.open=x.close-.35;
 return b;
}
function fiveMinuteBars(now,side=1){
 const lastStart=Math.floor(now/FIVE)*FIVE-FIVE;
 return Array.from({length:60},(_,i)=>{
  const base=100+(i*.08*side);
  const close=base;
  return {time:lastStart-(59-i)*FIVE,open:close-.01*side,
   high:Math.max(close,close-.01*side)+.03,low:Math.min(close,close-.01*side)-.03,
   close,volume:100};
 });
}
function quote(at,plan){
 const mid=plan.referenceClose-.002;
 return {coin:"BTC",symbol:"BTCUSDT",bid:mid-.001,ask:mid,
  bidQty:200,askQty:100,spreadBps:10000*.001/((2*mid-.001)/2),receivedAt:at};
}
async function prepared(dir){
 const bars=thirtyMinuteBars(),last=bars.at(-1).time;
 let now=last+1000;
 const engine=await new V8ForwardShadow(dir,{variant:"V8B",entriesEnabled:true,clock:()=>now}).init();
 const warm=await engine.scan("BTC",bars.slice(0,-1),bars.slice(0,-1),now);
 assert.equal(warm.pending,0);
 now=last+step+1000;
 const scanned=await engine.scan("BTC",bars,bars,now);
 assert.equal(scanned.pending,1,JSON.stringify(scanned));
 assert.ok(engine.state.books.BTC.pendingEntryPlan);
 const trend=engine.updateShortTermBars("BTC",fiveMinuteBars(now,1),now);
 assert.equal(trend.ok,true,JSON.stringify(trend));
 return {engine,plan:engine.state.books.BTC.pendingEntryPlan,clock:()=>now,setNow:x=>{now=x;},now};
}

test("V8B accepts only a completed, fresh 5m trend aligned with the V8 signal",()=>{
 const now=Date.UTC(2026,11,1,12,1),up=fiveMinuteBars(now,1),down=fiveMinuteBars(now,-1);
 assert.equal(evaluateV8BShortTermTrend(up,1,now).ok,true);
 assert.equal(evaluateV8BShortTermTrend(down,1,now).ok,false);
 assert.equal(evaluateV8BShortTermTrend(up,-1,now).ok,false);
 assert.equal(evaluateV8BShortTermTrend(up,1,now+8*60*1000).reason,"V8B_5M_CONFIRMATION_STALE");
});

test("V8B order-book confirmation requires three fresh, persistent side-aligned samples",()=>{
 const now=Date.UTC(2026,11,1,12,0);
 const rows=[0,600,1200].map(delta=>({receivedAt:now+delta,bidQty:200,askQty:100}));
 assert.equal(evaluateV8BOrderBookConfirmation(rows.slice(0,2),1,now+1200).reason,"V8B_WAIT_ORDERBOOK_SNAPSHOTS");
 const good=evaluateV8BOrderBookConfirmation(rows,1,now+1200);
 assert.equal(good.ok,true,JSON.stringify(good));
 assert.equal(good.favorableSamples,3);
 assert.equal(evaluateV8BOrderBookConfirmation(rows,-1,now+1200).ok,false);
 const stale=evaluateV8BOrderBookConfirmation(rows,1,now+7000);
 assert.equal(stale.ok,false);
});

test("V8B waits for 5m and persistent book confirmation, then opens only its own anchored paper trade",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v8b-confirmed-"));
 try{
  const {engine,plan,setNow,now}=await prepared(dir);
  const firstAt=now+600,secondAt=now+1200,thirdAt=now+1800;
  const q1=quote(firstAt,plan),q2=quote(secondAt,plan),q3=quote(thirdAt,plan);
  const first=await engine.observedQuote("BTC",q1,firstAt);
  assert.equal(first.changed,false);
  assert.equal(first.reason,"V8B_WAIT_ORDERBOOK_SNAPSHOTS");
  setNow(secondAt);
  const second=await engine.observedQuote("BTC",q2,secondAt);
  assert.equal(second.changed,false);
  assert.equal(second.reason,"V8B_WAIT_ORDERBOOK_SNAPSHOTS");
  setNow(thirdAt);
  const third=await engine.observedQuote("BTC",q3,thirdAt);
  assert.equal(third.kind,"ENTRY",JSON.stringify(third));
  const saved=engine.state.books.BTC.position;
  assert.equal(saved.entryPlan.revision,"V8_MARKET_RETEST_ANCHORED_20261209");
  assert.equal(saved.stop,plan.stop);
  assert.equal(saved.target,plan.target);
  assert.equal(saved.leverageModeled,false);
  assert.equal(saved.fundingModeled,false);
  assert.equal(saved.entryAnchoredEvidence.revision,"V8B_ENTRY_OBSERVATION_20261210");
  assert.equal(saved.entryAnchoredEvidence.usedAsEntryGate,true);
  assert.equal(saved.entryAnchoredEvidence.entryConfirmation.orderBook.favorableSamples,3);
  assert.equal(engine.snapshot(thirdAt).open,1);
  const file=JSON.parse(await readFile(join(dir,"v8b-confirmed-execution-forward.json"),"utf8"));
  assert.equal(file.id,"V8B_CONFIRMED_EXECUTION_FORWARD_20261210");
  const legacy=JSON.parse(await readFile(join(dir,"v8-market-retest-forward.json"),"utf8").catch(e=>e.code==="ENOENT"?"{}":Promise.reject(e)));
  assert.equal(legacy.id,undefined);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("V8B exits saved positions even when entry confirmation is no longer available",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v8b-exit-"));
 try{
  const {engine,plan,setNow,now}=await prepared(dir);
  for(const delta of [600,1200,1800]){
   const at=now+delta;setNow(at);
   const result=await engine.observedQuote("BTC",quote(at,plan),at);
   if(delta===1800)assert.equal(result.kind,"ENTRY");
  }
  const at=now+2500;setNow(at);
  const bid=plan.stop-.01;
  const exit={coin:"BTC",symbol:"BTCUSDT",bid,ask:bid+.001,bidQty:1000,askQty:1000,
   spreadBps:10000*.001/(bid+.0005),receivedAt:at};
  const result=await engine.observedQuote("BTC",exit,at);
  assert.equal(result.kind,"EXIT",JSON.stringify(result));
  assert.equal(engine.snapshot(at).open,0);
  assert.equal(engine.snapshot(at).closed,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("V8B ledger identity and virtual wallets are independent from V8 and V8A",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v8b-isolation-"));
 try{
  const original=await new V8ForwardShadow(dir,{variant:"V8",entriesEnabled:true}).init();
  const before=structuredClone(original.state);
  const anchor=await new V8ForwardShadow(dir,{variant:"V8A",entriesEnabled:true}).init();
  const b=await new V8ForwardShadow(dir,{variant:"V8B",entriesEnabled:true}).init();
  assert.deepEqual(JSON.parse(await readFile(join(dir,"v8-market-retest-forward.json"),"utf8")),before);
  assert.equal(anchor.snapshot().mode,"V8_ANCHORED_MARKET_RETEST_FORWARD_PAPER");
  assert.equal(b.snapshot().mode,"V8B_CONFIRMED_EXECUTION_FORWARD_PAPER");
  assert.equal(b.snapshot().coins.length,8);
  assert.equal(b.snapshot().separateFromV4,true);
  assert.equal(b.snapshot().realOrders,false);
  assert.equal(b.snapshot().provenProfitable,false);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("market data helper accepts internal 1m candles without exposing 1m as a strategy timeframe",async()=>{
 const ONE=60000,now=Date.UTC(2026,11,1,12,2,10),last=Math.floor(now/ONE)*ONE-ONE;
 const rows=Array.from({length:100},(_,i)=>{
  const time=last-(99-i)*ONE,close=100+i*.001;
  return [time,String(close-.01),String(close+.03),String(close-.03),String(close),"100",time+ONE-1];
 }).reverse();
 const bars=await fetchCandles("BTC","1m",100,{noCache:true,now,fetcher:async url=>{
  assert.equal(new URL(url).searchParams.get("interval"),"1m");
  return {ok:true,json:async()=>rows};
 }});
 assert.equal(bars.length,100);
 assert.equal(bars.at(-1).time,last);
 assert.equal(bars.at(-1).time+ONE<=now,true);
 assert.ok(!TIMEFRAMES.includes("1m"));
});

test("market data helper accepts internal 5m candles without exposing 5m as a strategy timeframe",async()=>{
 const now=Date.UTC(2026,11,1,12,6),last=Math.floor(now/FIVE)*FIVE-FIVE;
 const rows=Array.from({length:100},(_,i)=>{
  const time=last-(99-i)*FIVE,close=100+i*.01;
  return [time,String(close-.01),String(close+.03),String(close-.03),String(close),"100",time+FIVE-1];
 }).reverse();
 const bars=await fetchCandles("BTC","5m",100,{noCache:true,now,fetcher:async url=>{
  assert.equal(new URL(url).searchParams.get("interval"),"5m");
  return {ok:true,json:async()=>rows};
 }});
 assert.equal(bars.length,100);
 assert.equal(bars.at(-1).time,last);
 assert.ok(!TIMEFRAMES.includes("5m"));
});
