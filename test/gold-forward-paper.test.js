import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {GoldSweepForwardPaper} from "../src/gold-forward-paper.js";

const M=1800000,T=Date.parse("2026-11-17T14:00:00Z");
function goldHistory(){
 const v=Array.from({length:80},(_,i)=>({t:T-(80-i)*M,
  o:3868,h:3871,l:3859,c:3867,v:500}));
 v[78]={t:T-2*M,o:3867,h:3870.71,l:3859.51,c:3864.09,v:12196.969};
 v[79]={t:T-M,o:3864.07,h:3864.07,l:3842.81,c:3857.21,v:28711.643};
 v.push({t:T,o:3857.21,h:3870.19,l:3856.88,c:3867.73,v:22368.569});
 return v;
}
const setup=async(clock)=>{
 const dir=await mkdtemp(join(tmpdir(),"gold-forward-"));
 return new GoldSweepForwardPaper(dir,{clock}).init();
};
test("executes the new XAU paper challenger, independently of ORIGINAL and with costs",async()=>{
 let now=T+M+1000;
 const p=await setup(()=>now);
 const bars=goldHistory();p.bars=bars.slice(0,-1);p.state.lastBar=bars.at(-2).t;
 assert.equal(p.acceptClosedBar(bars.at(-1)),true);
 assert.equal(p.state.position,null);
 assert.equal(p.state.pending.side,"LONG");
 const sig=p.state.pending;
 assert.equal(sig.sweepExtreme,3842.81);
 assert.equal(p.acceptClosedBar(bars.at(-1)),false);
 p.sockets.market=true;p.sockets.book=true;
 p.market={price:3868,at:now};p.book={bid:3867.95,ask:3868.05,at:now};
 p.tick();
 const pos=p.state.position;
 assert.ok(pos);assert.equal(pos.side,"LONG");
 assert.ok(pos.stop<3842.81);assert.ok(pos.target>pos.entry);
 assert.equal(pos.strategy,"gold_sweep_confirmation_v1");
 assert.equal(p.state.tradeCount,0);assert.equal(p.state.paperOnly,true);
 now+=1500;p.market={price:pos.target+2,at:now};
 p.book={bid:pos.target+1.5,ask:pos.target+2,at:now};
 p.tick();
 assert.equal(p.state.position,null);assert.equal(p.state.tradeCount,1);
 assert.ok(p.state.trades[0].netPnl>0);
 assert.equal(p.state.trades[0].reason,"TARGET");
 await p.persist();
 const saved=JSON.parse(await readFile(p.file,"utf8"));
 assert.equal(saved.tradeCount,1);assert.equal(saved.trades.length,1);
 assert.equal(saved.realOrders,false);
});
test("stale quote and high spread never create a simulated fill",async()=>{
 let now=T+M+1000;
 const p=await setup(()=>now),rows=goldHistory();
 p.bars=rows.slice(0,-1);p.state.lastBar=rows.at(-2).t;
 p.acceptClosedBar(rows.at(-1));p.sockets.market=true;p.sockets.book=true;
 p.market={price:3868,at:now-20000};p.book={bid:3868,ask:3868.1,at:now};
 p.tick();assert.equal(p.state.position,null);
 p.market={price:3868,at:now};p.book={bid:3850,ask:3868,at:now};
 p.tick();assert.equal(p.state.position,null);
 now+=91000;p.tick();assert.equal(p.state.pending,null);
 assert.equal(p.state.tradeCount,0);
});
test("archive bootstrap resyncs the ledger without backfilling historical paper signals",async()=>{
 let now=T+3*M;
 const bars=goldHistory();
 const fetcher=async()=>({ok:true,json:async()=>({
  coin:"XAU",tf:"30m",paperOnly:true,realOrders:false,
  bars:bars.map(x=>({time:x.t/1000,open:x.o,high:x.h,low:x.l,close:x.c,volume:x.v}))
 })});
 const d=await mkdtemp(join(tmpdir(),"gold-boot-"));
 const p=await new GoldSweepForwardPaper(d,{clock:()=>now,fetcher}).init();
 await p.bootstrap();
 assert.equal(p.bars.length,81);assert.equal(p.state.lastBar,T);
 assert.equal(p.state.position,null);assert.equal(p.state.pending,null);
 assert.ok(p.state.events.some(x=>x.type==="NO_RETROACTIVE_BOOTSTRAP"));
});

