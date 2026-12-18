import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {v4PortfolioEntrySlot,v4EntryAdmissionForSlot,
 V4_NORMAL_MAX_SAME_SIDE,V4_MAX_TOTAL,V4_SWEEP_SHORT_PILOT_MAX_SAME_SIDE,
 V4_SWEEP_SHORT_PILOT_ID,V4_TREND_SHORT_PILOT_ID,
 V4_SWEEP_SHORT_PILOT_MIN_NET_REFERENCE_R,V4_STANDARD_MIN_NET_REFERENCE_R} from "../src/v4-portfolio-entry-slots.js";
import {ActiveRegimeV4Paper} from "../src/active-regime-v4-paper.js";
import {applySpotPaperEntry} from "../src/spot-paper-entry.js";

const now=Date.UTC(2026,11,18,4,0);
const short=()=>({side:-1});
const shortPositions=[short(),short()];
const quote={coin:"LINK",symbol:"LINKUSDT",bid:10,ask:10.0008,
 bidQty:100,askQty:100,spreadBps:.8,receivedAt:now};
const book=(policy="V4_SWEEP_RECLAIM_SHORT",atr=.5)=>({
 coin:"LINK",timeframe:"30m",capital:1000,realizedEquity:1000,
 lastProcessedTime:now-1800000,pendingSignal:-1,pendingSignalPolicy:policy,
 pendingSignalTime:now-1800000,pendingSignalAtr:atr,
 position:null,trades:[],events:[]
});
const existingShort=coin=>({coin,timeframe:"30m",capital:1000,realizedEquity:1000,
 lastProcessedTime:now-1800000,pendingSignal:0,pendingSignalTime:null,
 pendingSignalAtr:null,pendingSignalPolicy:null,trades:[],events:[],
 position:{side:-1,entry:10,qty:1,stop:10.5,target:9.5,
  entryTime:now-3600000,signalCandleStart:now-5400000,
  entryFee:.01,entryQuoteSource:"OBSERVED_SPOT_BOOK",
  entrySpreadBps:1,entryQuoteAgeMs:100,
  feeAwareRiskSizing:true,riskBudgetUSDT:1.5,
  plannedStopLossAtEntryUSDT:1.1,signalPolicy:"V4_TREND_RECLAIM_SHORT"}});
const existingLong=coin=>({coin,timeframe:"30m",capital:1000,realizedEquity:1000,
 lastProcessedTime:now-1800000,pendingSignal:0,pendingSignalTime:null,
 pendingSignalAtr:null,pendingSignalPolicy:null,trades:[],events:[],
 position:{side:1,entry:10,qty:1,stop:9.5,target:10.5,
  entryTime:now-3600000,signalCandleStart:now-5400000,
  entryFee:.01,entryQuoteSource:"OBSERVED_SPOT_BOOK",
  entrySpreadBps:1,entryQuoteAgeMs:100,
  feeAwareRiskSizing:true,riskBudgetUSDT:1.5,
  plannedStopLossAtEntryUSDT:1.1,signalPolicy:"V4_TREND_RECLAIM_LONG"}});
async function harness(){
 const dir=await mkdtemp(join(tmpdir(),"v4-short-cap-"));
 const p=await new ActiveRegimeV4Paper(dir).init();
 return {dir,p};
}

test("Sweep SHORT uses a 1.45R cost-adjusted admission floor while Trend SHORT retains 1.30R",()=>{
 assert.equal(V4_STANDARD_MIN_NET_REFERENCE_R,1.30);
 assert.equal(V4_SWEEP_SHORT_PILOT_MIN_NET_REFERENCE_R,1.45);
 const sweep=v4PortfolioEntrySlot([short()],book("V4_SWEEP_RECLAIM_SHORT"));
 const trend=v4PortfolioEntrySlot([short()],book("V4_TREND_RECLAIM_SHORT"));
 assert.equal(sweep.allowed,true);assert.equal(sweep.pilot,false);
 assert.equal(sweep.minimumNetReferenceR,1.45);
 assert.equal(trend.allowed,true);assert.equal(trend.pilot,false);
 assert.equal(trend.minimumNetReferenceR,1.30);
 const profile={coin:"LINK",riskPct:.15,maxExposurePct:5};
 const admission=v4EntryAdmissionForSlot(profile,sweep);
 assert.equal(admission.profile,profile,"policy floor must not mutate profile");
 assert.equal(admission.minimumNetReferenceR,1.45);
 assert.equal(profile.riskPct,.15);
 assert.equal(profile.maxExposurePct,5);
});

test("third same-side SHORT slot is disabled for both Sweep and Trend; normal two-slot cap remains",()=>{
 assert.equal(V4_NORMAL_MAX_SAME_SIDE,2);
 assert.equal(V4_SWEEP_SHORT_PILOT_MAX_SAME_SIDE,2);
 for(const policy of ["V4_SWEEP_RECLAIM_SHORT","V4_TREND_RECLAIM_SHORT"]){
  const one=v4PortfolioEntrySlot([short()],book(policy));
  assert.equal(one.allowed,true,policy);
  assert.equal(one.pilot,false,policy);
  const third=v4PortfolioEntrySlot(shortPositions,book(policy));
  assert.equal(third.allowed,false,policy);
  assert.equal(third.pilot,false,policy);
  assert.equal(third.reason,"V4_SAME_SIDE_CONCENTRATION_LIMIT");
 }
 assert.equal(v4PortfolioEntrySlot([short(),short(),{side:1},{side:1}],book()).allowed,false);
 assert.equal(v4PortfolioEntrySlot(Array.from({length:V4_MAX_TOTAL},(_,i)=>({side:i%2?1:-1})),book()).reason,
  "V4_PORTFOLIO_POSITION_LIMIT");
 assert.throws(()=>v4EntryAdmissionForSlot({riskPct:.15,maxExposurePct:5},
  {allowed:true,pilot:true}),/V4_THIRD_SHORT_PILOT_DISABLED/);
});

