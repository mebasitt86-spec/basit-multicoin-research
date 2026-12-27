// Read-only Binance SPOT best-bid/ask observer. Never creates or closes a paper trade.
// Spot bookTicker supplies no exchange-event timestamp: receivedAt is the local receipt time.
import {SpotFootprintObserver} from "./spot-footprint.js";
export function parseBookTicker(payload,receivedAt=Date.now()){
  const d=payload?.data??payload;
  if(!d||typeof d!=="object")return null;
  const symbol=String(d.s??"");
  if(!/^[A-Z0-9]{2,20}USDT$/.test(symbol))return null;
  const bid=Number(d.b),ask=Number(d.a),bidQty=Number(d.B),askQty=Number(d.A),id=Number(d.u);
  if(![bid,ask,bidQty,askQty,id].every(Number.isFinite)||
     !(bid>0&&ask>=bid&&bidQty>=0&&askQty>=0&&Number.isSafeInteger(id)&&id>=0))return null;
  if(!Number.isSafeInteger(receivedAt)||receivedAt<=0)return null;
  return {symbol,coin:symbol.slice(0,-4),bid,ask,bidQty,askQty,updateId:id,receivedAt,
    spreadBps:(ask-bid)/((bid+ask)/2)*10000};
}
export function quoteIsFresh(q,now=Date.now(),maxAgeMs=3000){
  return !!(q&&Number.isSafeInteger(q.receivedAt)&&Number.isFinite(q.bid)&&Number.isFinite(q.ask)&&
    q.bid>0&&q.ask>=q.bid&&now>=q.receivedAt&&now-q.receivedAt<=maxAgeMs);
}
// Priority is market-data scheduling only, never entry eligibility. The normal
// one-second poll plus a 1,000ms threshold can skip a quiet quote for two ticks.
// Keep the same request cadence and strict 1,500ms execution age; refresh the
// open/pending markets earlier, including a quote observed before its anchor.
export function selectV4SpotRestRefresh(coins,books,quotes,now){
 const requested=[],priority=[];
 for(const coin of coins){
  const book=books?.[coin],q=quotes?.get?.(coin);
  const terminal=book?.pendingEntryPlan;
  const invalidated=terminal?.signalAt===book?.pendingSignalTime&&terminal?.side===Number(book?.pendingSignal)&&Number.isSafeInteger(terminal?.invalidatedAt);
  const pending=!book?.position&&[-1,1].includes(Number(book?.pendingSignal))&&!invalidated;
  const plan=pending?book?.pendingEntryPlan:null;
  const anchorAt=plan&&plan.invalidatedAt===null&&Number.isSafeInteger(plan.observedAt)&&plan.observedAt<=now?plan.observedAt:null;
  const urgent=!!book?.position||pending;
  const beforeAnchor=anchorAt!==null&&(!q||q.receivedAt<anchorAt);
  if(!quoteIsFresh(q,now,urgent?500:1000)||beforeAnchor){
   requested.push(coin);if(urgent)priority.push(coin);
  }
 }
 return {requested,priority};
}
export function detectSpotQuoteTouch(position,quote,now=Date.now()){
  if(!position||!quoteIsFresh(quote,now))return null;
  const side=Number(position.side),stop=Number(position.stop),target=Number(position.target);
  if(![-1,1].includes(side)||!(stop>0&&target>0))return null;
  // A position exits on its executable side: long at bid, short at ask.
  const exitPrice=side===1?quote.bid:quote.ask;
  const stopHit=side===1?exitPrice<=stop:exitPrice>=stop;
  const targetHit=position.exitMode!=="atr_trail"&&(side===1?exitPrice>=target:exitPrice<=target);
  if(!stopHit&&!targetHit)return null;
  return {reason:stopHit?"STOP_TOUCH":"TARGET_TOUCH",side:side===1?"LONG":"SHORT",
    observedExitQuote:exitPrice,entryTime:position.entryTime??null,
    observedAt:new Date(quote.receivedAt).toISOString(),
    note:"Read-only Spot book quote touch; NOT an executed fill and NOT a futures mark."};
}
export class SpotQuoteObserver{
  constructor({coins=[],getPosition=()=>null,observeAggTrade=null,observeBookTicker=null,observeTransportGap=null,WebSocketClass=globalThis.WebSocket}={}){
    this.coins=coins.filter(c=>/^[A-Z0-9]{2,16}$/.test(c));
    this.getPosition=getPosition;this.observeAggTrade=observeAggTrade;this.observeBookTicker=observeBookTicker;this.observeTransportGap=observeTransportGap;this.WS=WebSocketClass;
    this.quotes=new Map();this.touches=new Map();this.latestUpdates=new Map();
    this.footprint=new SpotFootprintObserver({coins:this.coins});
    this.startedAt=null;this.connected=false;this.enabled=false;this.error=null;
    this.messageCount=0;this.validCount=0;this.restValidCount=0;this.aggTradeCount=0;this.reconnectCount=0;this.ws=null;this.timer=null;
    this.lastValidReceivedAt=null;this.lastConnectedAt=null;this.watchdogTimer=null;
    this.stalledReconnects=0;
  }
  receive(raw,receivedAt=Date.now()){
    let decoded;try{decoded=typeof raw==="string"?JSON.parse(raw):raw;}catch{return false;}
    const data=decoded?.data??decoded;
    if(data?.e==="aggTrade"){
      const accepted=this.footprint.receive(data,receivedAt);
      if(accepted){this.aggTradeCount++;this.lastValidReceivedAt=receivedAt;
       // Research observer failures must not interrupt the primary market feed.
       try{this.observeAggTrade?.(data,receivedAt);}catch{}}
      return accepted;
    }
    const q=parseBookTicker(decoded,receivedAt);
    if(!q||!this.coins.includes(q.coin))return false;
    const previous=this.quotes.get(q.coin);
    if(previous&&q.updateId<=previous.updateId)return false;
    this.quotes.set(q.coin,{...q,source:"BINANCE_SPOT_BOOKTICKER_WS"});this.validCount++;this.lastValidReceivedAt=receivedAt;
    try{this.observeBookTicker?.(q)}catch{}
    const p=this.getPosition(q.coin),touch=detectSpotQuoteTouch(p,q,receivedAt);
    if(touch){
      const key=[q.coin,p.entryTime??p.entryBarTime??"",p.side].join("|");
      const old=this.touches.get(key);
      if(!old||old.reason!==touch.reason)this.touches.set(key,{coin:q.coin,...touch});
      if(this.touches.size>150){const first=this.touches.keys().next().value;this.touches.delete(first);}
    }
    return true;
  }
  // Public read-only REST fallback for subscribed V4 Spot markets.
  // Prefer a fresh WebSocket quote if one arrived while the REST request was in flight.
  // Preserve the WebSocket update id so the next WS event still passes ordering checks.
  receiveRestTicker(row,receivedAt=Date.now(),{priority=false,requestStartedAt=null}={}){
    const symbol=String(row?.symbol??"");
    if(!symbol.endsWith("USDT"))return false;
    const coin=symbol.slice(0,-4);
    if(!this.coins.includes(coin))return false;
    const previous=this.quotes.get(coin);
    // A priority refresh may replace a still-fresh but older WS
    // observation only if the HTTP request began after that observation.
    // Preserve a WS event arriving during the request. REST has no exchange timestamp.
    const timelyPriority=priority===true&&Number.isSafeInteger(requestStartedAt)&&
       requestStartedAt>0&&requestStartedAt<=receivedAt&&receivedAt-requestStartedAt<=1500;
    if(priority===true&&!timelyPriority)return false;
    if(previous?.source==="BINANCE_SPOT_BOOKTICKER_WS"&&
       quoteIsFresh(previous,receivedAt,1500)&&
       (!timelyPriority||previous.receivedAt>=requestStartedAt))return false;
    if(previous&&previous.receivedAt>receivedAt)return false;
    const updateId=Number.isSafeInteger(previous?.updateId)?previous.updateId:0;
    const q=parseBookTicker({s:symbol,u:updateId,b:row.bidPrice,a:row.askPrice,
      B:row.bidQty,A:row.askQty},receivedAt);
    if(!q)return false;
    this.quotes.set(coin,{...q,source:"BINANCE_SPOT_REST_FALLBACK"});
    this.validCount++;this.restValidCount++;
    // REST receipts must not keep the WebSocket all-stream watchdog alive.
    const p=this.getPosition(coin),touch=detectSpotQuoteTouch(p,q,receivedAt);
    if(touch){
      const key=[coin,p.entryTime??p.entryBarTime??"",p.side].join("|");
      const old=this.touches.get(key);
      if(!old||old.reason!==touch.reason)this.touches.set(key,{coin,...touch});
      if(this.touches.size>150){const first=this.touches.keys().next().value;this.touches.delete(first);}
    }
    return true;
  }
  start(){
    if(this.enabled)return;
    this.enabled=true;this.startedAt=new Date().toISOString();this.connect();
    // Entire combined transport only: individual quiet markets remain stale.
    this.watchdogTimer=setInterval(()=>this.checkStreamHealth(),10000);
    this.watchdogTimer.unref?.();
  }
  connect(){
    if(!this.enabled)return;
    if(!this.WS){this.error="WEBSOCKET_UNAVAILABLE";return;}
    const streams=this.coins.flatMap(c=>{
      const symbol=c.toLowerCase()+"usdt";
      return [symbol+"@bookTicker",symbol+"@aggTrade"];
    }).join("/");
    if(!streams){this.error="NO_ENABLED_SPOT_MARKETS";return;}
    const url="wss://data-stream.binance.vision:443/stream?streams="+streams;
    try{
      const ws=new this.WS(url);this.ws=ws;
      ws.onopen=()=>{
       if(this.ws!==ws)return;
       this.connected=true;this.error=null;this.reconnectCount=0;this.lastConnectedAt=Date.now();
      };
      ws.onmessage=e=>{
       if(this.ws!==ws)return;
       this.messageCount++;this.receive(e.data,Date.now());
      };
      ws.onerror=()=>{
       if(this.ws!==ws)return;
       this.error="SPOT_BOOK_SOCKET_ERROR";this.connected=false;
       try{ws.close();}catch{}
      };
      ws.onclose=()=>{
       if(this.ws!==ws)return;
       this.ws=null;this.connected=false;
       try{this.observeTransportGap?.(Date.now())}catch{}
       if(this.enabled){
        const delay=Math.min(30000,1500*2**Math.min(this.reconnectCount++,4));
        this.timer=setTimeout(()=>this.connect(),delay);this.timer.unref?.();
       }
      };
    }catch(e){this.connected=false;this.error=String(e?.message||e).slice(0,140);
      this.timer=setTimeout(()=>this.connect(),8000);this.timer.unref?.();}
  }
  // Never reconnect because just ONE coin is quiet. Detect entire stream stall.
  checkStreamHealth(now=Date.now()){
    if(!this.enabled||!this.connected||!this.ws)return false;
    const since=Math.max(this.lastConnectedAt??0,this.lastValidReceivedAt??0);
    if(!Number.isSafeInteger(now)||since<=0||now<since||now-since<=45000)return false;
    this.connected=false;this.error="SPOT_ALL_STREAMS_STALLED";
    this.stalledReconnects++;
    try{this.ws.close();}catch{}
    return true;
  }
  stop(){
    this.enabled=false;this.connected=false;
    clearTimeout(this.timer);clearInterval(this.watchdogTimer);
    try{this.ws?.close()}catch{}
    this.ws=null;
  }
  report(now=Date.now()){
    const quotes=Object.fromEntries(this.coins.map(c=>{
      const q=this.quotes.get(c);
      return [c,q?{source:q.source??"BINANCE_SPOT_BOOKTICKER_WS",bid:q.bid,ask:q.ask,
        spreadBps:Math.round(q.spreadBps*100)/100,receivedAt:q.receivedAt,
        ageMs:now-q.receivedAt,
        fresh:quoteIsFresh(q,now,3000),
        strictFresh:quoteIsFresh(q,now,1500),
        displayFresh:quoteIsFresh(q,now,1500)}:null];
    }));
    const quoteRows=Object.entries(quotes);
    const staleForExecution=quoteRows.filter(([,q])=>!q?.strictFresh).map(([coin])=>coin);
    const staleForDisplay=quoteRows.filter(([,q])=>!q?.displayFresh).map(([coin])=>coin);
    return {mode:"READ_ONLY_SPOT_QUOTE_OBSERVER",canCreateTrades:false,canModifyLedgers:false,
      enabled:this.enabled,connected:this.connected,startedAt:this.startedAt,error:this.error,
      markets:this.coins.length,marketsFresh:Object.values(quotes).filter(q=>q?.fresh).length,
      marketsStrictFresh:Object.values(quotes).filter(q=>q?.strictFresh).length,
      marketsDisplayFresh:Object.values(quotes).filter(q=>q?.displayFresh).length,
      staleForExecution,staleForDisplay,
      freshnessThresholdsMs:{transport:3000,strictExecutionAdmission:1500,displayOnly:1500},
      messageCount:this.messageCount,validCount:this.validCount,
      websocketValidCount:this.validCount-this.restValidCount,
      restValidCount:this.restValidCount,
      aggTradeCount:this.aggTradeCount,reconnectCount:this.reconnectCount,
      stalledReconnects:this.stalledReconnects,lastValidReceivedAt:this.lastValidReceivedAt,
      lastConnectedAt:this.lastConnectedAt,
      allStreamSilenceMs:this.lastValidReceivedAt===null?null:now-this.lastValidReceivedAt,
      quotes,touches:[...this.touches.values()].slice(-40),
      footprint:this.footprint.report(now,this.quotes),
      disclosure:"Binance Spot bookTicker has no exchange event timestamp; local receipt times only. Quote touches are NOT executed exits."};
  }
}
