import test from "node:test";
import assert from "node:assert/strict";
import {parseSpotAggTrade,SpotFootprintObserver} from "../src/spot-footprint.js";
import {SpotQuoteObserver} from "../src/spot-quotes.js";

const now=Date.UTC(2026,11,10,12,0,0);
function agg(id,time,side,price,qty=1000,coin="FIL"){
 return {e:"aggTrade",E:time,s:coin+"USDT",a:id,p:String(price),q:String(qty),
  f:id*2,l:id*2+1,T:time,m:side==="SELL",M:true};
}
test("Spot aggTrade parser derives aggressor side from buyer-is-maker and validates source fields",()=>{
 const sell=parseSpotAggTrade({data:agg(1,now-1000,"SELL",.4)},now);
 const buy=parseSpotAggTrade(agg(2,now-900,"BUY",.401),now);
 assert.equal(sell.coin,"FIL");assert.equal(sell.aggressorSide,"SELL");
 assert.equal(sell.buyerIsMaker,true);assert.equal(buy.aggressorSide,"BUY");
 assert.equal(parseSpotAggTrade({...agg(3,now,"BUY",.4),e:"trade"},now),null);
 assert.equal(parseSpotAggTrade(agg(4,now,"BUY",0),now),null);
 assert.equal(parseSpotAggTrade({...agg(5,now,"BUY",.4),m:"false"},now),null);
 assert.equal(parseSpotAggTrade(agg(6,now+120000,"BUY",.4),now),null,
  "severely future-dated exchange trades fail closed");
});

test("footprint builds 5m/15m/60m price-level bid/ask executed volume and short confirmation",()=>{
 const observer=new SpotFootprintObserver({coins:["FIL"],clock:()=>now-3600000});
 let id=1;
 for(let i=0;i<12;i++){
  const time=now-240000+i*20000;
  const side=i===2||i===8?"BUY":"SELL";
  const price=.4050-i*.00009;
  assert.equal(observer.receive(agg(id++,time,side,price,side==="BUY"?40:1000),now-2),true);
 }
 const out=observer.snapshot("FIL",now,{bid:.404,ask:.4041});
 assert.equal(out.status,"FRESH");
 assert.equal(out.spotOnly,true);
 assert.equal(out.futuresDataUsed,false);
 assert.equal(out.canCreateTrades,false);
 assert.equal(out.windows["5m"].complete,true);
 assert.equal(out.windows["15m"].complete,true);
 assert.equal(out.windows["60m"].complete,true);
 assert.ok(out.windows["5m"].sellQty>out.windows["5m"].buyQty);
 assert.ok(out.windows["5m"].deltaPct< -20);
 assert.equal(out.windows["5m"].signal,"SELL_PRESSURE");
 assert.equal(out.assessment.SHORT.status,"FLOW_CONFIRMED");
 assert.equal(out.assessment.LONG.status,"FLOW_CONFLICT");
 assert.ok(out.windows["15m"].levels.length>0);
 assert.ok(out.windows["15m"].levels.every(x=>
  Number.isFinite(x.price)&&Number.isFinite(x.buyQty)&&Number.isFinite(x.sellQty)&&
  Number.isFinite(x.deltaQty)));
 assert.equal(out.currentSpot,.40405);
});

test("1m footprint exposes a separate side-aligned entry-flow diagnostic",()=>{
 const observer=new SpotFootprintObserver({coins:["FIL"],clock:()=>now-120000});
 for(let i=0;i<10;i++){
  const price=.4-i*.00005;
  observer.receive(agg(i+1,now-50000+i*4000,"SELL",price,1000),now-1);
 }
 const out=observer.snapshot("FIL",now);
 assert.equal(out.windows["1m"].complete,true);
 assert.equal(out.windows["1m"].signal,"SELL_PRESSURE");
 assert.equal(out.entryFlow1m.SHORT.status,"FLOW_CONFIRMED");
 assert.equal(out.entryFlow1m.LONG.status,"FLOW_CONFLICT");
 assert.equal(out.canCreateTrades,false);
 assert.match(out.disclosure,/not an active entry gate/);
});

test("footprint identifies aggressive-flow/price disagreement as absorption candidates, not proof",()=>{
 const observer=new SpotFootprintObserver({coins:["FIL"],clock:()=>now-3600000});
 for(let i=0;i<10;i++){
  const side=i<8?"BUY":"SELL";
  // Heavy aggressive buying, but price does not lift from the initial level.
  observer.receive(agg(i+1,now-180000+i*10000,side,.4000+(i%2)*.00001,
   side==="BUY"?900:50),now-1);
 }
 const out=observer.snapshot("FIL",now);
 assert.equal(out.windows["5m"].signal,"BUYERS_ABSORBED_CANDIDATE");
 assert.equal(out.windows["5m"].absorptionCandidate,"BUYERS_ABSORBED_CANDIDATE");
 assert.equal(out.assessment.SHORT.status,"WAIT_FOR_FLOW",
  "absorbed aggressive buying is a bearish candidate but not enough by itself to confirm a short");
 assert.match(out.disclosure,/heuristic candidates/);
});