test("Futures depth and taker trades are observed but cannot directly trigger an entry",async()=>{
 let now=T+M+5000;
 const opened=[];
 class FakeSocket {
  constructor(url){this.url=url;opened.push(this);}
 }
 const dir=await mkdtemp(join(tmpdir(),"gold-micro-"));
 const p=await new GoldSweepForwardPaper(dir,{clock:()=>now,WebSocketCtor:FakeSocket}).init();
 p.running=true;p.connect("market");p.connect("book");
 assert.equal(opened.length,2);
 assert.ok(opened[0].url.includes("@aggTrade"));
 assert.ok(opened[1].url.includes("@depth20"));
 opened.forEach(x=>x.onopen());
 const depth={e:"depthUpdate",s:"XAUUSDT",E:now,u:1234,
  b:Array.from({length:20},(_,i)=>[(3860-i*.01).toFixed(2),"5"]),
  a:Array.from({length:20},(_,i)=>[(3860.01+i*.01).toFixed(2),"2"])};
 opened[1].onmessage({data:JSON.stringify({data:depth})});
 for(let i=0;i<35;i++){
  const v={e:"aggTrade",s:"XAUUSDT",E:now,a:1000+i,p:"3860",q:"3",m:i%3===0};
  opened[0].onmessage({data:JSON.stringify({data:v})});
 }
 const status=p.snapshot();
 assert.equal(status.orderflow.depth.levels,20);
 assert.equal(status.orderflow.taker60s.trades,35);
 assert.equal(status.orderflow.useForAutoEntries,false);
 assert.equal(status.position,null);
 assert.equal(status.tradeCount,0);
 assert.equal(status.realOrders,false);
});


test("wide spreads must NOT block a saved paper STOP exit; fill at worse executable side",async()=>{
 let now=T+M+1000;
 const p=await setup(()=>now);
 p.sockets.market=true;p.sockets.book=true;
 p.state.position={side:"LONG",qty:.12,entry:3868,entryFee:.23208,stop:3855,
  target:3890,initialRisk:13,atr:9,trailingUpdates:0,
  entryTime:new Date(now-5*60000).toISOString()};
 p.market={price:3854,at:now};
 p.book={bid:3837,ask:3854.1,at:now};
 assert.ok(p.freshQuote());
 assert.equal(p.freshQuote().entryEligible,false);
 assert.equal(p.snapshot().entryQuoteEligible,false);
 p.tick();
 assert.equal(p.state.position,null);
 assert.equal(p.state.tradeCount,1);
 assert.equal(p.state.trades[0].reason,"STOP");
 assert.ok(p.state.trades[0].exitPrice<3855);
 assert.ok(p.state.trades[0].netPnl<0);
 assert.equal(p.state.realOrders,false);
});
test("wide spread waits for a better quote for new paper entry, with 90s deadline unchanged",async()=>{
 let now=T+M+1000;
 const p=await setup(()=>now),rows=goldHistory();
 p.bars=rows.slice(0,-1);p.state.lastBar=rows.at(-2).t;
 assert.equal(p.acceptClosedBar(rows.at(-1)),true);
 assert.equal(p.state.pending.side,"LONG");
 p.sockets.market=true;p.sockets.book=true;
 p.market={price:3868,at:now};p.book={bid:3850,ask:3868.1,at:now};
 p.tick();
 assert.equal(p.state.position,null);
 assert.ok(p.state.pending);
 assert.equal(p.state.pending.spreadWaitLogged,true);
 assert.equal(p.state.events.filter(x=>x.type==="ENTRY_WAIT_WIDE_SPREAD").length,1);
 now+=30000;
 p.market={price:3868,at:now};p.book={bid:3867.95,ask:3868.05,at:now};
 p.tick();
 assert.ok(p.state.position);
 assert.equal(p.state.position.side,"LONG");
 assert.equal(p.state.pending,null);
 assert.equal(p.state.tradeCount,0);
});
test("stale quotes still cannot close a paper trade during a price gap",async()=>{
 let now=T+M+1000;
 const p=await setup(()=>now);
 p.sockets.market=true;p.sockets.book=true;
 p.state.position={side:"SHORT",qty:.1,entry:3868,entryFee:.1934,stop:3880,
  target:3840,initialRisk:12,atr:10,trailingUpdates:0,
  entryTime:new Date(now-2*60000).toISOString()};
 p.market={price:3900,at:now-6000};p.book={bid:3898,ask:3902,at:now-6000};
 assert.equal(p.freshQuote(),null);
 p.tick();
 assert.ok(p.state.position);
 assert.equal(p.state.tradeCount,0);
});

