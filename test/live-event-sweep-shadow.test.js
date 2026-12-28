import test from 'node:test';import assert from 'node:assert/strict';import {Shadow,makeContext,EventSweepResearch} from '../src/live-event-sweep-shadow.js';
const base=1800000000;
function fixture(side=-1){
 let events=[],s=new Shadow('TEST',e=>events.push(e)),id=0,clock=base+100;
 s.setContext({high:100,low:90,atr:1,closedAt:base,receivedAt:base});
 const trade=(price,buy,opts={})=>{clock+=10;s.trade({id:++id,at:clock-1,receivedAt:clock,price,qty:10,buy,...opts});return clock};
 const book=(bid,ask,qty=10,delay=10)=>{clock+=delay;s.book({id:clock,receivedAt:clock,bid,ask,bidQty:qty,askQty:qty});return clock};
 const start=()=>{trade(side===-1?100:90,true);for(let i=0;i<8;i++)trade(side===-1?100.2:89.8,side===-1)};
 const finish=()=>{for(let i=0;i<8;i++)trade(side===-1?99.9:90.1,side===1)};
 return {s,events,trade,book,start,finish};
}
test('context excludes unfinished or gapped bars',()=>{let r=Array.from({length:21},(_,i)=>({time:base+(i-21)*1800000,high:101,low:99,close:100}));assert(makeContext(r,base));assert.equal(makeContext(r,base-1),null);r[7].time++;assert.equal(makeContext(r,base),null)});
test('short after ordered flow reversal without candle close; waits for later quote',()=>{let f=fixture();f.start();f.finish();assert.equal(f.s.counts.confirmed,1);assert.equal(f.s.counts.admitted,0);f.book(99.9,99.91);assert.equal(f.s.counts.admitted,1);assert(f.events.every(e=>e.paperOnly&&!e.createsRealOrders&&!e.changesPrimary));assert(f.s.position.netR>=1.45);assert(f.s.position.at<base+1800000)});
test('long symmetric event arm',()=>{let f=fixture(1);f.start();f.finish();f.book(90.09,90.1);assert.equal(f.s.counts.admitted,1)});
test('price alone does not confirm if aggressive selling is absent',()=>{let f=fixture();f.start();for(let i=0;i<40;i++)f.trade(99.9,true);f.book(99.9,99.91);assert.equal(f.s.counts.confirmed,0)});
test('a feed sequence gap cancels the sweep and no retrospective fill',()=>{let f=fixture();f.start();f.trade(99.9,false,{id:100});assert.equal(f.s.episode,null);assert.equal(f.s.counts.gaps,1);assert.equal(f.s.counts.admitted,0)});
test('stale tape rejects the observation',()=>{let f=fixture();f.start();f.trade(99.9,false,{at:base});assert.equal(f.s.counts.stale,0);f.trade(99.9,false,{at:base-10000});assert.equal(f.s.counts.stale,1);assert.equal(f.s.episode,null)});
test('late quote rejected',()=>{let f=fixture();f.start();f.finish();f.book(99.9,99.91,10,1600);assert.equal(f.s.counts.admitted,0);assert.equal(f.events.at(-1).reason,'QUOTE_AFTER_SIGNAL_EXPIRED')});
test('insufficient visible size rejects',()=>{let f=fixture();f.start();f.finish();f.book(99.9,99.91,.00001);assert.equal(f.events.at(-1).reason,'INSUFFICIENT_VISIBLE_L1_SIZE')});
test('price chase rejects',()=>{let f=fixture();f.start();f.finish();f.book(99.7,99.71);assert.equal(f.events.at(-1).reason,'CHASE')});
test('cost gate rejects inadequate target room',()=>{let f=fixture();f.s.ctx.low=99.5;f.start();f.finish();f.book(99.9,99.91);assert.equal(f.events.at(-1).reason,'AFTER_COST_REWARD_RISK')});
test('quote gap makes outcome unknown, does not invent fill',()=>{let f=fixture();f.start();f.finish();f.book(99.9,99.91);f.book(96,96.01,10,4000);assert.equal(f.events.at(-1).kind,'OUTCOME_UNKNOWN');assert.equal(f.s.counts.exits,0)});
test('observed target uses executable side with costs',()=>{let f=fixture();f.start();f.finish();f.book(99.9,99.91);f.book(96.6,96.61);assert.equal(f.events.at(-1).kind,'SHADOW_OUTCOME');assert(f.events.at(-1).netUSDT>0)});
test('a post-confirmation price crossing invalidates pending before quote',()=>{let f=fixture();f.start();f.finish();f.trade(100.5,true);f.book(99.9,99.91);assert.equal(f.s.counts.admitted,0);assert.equal(f.events.at(-1).reason,'POST_CONFIRMATION_TAPE_INVALIDATION')});
test('adapter only observes configured coins and reports bounded health',()=>{let clock=base,events=[];const a=new EventSweepResearch({coins:['BTC'],clock:()=>clock,emit:e=>events.push(e)});const rows=Array.from({length:21},(_,i)=>({time:base+(i-21)*1800000,high:101,low:99,close:100}));a.context('BTC',rows,base);a.trade({s:'ETHUSDT',e:'aggTrade',a:1,T:base,p:'100',q:'1',m:false},base);a.trade({s:'BTCUSDT',e:'aggTrade',a:1,T:base,p:'100',q:'1',m:false},base);a.quote({coin:'BTC',updateId:1,receivedAt:base+1,bid:100,ask:100.1,bidQty:1,askQty:1});const h=a.health(base+1);assert.equal(h.contexts,1);assert.equal(h.rows[0].trades,1);assert.equal(h.rows[0].quotes,1);assert.equal(h.createsTrades,false);for(let i=0;i<125;i++)a.record({coin:'BTC',kind:'TEST'});assert.equal(a.health(base+1).logDropped,5);assert.equal(events.length,120);a.reset(base+2);assert.equal(a.markets.get('BTC').last,null)});
test('actual spot callback cannot interrupt primary quote processing',async()=>{const {SpotQuoteObserver}=await import('../src/spot-quotes.js');const x=new SpotQuoteObserver({coins:['BTC'],observeBookTicker:()=>{throw Error('research failure')}});assert(x.receive({s:'BTCUSDT',b:'100',a:'100.1',B:'1',A:'1',u:1},base));assert.equal(x.quotes.get('BTC').bid,100);assert.equal(x.validCount,1)});

