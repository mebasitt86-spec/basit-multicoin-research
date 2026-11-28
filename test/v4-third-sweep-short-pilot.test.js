import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {v4PortfolioEntrySlot,v4EntryAdmissionForSlot,
 V4_SWEEP_SHORT_PILOT_ID,V4_TREND_SHORT_PILOT_ID,V4_SWEEP_SHORT_PILOT_POLICY,
 V4_SWEEP_SHORT_PILOT_RISK_PCT,V4_SWEEP_SHORT_PILOT_MAX_EXPOSURE_PCT,
 V4_SWEEP_SHORT_PILOT_MIN_NET_REFERENCE_R} from "../src/v4-portfolio-entry-slots.js";
import {ActiveRegimeV4Paper} from "../src/active-regime-v4-paper.js";
import {applySpotPaperEntry} from "../src/spot-paper-entry.js";
import {advancePaper} from "../src/paper.js";
import {v4PolicyEntryGate} from "../src/v4-entry-policy.js";
const now=Date.UTC(2026,10,26,16,0);
const short=()=>({side:-1});
const two=[short(),short()];
const book=(policy="V4_SWEEP_RECLAIM_SHORT",atr=.5)=>({
 coin:"LINK",timeframe:"30m",capital:1000,realizedEquity:1000,
 lastProcessedTime:now-1800000,
 pendingSignal:-1,pendingSignalPolicy:policy,
 pendingSignalTime:now-1800000,pendingSignalAtr:atr,
 position:null,trades:[],events:[]
});
const quote={coin:"LINK",symbol:"LINKUSDT",bid:10,ask:10.0008,
 bidQty:100,askQty:100,spreadBps:.8,receivedAt:now};
// Existing positions must be structurally valid: the real V4 snapshot audits
// every saved position and formats its entry time. A {side:-1} mock is invalid.
const existingShort=coin=>({coin,timeframe:"30m",capital:1000,realizedEquity:1000,
 lastProcessedTime:now-1800000,pendingSignal:0,pendingSignalTime:null,
 pendingSignalAtr:null,pendingSignalPolicy:null,trades:[],events:[],
 position:{side:-1,entry:10,qty:1,stop:10.5,target:9.5,
  entryTime:now-3600000,signalCandleStart:now-5400000,
  entryFee:.01,entryQuoteSource:"OBSERVED_SPOT_BOOK",
  entrySpreadBps:1,entryQuoteAgeMs:100,
  feeAwareRiskSizing:true,riskBudgetUSDT:1.5,
  plannedStopLossAtEntryUSDT:1.1,signalPolicy:"V4_TREND_RECLAIM_SHORT"}});
