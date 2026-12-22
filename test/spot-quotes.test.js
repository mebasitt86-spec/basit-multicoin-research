import test from "node:test";
import assert from "node:assert/strict";
import {parseBookTicker,quoteIsFresh,detectSpotQuoteTouch,SpotQuoteObserver,selectV4SpotRestRefresh} from "../src/spot-quotes.js";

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


test("REST bookTicker fallback records fresh executable quote and keeps websocket update sequence",()=>{
 const o=new SpotQuoteObserver({coins:["FET","RENDER","APT"],WebSocketClass:null});
 try{
  const rest={symbol:"FETUSDT",bidPrice:"0.0861",bidQty:"2000",askPrice:"0.0862",askQty:"3000"};
  assert.equal(o.receiveRestTicker(rest,t),true);
  let q=o.quotes.get("FET");
  assert.equal(q.source,"BINANCE_SPOT_REST_FALLBACK");
  assert.equal(q.updateId,0);
  assert.equal(quoteIsFresh(q,t+1000,1500),true);
  const ws={data:{s:"FETUSDT",u:120,b:"0.08615",a:"0.08625",B:"1800",A:"2200"}};
  assert.equal(o.receive(JSON.stringify(ws),t+1001),true);
  q=o.quotes.get("FET");
  assert.equal(q.source,"BINANCE_SPOT_BOOKTICKER_WS");
  assert.equal(q.updateId,120);
  assert.equal(o.receiveRestTicker({...rest,bidPrice:"0.0862"},t+1002),false,
    "fresh WebSocket quote must not be overwritten by a REST response");
  assert.equal(o.quotes.get("FET").updateId,120);
  assert.equal(o.receive(JSON.stringify({...ws,data:{...ws.data,u:121}}),t+1003),true);
  assert.equal(o.quotes.get("FET").updateId,121);
  assert.equal(o.receiveRestTicker({...rest,symbol:"BTCUSDT"},t+1004),false);
  assert.equal(o.receiveRestTicker({...rest,askPrice:"0.08"},t+1004),false);
  assert.equal(o.report(t+1005).quotes.FET.source,"BINANCE_SPOT_BOOKTICKER_WS");
  assert.equal(o.report(t+1005).restValidCount,1);
  assert.equal(o.report(t+1005).websocketValidCount,2);
  assert.equal(o.report(t+1005).canCreateTrades,false);
 }finally{o.stop();}
});

test("REST fallback never keeps a stalled WebSocket transport marked healthy",()=>{
 const opened=[];
 class WS{constructor(){this.closed=0;opened.push(this);}close(){this.closed++;this.onclose?.();}}
 const o=new SpotQuoteObserver({coins:["BTC"],WebSocketClass:WS});
 try{
  o.start();const ws=opened[0];ws.onopen();
  const start=o.lastConnectedAt;
  const rest={symbol:"BTCUSDT",bidPrice:"100",askPrice:"100.1",bidQty:"2",askQty:"3"};
  assert.equal(o.receiveRestTicker(rest,start+50000),true);
  assert.equal(o.lastValidReceivedAt,null,"REST must not refresh WebSocket watchdog time");
  assert.equal(o.checkStreamHealth(start+50000),true);
  assert.equal(o.connected,false);
  assert.equal(o.stalledReconnects,1);
  assert.equal(o.report(start+50000).restValidCount,1);
 }finally{o.stop();}
});

test("V4 refresh prioritizes pending/open quotes, including pre-anchor quotes, without changing idle threshold",()=>{
 const coins=["BTC","ETH","SOL","XRP","DOGE"],now=t+1000,
  quotes=new Map(coins.map(c=>[c,{bid:100,ask:100.1,receivedAt:t}]));
 quotes.set("SOL",{bid:100,ask:100.1,receivedAt:now-100});
 quotes.set("XRP",{bid:100,ask:100.1,receivedAt:now-100});
 const books={BTC:{position:{}},ETH:{pendingSignal:-1,pendingEntryPlan:{observedAt:now-200,invalidatedAt:null}},
  SOL:{pendingSignal:-1,pendingEntryPlan:{observedAt:now-50,invalidatedAt:null}},
  XRP:{pendingSignal:-1,pendingEntryPlan:{observedAt:now-50,invalidatedAt:now-25}}};
 assert.deepEqual(selectV4SpotRestRefresh(coins,books,quotes,now),{requested:["BTC","ETH","SOL"],priority:["BTC","ETH","SOL"]});
 assert.deepEqual(selectV4SpotRestRefresh(coins,{},quotes,now+1),{requested:["BTC","ETH","DOGE"],priority:[]});
});
test("timely priority REST replaces older WS but cannot overwrite WS received in flight",()=>{
 const o=new SpotQuoteObserver({coins:["BTC"],WebSocketClass:null});
 const rest={symbol:"BTCUSDT",bidPrice:"100.01",bidQty:"2",askPrice:"100.11",askQty:"4"};
 o.receive(tick(100,100.1,10),t);
 assert.equal(o.receiveRestTicker(rest,t+1174,{priority:true,requestStartedAt:t+1000}),true);
 assert.equal(o.quotes.get("BTC").source,"BINANCE_SPOT_REST_FALLBACK");
 assert.equal(o.quotes.get("BTC").updateId,10);
 assert.equal(o.receive(tick(100.02,100.12,11),t+2020),true);
 assert.equal(o.receiveRestTicker(rest,t+2174,{priority:true,requestStartedAt:t+2000}),false);
 assert.equal(o.quotes.get("BTC").updateId,11);
 assert.equal(o.receiveRestTicker(rest,t+4000,{priority:true,requestStartedAt:t+2000}),false);
 assert.equal(o.receiveRestTicker(rest,t+4000,{priority:true,requestStartedAt:t+4001}),false);
 assert.equal(o.receiveRestTicker(rest,t+4000,{priority:true}),false);
 assert.equal(o.receive(tick(100.03,100.13,12),t+4001),true);
 assert.equal(o.quotes.get("BTC").updateId,12);
 assert.equal(o.report(t+4001).canCreateTrades,false);
});
test("one-second quiet-market polling keeps priority quote usable across regular ticks",()=>{
 const o=new SpotQuoteObserver({coins:["BTC"],WebSocketClass:null});
 const rest={symbol:"BTCUSDT",bidPrice:"100.01",bidQty:"2",askPrice:"100.11",askQty:"4"};
 o.receive(tick(100,100.1,10),t);
 for(let i=1;i<=5;i++){
  const request=t+i*1000,now=request+174;
  const s=selectV4SpotRestRefresh(["BTC"],{BTC:{position:{}}},o.quotes,request);
  assert.deepEqual(s.priority,["BTC"]);
  assert.equal(o.receiveRestTicker(rest,now,{priority:true,requestStartedAt:request}),true);
  assert.equal(quoteIsFresh(o.quotes.get("BTC"),now+999,1500),true);
  assert.equal(quoteIsFresh(o.quotes.get("BTC"),now+1501,1500),false);
 }
 assert.equal(o.lastValidReceivedAt,t,"REST does not fake WS health");
});
