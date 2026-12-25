import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,writeFile,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {aggregateOneMinuteBars,v4OneMinutePullbackDecision} from "../src/v4-one-minute-pullback.js";
import {V4OneMinutePullbackPaper} from "../src/v4-one-minute-pullback-paper.js";

const STEP10=10000,STEP1M=60000,STEP30=1800000;
const START=Date.UTC(2026,11,19,0,0,0);
function context(now){
 const last=Math.floor(now/STEP30)*STEP30-STEP30;
 return Array.from({length:180},(_,i)=>{
  const close=9946+i*.3;
  return {time:last-(179-i)*STEP30,open:close-.1,high:close+.7,
   low:close-.7,close,volume:100000};
 });
}
function marketBars(){
 const bars=[];let price=10000;
 for(let i=0;i<38;i++){
  let move=[.15,.15,-.18][i%3];
  if(i===35)move=-.22;
  if(i===36)move=.12;
  if(i===37)move=.50;
  const open=price,close=price+move;
  const high=Math.max(open,close)+.12,low=Math.min(open,close)-.12;
  const minuteAt=START+i*STEP1M;
  for(let j=0;j<6;j++){
   const microOpen=open+(close-open)*j/6;
   const microClose=open+(close-open)*(j+1)/6;
   let microHigh=Math.max(microOpen,microClose)+.015;
   let microLow=Math.min(microOpen,microClose)-.015;
   if(j===5)microHigh=Math.max(microHigh,high);
   if(j===0)microLow=Math.min(microLow,low);
   bars.push({time:minuteAt+j*STEP10,closeAt:minuteAt+(j+1)*STEP10,
    open:microOpen,high:microHigh,low:microLow,close:microClose,
    volume:1,buyVolume:.8,sellVolume:.2,buyNotionalUSDT:800,
    sellNotionalUSDT:200,quoteVolumeUSDT:1000,tradeCount:10,complete:true});
  }
  price=close;
 }
 const triggerAt=START+38*STEP1M;
 const open=price+.12,close=price+.55;
 bars.push({time:triggerAt,closeAt:triggerAt+STEP10,open,
  high:close+.12,low:open-.04,close,volume:1,buyVolume:.8,sellVolume:.2,
  buyNotionalUSDT:900,sellNotionalUSDT:100,quoteVolumeUSDT:1000,
  tradeCount:20,complete:true});
 return {bars,triggerAt,now:triggerAt+STEP10,setupBarAt:START+37*STEP1M};
}
function quote(now,{bid=10000,ask=10000.1,qty=10,spreadBps=.1}={}){
 return {symbol:"BTCUSDT",coin:"BTC",bid,ask,bidQty:qty,askQty:qty,
  spreadBps,receivedAt:now,source:"BINANCE_SPOT_BOOKTICKER_WS"};
}
async function withDir(fn){
 const dir=await mkdtemp(join(tmpdir(),"v4-1m-pullback-paper-"));
 try{return await fn(dir);}finally{await rm(dir,{recursive:true,force:true});}
}
function candidate(fixture){
 const ctx=context(fixture.now);
 const decision=v4OneMinutePullbackDecision({contextBars:ctx,
  microBars:fixture.bars,quote:quote(fixture.now),now:fixture.now});
 return {ctx,decision};
}

test("one-minute bars require six contiguous completed 10s Spot bars",()=>{
 const fixture=marketBars();
 const aggregated=aggregateOneMinuteBars(fixture.bars,fixture.now);
 assert.equal(aggregated.length,38);
 assert.equal(aggregated.at(-1).time,fixture.setupBarAt);
 assert.equal(aggregated.at(-1).source,"BINANCE_SPOT_AGGTRADE_6X10S");
 const damaged=fixture.bars.filter((x,i)=>i!==10);
 const withoutGapMinute=aggregateOneMinuteBars(damaged,fixture.now);
 assert.equal(withoutGapMinute.length,37);
 assert.equal(withoutGapMinute.some(x=>x.time===START+STEP1M),false);
});

