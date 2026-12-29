// Public, bounded, diagnostic-only same-venue quote evidence. No orders,
// no signal/gate/ledger edits, no live-copy validation or Telegram messages.
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
export const WEEX_COPY_REVISION='V4_WEEX_COPY_EVIDENCE_20261229';
export const WEEX_DIRECT_COINS=Object.freeze('BTC ETH SOL BNB XRP DOGE ADA LINK AVAX SUI NIGHT NEAR UNI AAVE TRX LTC BCH XLM HBAR ETC DOT ATOM FIL ICP OP ARB FET RENDER APT'.split(' '));
const eligible=new Set(WEEX_DIRECT_COINS),delays=[15000,30000,60000],safeTime=x=>Number.isSafeInteger(x)&&x>=0;
const stamp=(event,extra={})=>({revision:WEEX_COPY_REVISION,coin:event.coin,entryAt:event.entryAt,deliveredAt:event.deliveredAt,paperOnly:true,realOrders:false,changesTradingRules:false,copyValidated:false,...extra});
function levels(a){if(!Array.isArray(a)||a.length>200)return null;const m=new Map();for(const r of a){if(!Array.isArray(r)||r.length!==2||![r[0],r[1]].every(v=>typeof v==='string'&&v.trim()!==''))return null;const p=Number(r[0]),q=Number(r[1]);if(!(Number.isFinite(p)&&p>0&&Number.isFinite(q)&&q>=0)||m.has(p))return null;m.set(p,q)}return m}
export class WeexDepth15 {
 constructor(coin){this.coin=coin;this.clear()}
 clear(){this.last=null;this.b=null;this.a=null;this.quote=null;this.failed=false}
 invalidate(){this.quote=null;this.failed=true;return false}
 receive(d,at){
  if(this.failed||d?.s!==this.coin+'USDT')return false;
  const snapshot=d.e==='depthSnapshot'&&d.d==='SNAPSHOT';const delta=d.e==='depth'&&d.d==='CHANGED';if(!snapshot&&!delta)return false;
  if(!safeTime(at)||!safeTime(d.E)||d.E>at||at-d.E>1500||d.l!==15||!safeTime(d.U)||!safeTime(d.u)||d.U>d.u)return this.invalidate();
  const b=levels(d.b),a=levels(d.a);if(!b||!a)return this.invalidate();
  if(snapshot){if(this.last!==null)return this.invalidate();this.b=b;this.a=a}
  else{if(this.last===null)return false;if(d.u<=this.last)return this.invalidate();if(d.U>this.last+1)return this.invalidate();for(const [m,v] of [[this.b,b],[this.a,a]])for(const [p,q] of v){if(q===0)m.delete(p);else m.set(p,q)}}
  const trim=(m,descending)=>new Map([...m].filter(([,q])=>q>0).sort((x,y)=>descending?y[0]-x[0]:x[0]-y[0]).slice(0,15));
  this.b=trim(this.b,true);this.a=trim(this.a,false);if(!this.b.size||!this.a.size)return this.invalidate();
  const bid=this.b.keys().next().value,ask=this.a.keys().next().value;if(!(bid<ask))return this.invalidate();
  this.last=d.u;this.quote={coin:this.coin,symbol:d.s,bid,ask,bidQtyProvider:this.b.get(bid),askQtyProvider:this.a.get(ask),receivedAt:at,providerAt:d.E,updateId:d.u,source:'WEEX_FUTURES_DEPTH15_WS'};return true
 }
}
const validEvent=e=>e?.engine==='V4'&&e.kind==='ENTRY'&&typeof e.coin==='string'&&/^[A-Z0-9]{2,16}$/.test(e.coin)&&safeTime(e.entryAt)&&safeTime(e.deliveredAt)&&e.entryAt<=e.deliveredAt;
export function compareWeexQuote({event,due,observedAt,now,position,binance,weex,workerState}){
 const result=stamp(event,{due,observedAt,receivedInPrimaryAt:now,delayMs:due-event.deliveredAt,workerState,quantityUnitsVerified:false});
 const fail=(state,extra={})=>({...result,state,...extra});
 if(!delays.includes(due-event.deliveredAt)||!safeTime(observedAt)||!safeTime(now)||observedAt<due||observedAt-due>1000||now<observedAt||now-due>1000)return fail('TIMING_UNAVAILABLE');
 if(!position||position.entryTime!==event.entryAt)return fail('ORIGINAL_POSITION_NOT_OPEN');
 if(position.side!==-1||position.exitMode!=='fixed'||![position.entry,position.stop,position.target,position.qty].every(Number.isFinite)||!(position.target>0&&position.target<position.stop&&position.qty>0))return fail('ORIGINAL_PLAN_UNAVAILABLE');
 const valid=(q,t)=>q?.coin===event.coin&&q.symbol===event.coin+'USDT'&&safeTime(q.receivedAt)&&q.receivedAt>=event.deliveredAt&&q.receivedAt<=t&&t-q.receivedAt<=1500&&Number.isFinite(q.bid)&&Number.isFinite(q.ask)&&q.bid>0&&q.ask>q.bid;
 if(!valid(weex,observedAt)||weex.source!=='WEEX_FUTURES_DEPTH15_WS'||!safeTime(weex.providerAt)||weex.providerAt>weex.receivedAt||observedAt-weex.providerAt>1500)return fail('WEEX_QUOTE_UNAVAILABLE');
 const mid=(weex.bid+weex.ask)/2,spreadBps=1e4*(weex.ask-weex.bid)/mid;
 const extra={weex,spreadBps,originalSpotEntry:position.entry,originalSpotStop:position.stop,originalSpotTarget:position.target,originalPaperQty:position.qty,publishedTakerFeeAssumptionBps:8};
 if(!valid(binance,now)||Math.abs(binance.receivedAt-weex.receivedAt)>1000)return fail('SPOT_COMPARISON_UNAVAILABLE',extra);
 const spotMid=(binance.bid+binance.ask)/2;
 // Price-level diagnostics only: the futures basis can shift and the
 // provider quantity units are not verified as an executable paper size.
 return fail('OBSERVED_CROSS_VENUE_QUOTE',{...extra,binance:{bid:binance.bid,ask:binance.ask,receivedAt:binance.receivedAt,source:binance.source??null},basisBps:1e4*(mid/spotMid-1),receiptDifferenceMs:Math.abs(binance.receivedAt-weex.receivedAt),rawSpotBracketAlreadyTouched:weex.ask>=position.stop||weex.ask<=position.target,spreadWithinOriginal18Bps:spreadBps<=18});
}
export class WeexCopyObserver {
 constructor({getPosition,getQuote,emit,clock=Date.now,workerFactory=event=>new Worker(new URL(import.meta.url),{workerData:{weexCopy:true,event},execArgv:[]})}){Object.assign(this,{getPosition,getQuote,emit,clock,workerFactory});this.active=new Map();this.seen=new Set();this.disabled=false}
 safeEmit(event){try{this.emit(event)}catch{}}
 acknowledge(event){
  if(!validEvent(event))return;
  const key=event.coin+'|'+event.entryAt;if(this.seen.has(key))return;this.seen.add(key);if(this.seen.size>512)this.seen.delete(this.seen.values().next().value);
  if(!eligible.has(event.coin)||this.disabled||this.active.size>=2){this.safeEmit(stamp(event,{state:!eligible.has(event.coin)?'UNSUPPORTED_DIRECT_CONTRACT':this.disabled?'OBSERVER_DISABLED':'CONCURRENCY_LIMIT'}));return}
  let w;try{w=this.workerFactory(event);this.active.set(key,w);const samples=new Set();
   w.on('message',m=>{try{
    if(this.active.get(key)!==w)return;
    if(m?.kind==='restriction'){this.disabled=true;this.safeEmit(stamp(event,{state:'PROVIDER_RESTRICTION_NO_RETRY'}));return}
    if(m?.kind!=='sample'||!delays.includes(m.due-event.deliveredAt)||samples.has(m.due))return;
    samples.add(m.due);this.safeEmit(compareWeexQuote({event,due:m.due,observedAt:m.observedAt,now:this.clock(),position:this.getPosition(event.coin),binance:this.getQuote(event.coin),weex:m.quote,workerState:m.state}));
   }catch{this.safeEmit(stamp(event,{state:'OBSERVER_ERROR'}))}});
   w.on('error',()=>{this.disabled=true;this.safeEmit(stamp(event,{state:'WORKER_ERROR'}))});
   w.on('exit',code=>{if(this.active.get(key)===w)this.active.delete(key);if(code!==0){this.disabled=true;this.safeEmit(stamp(event,{state:'WORKER_EXIT',code}))}});w.unref?.();
  }catch{this.active.delete(key);this.disabled=true;this.safeEmit(stamp(event,{state:'WORKER_UNAVAILABLE'}))}
 }
}
export function scheduleAt(due,fn,clock=Date.now,schedule=setTimeout){
 // Node may fire a timeout one ms early; rearm rather than fabricate a sample.
 const call=()=>{const now=clock();if(now<due){schedule(call,due-now);return}fn(now)};
 return schedule(call,Math.max(0,due-clock()))
}
if(!isMainThread&&workerData?.weexCopy){
 const e=workerData.event,book=new WeexDepth15(e.coin);let state='CONNECTING',ws;
 const stopped=why=>{state=why;book.invalidate();try{ws?.close()}catch{}};
 setTimeout(()=>{stopped('TIME_LIMIT');parentPort.close();setTimeout(()=>process.exit(0),2000)},Math.max(0,e.deliveredAt+65000-Date.now()));
 try{
  ws=new WebSocket('wss://ws-contract.weex.com/v3/ws/public',{headers:{'User-Agent':'V4-public-paper-research/1.0'}});
  ws.onopen=()=>{state='SUBSCRIBING';ws.send(JSON.stringify({method:'SUBSCRIBE',params:[e.coin+'USDT@depth15'],id:1}))};
  ws.onmessage=event=>{try{const at=Date.now(),x=JSON.parse(event.data);if(x?.event==='ping'){ws.send(JSON.stringify({method:'PONG',id:1}));return}
    if(x?.result===false){parentPort.postMessage({kind:'restriction'});stopped('SUBSCRIPTION_REJECTED');return}
    if(book.receive(x,at))state='OBSERVED_DEPTH';
    else if(book.failed)stopped('INVALID_DEPTH_SEQUENCE');
   }catch{stopped('INVALID_MESSAGE')}};
  ws.onerror=()=>{parentPort.postMessage({kind:'restriction'});stopped('CONNECTION_ERROR_NO_RETRY')};
  ws.onclose=x=>{if([1008,1013].includes(x?.code))parentPort.postMessage({kind:'restriction'});book.invalidate();if(state==='OBSERVED_DEPTH'||state==='SUBSCRIBING')state='SOCKET_CLOSED'};
 }catch{parentPort.postMessage({kind:'restriction'});stopped('SOCKET_CONSTRUCTION_FAILED')}
 for(const delay of delays)scheduleAt(e.deliveredAt+delay,now=>parentPort.postMessage({kind:'sample',due:e.deliveredAt+delay,observedAt:now,state,quote:book.quote}));
}