test("Sweep SHORT setups in the 1.30R to 1.45R band are rejected without fabricating a paper entry",()=>{
 let candidate=null;
 const profile={coin:"LINK",timeframe:"30m",enabled:true,riskPct:.15,
  maxExposurePct:5,stopAtr:1.7,targetAtr:3.1,exitMode:"fixed",
  maxHoldingBars:32};
 for(let atr=.04;atr<.5;atr+=.005){
  const b=book("V4_SWEEP_RECLAIM_SHORT",atr);
  const baseline=applySpotPaperEntry(b,quote,profile,{},now,
   {maxAgeMs:1500,maxSpreadBps:18,minNetReferenceR:1.30});
  const tightened=applySpotPaperEntry(b,quote,profile,{},now,
   {maxAgeMs:1500,maxSpreadBps:18,minNetReferenceR:1.45});
  if(baseline.changed&&!tightened.changed){
   candidate={atr,baseline,tightened};break;
  }
 }
 assert.ok(candidate,"must locate a deterministic setup admitted at 1.30R but rejected at 1.45R");
 assert.equal(candidate.baseline.reason,"PAPER_ENTRY");
 assert.equal(candidate.tightened.changed,false);
 assert.match(candidate.tightened.reason,/NET_REFERENCE|REWARD|PORTFOLIO_DEFENSIVE_NET_R_FLOOR/);
 assert.equal(book("V4_SWEEP_RECLAIM_SHORT",candidate.atr).position,null,
  "the test candidate must not be saved into any V4 ledger");
});

test("active V4 refuses a third same-side short for either policy and leaves saved positions unchanged",async()=>{
 const {dir,p}=await harness();
 try{
  for(const policy of ["V4_SWEEP_RECLAIM_SHORT","V4_TREND_RECLAIM_SHORT"]){
   p.state.books.LINK=book(policy);
   p.state.books.BTC=existingShort("BTC");
   p.state.books.ETH=existingShort("ETH");
   const before=JSON.stringify(p.state.books.LINK);
   const result=await p.observedQuote("LINK",quote,{},now);
   assert.equal(result.changed,false,policy);
   assert.equal(result.reason,"V4_SAME_SIDE_CONCENTRATION_LIMIT",policy);
   assert.equal(p.state.books.LINK.position,null,policy);
   assert.equal(JSON.stringify(p.state.books.LINK),before,policy);
   assert.equal(p.state.books.BTC.position.entry,10,policy);
   assert.equal(p.state.books.ETH.position.entry,10,policy);
   p.state.books.BTC=null;p.state.books.ETH=null;
  }
  const snap=p.snapshot(now);
  assert.equal(snap.maxSameSidePositions,2);
  assert.equal(snap.entryAdmission.policyMinimumNetReferenceR.V4_SWEEP_RECLAIM_SHORT,1.45);
  assert.equal(snap.entryAdmission.thirdSameSideShortSlotEnabled,false);
  assert.equal(snap.experimentalTrendShortSlot.thirdSlotEnabled,false);
  assert.equal(snap.experimentalTrendShortSlot.newEntriesEnabled,false);
  assert.equal(snap.experimentalSweepShortSlot.thirdSlotEnabled,false);
  assert.equal(snap.experimentalSweepShortSlot.newEntriesEnabled,false);
  assert.equal(snap.experimentalTrendShortSlot.observedForward.savedOpen,0);
  assert.equal(snap.experimentalSweepShortSlot.observedForward.savedOpen,0);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("existing SHORT stop still executes even when all portfolio slots are occupied",async()=>{
 const {dir,p}=await harness();
 try{
  p.state.books.LINK={...book(),pendingSignal:0,pendingSignalTime:null,
   pendingSignalAtr:null,pendingSignalPolicy:null,
   position:{side:-1,entry:10,entryTime:now-3600000,
    qty:1,entryFee:.01,stop:10.5,target:9.5,
    entryQuoteSource:"OBSERVED_SPOT_BOOK",
    signalPolicy:"V4_SWEEP_RECLAIM_SHORT"}};
  p.state.books.BTC=existingShort("BTC");
  p.state.books.ETH=existingShort("ETH");
  p.state.books.SOL=existingLong("SOL");
  p.state.books.NEAR=existingLong("NEAR");
  const hit={...quote,bid:10.899,ask:10.90,spreadBps:1,receivedAt:now};
  const result=await p.observedQuote("LINK",hit,{},now);
  assert.equal(result.changed,true);
  assert.equal(result.kind,"EXIT");
  assert.equal(result.side,"SHORT");
  assert.equal(p.state.books.LINK.position,null);
  assert.equal(p.state.books.LINK.trades.at(-1).reason,"STOP");
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("historical third-slot pilot constants remain available only for saved-record attribution",()=>{
 assert.equal(typeof V4_SWEEP_SHORT_PILOT_ID,"string");
 assert.equal(typeof V4_TREND_SHORT_PILOT_ID,"string");
});