test("30m bias, 1m pullback and later 10s price/flow confirmation create a separate signal",()=>{
 const fixture=marketBars();
 const {decision}=candidate(fixture);
 assert.equal(decision.side,1,JSON.stringify(decision));
 assert.equal(decision.policy,"V4_1M_PULLBACK_LONG");
 assert.equal(decision.setupBarAt,fixture.setupBarAt);
 assert.equal(decision.microBarAt,fixture.triggerAt);
 assert.equal(decision.paperOnly,true);
 assert.equal(decision.realOrders,false);
 assert.equal(decision.evidence.flowLong,true);
 assert.equal(decision.evidence.quoteOK,true);
});

test("separate 1m challenger persists entries and manages quote-observed exits",async()=>{
 await withDir(async dir=>{
  const fixture=marketBars(),{ctx,decision}=candidate(fixture);
  assert.equal(decision.side,1,JSON.stringify(decision));
  const engine=await new V4OneMinutePullbackPaper(dir).init();
  const entered=await engine.processDecision("BTC",decision,
   quote(fixture.now),ctx,fixture.now);
  assert.equal(entered.created,true,entered.reason);
  assert.equal(entered.position.side,1);
  assert.equal(entered.position.paperOnly,true);
  assert.equal(entered.position.realOrders,false);
  assert.equal(entered.position.stressedNetR>=1.05,true);
  assert.equal(engine.snapshot(fixture.now).openCount,1);
  assert.equal(engine.snapshot(fixture.now).separateFromPaused10sLedger,true);
  const duplicate=await engine.processDecision("BTC",decision,
   quote(fixture.now),ctx,fixture.now);
  assert.equal(duplicate.created,undefined);
  assert.equal(duplicate.reason,"DUPLICATE_OR_INVALID_SIGNAL_BAR");
  const p=entered.position,exitAt=fixture.now+1000;
  const bid=p.target+5;
  const exited=await engine.observeQuotes(new Map([["BTC",quote(exitAt,{
   bid,ask:bid+.1,qty:10})]]),exitAt);
  assert.equal(exited.closed.length,1);
  assert.equal(exited.closed[0].reason,"TARGET");
  assert.ok(exited.closed[0].netPnlUSDT>0);
  const reloaded=await new V4OneMinutePullbackPaper(dir).init();
  const snap=reloaded.snapshot(exitAt);
  assert.equal(snap.entries,1);assert.equal(snap.exits,1);
  assert.equal(snap.openCount,0);assert.equal(snap.closedTrades.length,1);
  assert.equal(snap.stats.closed,1);assert.equal(snap.stats.wins,1);
  assert.equal(snap.realOrders,false);assert.equal(snap.activeV4LedgerModified,false);
 });
});

test("stale quote and incompatible saved ledger fail closed without making entries",async()=>{
 await withDir(async dir=>{
  const fixture=marketBars(),{ctx,decision}=candidate(fixture);
  assert.equal(decision.side,1,JSON.stringify(decision));
  const engine=await new V4OneMinutePullbackPaper(dir).init();
  const stale=await engine.processDecision("BTC",decision,
   quote(fixture.now-2000),ctx,fixture.now);
  assert.equal(stale.created,false);
  assert.equal(stale.reason,"STALE_OR_UNSAFE_BINANCE_SPOT_QUOTE");
  assert.equal(engine.snapshot(fixture.now).entries,0);
  assert.equal(engine.snapshot(fixture.now).openCount,0);
  const file=join(dir,"v4-1m-pullback-10s-confirm-paper-v1.json");
  await writeFile(file,JSON.stringify({...engine.state,realOrders:true}));
  await assert.rejects(()=>new V4OneMinutePullbackPaper(dir).init(),
   /INVALID_V4_1M_PULLBACK_PAPER_LEDGER_PRESERVED/);
 });
});

test("1m challenger refuses a stale regime and expired setup at the execution boundary",async()=>{
 await withDir(async dir=>{
  const fixture=marketBars(),{ctx,decision}=candidate(fixture);
  const engine=await new V4OneMinutePullbackPaper(dir).init();
  const later=fixture.now+STEP1M;
  const expired=await engine.processDecision("BTC",decision,quote(later),ctx,later);
  assert.equal(expired.reason,"STALE_OR_INVALID_1M_SETUP_WINDOW");
  assert.equal(engine.snapshot(later).entries,0);
  const staleContext=ctx.map(b=>({...b,time:b.time-STEP30}));
  const staleDecision=v4OneMinutePullbackDecision({contextBars:staleContext,
    microBars:fixture.bars,quote:quote(fixture.now),now:fixture.now});
  assert.equal(staleDecision.reason,"WAIT_FOR_CURRENT_CLOSED_30M_CONTEXT");
 });
});