test("gold LONG stop triggered by actual bid even if Futures mark has NOT reached SL",async()=>{
 let now=T+M+3000;
 const p=await setup(()=>now);
 p.sockets.market=true;p.sockets.book=true;
 p.state.position={side:"LONG",entry:3868,entryFee:.2,qty:.10,
  stop:3855,target:3890,initialRisk:13,atr:10,trailingUpdates:0,
  entryTime:new Date(now-60000).toISOString()};
 p.market={price:3863,at:now};
 p.book={bid:3854,ask:3863.1,at:now};
 p.tick();
 assert.equal(p.state.position,null);
 assert.equal(p.state.trades[0].reason,"STOP");
 assert.equal(p.state.trades[0].triggerQuoteSide,"BID");
 assert.equal(p.state.trades[0].observedExitSideAtTrigger,3854);
 assert.equal(p.state.trades[0].referenceMarkAtTrigger,3863);
 assert.ok(p.state.trades[0].exitPrice<3855);
});
test("gold SHORT stop triggered by ask when reference mark remains below SL",async()=>{
 let now=T+M+3000;
 const p=await setup(()=>now);
 p.sockets.market=true;p.sockets.book=true;
 p.state.position={side:"SHORT",entry:3868,entryFee:.2,qty:.10,
  stop:3880,target:3830,initialRisk:12,atr:10,trailingUpdates:0,
  entryTime:new Date(now-60000).toISOString()};
 p.market={price:3873,at:now};
 p.book={bid:3872,ask:3882,at:now};
 p.tick();
 assert.equal(p.state.position,null);
 assert.equal(p.state.trades[0].reason,"STOP");
 assert.equal(p.state.trades[0].triggerQuoteSide,"ASK");
 assert.equal(p.state.trades[0].observedExitSideAtTrigger,3882);
 assert.ok(p.state.trades[0].exitPrice>3882);
});
test("gold target uses executable bid or ask, and a favorable mark alone cannot arm trailing",async()=>{
 let now=T+M+3000;
 const p=await setup(()=>now);
 p.sockets.market=true;p.sockets.book=true;
 const position={side:"LONG",entry:3868,entryFee:.2,qty:.10,
  stop:3855,target:3900,initialRisk:13,atr:8,trailingUpdates:0,
  entryTime:new Date(now-60000).toISOString()};
 p.state.position={...position};
 p.market={price:3901,at:now};
 p.book={bid:3899,ask:3901.1,at:now};
 p.tick();
 assert.ok(p.state.position,"mark above TP is not executable bid-side target");
 assert.equal(p.state.position.trailingUpdates,0,
  "wide spread must not arm trailing just from favorable mark");
 now+=1200;p.market={price:3902,at:now};p.book={bid:3901.95,ask:3902.05,at:now};
 p.tick();
 assert.equal(p.state.position,null);
 assert.equal(p.state.trades[0].reason,"TARGET");
 assert.equal(p.state.trades[0].triggerQuoteSide,"BID");
});
