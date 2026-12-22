// V4 present-tense signal funnel. Only ACTIVE_V4 ledger events count.
// No archived ledgers, synthetic trades, or historical backtest signals.
import {v4PolicyEntryGate} from "./v4-entry-policy.js";
const SIGNAL_EVENTS=new Set(["CLOSED_BAR_SIGNAL","CLOSED_SIGNAL_UNFILLED",
 "V4_POLICY_SIGNAL_BLOCKED","PAPER_ENTRY","PAPER_EXIT"]);

// Record ONLY newly completed V4 signals that the existing policy gate excluded.
// Diagnostic event, not a paper entry; never replay old bars into saved history.
export function v4BlockedPolicyEvents(bars,raw,allowed,policies,previousTime=null,intervalMs=1800000){
 if(!Array.isArray(bars)||!Array.isArray(raw)||!Array.isArray(allowed)||
    !Array.isArray(policies)||bars.length!==raw.length||
    bars.length!==allowed.length||bars.length!==policies.length||
    ![null,undefined].includes(previousTime)&&!Number.isSafeInteger(previousTime))
  throw Error("Invalid V4 blocked-policy observation input");
 const events=[];
 for(let i=0;i<bars.length;i++){
  const b=bars[i],fresh=previousTime==null?
   i===bars.length-1:b.time>previousTime;
  if(!fresh||![-1,1].includes(raw[i])||allowed[i]!==0)continue;
  const gate=v4PolicyEntryGate(raw[i],policies[i]);
  if(gate.allowed)continue;
  if(!Number.isSafeInteger(b.time)||!Number.isSafeInteger(intervalMs)||
     intervalMs<=0)throw Error("Invalid V4 signal-close event time");
  events.push({time:new Date(b.time+intervalMs).toISOString(),
   type:"V4_POLICY_SIGNAL_BLOCKED",side:raw[i]===1?"LONG":"SHORT",
   signalPolicy:policies[i],reason:gate.reason,
   note:"Original closed-bar pattern rejected for NEW entries only. No reversal or historical paper fill."});
 }
 return events;
}
const ms=x=>{const v=Date.parse(x);return Number.isFinite(v)?v:null;};
const r=x=>Math.round(x*10000)/10000;
const when=x=>Number.isSafeInteger(x)&&x>0?x:typeof x==="string"?ms(x):null;
/** Determine occupancy from saved V4 paper evidence only; never infer a missed fill. */
function alreadyPositionedAtSignal(book,event){
 if(typeof event.positionAlreadyOpenAtClose==="boolean")
  return event.positionAlreadyOpenAtClose;
 const at=ms(event.time);
 if(at===null)return null;
 const currentEntry=when(book?.position?.entryTime);
 if(currentEntry!==null&&currentEntry<=at)return true;
 const trades=Array.isArray(book?.trades)?book.trades:[];
 for(const t of trades){
  const start=when(t?.entryTime),end=when(t?.exitTime);
  if(start!==null&&end!==null&&start<=at&&at<end)return true;
 }
 // A capped 300-exit book may omit the original opening/closing interval.
 if(trades.length>=300)return null;
 return false;
}
export function v4SignalFunnel(books={},gateStats=new Map(),quotes=null,now=Date.now()){
 const cutoff=now-86400000;
 const total={signals:0,signalsWhilePositionOpen:0,signalsWithoutPositionAtClose:0,
  signalsOccupancyUnknown:0,unfilled:0,paperEntries:0,paperExits:0,
  freshSpotQuotes:0,pending:0,invalidatedAwaitingExpiry:0,open:0,last24hByPolicy:{},
  policyBlockedSignals:0,blockedByPolicy:{},
  blockedSignalsWhilePositionOpen:0,blockedSignalsWithoutPosition:0,
  blockedSignalsOccupancyUnknown:0,
  distinctQuoteDeniedWindows24h:0,firstDenialByReason24h:{},
  persistedUnfilledObservedFirstDenials:{},persistedUnfilledObservedAnyDenials:{},persistedUnfilledFullWindowUnknown:0,persistedUnfilledDenialUnknown:0,
  actionableSignals:0,unknownSignalPolicyCount:0};
 const coins={};
 for(const [coin,book] of Object.entries(books)){
  const events=(Array.isArray(book?.events)?book.events:[]).filter(e=>{
   const t=ms(e.time);
   return SIGNAL_EVENTS.has(e.type)&&t!==null&&t>=cutoff&&t<=now+1000;
  });
  const counts={signals:0,signalsWhilePositionOpen:0,signalsWithoutPositionAtClose:0,
   signalsOccupancyUnknown:0,unfilled:0,paperEntries:0,paperExits:0,
   byPolicy:{},blockedByPolicy:{},policyBlockedSignals:0,
   blockedSignalsWhilePositionOpen:0,blockedSignalsWithoutPosition:0,
   blockedSignalsOccupancyUnknown:0,
   persistedUnfilledObservedFirstDenials:{},persistedUnfilledObservedAnyDenials:{},persistedUnfilledFullWindowUnknown:0,persistedUnfilledDenialUnknown:0,
   recentBlocked:[],recentSignals:[],recentUnfilled:[],lastRecordedEntryAt:null};
  for(const e of events){
   if(e.type==="CLOSED_BAR_SIGNAL"){
    counts.signals++;total.signals++;
    const policy=String(e.signalPolicy??"UNKNOWN");
    counts.byPolicy[policy]=(counts.byPolicy[policy]??0)+1;
    if(policy==="UNKNOWN")total.unknownSignalPolicyCount++;
    total.last24hByPolicy[policy]=(total.last24hByPolicy[policy]??0)+1;
    const occupied=alreadyPositionedAtSignal(book,e);
    const key=occupied===true?"signalsWhilePositionOpen":
      occupied===false?"signalsWithoutPositionAtClose":"signalsOccupancyUnknown";
    counts[key]++;total[key]++;
    counts.recentSignals.push({at:e.time,side:e.side??null,policy,
     alreadyInPositionAtClose:occupied});
   }else if(e.type==="V4_POLICY_SIGNAL_BLOCKED"){
    counts.policyBlockedSignals++;total.policyBlockedSignals++;
    const policy=String(e.signalPolicy??"UNKNOWN");
    counts.blockedByPolicy[policy]=(counts.blockedByPolicy[policy]??0)+1;
    total.blockedByPolicy[policy]=(total.blockedByPolicy[policy]??0)+1;
    const occupied=alreadyPositionedAtSignal(book,e);
    const key=occupied===true?"blockedSignalsWhilePositionOpen":
     occupied===false?"blockedSignalsWithoutPosition":"blockedSignalsOccupancyUnknown";
    counts[key]++;total[key]++;
    counts.recentBlocked.push({at:e.time,side:e.side??null,policy,
     reason:e.reason??"UNKNOWN_GUARD",alreadyInPositionAtClose:occupied});
   }else if(e.type==="CLOSED_SIGNAL_UNFILLED"){
    counts.unfilled++;total.unfilled++;
    const captured=e.denialEvidence==="OBSERVED_FIRST_REJECTED_ENTRY_QUOTE"&&
      typeof e.observedFirstDenialReason==="string"&&e.observedFirstDenialReason.length>0;
    if(captured){
     const reason=e.observedFirstDenialReason;
     counts.persistedUnfilledObservedFirstDenials[reason]=
      (counts.persistedUnfilledObservedFirstDenials[reason]??0)+1;
     total.persistedUnfilledObservedFirstDenials[reason]=
      (total.persistedUnfilledObservedFirstDenials[reason]??0)+1;
    }else{
     counts.persistedUnfilledDenialUnknown++;
     total.persistedUnfilledDenialUnknown++;
    }
    const observed=e.observedWindowDenialCounts;
    const reasons=observed&&typeof observed==="object"?Object.keys(observed).filter(k=>Number.isSafeInteger(observed[k])&&observed[k]>0):[];
    if(reasons.length){for(const reason of reasons){
      counts.persistedUnfilledObservedAnyDenials[reason]=(counts.persistedUnfilledObservedAnyDenials[reason]??0)+1;
      total.persistedUnfilledObservedAnyDenials[reason]=(total.persistedUnfilledObservedAnyDenials[reason]??0)+1;
    }}else{counts.persistedUnfilledFullWindowUnknown++;total.persistedUnfilledFullWindowUnknown++;}
    counts.recentUnfilled.push({at:e.time,side:e.side??null,
     observedWindowDenialCounts:reasons.length?observed:null,
     observedCostReferenceR:e.observedCostReferenceR??null,
     lastObservedDenialReason:e.observedLastDenialReason??null,
     reason:e.reason??"NO_SAVED_FORWARD_SPOT_PAPER_ENTRY",
     firstObservedDenialReason:captured?e.observedFirstDenialReason:null,
     firstObservedDenialAt:captured?e.observedFirstDenialAt:null,
     denialEvidence:captured?"OBSERVED_FIRST_REJECTED_ENTRY_QUOTE":"NOT_CAPTURED"});
   }else if(e.type==="PAPER_ENTRY"){
    counts.paperEntries++;total.paperEntries++;counts.lastRecordedEntryAt=e.time;
   }else if(e.type==="PAPER_EXIT"){
    counts.paperExits++;total.paperExits++;
   }
  }
  const pending=Number(book?.pendingSignal);
  const storedPending=(pending===1||pending===-1)&&!book?.position;
  const invalidated=storedPending&&book.pendingEntryPlan?.signalAt===book.pendingSignalTime&&book.pendingEntryPlan?.side===pending&&Number.isSafeInteger(book.pendingEntryPlan?.invalidatedAt);
  const hasPending=storedPending&&!invalidated;
  if(invalidated)total.invalidatedAwaitingExpiry++;
  if(hasPending){total.pending++;total.actionableSignals++;}
  if(book?.position)total.open++;
  const q=quotes?.get?.(coin);
  const age=Number.isSafeInteger(q?.receivedAt)?now-q.receivedAt:null;
  const fresh=age!==null&&age>=0&&age<=1500;
  if(fresh)total.freshSpotQuotes++;
  const savedGate=gateStats?.get?.(coin)??null;
  const deniedWindows=(savedGate?.windows??[]).filter(w=>
   Number.isFinite(w.firstAt)&&w.firstAt>=cutoff&&w.firstAt<=now+1000);
  const firstDenialByReason24h={};
  for(const w of deniedWindows){
   const reason=String(w.firstReason??"UNKNOWN");
   firstDenialByReason24h[reason]=(firstDenialByReason24h[reason]??0)+1;
   total.firstDenialByReason24h[reason]=(total.firstDenialByReason24h[reason]??0)+1;
  }
  total.distinctQuoteDeniedWindows24h+=deniedWindows.length;
  const pTime=Number(book?.pendingSignalTime);
  const phase=book?.position?"OPEN_PAPER_POSITION":
   hasPending?"AWAITING_QUOTE_ADMISSION":
   invalidated?"INVALIDATED_AWAITING_EXPIRY":
   !book?"WAITING_FIRST_CLOSED_BAR":"NO_OPEN_SIGNAL";
  coins[coin]={coin,phase,pendingSide:hasPending?(pending===1?"LONG":"SHORT"):null,
   pendingPolicy:hasPending?book.pendingSignalPolicy??null:null,
   invalidatedAwaitingExpiry:!!invalidated,
   invalidatedAt:invalidated?book.pendingEntryPlan.invalidatedAt:null,
   pendingCandleAt:hasPending&&Number.isSafeInteger(pTime)?new Date(pTime).toISOString():null,
   quoteFresh:fresh,quoteAgeMs:age,quoteSpreadBps:Number.isFinite(q?.spreadBps)?r(q.spreadBps):null,
   latestSignal:counts.recentSignals.at(-1)??null,
   recentSignals:counts.recentSignals.slice(-5),
   last24h:{closedSignals:counts.signals,
    policyBlockedSignals:counts.policyBlockedSignals,
    blockedByPolicy:counts.blockedByPolicy,
    blockedSignalsWhilePositionOpen:counts.blockedSignalsWhilePositionOpen,
    blockedSignalsWithoutPosition:counts.blockedSignalsWithoutPosition,
    blockedSignalsOccupancyUnknown:counts.blockedSignalsOccupancyUnknown,
    signalsWhilePositionOpen:counts.signalsWhilePositionOpen,
    signalsWithoutPositionAtClose:counts.signalsWithoutPositionAtClose,
    signalsOccupancyUnknown:counts.signalsOccupancyUnknown,
    unfilledWindows:counts.unfilled,
    persistedUnfilledObservedFirstDenials:counts.persistedUnfilledObservedFirstDenials,
    persistedUnfilledObservedAnyDenials:counts.persistedUnfilledObservedAnyDenials,
    persistedUnfilledFullWindowUnknown:counts.persistedUnfilledFullWindowUnknown,
    persistedUnfilledDenialUnknown:counts.persistedUnfilledDenialUnknown,
    savedEntries:counts.paperEntries,savedExits:counts.paperExits,byPolicy:counts.byPolicy},
   mostRecentBlockedPolicySignal:counts.recentBlocked.at(-1)??null,
   mostRecentUnfilled:counts.recentUnfilled.at(-1)??null,
   lastRecordedEntryAt:counts.lastRecordedEntryAt,
   quoteDenials:savedGate?.counts??{},
   distinctQuoteDeniedWindows24h:deniedWindows.length,
   firstDenialByReason24h,
   lastMeaningfulQuoteGate:invalidated?{at:new Date(book.pendingEntryPlan.invalidatedAt).toISOString(),reason:"ANCHOR_STRUCTURE_INVALIDATED"}:savedGate?.last??null,
   pendingObservedCostReferenceR:hasPending?deniedWindows.find(w=>w.key===[book.pendingSignalTime,pending,book.pendingSignalPolicy].join("|"))?.costReferenceR??null:null,
   warning:"Signal is NOT a fill. Unfilled windows cannot prove an executable quote was missed."};
 }
 return {mode:"V4_SAVED_FORWARD_SIGNAL_FUNNEL",paperOnly:true,
  observationHours:24,total,coins,olderStrategiesIncluded:false,
  historicalBacktestSignalsIncluded:false,causalSavedEventsOnly:true,
  speculativeMissedTradeClaims:false,
  warning:"Policy-blocked closed patterns are not executed or reversed. Distinct quote-denied windows count signals encountering at least one rejection, including those potentially filled later, NOT lost trades. Quote windows and attempts reset on service restart; persisted unfilled first-denial reasons survive restarts but cannot prove that rejection was the only blocker. Unknown includes earlier unannotated events. Event cap 800 and position history cap 300 limit the lookback."};
}
export function recordV4QuoteGate(gateStats,coin,reason,now=Date.now(),book=null,costSample=null){
 if(!(gateStats instanceof Map)||typeof coin!=="string"||
  typeof reason!=="string"||!reason||reason==="NO_VERIFIED_CLOSED_SIGNAL")return;
 const previous=gateStats.get(coin)??{counts:{},last:null,windows:[]};
 const counts={...previous.counts,[reason]:(previous.counts[reason]??0)+1};
 // Keep a bounded, ephemeral one-record-per-SAVED-signal fingerprint.
 // Repeated ticks are still counted above, never misrepresented as new signals.
 // Out-of-order callbacks must not discard an already observed later window.
 const previousAt=Date.parse(previous.last?.at??"");
 const watermark=Number.isFinite(previousAt)?Math.max(now,previousAt):now;
 const windows=(previous.windows??[]).filter(w=>
  Number.isFinite(w.firstAt)&&w.firstAt>=watermark-86400000&&
  w.firstAt<=watermark+1000);
 const side=Number(book?.pendingSignal),signalTime=Number(book?.pendingSignalTime);
 const policy=String(book?.pendingSignalPolicy??"");
 // A 30m closed-bar signal is admissible only during its NEXT 30m bar.
 // An old pending signal, or a premature tick, is not a distinct opportunity.
 const windowAge=now-signalTime;
 if([-1,1].includes(side)&&Number.isSafeInteger(signalTime)&&signalTime>0&&
    windowAge>=1800000&&windowAge<3600000&&
    policy.startsWith("V4_")){
  const key=[signalTime,side,policy].join("|");
  const ix=windows.findIndex(w=>w.key===key);
  if(ix<0)windows.push({key,firstAt:now,firstReason:reason,lastAt:now,lastReason:reason,reasonCounts:{[reason]:1}});
  else{
   const w=windows[ix],prior=w.reasonCounts??{[w.firstReason]:1};
   const newest=now>=(w.lastAt??w.firstAt);
   windows[ix]={...w,lastAt:newest?now:(w.lastAt??w.firstAt),lastReason:newest?reason:(w.lastReason??w.firstReason),
    reasonCounts:{...prior,[reason]:(prior[reason]??0)+1}};
  }
  // Distinct, time-ordered observed quotes only; no inference for unseen prices.
  const w=windows.find(x=>x.key===key),sample=costSample;
  if(w&&sample&&[sample.netR,sample.minimumNetR,sample.bid,sample.ask].every(Number.isFinite)&&sample.bid>0&&sample.ask>=sample.bid&&Number.isSafeInteger(sample.quoteAt)&&sample.quoteAt>=signalTime+1800000&&sample.quoteAt<=now&&sample.quoteAt<signalTime+3600000&&sample.quoteAt>(w.costReferenceR?.lastQuoteAt??0)){
   const prior=w.costReferenceR,point={netR:sample.netR,minimumNetR:sample.minimumNetR,quoteAt:sample.quoteAt,bid:sample.bid,ask:sample.ask};
   w.costReferenceR={sampleCount:(prior?.sampleCount??0)+1,firstQuoteAt:prior?.firstQuoteAt??sample.quoteAt,lastQuoteAt:sample.quoteAt,best:!prior||point.netR>prior.best.netR?point:prior.best,worst:!prior||point.netR<prior.worst.netR?point:prior.worst,disclosure:"Sampled rejected executable-side quote reference R, not predicted return or continuous quote coverage."};
  }
 }
 // 30m candles imply at most ~48 unique keys per coin per day.
 // Hard bound prevents unbounded growth if upstream state becomes malformed.
 const bounded=windows.slice(-120);
 const last=Number.isFinite(previousAt)&&previousAt>now?
  previous.last:{at:new Date(now).toISOString(),reason};
 gateStats.set(coin,{counts,windows:bounded,last});
}