test("1m challenger rejects an unrelated market quote and avoids chasing the closed trigger",async()=>{
 const f=marketBars(),{ctx,decision}=candidate(f);
 await withDir(async dir=>{
  const e=await new V4OneMinutePullbackPaper(dir).init();
  const wrong={...quote(f.now),coin:"ETH",symbol:"ETHUSDT"};
  assert.equal((await e.processDecision("BTC",decision,wrong,ctx,f.now)).reason,"QUOTE_MARKET_MISMATCH");
  assert.equal(e.snapshot(f.now).entries,0);
 });
 await withDir(async dir=>{
  const e=await new V4OneMinutePullbackPaper(dir).init();
  const px=decision.close10s+100;
  const chase=await e.processDecision("BTC",decision,quote(f.now,{bid:px-.1,ask:px}),ctx,f.now);
  assert.equal(chase.reason,"ENTRY_TOO_FAR_FROM_CONFIRMED_TRIGGER");
  assert.equal(e.snapshot(f.now).entries,0);
 });
});

test("1m wrong-market quote cannot close an existing paper position",async()=>{
 await withDir(async dir=>{
  const f=marketBars(),{ctx,decision}=candidate(f);
  const e=await new V4OneMinutePullbackPaper(dir).init();
  const entered=await e.processDecision("BTC",decision,quote(f.now),ctx,f.now);
  assert.equal(entered.created,true);
  assert.equal(entered.position.entryRevision,"V4_1M_ENTRY_INTEGRITY_20261221");
  const later=f.now+1000,px=entered.position.target+10;
  const wrong={...quote(later,{bid:px,ask:px+.1}),coin:"ETH",symbol:"ETHUSDT"};
  const exit=await e.observeQuotes(new Map([["BTC",wrong]]),later);
  assert.equal(exit.changed,false);
  assert.equal(e.snapshot(later).openCount,1);
 });
});

test("a fresh wide-spread quote can execute a risk-reducing 1m stop",async()=>{
 await withDir(async dir=>{
  const f=marketBars(),{ctx,decision}=candidate(f);
  const e=await new V4OneMinutePullbackPaper(dir).init();
  const entered=await e.processDecision("BTC",decision,quote(f.now),ctx,f.now);
  assert.equal(entered.created,true);
  const later=f.now+1000,bid=entered.position.stop-1;
  const q=quote(later,{bid,ask:bid+100,spreadBps:100,qty:10});
  const result=await e.observeQuotes(new Map([["BTC",q]]),later);
  assert.equal(result.closed.length,1);
  assert.equal(result.closed[0].reason,"STOP");
  assert.equal(result.closed[0].exitSpreadBps,100);
  assert.ok(result.closed[0].netPnlUSDT<0);
 });
});

