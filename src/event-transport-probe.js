// Bounded read-only A/B transport comparison. Never supplies trading inputs.
// Exact same sampled aggTrade IDs on the existing callback and a separate
// worker websocket. Receipt ages use one host clock; identify relative lag
// without asserting the host's absolute clock offset or exchange intent.
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
const PROBE_DEADLINE=Date.parse('2026-12-28T09:45:00Z');
const COINS=new Set(['BTCUSDT','ETHUSDT']);
const MAX_PENDING=4096,TTL=15000,MAX_BATCH=1024,DURATION=90*60000,SAMPLE_DIVISOR=16;
const BINS=[-2000,-1500,-1000,-500,-250,-100,-25,0,25,100,250,500,1000,1500,2000];
export function sampledTrade(d,at){
 if(d?.e!=='aggTrade'||!COINS.has(d.s)||!Number.isSafeInteger(d.a)||d.a%SAMPLE_DIVISOR!==0||
   !Number.isSafeInteger(d.T)||!Number.isSafeInteger(d.E)||!Number.isSafeInteger(at))return null;
 return {s:d.s,id:d.a,T:d.T,E:d.E,at};
}
function empty(){return {matched:0,mainOnlyLate:0,workerOnlyLate:0,bothLate:0,bothTimely:0,negativeAge:0,
 mismatch:0,mainExpired:0,workerExpired:0,evicted:0,duplicate:0,mainCount:0,workerCount:0,deltaBins:Array(BINS.length+1).fill(0),largestMainMinusWorkerMs:null,largestWorkerMinusMainMs:null,worstPair:null}}
