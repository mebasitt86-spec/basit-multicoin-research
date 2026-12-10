import test from "node:test";
import assert from "node:assert/strict";
import {parseBookTicker,quoteIsFresh,detectSpotQuoteTouch,SpotQuoteObserver} from "../src/spot-quotes.js";

const t=Date.UTC(2026,10,13,10),tick=(bid,ask,id=1)=>({data:{s:"BTCUSDT",u:id,b:String(bid),a:String(ask),B:"2",A:"4"}});
test("Spot bookTicker parser validates executable quote and rejects stale/out-of-order",()=>{
 const q=parseBookTicker(tick(100,100.1),t);
 assert.equal(q.coin,"BTC");assert.equal(q.ask,100.1);
 assert.equal(quoteIsFresh(q,t+2000),true);
 assert.equal(quoteIsFresh(q,t+3100),false);
 assert.equal(parseBookTicker(tick(101,100),t),null);
 assert.equal(parseBookTicker(tick(-1,100),t),null);
 assert.equal(parseBookTicker('invalid',t),null);
});
test("long uses bid, short uses ask and trailing mode ignores fixed target",()=>{
 const q=parseBookTicker(tick(99,100),t);
 const base={stop:99.5,target:101,entryTime:t-1000};
 assert.equal(detectSpotQuoteTouch({...base,side:1},q,t)?.reason,"STOP_TOUCH");
 assert.equal(detectSpotQuoteTouch({...base,side:-1,stop:99,target:100.5},q,t)?.reason,"STOP_TOUCH");
 const high=parseBookTicker(tick(102,103),t);
 assert.equal(detectSpotQuoteTouch({...base,side:1,stop:98},high,t)?.reason,"TARGET_TOUCH");
 assert.equal(detectSpotQuoteTouch({...base,side:1,stop:98,exitMode:"atr_trail"},high,t),null);
 assert.equal(detectSpotQuoteTouch({...base,side:1},q,t+5000),null);
});
test("observer records touches only in memory and never fabricates a trade",()=>{
 const p={side:1,stop:99.5,target:105,entryTime:t-5000};
 const obs=new SpotQuoteObserver({coins:["BTC"],getPosition:()=>p,WebSocketClass:null});
 assert.equal(obs.receive(JSON.stringify(tick(99,100)),t),true);
 assert.equal(obs.receive(JSON.stringify(tick(90,91)),t+1),false,"old updateId rejected");
 assert.equal(obs.report(t).touches.length,1);
 assert.equal(obs.report(t).canModifyLedgers,false);
 assert.equal(obs.report(t).canCreateTrades,false);
 assert.equal(obs.report(t).quotes.BTC.fresh,true);
});

test("watchdog reconnects only when ALL streams stall and never fabricates quotes or fills",()=>{
 const opened=[];
 class WS{constructor(){this.closed=0;opened.push(this);}close(){this.closed++;this.onclose?.();}}
 const o=new SpotQuoteObserver({coins:["BTC","ETH"],WebSocketClass:WS});
 try{
  o.start();const ws=opened[0];ws.onopen();
  const start=o.lastConnectedAt;
  assert.equal(o.checkStreamHealth(start+30000),false);
  assert.equal(o.receive(JSON.stringify(tick(100,100.1,1)),start+35000),true);
  assert.equal(o.checkStreamHealth(start+50000),false,"BTC events keep transport alive while ETH quiet");
  assert.equal(o.checkStreamHealth(start+80001),true,"all markets silent >45s");
  assert.equal(ws.closed,1);assert.equal(o.connected,false);
  assert.equal(o.stalledReconnects,1);
  assert.equal(o.report(start+80001).canModifyLedgers,false);
  assert.equal(o.report(start+80001).quotes.ETH,null);
 }finally{o.stop();}
});

test("quote status reports transport, strict execution and display freshness independently",()=>{
 const obs=new SpotQuoteObserver({coins:["BTC"],WebSocketClass:null});
 try{
  obs.receive(JSON.stringify(tick(100,100.1)),t);
  const recent=obs.report(t+2000);
  assert.equal(recent.marketsFresh,1);
  assert.equal(recent.marketsStrictFresh,0);
  assert.equal(recent.marketsDisplayFresh,0);
  assert.deepEqual(recent.staleForExecution,["BTC"]);
  assert.deepEqual(recent.staleForDisplay,["BTC"]);
  assert.equal(recent.freshnessThresholdsMs.strictExecutionAdmission,1500);
  assert.equal(recent.freshnessThresholdsMs.displayOnly,1500);
  const expired=obs.report(t+16000);
  assert.equal(expired.marketsFresh,0);
  assert.equal(expired.marketsStrictFresh,0);
  assert.equal(expired.marketsDisplayFresh,0);
  assert.deepEqual(expired.staleForDisplay,["BTC"]);
 }finally{obs.stop();}
});
