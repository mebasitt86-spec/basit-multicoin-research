/* Independent, read-only event-driven paper observer. No exchange order API.
 * Reference levels are OHLC proxies; aggressive prints are not capital flows.
 * Inputs are receipt-timestamped, chronological spot aggregate trades and L1 quotes.
 */
import {monitorEventLoopDelay} from 'node:perf_hooks';
import {EventTransportProbe} from './event-transport-probe.js';
const finite=Number.isFinite, good=x=>finite(x)&&x>0;
export const REV='LIVE_EVENT_SWEEP_FLOW_20261227';
export const cfg=Object.freeze({breachATR:.10,reclaimATR:.08,maxChaseATR:.15,maxRangeATR:2.65,
  maxEpisodeMs:90000,maxSignalWaitMs:1500,maxTradeAgeMs:1500,minimumPrints:8,minNotional:500,
  dominant:.60,fee:.001,entrySlip:.0008,exitSlip:.0019,minR:1.45,maxSpreadBps:18,notional:12.5});
function counter(){return {n:0,buy:0,sell:0}}
function add(x,t){x.n++;x[t.buy?'buy':'sell']+=t.price*t.qty}
function dominant(x,buy){const n=x.buy+x.sell;return x.n>=cfg.minimumPrints&&n>=cfg.minNotional&&x[buy?'buy':'sell']/n>=cfg.dominant}
function utc(x){return new Date(x).toISOString()}
export function makeContext(rows,receivedAt){
 if(!Array.isArray(rows)||rows.length<21||!Number.isSafeInteger(receivedAt))return null;
 const raw=rows.slice(-21),step=1800000;
 if(raw.some((x,i)=>!Number.isSafeInteger(x.time)||x.time+step>receivedAt||i&&x.time!==raw[i-1].time+step||![x.high,x.low,x.close].every(good)||x.high<x.close||x.low>x.close))return null;
 let atr=0;for(let i=7;i<21;i++){const x=raw[i],prev=raw[i-1];atr+=Math.max(x.high-x.low,Math.abs(x.high-prev.close),Math.abs(x.low-prev.close))/14}
 const high=Math.max(...raw.slice(-20).map(x=>x.high)),low=Math.min(...raw.slice(-20).map(x=>x.low));
 return good(atr)&&high>low?{high,low,atr,closedAt:raw.at(-1).time+step,receivedAt}:null;
}
export class Shadow {
 constructor(coin,onEvent=()=>{}){this.coin=coin;this.onEvent=onEvent;this.ctx=null;this.last=null;this.quote=null;this.episode=null;this.pending=null;this.position=null;this.counts={trades:0,quotes:0,gaps:0,stale:0,breaches:0,confirmed:0,admitted:0,exits:0};this.lastReceipt=0;this.lastGapLog=-Infinity;this.timing={late:0,future:0,maxLateMs:0,maxFutureMs:0,lastRejectedTrade:null,quoteSilences:0,maxQuoteSilenceMs:0,lastQuoteSilence:null};this.lastQuoteTradeCount=0}
 emit(kind,at,details={}){this.onEvent({revision:REV,coin:this.coin,kind,at:utc(at),paperOnly:true,createsRealOrders:false,changesPrimary:false,...details})}
 setContext(c){if(!c||c.receivedAt<c.closedAt||this.ctx&&c.closedAt<=this.ctx.closedAt)return false;this.ctx=c;this.episode=null;this.pending=null;return true}
 reset(at,why,diagnostic=null){this.episode=null;this.pending=null;this.counts.gaps++;if(at-this.lastGapLog>=60000){this.emit('DATA_GAP',at,{why,...(diagnostic?{timingDiagnostic:diagnostic}:{})});this.lastGapLog=at}if(this.position){this.emit('OUTCOME_UNKNOWN',at,{why,position:this.position,...(diagnostic?{timingDiagnostic:diagnostic}:{})});this.position=null}}
 trade(t){
  if(!t||!Number.isSafeInteger(t.id)||!Number.isSafeInteger(t.at)||!Number.isSafeInteger(t.receivedAt)||!good(t.price)||!good(t.qty)||typeof t.buy!=='boolean')return;
  if(t.receivedAt<this.lastReceipt)return;this.lastReceipt=t.receivedAt;
  if(t.at>t.receivedAt||t.receivedAt-t.at>cfg.maxTradeAgeMs){
   const age=t.receivedAt-t.at,eventAt=Number.isSafeInteger(t.eventAt)?t.eventAt:null;
   const detail={kind:age<0?'FUTURE_TIMESTAMP':'LATE_TRADE',tradeId:t.id,transactionAt:t.at,eventAt,receivedAt:t.receivedAt,signedAgeMs:age,
    sourceEventDelayMs:eventAt===null?null:eventAt-t.at,callbackAgeMs:eventAt===null?null:t.receivedAt-eventAt};
   if(age<0){this.timing.future++;this.timing.maxFutureMs=Math.max(this.timing.maxFutureMs,-age)}
   else{this.timing.late++;this.timing.maxLateMs=Math.max(this.timing.maxLateMs,age)}
   this.timing.lastRejectedTrade=detail;this.counts.stale++;this.reset(t.receivedAt,'STALE_OR_FUTURE_TRADE',detail);this.last=null;return
  }
  if(this.last&&t.id<=this.last.id)return;
  if(this.last&&(t.id!==this.last.id+1||t.at<this.last.at)){this.reset(t.receivedAt,'NONCONTIGUOUS_AGG_TRADE');this.last=null}
  const prev=this.last;this.last=t;this.counts.trades++;
  if(this.pending){const p=this.pending;if(t.receivedAt-p.confirmedAt>cfg.maxSignalWaitMs||p.side*(t.price-p.stop)<=0||p.side*(t.price-p.target)>=0){this.emit('REJECT',t.receivedAt,{reason:'POST_CONFIRMATION_TAPE_INVALIDATION',trade:t});this.pending=null;}return;}
  if(!this.ctx||this.ctx.receivedAt>t.receivedAt||t.at<this.ctx.closedAt||t.at>=this.ctx.closedAt+1800000+60000||!prev||this.position||this.pending)return;
  const {high,low,atr}=this.ctx;
  let e=this.episode;
  if(e&&(t.at-e.start>cfg.maxEpisodeMs||t.price>e.high+cfg.maxRangeATR*atr||t.price<e.low-cfg.maxRangeATR*atr)){this.episode=null;this.emit('REJECT',t.receivedAt,{reason:'EPISODE_EXPIRED_OR_EXTENDED'});e=null}
  if(!e){
   const side=prev.price<=high+.10*atr&&t.price>high+.10*atr?-1:prev.price>=low-.10*atr&&t.price<low-.10*atr?1:0;
   if(!side)return;
   e=this.episode={side,level:side===-1?high:low,start:t.at,high:t.price,low:t.price,pressure:counter(),response:counter(),phase:'BREACH',firstId:t.id};
   add(e.pressure,t);this.counts.breaches++;this.emit('BREACH',t.receivedAt,{side,level:e.level,trade:t});return;
  }
  e.high=Math.max(e.high,t.price);e.low=Math.min(e.low,t.price);
  if(e.high-e.low>cfg.maxRangeATR*atr){this.emit('REJECT',t.receivedAt,{reason:'EPISODE_RANGE_TOO_LARGE'});this.episode=null;return}
  const outside=e.side===-1?t.price>e.level:t.price<e.level;
  if(outside){if(e.phase==='RECLAIM'){this.emit('REJECT',t.receivedAt,{reason:'RECLAIM_FAILED'});this.episode=null;return}add(e.pressure,t);return}
  e.phase='RECLAIM';add(e.response,t);
  const reclaim=e.side===-1?t.price<e.level-cfg.reclaimATR*atr:t.price>e.level+cfg.reclaimATR*atr;
  if(!reclaim||!dominant(e.pressure,e.side===-1)||!dominant(e.response,e.side===1))return;
  const stop=e.side===-1?e.high+.15*atr:e.low-.15*atr;
  const target=e.side===-1?Math.max(low,t.price-3.1*atr):Math.min(high,t.price+3.1*atr);
  this.pending={side:e.side,price:t.price,stop,target,confirmedAt:t.receivedAt,tradeId:t.id,atr,pressure:e.pressure,response:e.response};
  this.episode=null;this.counts.confirmed++;this.emit('FLOW_CONFIRMED',t.receivedAt,{...this.pending,level:e.level,firstId:e.firstId});
 }
 book(q){
  if(!q||!Number.isSafeInteger(q.receivedAt)||!Number.isSafeInteger(q.id)||![q.bid,q.ask,q.bidQty,q.askQty].every(good)||q.ask<q.bid||q.receivedAt<this.lastReceipt)return;
  if(this.quote&&q.id<=this.quote.id)return;
  if(this.quote&&q.receivedAt-this.quote.receivedAt>3000){
   const detail={silenceMs:q.receivedAt-this.quote.receivedAt,previousQuoteId:this.quote.id,newQuoteId:q.id,
    previousQuoteAt:this.quote.receivedAt,nextQuoteAt:q.receivedAt,acceptedTradesBetweenQuotes:this.counts.trades-this.lastQuoteTradeCount,
    lastAcceptedTradeAt:this.last?.receivedAt??null,interpretation:'CHANGE_TRIGGERED_QUOTE_SILENCE_NOT_PROVEN_PACKET_LOSS'};
   this.timing.quoteSilences++;this.timing.maxQuoteSilenceMs=Math.max(this.timing.maxQuoteSilenceMs,detail.silenceMs);this.timing.lastQuoteSilence=detail;
   if(this.position){this.emit('OUTCOME_UNKNOWN',q.receivedAt,{why:'QUOTE_GAP',position:this.position,timingDiagnostic:detail});this.position=null}
  }
  this.lastReceipt=q.receivedAt;this.quote=q;this.counts.quotes++;this.lastQuoteTradeCount=this.counts.trades;
  const p=this.position;
  if(p){
   const ref=p.side===1?q.bid:q.ask,stop=p.side===1?ref<=p.stop:ref>=p.stop,target=p.side===1?ref>=p.target:ref<=p.target;
   if(stop||target||q.receivedAt-p.at>=30*60000){
    const exit=ref*(1-p.side*cfg.exitSlip),net=p.side*(exit-p.entry)*p.qty-cfg.fee*(p.entry+exit)*p.qty;
    this.counts.exits++;this.emit('SHADOW_OUTCOME',q.receivedAt,{reason:stop?'STOP':target?'TARGET':'TIME',quote:q,entry:p.entry,exit,netUSDT:net,netR:net/p.risk,modeledOnly:true});this.position=null;
   }return;
  }
  const s=this.pending;if(!s||q.receivedAt<=s.confirmedAt)return;
  this.pending=null;
  const reject=reason=>this.emit('REJECT',q.receivedAt,{reason,quote:q,confirmedAt:s.confirmedAt,side:s.side});
  if(q.receivedAt-s.confirmedAt>cfg.maxSignalWaitMs)return reject('QUOTE_AFTER_SIGNAL_EXPIRED');
  if(!this.last||q.receivedAt-this.last.receivedAt>cfg.maxTradeAgeMs)return reject('TAPE_NOT_FRESH');
  const spread=(q.ask-q.bid)/((q.ask+q.bid)/2)*10000;
  if(spread>cfg.maxSpreadBps)return reject('SPREAD');
  const ref=s.side===1?q.ask:q.bid,entry=ref*(1+s.side*cfg.entrySlip),qty=cfg.notional/entry;
  if((s.side===1?q.askQty:q.bidQty)<qty)return reject('INSUFFICIENT_VISIBLE_L1_SIZE');
  if(s.side*(entry-s.price)>cfg.maxChaseATR*s.atr)return reject('CHASE');
  if(!(s.side*(s.stop-entry)<0&&s.side*(s.target-entry)>0))return reject('ANCHOR_CROSSED');
  const stop=s.stop*(1-s.side*cfg.exitSlip),target=s.target*(1-s.side*cfg.exitSlip);
  const risk=(s.side*(entry-stop)+cfg.fee*(entry+stop))*qty,net=(s.side*(target-entry)-cfg.fee*(entry+target))*qty;
  if(!(risk>0&&net/risk>=cfg.minR))return reject('AFTER_COST_REWARD_RISK');
  this.position={...s,entry,qty,at:q.receivedAt,risk,netR:net/risk};this.counts.admitted++;this.emit('SHADOW_ADMISSION',q.receivedAt,{position:this.position,quote:q,modeledOnly:true});
 }
}

