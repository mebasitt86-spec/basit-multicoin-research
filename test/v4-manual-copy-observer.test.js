import test from "node:test";import assert from "node:assert/strict";import {sampleManualCopy,V4ManualCopyObserver} from "../src/v4-manual-copy-observer.js";
const entryAt=10000,deliveredAt=10240,due=25240,now=due,coin="AAVE",position={entryTime:entryAt,side:-1,entry:92.25,entryFee:.025,qty:.27,stop:93.03,target:90.69,exitMode:"fixed",defensiveMinimumNetReferenceR:1.3},quote={coin,symbol:"AAVEUSDT",bid:92.3,ask:92.31,bidQty:1,askQty:1,receivedAt:now-50,source:"BINANCE_SPOT_BOOKTICKER_WS"};
const args={coin,entryAt,deliveredAt,due,now,position,quote};
test("real quote evidence is diagnostic, not validated",()=>{const r=sampleManualCopy(args);assert.equal(r.state,"OBSERVED_PAPER_QUOTE");assert(r.ordinaryR>r.stressR);assert.equal(r.copyValidated,false);assert.equal(r.realOrders,false);assert.equal(r.quoteAgeMs,50)});
test("closed or new position, delayed timer and stale quote",()=>{assert.equal(sampleManualCopy({...args,position:null}).state,"ORIGINAL_POSITION_NOT_OPEN");assert.equal(sampleManualCopy({...args,position:{...position,entryTime:1}}).state,"ORIGINAL_POSITION_NOT_OPEN");assert.equal(sampleManualCopy({...args,now:due+1001}).state,"TIMING_UNAVAILABLE");assert.equal(sampleManualCopy({...args,quote:{...quote,receivedAt:now-1501}}).state,"QUOTE_UNAVAILABLE");assert.equal(sampleManualCopy({...args,quote:{...quote,receivedAt:now+1}}).state,"QUOTE_UNAVAILABLE")});
test("bracket, spread, quantity and symbol",()=>{assert.equal(sampleManualCopy({...args,quote:{...quote,ask:93.05}}).state,"BRACKET_TOUCHED");assert.equal(sampleManualCopy({...args,quote:{...quote,ask:92.7}}).state,"SPREAD_TOO_WIDE");assert.equal(sampleManualCopy({...args,quote:{...quote,bidQty:.1}}).state,"INSUFFICIENT_TOP_BOOK");assert.equal(sampleManualCopy({...args,quote:{...quote,coin:"BTC"}}).state,"QUOTE_UNAVAILABLE")});
test("schedule fixed ACK delays once; nonprimary and recovered events ignored",()=>{let time=deliveredAt;const jobs=[],events=[];const o=new V4ManualCopyObserver({getPosition:()=>position,getQuote:()=>({...quote,receivedAt:time-10}),emit:x=>events.push(x),clock:()=>time,schedule:(f,n)=>{jobs.push([f,n]);return{unref(){}}}});const event={engine:"V4",kind:"ENTRY",coin,entryAt,deliveredAt};o.acknowledge({...event,engine:"V8"});o.acknowledge({...event,kind:"RECOVERED_ENTRY"});o.acknowledge(event);o.acknowledge(event);assert.deepEqual(jobs.map(x=>x[1]),[15000,30000,60000]);for(const [f,n] of jobs){time=deliveredAt+n;f()}assert.equal(events.length,3);assert.equal(o.active.size,0)});
import {V4TelegramPaperAlerts} from "../src/v4-telegram-paper-alerts.js";
test("notifier calls diagnostic only after successful durable V4 entry ACK, exception isolated",async()=>{
 const sequence=[];const notifier=new V4TelegramPaperAlerts({dir:"/tmp",getSnapshot:()=>null,getBooks:()=>null,onTradeAck:event=>{sequence.push(event);throw Error("observer failure");}});
 notifier.send=async()=>{sequence.push("send");notifier.state.lastDeliveryAt=new Date(deliveredAt).toISOString();};
 notifier.save=async()=>{sequence.push("save");};
 const event={key:"x",coin,at:entryAt,kind:"ENTRY",message:"paper"};
 await notifier.deliverEvents([event],"V4");assert.deepEqual(sequence,["send","save",{engine:"V4",kind:"ENTRY",coin,entryAt,deliveredAt}]);assert.equal(notifier.state.seen.x,true);assert.equal(notifier.state.tradeAlertsSent,1);
 await notifier.deliverEvents([event],"V4");assert.equal(sequence.length,3);
 await notifier.deliverEvents([{...event,key:"y",kind:"RECOVERED_ENTRY"}],"V4");assert.equal(sequence.length,5);
 notifier.send=async()=>{throw Error("send failed")};await assert.rejects(notifier.deliverEvents([{...event,key:"z"}],"V4"));assert.equal(notifier.state.seen.z,undefined);assert.equal(sequence.length,5);
});
const makeTimerProbe=({getPosition:positionOverride,getQuote:quoteOverride,emit:emitOverride}={})=>{
 let time=deliveredAt,reads=0;const jobs=[],events=[];
 const observer=new V4ManualCopyObserver({getPosition:()=>{reads++;return positionOverride?positionOverride():position;},getQuote:()=>{reads++;return quoteOverride?quoteOverride():{...quote,receivedAt:time-10};},emit:x=>{events.push(x);emitOverride?.(x)},clock:()=>time,schedule:(f,n)=>{const job={f,n,unrefs:0,unref(){this.unrefs++}};jobs.push(job);return job}});
 const event={engine:"V4",kind:"ENTRY",coin,entryAt,deliveredAt};observer.acknowledge(event);
 return {observer,event,jobs,events,reads:()=>reads,at:t=>{time=t}};
};
test("15s/30s/60s each rearm if 1ms early, sample real exact due once and release only after all complete",()=>{
 const p=makeTimerProbe();
 for(const i of [0,1,2]){
  const job=p.jobs[i],due=deliveredAt+job.n;p.at(due-1);job.f();
  const retry=p.jobs.at(-1);assert.equal(retry.n,1);assert.equal(retry.unrefs,1);assert.equal(p.events.length,i);assert.equal(p.reads(),i*2);assert.equal(p.observer.active.size,1);
  if(i===2){p.observer.acknowledge(p.event);assert.equal(p.jobs.length,6)}
  p.at(due);retry.f();job.f();retry.f();
  assert.equal(p.events.length,i+1);assert.equal(p.events[i].observedAt,due);assert.equal(p.events[i].state,"OBSERVED_PAPER_QUOTE");assert.equal(p.events[i].quoteAgeMs,10);assert.equal(p.reads(),(i+1)*2);
 }assert.equal(p.observer.active.size,0);
});
test("early timer retries are bounded, never fabricate a quote and release all active samples",()=>{
 const p=makeTimerProbe();p.at(due-1);p.jobs[0].f();
 for(let i=0;i<3;i++)p.jobs.at(-1).f();
 assert.equal(p.jobs.length,6);assert.equal(p.events.length,1);assert.equal(p.events[0].state,"TIMING_UNAVAILABLE");assert.equal(p.events[0].observedAt,due-1);assert.equal(p.reads(),0);
 for(const i of [1,2]){p.at(deliveredAt+p.jobs[i].n+1001);p.jobs[i].f();}
 assert.equal(p.events.length,3);assert.deepEqual(p.events.map(x=>x.state),["TIMING_UNAVAILABLE","TIMING_UNAVAILABLE","TIMING_UNAVAILABLE"]);assert.equal(p.reads(),0);assert.equal(p.observer.active.size,0);
});
test("rearmed observation keeps strict quote freshness, closure and late-time rejection",()=>{
 const stale=makeTimerProbe({getQuote:()=>({...quote,receivedAt:due-1501})});stale.at(due-1);stale.jobs[0].f();stale.at(due);stale.jobs.at(-1).f();assert.equal(stale.events[0].state,"QUOTE_UNAVAILABLE");
 const closed=makeTimerProbe({getPosition:()=>null});closed.at(due-1);closed.jobs[0].f();closed.at(due);closed.jobs.at(-1).f();assert.equal(closed.events[0].state,"ORIGINAL_POSITION_NOT_OPEN");
 const late=makeTimerProbe();late.at(due-1);late.jobs[0].f();late.at(due+1001);late.jobs.at(-1).f();assert.equal(late.events[0].state,"TIMING_UNAVAILABLE");assert.equal(late.reads(),0);
 assert.equal(sampleManualCopy({...args,now:due-1}).state,"TIMING_UNAVAILABLE");
});
test("observer emit failure never sends duplicate sample",()=>{
 const p=makeTimerProbe({emit:()=>{throw new Error("logging failure")}});p.at(due);p.jobs[0].f();p.jobs[0].f();assert.equal(p.events.length,1);
});