test('signed timing diagnostics distinguish future and late trade without altering reset',()=>{
 const f=fixture();f.start();f.trade(99.9,false,{at:base+100000,eventAt:base+100003});
 assert.equal(f.s.timing.future,1);assert.equal(f.s.timing.late,0);assert.equal(f.s.counts.stale,1);assert.equal(f.s.episode,null);
 assert.equal(f.s.timing.lastRejectedTrade.kind,'FUTURE_TIMESTAMP');
 assert.equal(f.s.timing.lastRejectedTrade.sourceEventDelayMs,3);
 f.trade(99.9,false,{at:base-10000,eventAt:base-9998});
 assert.equal(f.s.timing.future,1);assert.equal(f.s.timing.late,1);
 assert.equal(f.s.timing.lastRejectedTrade.kind,'LATE_TRADE');
 assert.equal(f.s.counts.stale,2);assert.equal(f.s.counts.admitted,0);
});
test('quote silence diagnostic retains observed trade count and original unknown outcome',()=>{
 const f=fixture();f.start();f.finish();f.book(99.9,99.91);
 f.trade(99.8,false);f.book(96,96.01,10,4000);
 const e=f.events.at(-1);assert.equal(e.kind,'OUTCOME_UNKNOWN');assert.equal(e.why,'QUOTE_GAP');
 assert.equal(e.timingDiagnostic.acceptedTradesBetweenQuotes,1);
 assert.equal(e.timingDiagnostic.silenceMs,4010);
 assert.equal(f.s.timing.quoteSilences,1);assert.equal(f.s.counts.exits,0);
});
test('trade event timestamp propagated only as diagnostic, old reason preserved',()=>{
 let events=[],a=new EventSweepResearch({coins:['BTC'],clock:()=>base,emit:e=>events.push(e)});
 a.trade({s:'BTCUSDT',e:'aggTrade',a:1,T:base-5000,E:base-4998,p:'100',q:'1',m:false},base);
 const h=a.health(base);assert.equal(h.timingDiagnosticRevision,'EVENT_TIMING_EVIDENCE_20261228');
 assert.equal(h.latestRejectedTrade.signedAgeMs,5000);
 assert.equal(h.latestRejectedTrade.callbackAgeMs,4998);
 assert.equal(events[0].why,'STALE_OR_FUTURE_TRADE');assert.equal(events[0].timingDiagnostic.kind,'LATE_TRADE');
 assert.equal(h.createsTrades,false);a.loopDelay.disable();
});
