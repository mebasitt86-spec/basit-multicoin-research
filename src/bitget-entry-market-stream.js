// Read-only Bitget UTA futures public-trade and five-level book observer for XAU/XAG.
// No private channels, authentication, orders, or historical trade backfill.
const SYMBOLS=Object.freeze(["XAUUSDT","XAGUSDT"]);
const WS_URL="wss://ws.bitget.com/v3/ws/public";
const MAX_TRADES=12000,STALE_TRADE_MS=30000,STALE_BOOK_MS=1500;
const finite=Number.isFinite,positive=x=>finite(x)&&x>0;

export function parseBitgetExecutionMessage(payload,receivedAt=Date.now()){
  const arg=payload?.arg;
  if(arg?.instType!=="usdt-futures"||!SYMBOLS.includes(arg?.symbol)||
    !Number.isSafeInteger(receivedAt)||receivedAt<=0||!Array.isArray(payload?.data))return null;
  const symbol=arg.symbol,coin=symbol.slice(0,-4),topic=arg.topic;
  if(topic==="publicTrade"){
    // UTA removed publicTrade snapshots for live channels in November 2026.
    // Accept only incremental updates so old prints cannot be mistaken for forward evidence.
    if(payload.action!=="update")return {kind:"IGNORED_TRADE_SNAPSHOT",symbol,rows:[]};
    const rows=[];
    for(const t of payload.data){
      const price=Number(t?.p),size=Number(t?.v),time=Number(t?.T),id=String(t?.i??"");
      const side=String(t?.S??"").toLowerCase();
      if(!positive(price)||!positive(size)||!Number.isSafeInteger(time)||time<=0||
        time>receivedAt+3000||time<receivedAt-120000||!id||
        !["buy","sell"].includes(side))continue;
      rows.push({symbol,coin,price,size,time,id,side,receivedAt,notional:price*size});
    }
    return {kind:"TRADES",symbol,rows};
  }
  if(topic==="books5"){
    if(!["snapshot","update"].includes(payload.action)||payload.data.length!==1)return null;
    const d=payload.data[0],asks=d?.a,bids=d?.b,ts=Number(d?.ts??payload.ts);
    if(!Array.isArray(asks)||!Array.isArray(bids)||asks.length<1||bids.length<1||
      !Number.isSafeInteger(ts)||ts<=0||ts>receivedAt+3000||receivedAt-ts>3000)return null;
    const parseLevels=rows=>rows.slice(0,5).map(x=>({price:Number(x?.[0]),qty:Number(x?.[1])}))
      .filter(x=>positive(x.price)&&positive(x.qty));
    const a=parseLevels(asks),b=parseLevels(bids);
    if(!a.length||!b.length)return null;
    const ask=a.reduce((x,y)=>x.price<y.price?x:y),bid=b.reduce((x,y)=>x.price>y.price?x:y);
    if(ask.price<bid.price)return null;
    const askDepthQty=a.reduce((s,x)=>s+x.qty,0),bidDepthQty=b.reduce((s,x)=>s+x.qty,0);
    const askNotional=a.reduce((s,x)=>s+x.price*x.qty,0),bidNotional=b.reduce((s,x)=>s+x.price*x.qty,0);
    return {kind:"BOOK",quote:{coin,symbol,venue:"BITGET",source:"BITGET_UTA_BOOKS5",
      bid:bid.price,ask:ask.price,bidQty:bidDepthQty,askQty:askDepthQty,
      bidDepthQty,askDepthQty,bidNotional,askNotional,topBidQty:bid.qty,topAskQty:ask.qty,
      spreadBps:(ask.price-bid.price)/((ask.price+bid.price)/2)*10000,
      depthLevels:5,depthMode:"BITGET_BOOKS5_SNAPSHOT",receivedAt,
      quoteAt:new Date(ts).toISOString(),exchangeAt:ts}};
  }
  return null;
}
export function summarizeBitgetOneMinuteFlow(trades,startedAt,now=Date.now(),side=1){
  const windowStart=Math.max(now-60000,startedAt),windowEnd=now;
  const rows=(trades??[]).filter(t=>t.time>=windowStart&&t.time<=windowEnd)
    .sort((a,b)=>a.time-b.time);
  const age=rows.length?now-rows.at(-1).receivedAt:null;
  const buy=rows.filter(x=>x.side==="buy").reduce((s,x)=>s+x.size,0);
  const sell=rows.filter(x=>x.side==="sell").reduce((s,x)=>s+x.size,0);
  const total=buy+sell,deltaPct=total>0?(buy-sell)/total*100:null;
  const notional=rows.reduce((s,x)=>s+x.notional,0);
  const priceChangePct=rows.length>1?(rows.at(-1).price/rows[0].price-1)*100:null;
  const complete=startedAt<=now-60000;
  let signal="INSUFFICIENT_ACTIVITY";
  if(complete&&age!==null&&age<=STALE_TRADE_MS&&rows.length>=8&&notional>=500&&
    finite(deltaPct)&&finite(priceChangePct)){
    if(deltaPct>=20&&priceChangePct>=.04)signal="BUY_PRESSURE";
    else if(deltaPct<=-20&&priceChangePct<=-.04)signal="SELL_PRESSURE";
    else if(deltaPct>=20&&priceChangePct<=.02)signal="BUYERS_ABSORBED_CANDIDATE";
    else if(deltaPct<=-20&&priceChangePct>=-.02)signal="SELLERS_ABSORBED_CANDIDATE";
    else signal="MIXED";
  }
  const status=age===null?"WAITING_FOR_TRADES":age>STALE_TRADE_MS?"STALE":
    !complete?"WARMING":signal;
  const aligned=side===1?signal==="BUY_PRESSURE":signal==="SELL_PRESSURE";
  const adverse=side===1?["SELL_PRESSURE","BUYERS_ABSORBED_CANDIDATE"].includes(signal):
    ["BUY_PRESSURE","SELLERS_ABSORBED_CANDIDATE"].includes(signal);
  const flowStatus=aligned?"FLOW_CONFIRMED":adverse?"FLOW_CONFLICT":
    status==="STALE"?"STALE":status==="WARMING"?"WARMING":"WAIT_FOR_FLOW";
  return {status:flowStatus,signal,windowStartAt:new Date(windowStart).toISOString(),
    windowEndAt:new Date(windowEnd).toISOString(),complete,tradeCount:rows.length,
    buyVolume:buy,sellVolume:sell,deltaPct,notionalUSDT:notional,
    priceChangePct,tradeAgeMs:age,source:"BITGET_UTA_PUBLIC_TRADE",
    disclosure:"Forward-only incremental Bitget futures public trades; trade size is exchange base-coin units, and price×size is a notional estimate. No historical snapshot is counted."};
}
export class BitgetEntryMarketStream{
  constructor({WebSocketCtor=globalThis.WebSocket,clock=Date.now,symbols=SYMBOLS}={}){
    if(!Array.isArray(symbols)||symbols.some(x=>!SYMBOLS.includes(x)))throw Error("UNAPPROVED_BITGET_EXECUTION_SYMBOL");
    this.WS=WebSocketCtor;this.clock=clock;this.symbols=[...new Set(symbols)];
    this.startedAt=clock();this.books=new Map();this.trades=new Map(this.symbols.map(s=>[s,[]]));
    this.tradeIds=new Map(this.symbols.map(s=>[s,new Set()]));
    this.connected=false;this.started=false;this.events=0;this.acceptedTrades=0;
    this.ignoredSnapshots=0;this.invalid=0;this.reconnects=0;this.error=null;
  }
  receive(raw,receivedAt=this.clock()){
    let payload;try{payload=typeof raw==="string"?JSON.parse(raw):raw;}catch{this.invalid++;return false;}
    const parsed=parseBitgetExecutionMessage(payload,receivedAt);
    if(parsed?.kind==="IGNORED_TRADE_SNAPSHOT"){this.ignoredSnapshots++;return false;}
    if(!parsed){this.invalid++;return false;}
    if(parsed.kind==="BOOK"){
      const old=this.books.get(parsed.quote.symbol);
      if(old&&parsed.quote.exchangeAt<old.exchangeAt)return false;
      this.books.set(parsed.quote.symbol,parsed.quote);this.events++;return true;
    }
    if(parsed.kind==="TRADES"){
      const ids=this.tradeIds.get(parsed.symbol),rows=this.trades.get(parsed.symbol);
      for(const trade of parsed.rows){
        if(ids.has(trade.id))continue;
        ids.add(trade.id);rows.push(trade);this.acceptedTrades++;
      }
      if(ids.size>MAX_TRADES){
        rows.sort((a,b)=>a.time-b.time);
        const keep=rows.slice(-MAX_TRADES);ids.clear();for(const x of keep)ids.add(x.id);
        rows.splice(0,rows.length,...keep);
      }
      this.events++;return true;
    }
    return false;
  }
  quote(symbol,now=this.clock()){
    const q=this.books.get(symbol);
    return q&&q.receivedAt<=now&&now-q.receivedAt<=STALE_BOOK_MS&&
      now>=q.exchangeAt&&now-q.exchangeAt<=3000?structuredClone(q):null;
  }
  flow(symbol,side=1,now=this.clock()){
    if(!this.trades.has(symbol)||![-1,1].includes(side))return null;
    return summarizeBitgetOneMinuteFlow(this.trades.get(symbol),this.startedAt,now,side);
  }
  health(now=this.clock()){
    return {enabled:this.started,connected:this.connected,startedAt:new Date(this.startedAt).toISOString(),
      symbols:this.symbols,events:this.events,acceptedTrades:this.acceptedTrades,
      ignoredSnapshots:this.ignoredSnapshots,invalid:this.invalid,reconnects:this.reconnects,
      error:this.error,books:Object.fromEntries(this.symbols.map(s=>[s,{
        fresh:!!this.quote(s,now),quoteAt:this.books.get(s)?.quoteAt??null,
        depthLevels:5,source:"BITGET_UTA_BOOKS5_SNAPSHOT"}])),
      flow:Object.fromEntries(this.symbols.map(s=>[s,{LONG:this.flow(s,1,now),SHORT:this.flow(s,-1,now)}])),
      realOrders:false};
  }
  start(){
    if(this.started||!this.WS)return;
    this.started=true;this.connect();
  }
  connect(){
    let socket;try{socket=new this.WS("wss://ws.bitget.com/v3/ws/public");}
    catch(e){this.error=String(e?.message??e).slice(0,120);this.retry();return;}
    this.socket=socket;let ping=null,lastPong=this.clock();
    socket.onopen=()=>{
      if(this.socket!==socket)return;this.connected=true;this.error=null;lastPong=this.clock();
      const args=this.symbols.flatMap(symbol=>[
        {instType:"usdt-futures",topic:"publicTrade",symbol},
        {instType:"usdt-futures",topic:"books5",symbol}
      ]);
      socket.send(JSON.stringify({op:"subscribe",args}));
      ping=setInterval(()=>{
        if(this.clock()-lastPong>65000){try{socket.close();}catch{};return;}
        try{socket.send("ping");}catch{try{socket.close();}catch{}}
      },30000);ping.unref?.();
    };
    socket.onmessage=e=>{
      if(this.socket!==socket)return;
      const raw=String(e.data);
      if(raw==="pong"){lastPong=this.clock();return;}
      try{
        const m=JSON.parse(raw);
        if(m.event==="error"){this.error=String(m.code??"BITGET_SUBSCRIBE_ERROR");return;}
        if(m.event)return;
        this.receive(m,this.clock());
      }catch{this.invalid++;}
    };
    socket.onerror=()=>{if(this.socket===socket)this.error="BITGET_EXECUTION_WS_ERROR";};
    socket.onclose=()=>{
      clearInterval(ping);if(this.socket!==socket)return;
      this.connected=false;this.socket=null;this.reconnects++;this.retry();
    };
  }
  retry(){
    if(!this.started)return;
    const delay=Math.min(30000,1500*2**Math.min(this.reconnects,4));
    const timer=setTimeout(()=>this.connect(),delay);timer.unref?.();
  }
  stop(){
    this.started=false;this.connected=false;
    try{this.socket?.close();}catch{}
    this.socket=null;
  }
}