test("1m exit cannot use a quote received after entry quote but before actual paper entry",async()=>{
 await withDir(async dir=>{
  const f=marketBars(),{ctx,decision}=candidate(f);
  const e=await new V4OneMinutePullbackPaper(dir).init();
  const now=f.now+500;
  const entered=await e.processDecision("BTC",decision,quote(f.now),ctx,now);
  assert.equal(entered.created,true);
  const px=entered.position.stop-10;
  const pre=quote(f.now+200,{bid:px,ask:px+.1});
  const mark=e.snapshot(now+100,new Map([["BTC",pre]])).openPositions[0];
  assert.equal(mark.unrealizedNetUSDT,null);
  assert.equal((await e.observeQuotes(new Map([["BTC",pre]]),now+100)).changed,false);
  assert.equal(e.snapshot(now+100).openCount,1);
  const after=quote(now+200,{bid:px,ask:px+.1});
  const result=await e.observeQuotes(new Map([["BTC",after]]),now+200);
  assert.equal(result.closed.length,1);
  assert.equal(result.closed[0].reason,"STOP");
 });
});
test("1m records only fresh unique sufficiently sized post-entry quote excursion and persists it on actual exit",async()=>{
 await withDir(async dir=>{
  const f=marketBars(),{ctx,decision}=candidate(f);
  const e=await new V4OneMinutePullbackPaper(dir).init();
  const p=(await e.processDecision("BTC",decision,quote(f.now),ctx,f.now)).position;
  const file=join(dir,"v4-1m-pullback-10s-confirm-paper-v1.json");
  const savedBefore=await readFile(file,"utf8");
  const a=f.now+1000,b=f.now+2000;
  const first=quote(a,{bid:p.entry+2,ask:p.entry+2.1});
  assert.equal((await e.observeQuotes(new Map([["BTC",first]]),a)).changed,false);
  assert.equal(await readFile(file,"utf8"),savedBefore,"no write solely for sampling");
  await e.observeQuotes(new Map([["BTC",first]]),a+100);
  await e.observeQuotes(new Map([["BTC",quote(b,{bid:p.entry+4,ask:p.entry+4.1,qty:0.0000001})]]),b);
  let evidence=e.snapshot(b).openPositions[0].excursionEvidence;
  assert.equal(evidence.sampleCount,1);assert.equal(evidence.startedAtEntry,true);
  const px=p.target+1,c=f.now+3000;
  const result=await e.observeQuotes(new Map([["BTC",quote(c,{bid:px,ask:px+.1})]]),c);
  assert.equal(result.closed[0].reason,"TARGET");
  evidence=result.closed[0].excursionEvidence;
  assert.equal(evidence.sampleCount,2);
  assert.equal(evidence.maxObservationGapMs,2000);
  assert.ok(evidence.minNetUSDT<evidence.maxNetUSDT);
  assert.equal(evidence.maxNetUSDT,result.closed[0].netPnlUSDT);
  const restored=await new V4OneMinutePullbackPaper(dir).init();
  const snap=restored.snapshot(c);
  assert.equal(snap.stats.sampledExcursions.observedClosed,1);
  assert.equal(snap.stats.byEntryRevision.V4_1M_ENTRY_INTEGRITY_20261221.closed,1);
  assert.deepEqual(snap.closedTrades[0].excursionEvidence,evidence);
 });
});
test("1m open position restored after restart gets partial excursion, never invented old samples",async()=>{
 await withDir(async dir=>{
  const f=marketBars(),{ctx,decision}=candidate(f);
  const e=await new V4OneMinutePullbackPaper(dir).init();
  const p=(await e.processDecision("BTC",decision,quote(f.now),ctx,f.now)).position;
  const e2=await new V4OneMinutePullbackPaper(dir).init();
  assert.equal(e2.snapshot(f.now+10000).openPositions[0].excursionEvidence,null);
  const a=f.now+10000,px=p.target+1;
  const result=await e2.observeQuotes(new Map([["BTC",quote(a,{bid:px,ask:px+.1})]]),a);
  const evidence=result.closed[0].excursionEvidence;
  assert.equal(evidence.startedAtEntry,false);
  assert.equal(evidence.sampleCount,1);
  assert.equal(evidence.firstQuoteAt,a);
  assert.equal(evidence.maxObservationGapMs,null);
 });
});

test("1m indicators and entry sizing use only contiguous completed history after a gap",async()=>{
 const f=marketBars(),ctx=context(f.now);
 // Break an older 30m bucket while preserving the required 170-bar suffix.
 const cleanContext=ctx.slice(6);
 const gappedContext=[...ctx.slice(0,5).map(b=>({...b,open:5000,high:5010,low:4990,close:5005})),...cleanContext];
 // Drop one 10s candle from the early history. Enough genuine minutes remain.
 const cleanMicro=f.bars.slice(31);
 const gappedMicro=[...f.bars.slice(0,30).map(b=>({...b,open:5000,high:5010,low:4990,close:5005})),...cleanMicro];
 const q=quote(f.now);
 const actual=v4OneMinutePullbackDecision({contextBars:gappedContext,microBars:gappedMicro,quote:q,now:f.now});
 const expected=v4OneMinutePullbackDecision({contextBars:cleanContext,microBars:cleanMicro,quote:q,now:f.now});
 assert.equal(actual.side,1,JSON.stringify(actual));
 assert.deepEqual(actual,expected);
 await withDir(async dir=>{
  const e=await new V4OneMinutePullbackPaper(dir).init();
  const result=await e.processDecision("BTC",actual,q,gappedContext,f.now);
  assert.equal(result.created,true,result.reason);
  const p=result.position;
  await withDir(async other=>{
   const reference=await new V4OneMinutePullbackPaper(other).init();
   const v=await reference.processDecision("BTC",expected,q,cleanContext,f.now);
   assert.equal(v.created,true,v.reason);
   assert.equal(p.dataIntegrityRevision,"V4_1M_CONTIGUOUS_TRIGGER_20261222");
   assert.equal(p.triggerAgeMs,0);
   assert.equal(p.contextContiguousBars,cleanContext.length);
   assert.equal(p.atr30m,v.position.atr30m);
   assert.equal(p.stopDistance,v.position.stopDistance);
   assert.equal(p.stressedNetR,v.position.stressedNetR);
  });
 });
});

