// Bitget UTA public ticker, no authentication or order routes.
const positive=v=>v!==null&&v!==undefined&&String(v).trim()!==""&&Number.isFinite(+v)&&+v>0;
export function parseGoldTicker(m,now,symbol="XAUUSDT"){
 if(m?.arg?.instType!=="usdt-futures"||m.arg.topic!=="ticker"||m.arg.symbol!==symbol||m.action!=="snapshot"||!Array.isArray(m.data)||m.data.length!==1)return null;
 const r=m.data[0],ts=Number(m.ts);
 if(!r||![r.bid1Price,r.ask1Price,r.bid1Size,r.ask1Size,r.markPrice].every(positive)||+r.ask1Price<+r.bid1Price||!Number.isSafeInteger(ts)||ts>now||now-ts>3000)return null;
 return {symbol,receivedAt:now,venue:"BITGET",state:"SAMPLE_VERIFIED",source:"BITGET_PUBLIC_WEBSOCKET",bid:+r.bid1Price,ask:+r.ask1Price,bidQty:+r.bid1Size,askQty:+r.ask1Size,mark:+r.markPrice,quoteAt:new Date(ts).toISOString()};
}
export class BitgetGoldStream{
 constructor({WebSocketCtor=globalThis.WebSocket,clock=Date.now,symbol="XAUUSDT"}={}){if(!["XAUUSDT","XAGUSDT"].includes(symbol))throw Error("UNAPPROVED_METAL_STREAM");this.symbol=symbol;this.WS=WebSocketCtor;this.clock=clock;this.quote=null;this.connected=false;this.events=0;this.invalid=0;this.reconnects=0;this.error=null;}
 fresh(now=this.clock()){const at=Date.parse(this.quote?.quoteAt??"");return this.connected&&Number.isFinite(at)&&now>=at&&now-at<=3000?this.quote:null;}
 health(){return {connected:this.connected,fresh:!!this.fresh(),events:this.events,invalid:this.invalid,reconnects:this.reconnects,error:this.error,realOrders:false};}
 start(){if(this.started||!this.WS)return;this.started=true;this.connect();}
 connect(){let socket;try{socket=new this.WS("wss://ws.bitget.com/v3/ws/public");}catch(e){this.error=String(e.message).slice(0,100);setTimeout(()=>this.connect(),5000).unref();return;}
 this.socket=socket;let lastPong=this.clock(),ping=null;
 socket.onopen=()=>{this.connected=true;lastPong=this.clock();socket.send(JSON.stringify({op:"subscribe",args:[{instType:"usdt-futures",topic:"ticker",symbol:this.symbol}]}));ping=setInterval(()=>{if(this.clock()-lastPong>65000){socket.close();return;}try{socket.send("ping");}catch{socket.close();}},30000);ping.unref();};
 socket.onmessage=e=>{if(this.socket!==socket)return;try{const raw=String(e.data);if(raw==="pong"){lastPong=this.clock();return;}const m=JSON.parse(raw);if(m.event==="error"){this.error=String(m.code??"SUBSCRIBE_ERROR");return;}if(m.event)return;const q=parseGoldTicker(m,this.clock(),this.symbol);if(!q||this.quote&&Date.parse(q.quoteAt)<Date.parse(this.quote.quoteAt)){this.invalid++;return;}this.quote=q;this.events++;this.error=null;}catch{this.invalid++;}};
 socket.onerror=()=>{this.error="BITGET_PUBLIC_WS_ERROR";};
 socket.onclose=()=>{clearInterval(ping);if(this.socket!==socket)return;this.connected=false;this.quote=null;this.reconnects++;setTimeout(()=>this.connect(),5000).unref();};
 }
}