// Adapter for the existing public market-data observer. Bounded in-memory research;
// no disk writes or access to the active paper book. Restart ends any unresolved session.
export class EventSweepResearch {
 constructor({coins,emit=()=>{},clock=Date.now,enableTransportProbe=false}={}) {
  this.clock=clock;this.emit=emit;this.session=clock();this.seq=0;this.dropped=0;this.errors=0;this.windowStart=this.session;this.windowCount=0;
  this.loopDelay=monitorEventLoopDelay({resolution:20});this.loopDelay.enable();
  this.transportProbe=enableTransportProbe?new EventTransportProbe({clock}):null;
  this.markets=new Map(coins.map(coin=>[coin,new Shadow(coin,event=>this.record(event))]));
 }
 record(event){
  const now=this.clock();if(now-this.windowStart>=60000){this.windowStart=now;this.windowCount=0}
  const sequence=++this.seq;
  if(this.windowCount>=120){this.dropped++;return}
  this.windowCount++;
  try{this.emit({...event,session:this.session,sequence,createsTrades:false})}catch{this.errors++}
 }
 context(coin,bars,at){try{this.markets.get(coin)?.setContext(makeContext(bars,at))}catch{this.errors++}}
 trade(d,at){try{
  const coin=String(d?.s??'').slice(0,-4),s=this.markets.get(coin);
  if(!s||d.e!=='aggTrade'||typeof d.m!=='boolean')return;
  // Isolate diagnostic errors from the original research logic.
  try{this.transportProbe?.observe(d,at)}catch{}
  s.trade({id:Number(d.a),at:Number(d.T),eventAt:Number.isSafeInteger(d.E)?d.E:null,receivedAt:at,price:Number(d.p),qty:Number(d.q),buy:!d.m})
 }catch{this.errors++}}
 quote(q){try{this.markets.get(q.coin)?.book({id:q.updateId,receivedAt:q.receivedAt,bid:q.bid,ask:q.ask,bidQty:q.bidQty,askQty:q.askQty})}catch{this.errors++}}
 reset(at){for(const s of this.markets.values()){try{s.reset(at,'WS_DISCONNECTED');s.last=null;s.quote=null}catch{this.errors++}}}
 health(at=this.clock()){
  const rows=[...this.markets].map(([coin,s])=>({coin,contextAt:s.ctx?.closedAt??null,contextFresh:!!s.ctx&&at-s.ctx.closedAt<=1860000,
   tradeAge:s.last?Math.max(0,at-s.last.receivedAt):null,quoteAge:s.quote?Math.max(0,at-s.quote.receivedAt):null,
   ...s.counts,timingDiagnostic:[s.timing.late,s.timing.future,s.timing.maxLateMs,s.timing.maxFutureMs,s.timing.quoteSilences,s.timing.maxQuoteSilenceMs],open:!!s.position,watching:!!(s.episode||s.pending)}));
  const loop=this.loopDelay,loopCount=Number(loop.count);
  const eventLoopDelay=loopCount>0?{samples:loopCount,p95Ms:loop.percentile(95)/1e6,maxMs:loop.max/1e6}:null;
  loop.reset();
  const latest=(field,time)=>[...this.markets.values()].reduce((best,s)=>{const d=s.timing[field];return d&&(!best||d[time]>best[time])?{coin:s.coin,...d}:best},null);
  return {revision:REV,timingDiagnosticRevision:'EVENT_TIMING_EVIDENCE_20261228',
   timingColumns:['late','future','maxLateMs','maxFutureMs','quoteSilences','maxQuoteSilenceMs'],
   latestRejectedTrade:latest('lastRejectedTrade','receivedAt'),latestQuoteSilence:latest('lastQuoteSilence','nextQuoteAt'),eventLoopDelay,transportProbe:this.transportProbe?.report(at)??null,session:this.session,at:utc(at),sequence:this.seq,logDropped:this.dropped,errors:this.errors,marketCount:rows.length,
   contexts:rows.filter(r=>r.contextFresh).length,rows,paperOnly:true,realOrders:false,createsTrades:false,changesPrimary:false};
 }
}