test("already-completed 10s trigger expires at the next completed bucket even with a fresh quote",async()=>{
 const f=marketBars(),{ctx,decision}=candidate(f);
 const now=f.now+STEP10;
 const late=v4OneMinutePullbackDecision({contextBars:ctx,microBars:f.bars,quote:quote(now),now});
 assert.equal(late.side,0);
 assert.equal(late.reason,"WAIT_FOR_CURRENT_COMPLETED_10S_BAR");
 await withDir(async dir=>{
  const e=await new V4OneMinutePullbackPaper(dir).init();
  const result=await e.processDecision("BTC",decision,quote(now),ctx,now);
  assert.equal(result.reason,"STALE_10S_TRIGGER");
  assert.equal(e.snapshot(now).entries,0);
 });
});

test("malformed newest micro bucket cannot act as a completed trigger",()=>{
 const f=marketBars();
 const damaged=f.bars.map((b,i)=>i===f.bars.length-1?{...b,complete:false}:b);
 const d=v4OneMinutePullbackDecision({contextBars:context(f.now),microBars:damaged,quote:quote(f.now),now:f.now});
 assert.equal(d.side,0);
 assert.equal(d.reason,"WAIT_FOR_40_CONTIGUOUS_COMPLETED_10S_BARS");
});

test("1m marks require enough post-entry executable-side depth and disclose partial coverage",async()=>{
 await withDir(async dir=>{
  const f=marketBars(),{ctx,decision}=candidate(f);
  const e=await new V4OneMinutePullbackPaper(dir).init();
  const p=(await e.processDecision("BTC",decision,quote(f.now),ctx,f.now)).position;
  const at=f.now+1000,bid=p.entry+1;
  const shallow={...quote(at,{bid,ask:bid+.1}),bidQty:p.qty/2,askQty:p.qty*2};
  const marked=e.snapshot(at,new Map([["BTC",shallow]]));
  assert.equal(marked.openPositions[0].unrealizedNetUSDT,null);
  assert.equal(marked.openPositions[0].markReason,"INSUFFICIENT_EXIT_SIDE_DEPTH");
  assert.equal(marked.markedOpen,0);
  assert.equal(marked.unpricedOpen,1);
  assert.equal(marked.unrealizedIncludesAllOpen,false);
  const sufficient={...shallow,bidQty:p.qty};
  const priced=e.snapshot(at,new Map([["BTC",sufficient]]));
  assert.ok(Number.isFinite(priced.openPositions[0].unrealizedNetUSDT));
  assert.equal(priced.openPositions[0].markReason,"OBSERVED_EXIT_SIDE_QUOTE");
  assert.equal(priced.markedOpen,1);
  assert.equal(priced.unpricedOpen,0);
  assert.equal(priced.unrealizedIncludesAllOpen,true);
  assert.equal(e.snapshot(at).openPositions[0].markReason,"NO_VERIFIED_QUOTE");
  assert.equal(e.snapshot(at).openCount,1);
 });
});
test("integrity revision cohort is separate from entry revision, without relabeling legacy trades",async()=>{
 await withDir(async dir=>{
  const f=marketBars(),{ctx,decision}=candidate(f);
  const e=await new V4OneMinutePullbackPaper(dir).init();
  const p=(await e.processDecision("BTC",decision,quote(f.now),ctx,f.now)).position;
  const at=f.now+1000,bid=p.target+1;
  await e.observeQuotes(new Map([["BTC",quote(at,{bid,ask:bid+.1})]]),at);
  const snap=e.snapshot(at);
  const revision="V4_1M_CONTIGUOUS_TRIGGER_20261222";
  assert.equal(snap.stats.byDataIntegrityRevision[revision].closed,1);
  assert.equal(snap.stats.byEntryRevision.V4_1M_ENTRY_INTEGRITY_20261221.closed,1);
  const file=join(dir,"v4-1m-pullback-10s-confirm-paper-v1.json");
  const saved=JSON.parse(await readFile(file,"utf8"));
  delete saved.trades[0].dataIntegrityRevision;
  await writeFile(file,JSON.stringify(saved));
  const legacy=await new V4OneMinutePullbackPaper(dir).init();
  const original=legacy.snapshot(at);
  assert.equal(original.stats.byDataIntegrityRevision.LEGACY_UNTAGGED.closed,1);
  assert.equal(original.stats.byDataIntegrityRevision[revision],undefined);
  assert.equal(original.realizedNetUSDT,snap.realizedNetUSDT);
 });
});