test("footprint windows remain warming until enough post-start history exists and become stale after silence",()=>{
 const started=now-30000;
 const observer=new SpotFootprintObserver({coins:["FIL"],clock:()=>started});
 for(let i=0;i<12;i++){
  observer.receive(agg(i+1,now-50000+i*1000,"SELL",.4-i*.00001,1000),now-1);
 }
 const early=observer.snapshot("FIL",now);
 assert.equal(early.windows["1m"].complete,false);
 assert.equal(early.windows["5m"].complete,false);
 assert.equal(early.assessment.SHORT.status,"WARMING");
 assert.equal(early.entryFlow1m.SHORT.status,"WARMING");
 assert.equal(early.status,"FRESH");
 assert.equal(observer.snapshot("FIL",now+31000).status,"STALE");
});

test("default footprint buffer retains complete 5m and 15m windows for a busy symbol",()=>{
 const observer=new SpotFootprintObserver({coins:["FIL"],clock:()=>now-3600000});
 for(let i=0;i<13000;i++){
  const tradeTime=now-14*60*1000+i*64;
  observer.receive(agg(i+1,tradeTime,"SELL",.4-i*0.0000001,1000),now-1);
 }
 const out=observer.snapshot("FIL",now);
 assert.equal(out.droppedRows,0);
 assert.equal(out.bufferedTrades,13000);
 assert.equal(out.windows["5m"].complete,true);
 assert.equal(out.windows["15m"].complete,true);
 assert.equal(out.windows["15m"].tradeCount,13000);
 assert.equal(out.windows["5m"].signal,"SELL_PRESSURE");
});

test("duplicate aggregate IDs are ignored and bounded buffers disclose lost window coverage",()=>{
 const observer=new SpotFootprintObserver({coins:["FIL"],clock:()=>now-3600000,maxTradesPerCoin:100});
 for(let i=0;i<101;i++){
  const time=now-299000+i*1000;
  assert.equal(observer.receive(agg(i+1,time,"SELL",.4-i*.000001,10),now-1),true);
 }
 assert.equal(observer.receive(agg(101,now,"SELL",.4),now-1),false);
 const out=observer.snapshot("FIL",now);
 assert.equal(out.droppedRows,10);
 assert.equal(out.windows["5m"].complete,false);
 assert.equal(out.bufferCompleteFor60m,false);
});

test("SpotQuoteObserver consumes aggTrade messages without replacing executable bookTicker quotes",()=>{
 const observer=new SpotQuoteObserver({coins:["FIL"],WebSocketClass:null});
 const at=Date.now();
 const book={data:{s:"FILUSDT",u:1,b:"0.4000",a:"0.4001",B:"20",A:"30"}};
 assert.equal(observer.receive(JSON.stringify(book),at),true);
 assert.equal(observer.receive(JSON.stringify({stream:"filusdt@aggTrade",data:agg(1,at,"SELL",.4)}),at),true);
 const report=observer.report(at);
 assert.equal(observer.quotes.get("FIL").bid,.4);
 assert.equal(report.footprint.mode,"BINANCE_SPOT_AGGTRADE_FOOTPRINT_SHADOW");
 assert.equal(report.footprint.acceptedCount,1);
 assert.equal(report.canCreateTrades,false);
 assert.equal(report.canModifyLedgers,false);
});

test("SpotQuoteObserver subscribes to bookTicker and aggTrade on Binance Spot only",()=>{
 let url="";
 class MockWebSocket{constructor(value){url=value;}close(){}}
 const observer=new SpotQuoteObserver({coins:["FIL","BTC"],WebSocketClass:MockWebSocket});
 try{
  observer.start();
  assert.match(url,/filusdt@bookTicker/);
  assert.match(url,/filusdt@aggTrade/);
  assert.match(url,/btcusdt@aggTrade/);
  assert.match(url,/wss:\/\/data-stream\.binance\.vision/);
 }finally{observer.stop();}
});

test("footprint builds closed 10-second OHLC and taker-volume buckets without fabricating gaps",()=>{
 const observer=new SpotFootprintObserver({coins:["FIL"],clock:()=>now-60000});
 const base=Math.floor((now-60000)/10000)*10000;
 let id=1;
 for(let bucket=0;bucket<5;bucket++){
  observer.receive(agg(id++,base+bucket*10000+1000,"BUY",.4+bucket*.001,10),now-1);
  observer.receive(agg(id++,base+bucket*10000+6000,"SELL",.401+bucket*.001,4),now-1);
 }
 const out=observer.tenSecondBars("FIL",base+60000);
 assert.equal(out.intervalMs,10000);
 assert.equal(out.bars.length,5);
 assert.equal(out.complete,true);
 assert.equal(out.gaps,0);
 assert.equal(out.bars[0].open,.4);
 assert.equal(out.bars[0].high,.401);
 assert.equal(out.bars[0].low,.4);
 assert.equal(out.bars[0].close,.401);
 assert.equal(out.bars[0].tradeCount,2);
 assert.ok(out.bars[0].buyNotionalUSDT>out.bars[0].sellNotionalUSDT);
});

test("10-second footprint marks missing trade buckets as gaps",()=>{
 const observer=new SpotFootprintObserver({coins:["FIL"],clock:()=>now-60000});
 const base=Math.floor((now-60000)/10000)*10000;
 [0,1,3,4].forEach((bucket,i)=>observer.receive(
  agg(i+1,base+bucket*10000+1000,"BUY",.4+i*.001,10),now-1));
 const out=observer.tenSecondBars("FIL",base+60000);
 assert.equal(out.bars.length,4);
 assert.equal(out.complete,false);
 assert.equal(out.gaps,1);
 assert.equal(out.bars.every(x=>x.complete),true);
});