async function harness(){
 const dir=await mkdtemp(join(tmpdir(),"v4-third-short-pilot-"));
 const p=await new ActiveRegimeV4Paper(dir).init();
 p.state.books.LINK=book();
 p.state.books.BTC=existingShort("BTC");
 p.state.books.ETH=existingShort("ETH");
 return {dir,p};
}
test("third short slot is trend or sweep only, half-risk, never a LONG or fourth short",()=>{
 const normal=v4PortfolioEntrySlot([short()],book());
 assert.equal(normal.allowed,true);assert.equal(normal.pilot,false);
 const pilot=v4PortfolioEntrySlot(two,book());
 assert.equal(pilot.allowed,true);assert.equal(pilot.pilot,true);
 assert.equal(pilot.reason,V4_SWEEP_SHORT_PILOT_ID);
 const trend=v4PortfolioEntrySlot(two,book("V4_TREND_RECLAIM_SHORT"));
 assert.equal(trend.allowed,true);assert.equal(trend.reason,V4_TREND_SHORT_PILOT_ID);
 assert.equal(v4PortfolioEntrySlot(two,book("UNKNOWN")).allowed,false);
 assert.equal(v4PortfolioEntrySlot([...two,short()],book("V4_TREND_RECLAIM_SHORT")).allowed,false);
 assert.equal(v4PortfolioEntrySlot([...two,short()],book()).allowed,false);
 assert.equal(v4PortfolioEntrySlot([short(),short(),{side:1},{side:1}],book()).allowed,false);
 // Portfolio slot alone does not decide the direction-policy guard.
 const long={pendingSignal:1,pendingSignalPolicy:"V4_SWEEP_RECLAIM_LONG"};
 assert.equal(v4PortfolioEntrySlot(two,long).pilot,false);
 assert.equal(v4PolicyEntryGate(1,long.pendingSignalPolicy).allowed,false);
 const options=v4EntryAdmissionForSlot({
  coin:"LINK",riskPct:.15,maxExposurePct:5},pilot);
 assert.equal(options.profile.riskPct,V4_SWEEP_SHORT_PILOT_RISK_PCT);
 assert.equal(options.profile.maxExposurePct,V4_SWEEP_SHORT_PILOT_MAX_EXPOSURE_PCT);
 assert.equal(options.minimumNetReferenceR,V4_SWEEP_SHORT_PILOT_MIN_NET_REFERENCE_R);
 const original={coin:"LINK",riskPct:.15,maxExposurePct:5};
 assert.equal(v4EntryAdmissionForSlot(original,normal).profile,original);
 assert.equal(original.riskPct,.15,"No permanent profile mutation");
});
test("third sweep short truly saves a fresh, fee-aware half-risk PAPER entry without disturbing BTC and ETH",async()=>{
 const {dir,p}=await harness();
 try{
  const btc=JSON.stringify(p.state.books.BTC),eth=JSON.stringify(p.state.books.ETH);
  const r=await p.observedQuote("LINK",quote,{},now);
  assert.equal(r.changed,true);
  assert.equal(r.kind,"ENTRY");
  assert.equal(r.policy,V4_SWEEP_SHORT_PILOT_POLICY);
  assert.equal(r.experimentalPilot.id,V4_SWEEP_SHORT_PILOT_ID);
  const pos=p.state.books.LINK.position;
  assert.equal(pos.side,-1);
  assert.equal(pos.riskBudgetUSDT,.75);
  assert.ok(pos.plannedStopLossAtEntryUSDT<=.750001);
  assert.ok(pos.entryQuality.referenceRewardRisk>=V4_SWEEP_SHORT_PILOT_MIN_NET_REFERENCE_R);
  assert.ok(pos.qty*pos.entry<=25);
  assert.equal(pos.defensiveMinimumNetReferenceR,V4_SWEEP_SHORT_PILOT_MIN_NET_REFERENCE_R);
  assert.equal(pos.experimentalPilot.riskPct,V4_SWEEP_SHORT_PILOT_RISK_PCT);
  assert.equal(p.state.profiles.LINK.riskPct,.15);
  assert.equal(p.state.profiles.LINK.maxExposurePct,5);
  assert.equal(JSON.stringify(p.state.books.BTC),btc);
  assert.equal(JSON.stringify(p.state.books.ETH),eth);
  assert.equal(p.state.books.LINK.events.at(-1).experimentalPilot.id,V4_SWEEP_SHORT_PILOT_ID);
  const saved=JSON.parse(await readFile(join(dir,"active-regime-v4-paper.json"),"utf8"));
  assert.equal(saved.books.LINK.position.experimentalPilot.id,V4_SWEEP_SHORT_PILOT_ID);
  const snap=p.snapshot(now);
  assert.equal(snap.openPositions,3);
  assert.equal(snap.maxConcurrentPositions,4);
  assert.equal(snap.maxSameSidePositions,2);
  assert.equal(snap.experimentalSweepShortSlot.thirdSameSideLimit,3);
  assert.equal(snap.experimentalSweepShortSlot.profitabilityProven,false);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("unknown third SHORT and fourth total position remain blocked",async()=>{
 const {dir,p}=await harness();
 try{
  p.state.books.LINK=book("UNKNOWN");
  let r=await p.observedQuote("LINK",quote,{},now);
  assert.equal(r.changed,false);
  assert.equal(r.reason,v4PolicyEntryGate(-1,"UNKNOWN").reason);
  assert.equal(p.state.books.LINK.position,null);
  p.state.books.LINK=book();
  p.state.books.SOL={coin:"SOL",position:{side:1}};
  p.state.books.NEAR={coin:"NEAR",position:{side:1}};
  r=await p.observedQuote("LINK",quote,{},now);
  assert.equal(r.changed,false);
  assert.equal(r.reason,"V4_PORTFOLIO_POSITION_LIMIT");
  assert.equal(p.state.books.LINK.position,null);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("pilot stricter net R can reject otherwise baseline-qualified fresh quotes without fake entries",async()=>{
 const {dir,p}=await harness();
 try{
  let candidate=null;
  for(let a=.04;a<.5;a+=.005){
   const b=book(V4_SWEEP_SHORT_PILOT_POLICY,a);
   const orig=applySpotPaperEntry(b,quote,p.state.profiles.LINK,{},now,
    {maxAgeMs:1500,maxSpreadBps:18,minNetReferenceR:1.30});
   const pilot=applySpotPaperEntry(b,quote,
    v4EntryAdmissionForSlot(p.state.profiles.LINK,{allowed:true,pilot:true}).profile,
    {},now,{maxAgeMs:1500,maxSpreadBps:18,minNetReferenceR:1.45});
   if(orig.changed&&!pilot.changed){
    candidate={a,reason:pilot.reason};break;
   }
  }
  assert.ok(candidate,"Need a deterministic cost band between the two admission floors");
  p.state.books.LINK=book(V4_SWEEP_SHORT_PILOT_POLICY,candidate.a);
  const before=JSON.stringify(p.state.books.LINK);
  const r=await p.observedQuote("LINK",quote,{},now);
  assert.equal(r.changed,false);
  assert.match(r.reason,/NET_REFERENCE|REWARD|PORTFOLIO_DEFENSIVE/);
  assert.equal(JSON.stringify(p.state.books.LINK),before);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("existing SHORT stop still exits even when all four slots are occupied",async()=>{
 const {dir,p}=await harness();
 try{
  p.state.books.LINK={...book(),pendingSignal:0,pendingSignalTime:null,
   pendingSignalAtr:null,pendingSignalPolicy:null,
   position:{side:-1,entry:10,entryTime:now-3600000,
    qty:1,entryFee:.01,stop:10.5,target:9.5,
    entryQuoteSource:"OBSERVED_SPOT_BOOK",
    signalPolicy:"V4_SWEEP_RECLAIM_SHORT"},
   realizedEquity:1000};
  p.state.books.SOL={coin:"SOL",position:{side:1}};
  const hit={...quote,bid:10.899,ask:10.90,spreadBps:1,receivedAt:now};
  const r=await p.observedQuote("LINK",hit,{},now);
  assert.equal(r.changed,true);
  assert.equal(r.kind,"EXIT");
  assert.equal(r.side,"SHORT");
  assert.equal(p.state.books.LINK.position,null);
  assert.equal(p.state.books.LINK.trades.at(-1).reason,"STOP");
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("third trend SHORT saves separate half-risk attribution, existing positions unchanged, no fourth SHORT",async()=>{
 const {dir,p}=await harness();
 try{
  p.state.books.LINK=book("V4_TREND_RECLAIM_SHORT");
  const btc=JSON.stringify(p.state.books.BTC),eth=JSON.stringify(p.state.books.ETH);
  const result=await p.observedQuote("LINK",quote,{},now);
  assert.equal(result.changed,true);assert.equal(result.experimentalPilot.id,V4_TREND_SHORT_PILOT_ID);
  assert.equal(p.state.books.LINK.position.riskBudgetUSDT,.75);
  assert.ok(p.state.books.LINK.position.qty*p.state.books.LINK.position.entry<=25);
  assert.equal(p.state.books.LINK.position.defensiveMinimumNetReferenceR,1.45);
  assert.equal(JSON.stringify(p.state.books.BTC),btc);assert.equal(JSON.stringify(p.state.books.ETH),eth);
  const snap=p.snapshot(now);assert.equal(snap.experimentalTrendShortSlot.observedForward.savedOpen,1);
  assert.equal(snap.experimentalSweepShortSlot.observedForward.savedOpen,0);
  p.state.books.SOL={...book("V4_TREND_RECLAIM_SHORT"),coin:"SOL"};
  const fourth=await p.observedQuote("SOL",{...quote,coin:"SOL",symbol:"SOLUSDT"},{},now);
  assert.equal(fourth.changed,false);assert.equal(fourth.reason,"V4_SAME_SIDE_CONCENTRATION_LIMIT");
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("closed Spot candle fallback preserves distinct third-slot pilot attribution and original ledger",async()=>{
 const {dir,p}=await harness();
 try{
  p.state.books.LINK=book("V4_TREND_RECLAIM_SHORT");
  const entered=await p.observedQuote("LINK",quote,{},now);
  assert.equal(entered.changed,true);
  const saved=p.state.books.LINK,original=JSON.stringify(saved),pos=saved.position;
  const step=1800000,bars=Array.from({length:250},(_,i)=>({time:now+(i-249)*step,open:10,high:10.1,low:9.9,close:10,volume:100}));
  bars.at(-1).high=pos.stop+.1;
  const out=advancePaper(saved,bars,p.state.profiles.LINK,{},{
    quoteDrivenEntries:true,signals:bars.map(()=>0),signalPolicies:bars.map(()=> "")});
  assert.equal(out.book.position,null);
  const trade=out.book.trades.at(-1);
  assert.equal(trade.executionSource,"CLOSED_SPOT_OHLC_FALLBACK");
  assert.match(trade.reason,/STOP/);
  assert.equal(trade.experimentalPilot.id,V4_TREND_SHORT_PILOT_ID);
  assert.deepEqual(trade.experimentalPilot,pos.experimentalPilot);
  assert.equal(JSON.stringify(saved),original);
  p.state.books.LINK=out.book;
  const summary=p.snapshot(now+step);
  assert.equal(summary.experimentalTrendShortSlot.observedForward.savedClosed,1);
  assert.equal(summary.experimentalTrendShortSlot.observedForward.quoteObservedExits,0);
  assert.equal(summary.experimentalSweepShortSlot.observedForward.savedClosed,0);
 }finally{await rm(dir,{recursive:true,force:true});}
});
