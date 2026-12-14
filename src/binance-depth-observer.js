// Read-only Binance Spot top-5 book observer for shared entry research.
// Uses the official partial-book stream, not L1 bookTicker or reconstructed depth.
const MAX_BOOK_AGE_MS=1500;
const finite=Number.isFinite,positive=x=>finite(x)&&x>0;
export function parseBinanceDepth5Message(payload,receivedAt=Date.now(),allowedCoins=null){
  const data=payload?.data??payload,stream=String(payload?.stream??"");
  const symbol=String(data?.s??stream.split("@")[0].toUpperCase());
  if(!/^[A-Z0-9]{2,16}USDT$/.test(symbol))return null;
  const coin=symbol.slice(0,-4);
  if(allowedCoins&& !allowedCoins.includes(coin))return null;
  const updateId=Number(data?.lastUpdateId);
  if(!Number.isSafeInteger(receivedAt)||receivedAt<=0||!Number.isSafeInteger(updateId)||updateId<0||
    !Array.isArray(data?.bids)||!Array.isArray(data?.asks)||
    data.bids.length<5||data.asks.length<5)return null;
  const parse=rows=>rows.slice(0,5).map(level=>({price:Number(level?.[0]),qty:Number(level?.[1])}));
  const bids=parse(data.bids),asks=parse(data.asks);
  if([...bids,...asks].some(x=>!positive(x.price)||!positive(x.qty)))return null;
  if(bids.some((x,i)=>i&&x.price>=bids[i-1].price)||
     asks.some((x,i)=>i&&x.price<=asks[i-1].price))return null;
  const bid=bids[0],ask=asks[0];
  if(bid.price>=ask.price)return null;
  const bidDepthQty=bids.reduce((s,x)=>s+x.qty,0),askDepthQty=asks.reduce((s,x)=>s+x.qty,0);
  const bidNotional=bids.reduce((s,x)=>s+x.price*x.qty,0);
  const askNotional=asks.reduce((s,x)=>s+x.price*x.qty,0);
  if(![bidDepthQty,askDepthQty,bidNotional,askNotional].every(positive))return null;
  return {coin,symbol,venue:"BINANCE_SPOT",source:"BINANCE_SPOT_DEPTH5",
    bid:bid.price,ask:ask.price,bidQty:bid.qty,askQty:ask.qty,
    bidDepthQty,askDepthQty,bidNotional,askNotional,depthLevels:5,
    depthMode:"BINANCE_PARTIAL_BOOK_DEPTH5",updateId,receivedAt,
    spreadBps:(ask.price-bid.price)/((ask.price+bid.price)/2)*10000};
}
export class BinanceDepthObserver{
  constructor({coins=[],WebSocketClass=globalThis.WebSocket,clock=Date.now}={}){
    this.coins=[...new Set(coins.filter(c=>/^[A-Z0-9]{2,16}$/.test(c)))];
    this.allowed=new Set(this.coins);this.WS=WebSocketClass;this.clock=clock;
    this.books=new Map();this.enabled=false;this.connected=false;this.error=null;
    this.messageCount=0;this.validCount=0;this.invalidCount=0;this.reconnectCount=0;
    this.startedAt=null;this.lastValidAt=null;this.lastConnectedAt=null;
    this.ws=null;this.timer=null;this.watchdogTimer=null;this.stalledReconnects=0;
  }
  receive(raw,receivedAt=this.clock()){
    let decoded;try{decoded=typeof raw==="string"?JSON.parse(raw):raw;}catch{this.invalidCount++;return false;}
    const book=parseBinanceDepth5Message(decoded,receivedAt,this.coins);
    if(!book){this.invalidCount++;return false;}
    const old=this.books.get(book.coin);
    if(old&&book.updateId<=old.updateId)return false;
    this.books.set(book.coin,book);this.validCount++;this.lastValidAt=receivedAt;
    return true;
  }
  snapshot(coin,now=this.clock()){
    const book=this.books.get(coin);
    if(!book||!Number.isSafeInteger(now)||now<book.receivedAt||
      now-book.receivedAt>MAX_BOOK_AGE_MS)return null;
    return structuredClone(book);
  }
  start(){
    if(this.enabled)return;
    this.enabled=true;this.startedAt=new Date(this.clock()).toISOString();this.connect();
    this.watchdogTimer=setInterval(()=>this.checkStreamHealth(),10000);
    this.watchdogTimer.unref?.();
  }
  connect(){
    if(!this.enabled)return;
    if(!this.WS){this.error="WEBSOCKET_UNAVAILABLE";return;}
    const streams=this.coins.map(c=>c.toLowerCase()+"usdt@depth5@100ms").join("/");
    if(!streams){this.error="NO_ENABLED_SPOT_MARKETS";return;}
    const url="wss://data-stream.binance.vision:443/stream?streams="+streams;
    try{
      const ws=new this.WS(url);this.ws=ws;
      ws.onopen=()=>{if(this.ws!==ws)return;this.connected=true;this.error=null;
        this.lastConnectedAt=this.clock();};
      ws.onmessage=e=>{if(this.ws!==ws)return;this.messageCount++;this.receive(e.data,this.clock());};
      ws.onerror=()=>{if(this.ws!==ws)return;this.error="BINANCE_DEPTH_WS_ERROR";this.connected=false;try{ws.close();}catch{}};
      ws.onclose=()=>{
        if(this.ws!==ws)return;this.ws=null;this.connected=false;
        if(this.enabled){
          const delay=Math.min(30000,1500*2**Math.min(this.reconnectCount++,4));
          this.timer=setTimeout(()=>this.connect(),delay);this.timer.unref?.();
        }
      };
    }catch(e){
      this.connected=false;this.error=String(e?.message??e).slice(0,120);
      this.timer=setTimeout(()=>this.connect(),8000);this.timer.unref?.();
    }
  }
  checkStreamHealth(now=this.clock()){
    if(!this.enabled||!this.connected||!this.ws)return false;
    const since=Math.max(this.lastConnectedAt??0,this.lastValidAt??0);
    if(!Number.isSafeInteger(now)||since<=0||now<since||now-since<=45000)return false;
    this.connected=false;this.error="BINANCE_DEPTH_STREAM_STALLED";this.stalledReconnects++;
    try{this.ws.close();}catch{}return true;
  }
  health(now=this.clock()){
    return {enabled:this.enabled,connected:this.connected,startedAt:this.startedAt,
      coins:this.coins.length,validBooks:[...this.coins].filter(c=>this.snapshot(c,now)).length,
      messageCount:this.messageCount,validCount:this.validCount,invalidCount:this.invalidCount,
      reconnectCount:this.reconnectCount,stalledReconnects:this.stalledReconnects,
      lastConnectedAt:this.lastConnectedAt?new Date(this.lastConnectedAt).toISOString():null,
      lastValidAt:this.lastValidAt?
        new Date(this.lastValidAt).toISOString():null,error:this.error,realOrders:false};
  }
  stop(){
    this.enabled=false;this.connected=false;clearTimeout(this.timer);clearInterval(this.watchdogTimer);
    try{this.ws?.close();}catch{}this.ws=null;
  }
}