test("entry-only pause preserves ledger and rejects fresh candidates without replay",async()=>{
 await withDir(async dir=>{
  const f=marketBars(),{ctx,decision}=candidate(f);
  const e=await new V4OneMinutePullbackPaper(dir,{entriesEnabled:false}).init();
  const before=e.snapshot(f.now);
  assert.equal(before.enabled,true);
  assert.equal(before.entriesEnabled,false);
  assert.equal(before.entryPaused,true);
  assert.equal(before.entryPauseReason,"V4_1M_NEGATIVE_FORWARD_EVIDENCE_20261223");
  const r=await e.processDecision("BTC",decision,quote(f.now),ctx,f.now);
  assert.equal(r.created,false);assert.equal(r.reason,before.entryPauseReason);
  const after=e.snapshot(f.now);
  assert.equal(after.entries,0);assert.equal(after.openCount,0);
  assert.equal(after.exits,0);assert.equal(after.equity,before.equity);
  assert.equal(after.signals,1);assert.equal(after.rejectionCounts[before.entryPauseReason],1);
  const restored=await new V4OneMinutePullbackPaper(dir,{entriesEnabled:true}).init();
  const replay=await restored.processDecision("BTC",decision,quote(f.now),ctx,f.now);
  assert.equal(replay.reason,"DUPLICATE_OR_INVALID_SIGNAL_BAR");
  assert.equal(restored.snapshot(f.now).entries,0);
 });
});

test("paused entry admission leaves already saved paper position and natural STOP exit intact",async()=>{
 await withDir(async dir=>{
  const f=marketBars(),{ctx,decision}=candidate(f);
  const initial=await new V4OneMinutePullbackPaper(dir).init();
  const entered=await initial.processDecision("BTC",decision,quote(f.now),ctx,f.now);
  assert.equal(entered.created,true);
  const pre=initial.snapshot(f.now);
  const paused=await new V4OneMinutePullbackPaper(dir,{entriesEnabled:false}).init();
  const after=paused.snapshot(f.now);
  assert.equal(after.entries,pre.entries);assert.equal(after.openCount,1);
  assert.equal(after.equity,pre.equity);assert.equal(after.openPositions[0].entry,entered.position.entry);
  const alt={...quote(f.now),coin:"ETH",symbol:"ETHUSDT"};
  const denied=await paused.processDecision("ETH",decision,alt,ctx,f.now);
  assert.equal(denied.reason,"V4_1M_NEGATIVE_FORWARD_EVIDENCE_20261223");
  assert.equal(paused.snapshot(f.now).openCount,1);
  const at=f.now+1000, bid=entered.position.stop-1;
  const out=await paused.observeQuotes(new Map([["BTC",quote(at,{bid,ask:bid+.1})]]),at);
  assert.equal(out.closed.length,1);assert.equal(out.closed[0].reason,"STOP");
  assert.ok(out.closed[0].netPnlUSDT<0);
  const reloaded=await new V4OneMinutePullbackPaper(dir,{entriesEnabled:false}).init();
  const final=reloaded.snapshot(at);
  assert.equal(final.entries,1);assert.equal(final.exits,1);assert.equal(final.openCount,0);
  assert.equal(final.entryPaused,true);assert.equal(final.stats.losses,1);
  assert.equal(final.realOrders,false);assert.equal(final.activeV4LedgerModified,false);
  assert.ok(Math.abs(final.realizedNetUSDT-out.closed[0].netPnlUSDT)<1e-8);
 });
});
