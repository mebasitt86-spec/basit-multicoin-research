// Research transport only. Runs the unchanged Shadow in a dedicated worker,
// on sharded public sockets, never supplying primary quotes/trades or orders.
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {EventSweepResearch} from './live-event-sweep-shadow.js';
import {parseBookTicker} from './spot-quotes.js';
import {parseSpotAggTrade} from './spot-footprint.js';
export const TRANSPORT_REV='EVENT_SWEEP_ISOLATED_TRANSPORT_20261228';
const validCoins=coins=>[...new Set(coins.filter(c=>typeof c==='string'&&/^[A-Z0-9]{2,16}$/.test(c)))].slice(0,31);
export function splitCoins(coins){const c=validCoins(coins),groups=[c.filter(x=>x==='BTC'||x==='ETH')];const other=c.filter(x=>x!=='BTC'&&x!=='ETH');for(let i=0;i<other.length;i+=15)groups.push(other.slice(i,i+15));return groups.filter(x=>x.length)}
export class ResearchSocket {
 constructor({coins,engine,clock=Date.now,WS=globalThis.WebSocket,setTimer=setTimeout,clearTimer=clearTimeout}){
  this.coins=coins;this.marketSet=new Set(coins);this.engine=engine;this.clock=clock;this.WS=WS;this.setTimer=setTimer;this.clearTimer=clearTimer;
  this.enabled=false;this.status='IDLE';this.socket=null;this.timer=null;this.attempts=0;this.connections=0;this.bad=0;this.lastValidAt=null;this.connectedAt=null;this.trades=new Map();this.quotes=new Map();
 }
 start(){if(!this.enabled){this.enabled=true;this.connect()}}
 connect(){
  if(!this.enabled||this.socket)return;
  const streams=this.coins.flatMap(c=>[c.toLowerCase()+'usdt@bookTicker',c.toLowerCase()+'usdt@aggTrade']).join('/');
  if(!streams)return;
  let ws;try{ws=new this.WS('wss://data-stream.binance.vision:443/stream?streams='+streams)}catch{this.status='UNAVAILABLE';this.retry();return}
  this.socket=ws;this.status='CONNECTING';this.connectingAt=this.clock();
  ws.onopen=()=>{if(this.socket!==ws)return;this.status='CONNECTED';this.connections++;this.connectedAt=this.clock();this.lastValidAt=null;this.attempts=0};
  ws.onmessage=e=>{if(this.socket===ws)this.receive(e.data,this.clock())};
  ws.onerror=()=>{if(this.socket===ws)this.disconnect(ws,'SOCKET_ERROR')};
  ws.onclose=e=>{if(this.socket===ws){if(e?.code===1008||e?.code===1013){this.enabled=false;this.disconnect(ws,'PROVIDER_RESTRICTION')}else this.disconnect(ws,'SOCKET_CLOSED')}};
 }
 retry(){if(!this.enabled||this.timer)return;if(this.attempts>=6){this.status='RECONNECT_LIMIT';this.enabled=false;return}const delay=Math.min(60000,10000*2**Math.min(this.attempts++,3));this.timer=this.setTimer(()=>{this.timer=null;this.connect()},delay);this.timer?.unref?.()}
 disconnect(ws,why){
  if(this.socket!==ws)return;this.socket=null;this.status=why;
  const at=this.clock();
  // An actual shard disconnect invalidates only its markets.
  for(const c of this.coins){const s=this.engine.markets.get(c);if(s){s.reset(at,'WS_DISCONNECTED');s.last=null;s.quote=null}}
  try{ws.close()}catch{}this.retry();
 }
 receive(raw,at){
  try{const decoded=typeof raw==='string'?JSON.parse(raw):raw,d=decoded?.data??decoded;
   if(d?.e==='aggTrade'){
    const t=parseSpotAggTrade(d,at);if(!t||!this.marketSet.has(t.coin)){this.bad++;return false}
    const prev=this.trades.get(t.coin);
    if(prev!==undefined&&t.aggId<=prev)return false;
    this.trades.set(t.coin,t.aggId);this.lastValidAt=at;this.engine.trade(d,at);return true;
   }
   const q=parseBookTicker(d,at);if(!q||!this.marketSet.has(q.coin)){this.bad++;return false}
   if(this.quotes.has(q.coin)&&q.updateId<=this.quotes.get(q.coin))return false;
   this.quotes.set(q.coin,q.updateId);this.lastValidAt=at;this.engine.quote(q);return true;
  }catch{this.bad++;return false}
 }
 tick(at=this.clock()){if(!this.socket)return;if(this.status==='CONNECTING'&&at-this.connectingAt>45000)this.disconnect(this.socket,'CONNECT_TIMEOUT');else if(this.status==='CONNECTED'&&at-Math.max(this.connectedAt??0,this.lastValidAt??0)>45000)this.disconnect(this.socket,'ALL_STREAMS_STALLED')}
 stop(){this.enabled=false;if(this.timer){this.clearTimer(this.timer);this.timer=null}const ws=this.socket;if(ws)this.disconnect(ws,'STOPPED');this.status='STOPPED'}
 health(){return {coins:this.coins,status:this.status,connections:this.connections,bad:this.bad,lastValidAt:this.lastValidAt}}
}
export class IsolatedEventSweepResearch {
 constructor({coins,emit=()=>{},report=()=>{},warning=()=>{},workerFactory=coins=>new Worker(new URL(import.meta.url),{workerData:{isolatedSweep:true,coins},execArgv:[]})}){
  this.coins=new Set(validCoins(coins));this.worker=null;this.warning=warning;
  try{const w=workerFactory([...this.coins]);this.worker=w;
   w.on('message',m=>{try{
    if(m?.kind==='event'&&m.data?.paperOnly===true&&m.data.createsRealOrders===false&&m.data.changesPrimary===false)emit(m.data);
    else if(m?.kind==='health'&&m.data?.paperOnly===true&&m.data.realOrders===false&&m.data.changesPrimary===false)report(m.data)
   }catch{this.warn('OUTPUT_CALLBACK_FAILED')}});
   w.on('error',()=>{this.worker=null;this.warn('WORKER_ERROR')});
   w.on('exit',code=>{this.worker=null;this.warn('WORKER_EXIT_'+Number(code))});w.unref?.();
  }catch{this.warn('WORKER_UNAVAILABLE')}
 }
 warn(code){try{this.warning({transportRevision:TRANSPORT_REV,code,paperOnly:true,realOrders:false,changesPrimary:false})}catch{}}
 context(coin,bars,at){if(!this.worker||!this.coins.has(coin)||!Array.isArray(bars))return;
  try{this.worker.postMessage({kind:'context',coin,at,bars:bars.slice(-21).map(({time,high,low,close})=>({time,high,low,close}))})}catch{this.warn('CONTEXT_SEND_FAILED')}
 }
}
if(!isMainThread&&workerData?.isolatedSweep){
 const coins=validCoins(workerData.coins??[]),send=(kind,data)=>parentPort.postMessage({kind,data:{...data,transportRevision:TRANSPORT_REV}});
 const engine=new EventSweepResearch({coins,emit:e=>send('event',e)});
 const sockets=splitCoins(coins).map(g=>new ResearchSocket({coins:g,engine}));
 parentPort.on('message',m=>{if(m?.kind==='context'&&Number.isSafeInteger(m.at)&&m.at<=Date.now())engine.context(m.coin,m.bars,Date.now())});
 for(const s of sockets)s.start();
 setInterval(()=>{for(const s of sockets)s.tick()},10000);
 const report=()=>send('health',{...engine.health(),researchSockets:sockets.map(s=>s.health())});
 setTimeout(report,30000);setInterval(report,60000);
 parentPort.on('close',()=>{for(const s of sockets)s.stop()});
}