const TF_MS=Object.freeze({"1m":60000,"5m":300000});
export async function fetchBitgetExecutionCandles(symbol,timeframe,{fetcher=fetch,clock=Date.now}={}){
  if(!SYMBOLS.includes(symbol)||!Object.hasOwn(TF_MS,timeframe))throw Error("UNAPPROVED_BITGET_EXECUTION_CANDLES");
  const now=clock(),step=TF_MS[timeframe],url=new URL("https://api.bitget.com/api/v3/market/candles");
  for(const [k,v] of Object.entries({category:"USDT-FUTURES",symbol,interval:timeframe,type:"market",limit:"100"}))
    url.searchParams.set(k,v);
  const response=await fetcher(url,{signal:AbortSignal.timeout(10000),headers:{Accept:"application/json"}});
  if(!response.ok)throw Error("BITGET_EXECUTION_CANDLES_HTTP_"+response.status);
  const json=await response.json();
  if(json?.code!=="00000"||!Array.isArray(json.data))throw Error("BITGET_EXECUTION_CANDLES_INVALID_RESPONSE");
  const bars=json.data.map(x=>({time:Number(x[0]),open:Number(x[1]),high:Number(x[2]),
    low:Number(x[3]),close:Number(x[4]),volume:Number(x[5])}))
    .filter(x=>Number.isSafeInteger(x.time)&&x.time+step<=now)
    .sort((a,b)=>a.time-b.time);
  const unique=[...new Map(bars.map(x=>[x.time,x])).values()];
  if(unique.length<24||unique.at(-1)?.time!==Math.floor(now/step)*step-step)
    throw Error("BITGET_EXECUTION_CANDLES_STALE_OR_INCOMPLETE");
  for(let i=0;i<unique.length;i++){
    const x=unique[i];
    if(x.time%step!==0||![x.open,x.high,x.low,x.close,x.volume].every(finite)||
      !(x.open>0&&x.high>0&&x.low>0&&x.close>0&&x.volume>=0)||
      x.high<Math.max(x.open,x.close,x.low)||x.low>Math.min(x.open,x.close,x.high)||
      (i&&x.time-unique[i-1].time!==step))throw Error("BITGET_EXECUTION_CANDLES_GAP_OR_INVALID");
  }
  return unique;
}