export class TransportPairAudit{
 constructor(){this.pending=new Map();this.counts=empty()}
 prune(now){
  for(const [k,p] of this.pending)if(now-p.created>TTL){this.counts[p.main?'mainExpired':'workerExpired']++;this.pending.delete(k)}
 }
 observe(leg,x,now=x?.at){
  if(!x||!COINS.has(x.s)||!Number.isSafeInteger(x.id)||!Number.isSafeInteger(x.at)||!Number.isSafeInteger(x.T)||!Number.isSafeInteger(x.E)||!['main','worker'].includes(leg))return;
  const k=x.s+':'+x.id,c=this.counts;let p=this.pending.get(k);
  if(p&&now-p.created>TTL){c[p.main?'mainExpired':'workerExpired']++;this.pending.delete(k);p=null}
  p??={created:now};
  if(p[leg]){c.duplicate++;return;}
  p[leg]=x;c[leg+'Count']++;
  if(p.main&&p.worker){
   this.pending.delete(k);
   if(p.main.T!==p.worker.T||p.main.E!==p.worker.E){c.mismatch++;return}
   const ma=p.main.at-p.main.T,wa=p.worker.at-p.worker.T,delta=p.main.at-p.worker.at;
   c.matched++;
   if(ma<0||wa<0)c.negativeAge++;
   else if(ma>1500&&wa>1500)c.bothLate++;
   else if(ma>1500)c.mainOnlyLate++;
   else if(wa>1500)c.workerOnlyLate++;
   else c.bothTimely++;
   let i=BINS.findIndex(v=>delta<=v);if(i===-1)i=BINS.length;c.deltaBins[i]++;
   if(c.largestMainMinusWorkerMs===null||delta>c.largestMainMinusWorkerMs){c.largestMainMinusWorkerMs=delta;c.worstPair={id:x.id,symbol:x.s,tradeAt:x.T,eventAt:x.E,mainAt:p.main.at,workerAt:p.worker.at,mainAgeMs:ma,workerAgeMs:wa,deltaMs:delta}}
   c.largestWorkerMinusMainMs=Math.max(c.largestWorkerMinusMainMs??-Infinity,-delta);return;
  }
  this.pending.set(k,p);
  if(this.pending.size>MAX_PENDING){const oldest=this.pending.keys().next().value;this.pending.delete(oldest);c.evicted++}
 }
 report(now){this.prune(now);return {...this.counts,deltaBins:[...this.counts.deltaBins],pending:this.pending.size,deltaBinUpperBoundsMs:[...BINS,null]}}
}
export class EventTransportProbe{
 constructor({clock=Date.now,emit=()=>{},workerFactory=duration=>new Worker(new URL(import.meta.url),{workerData:{marketProbe:true,duration},execArgv:[]})}={}){
  this.clock=clock;this.emit=emit;this.startAt=clock();this.duration=Math.max(0,Math.min(DURATION,PROBE_DEADLINE-this.startAt));this.status='STARTING';this.workerDropped=0;this.workerBad=0;this.audit=new TransportPairAudit();this.worker=null;
  if(!this.duration){this.status='EXPIRED';return}
  try{
   const w=workerFactory(this.duration);this.worker=w;w.unref?.();
   w.on('message',msg=>{try{
    if(msg?.kind==='samples'&&Array.isArray(msg.rows)){for(const r of msg.rows.slice(0,MAX_BATCH))this.audit.observe('worker',r,this.clock());this.workerDropped=msg.dropped??this.workerDropped;this.workerBad=msg.bad??this.workerBad;this.audit.prune(this.clock());}
    else if(msg?.kind==='status'){this.status=String(msg.status).slice(0,100)}
   }catch{this.workerBad++}});
   w.on('error',e=>{this.status='ERROR:'+String(e?.code??e?.name??'UNKNOWN').slice(0,60);this.worker=null;});w.on('exit',code=>{if(this.status!=='TIME_LIMIT'&&this.status!=='SOCKET_CLOSED'&&this.status!=='SOCKET_ERROR'&&!this.status.startsWith('ERROR:'))this.status=code===0?'STOPPED':'WORKER_EXIT_'+code;this.worker=null});
  }catch{this.status='UNAVAILABLE'}
 }
 observe(d,at){if(!this.worker||at-this.startAt>this.duration)return;const s=sampledTrade(d,at);if(s)this.audit.observe('main',s,at)}
 report(now=this.clock()){if(this.worker&&now>this.startAt+this.duration+10000){this.status='TIME_LIMIT';const w=this.worker;this.worker=null;try{w.terminate()?.catch(()=>{})}catch{}}return {revision:'SPOT_TRANSPORT_PAIR_PROBE_20261228',startAt:this.startAt,durationMs:this.duration,deadlineAt:PROBE_DEADLINE,symbols:[...COINS],sampleDivisor:SAMPLE_DIVISOR,status:this.status,workerDropped:this.workerDropped,workerBad:this.workerBad,...this.audit.report(now),paperOnly:true,realOrders:false,changesPrimary:false,createsTrades:false}}
}
if(!isMainThread&&workerData?.marketProbe){
 let batch=[],dropped=0,bad=0,finished=false;
 let socket,timer,deadline;
 const send=msg=>{try{parentPort.postMessage(msg)}catch{}};
 const flush=()=>{if(batch.length){const rows=batch;batch=[];send({kind:'samples',rows,dropped,bad})}};
 const finish=status=>{if(finished)return;finished=true;clearInterval(timer);clearTimeout(deadline);flush();send({kind:'status',status});try{socket?.close()}catch{}parentPort.close()};
 try{
  // Same official public spot data origin, only two market-data streams; no credentials, orders, retries or bypass.
  socket=new WebSocket('wss://data-stream.binance.vision:443/stream?streams=btcusdt@aggTrade/ethusdt@aggTrade');
  socket.onopen=()=>send({kind:'status',status:'CONNECTED'});
  socket.onmessage=e=>{const at=Date.now();try{const o=JSON.parse(e.data),s=sampledTrade(o.data??o,at);if(s){if(batch.length<MAX_BATCH)batch.push(s);else dropped++}}catch{bad++}};
  socket.onerror=()=>finish('SOCKET_ERROR');socket.onclose=()=>finish('SOCKET_CLOSED');
  timer=setInterval(flush,1000);deadline=setTimeout(()=>finish('TIME_LIMIT'),Math.min(DURATION,Math.max(1,workerData.duration)));
 }catch{finish('UNAVAILABLE')}
}
