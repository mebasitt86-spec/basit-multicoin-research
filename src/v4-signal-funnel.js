// V4 present-tense signal funnel. Only ACTIVE_V4 ledger events count.
// No archived ledgers, synthetic trades, or historical backtest signals.
const SIGNAL_EVENTS=new Set(["CLOSED_BAR_SIGNAL","CLOSED_SIGNAL_UNFILLED","PAPER_ENTRY","PAPER_EXIT"]);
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
  freshSpotQuotes:0,pending:0,open:0,last24hByPolicy:{},
  actionableSignals:0,unknownSignalPolicyCount:0};
 const coins={};
 for(const [coin,book] of Object.entries(books)){
  const events=(Array.isArray(book?.events)?book.events:[]).filter(e=>{
   const t=ms(e.time);
   return SIGNAL_EVENTS.has(e.type)&&t!==null&&t>=cutoff&&t<=now+1000;
  });
  const counts={signals:0,signalsWhilePositionOpen:0,signalsWithoutPositionAtClose:0,
   signalsOccupancyUnknown:0,unfilled:0,paperEntries:0,paperExits:0,
   byPolicy:{},recentSignals:[],recentUnfilled:[],lastRecordedEntryAt:null};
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
   }else if(e.type==="CLOSED_SIGNAL_UNFILLED"){
    counts.unfilled++;total.unfilled++;
    counts.recentUnfilled.push({at:e.time,side:e.side??null,
     reason:e.reason??"NO_SAVED_FORWARD_SPOT_PAPER_ENTRY"});
   }else if(e.type==="PAPER_ENTRY"){
    counts.paperEntries++;total.paperEntries++;counts.lastRecordedEntryAt=e.time;
   }else if(e.type==="PAPER_EXIT"){
    counts.paperExits++;total.paperExits++;
   }
  }
  const pending=Number(book?.pendingSignal);
  const hasPending=(pending===1||pending===-1)&&!book?.position;
  if(hasPending){total.pending++;total.actionableSignals++;}
  if(book?.position)total.open++;
  const q=quotes?.get?.(coin);
  const age=Number.isSafeInteger(q?.receivedAt)?now-q.receivedAt:null;
  const fresh=age!==null&&age>=0&&age<=1500;
  if(fresh)total.freshSpotQuotes++;
  const savedGate=gateStats?.get?.(coin)??null;
  const pTime=Number(book?.pendingSignalTime);
  const phase=book?.position?"OPEN_PAPER_POSITION":
   hasPending?"AWAITING_QUOTE_ADMISSION":
   !book?"WAITING_FIRST_CLOSED_BAR":"NO_OPEN_SIGNAL";
  coins[coin]={coin,phase,pendingSide:hasPending?(pending===1?"LONG":"SHORT"):null,
   pendingPolicy:hasPending?book.pendingSignalPolicy??null:null,
   pendingCandleAt:hasPending&&Number.isSafeInteger(pTime)?new Date(pTime).toISOString():null,
   quoteFresh:fresh,quoteAgeMs:age,quoteSpreadBps:Number.isFinite(q?.spreadBps)?r(q.spreadBps):null,
   latestSignal:counts.recentSignals.at(-1)??null,
   recentSignals:counts.recentSignals.slice(-5),
   last24h:{closedSignals:counts.signals,
    signalsWhilePositionOpen:counts.signalsWhilePositionOpen,
    signalsWithoutPositionAtClose:counts.signalsWithoutPositionAtClose,
    signalsOccupancyUnknown:counts.signalsOccupancyUnknown,
    unfilledWindows:counts.unfilled,
    savedEntries:counts.paperEntries,savedExits:counts.paperExits,byPolicy:counts.byPolicy},
   mostRecentUnfilled:counts.recentUnfilled.at(-1)??null,
   lastRecordedEntryAt:counts.lastRecordedEntryAt,
   quoteDenials:savedGate?.counts??{},
   lastMeaningfulQuoteGate:savedGate?.last??null,
   warning:"Signal is NOT a fill. Unfilled windows cannot prove an executable quote was missed."};
 }
 return {mode:"V4_SAVED_FORWARD_SIGNAL_FUNNEL",paperOnly:true,
  observationHours:24,total,coins,olderStrategiesIncluded:false,
  historicalBacktestSignalsIncluded:false,causalSavedEventsOnly:true,
  speculativeMissedTradeClaims:false,
  warning:"Signals that occur while the SAME coin already has a position are not new entry opportunities. Other closed signals still require later executable quotes and admission controls; no signal count proves a missed trade. Inference from capped 300-exit history is explicitly unknown. Retained 800-event cap and process-restarted quote-gate counters limit telemetry."};
}
export function recordV4QuoteGate(gateStats,coin,reason,now=Date.now()){
 if(!(gateStats instanceof Map)||typeof coin!=="string"||
  typeof reason!=="string"||!reason||reason==="NO_VERIFIED_CLOSED_SIGNAL")return;
 const previous=gateStats.get(coin)??{counts:{},last:null};
 const counts={...previous.counts,[reason]:(previous.counts[reason]??0)+1};
 gateStats.set(coin,{counts,last:{at:new Date(now).toISOString(),reason}});
}
