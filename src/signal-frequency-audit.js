import {COINS,INTERVAL_MS,NON_BINANCE} from "./config.js";

// Read-only diagnostic of RETAINED forward paper events (not a synthetic
// historical backtest, a complete signal census or a broker fill). Events
// are capped at 800 by each engine and can omit older signals.
const WEEK_MS=7*86400000;
const safeTime=x=>{
 const value=typeof x==="number"?x:Date.parse(x??"");
 return Number.isFinite(value)&&value>0?value:null;
};
function examine(coin,engine,book,profile,now){
 const tf=profile?.timeframe??book?.timeframe??null,interval=INTERVAL_MS[tf]??null;
 if(!profile?.enabled)return {engine,timeframe:tf,code:"DISABLED",open:false,
  savedSignals7d:null,savedEntries7d:null,unfilledSignalWindows7d:null,
  savedExits7d:null,reason:"Paper profile is disabled; no new entries expected"};
 if(!book)return {engine,timeframe:tf,code:"NO_SAVED_LEDGER",open:false,
  savedSignals7d:null,savedEntries7d:null,unfilledSignalWindows7d:null,
  savedExits7d:null,reason:"No initialized forward paper ledger to inspect"};
 const events=Array.isArray(book.events)?book.events:[];
 const cutoff=now-WEEK_MS;
 const recent=events.filter(e=>{
  const at=safeTime(e?.time);
  return at!==null&&at>=cutoff&&at<=now;
 });
 const count=type=>recent.filter(e=>e?.type===type).length;
 const entryCount=count("PAPER_ENTRY"),savedSignals=count("CLOSED_BAR_SIGNAL"),
  unfilled=count("CLOSED_SIGNAL_UNFILLED");
 const armed=count("TRAIL_ARMED"),trailUpdates=count("TRAIL_STOP_UPDATED");
 // Count only time intervals PROVEN by retained closed trades or a currently
 // open position. Signals outside this coverage are NOT necessarily tradable.
 const intervals=(Array.isArray(book.trades)?book.trades:[]).map(t=>({
   start:safeTime(t?.entryTime),end:safeTime(t?.exitTime)
  })).filter(p=>p.start!==null&&p.end!==null&&p.end>=p.start);
 if(book.position){
  const start=safeTime(book.position.entryTime);
  if(start!==null)intervals.push({start,end:now});
 }
 const signalsDuringSavedOpenPosition7d=recent.filter(e=>{
  if(e.type!=="CLOSED_BAR_SIGNAL")return false;
  const when=safeTime(e.time);
  return when!==null&&intervals.some(p=>p.start<=when&&when<p.end);
 }).length;
 const trades=Array.isArray(book.trades)?book.trades:[];
 const recentTrades=trades.filter(t=>{
  const at=safeTime(t?.exitTime);
  return at!==null&&at>=cutoff&&at<=now;
 });
 const closed=recentTrades.length;
 const trailExits=recentTrades.filter(t=>
  String(t.reason??"").toUpperCase().includes("TRAIL_STOP")).length;
 const processed=safeTime(book.lastProcessedTime),lastScanAt=safeTime(book.lastScanAt);
 const lag=processed===null?null:now-processed;
 const scanStale=!!interval&&(processed===null||lag>2*interval+900000);
 const open=!!book.position,pending=[-1,1].includes(Number(book.pendingSignal));
 const pendingAt=pending?safeTime(book.pendingSignalTime):null;
 const expiresAt=pendingAt!==null&&interval?pendingAt+2*interval:null;
 const pendingValid=pending&&expiresAt!==null&&now<expiresAt;
 const inWindow=pendingValid?Number(book.pendingSignal)===1?"LONG":"SHORT":null;
 let code,reason;
 if(scanStale){code="SCAN_BEHIND";reason="Saved processed candle is late for the selected timeframe; investigate scanner/data gaps";}
 else if(open){code="ALREADY_OPEN";reason="This paper engine has a saved open position; no second same-engine entry";}
 else if(pendingValid){code="SIGNAL_PENDING";reason="Saved closed-bar signal awaits a valid quote in its next-bar window";}
 else if(savedSignals===0){code="NO_SAVED_SIGNALS_7D";reason="No closed-bar signals appear in the retained 7-day event window";}
 else if(entryCount===0){code="SIGNALS_WITHOUT_SAVED_ENTRY";reason="Recorded signals but no saved paper entry; quote/entry gating history is incomplete";}
 else if(savedSignals<=3){code="LOW_SAVED_SIGNALS";reason="Only "+savedSignals+" retained closed-bar signals in seven days; descriptive alert, not evidence that relaxed rules would improve returns";}
 else{code="OBSERVED_SIGNAL_ACTIVITY";reason="Retained signal and paper-entry activity exists; trade frequency is strategy-dependent";}
 return {engine,timeframe:tf,strategy:profile?.strategy??null,
  direction:profile?.direction??null,enabled:true,code,reason,
  // Actual current position mode can differ from a later edited profile.
  configuredExitMode:profile?.exitMode??null,
  openExitMode:open?(book.position.exitMode??"UNKNOWN"):null,
  openTrailArmed:open?book.position.trailActive===true:null,
  openStop:open&&Number.isFinite(Number(book.position.stop))?
    Number(book.position.stop):null,
  trailArmEvents7d:armed,trailUpdateEvents7d:trailUpdates,
  trailStopExits7d:trailExits,
  signalsDuringSavedOpenPosition7d,
  open,pendingSignal:inWindow,
  savedSignals7d:savedSignals,savedLongSignals7d:recent.filter(e=>
   e?.type==="CLOSED_BAR_SIGNAL"&&e.side==="LONG").length,
  savedShortSignals7d:recent.filter(e=>
   e?.type==="CLOSED_BAR_SIGNAL"&&e.side==="SHORT").length,
  savedEntries7d:entryCount,unfilledSignalWindows7d:unfilled,
  savedExits7d:closed,eventsRetained:events.length,
  eventsAtCapacity:events.length>=800,processedAt:processed===null?null:new Date(processed).toISOString(),
  scannedAt:lastScanAt===null?null:new Date(lastScanAt).toISOString(),
  pendingExpiresAt:expiresAt===null?null:new Date(expiresAt).toISOString()};
}
export function savedSignalFrequencyAudit(original,challenger,suiBook,nightBook,now=Date.now()){
 const rows=[];
 for(const coin of COINS){
  if(NON_BINANCE.has(coin)){
   rows.push({coin,kind:"SEPARATE_FUTURES",engines:[],
    code:"INDEPENDENT_FUTURES_SOURCE",reason:"Gold/silver Futures signals cannot be audited using the crypto Spot ledger"});continue;
  }
  if(coin==="SUI"||coin==="NIGHT"){
   const book=coin==="SUI"?suiBook:nightBook;
   const profile={enabled:true,timeframe:"4h",exitMode:"atr_trail",
    strategy:coin==="SUI"?"SUI_CHANNEL_RELATIVE_VOLUME_ATR":"NIGHT_UNQUALIFIED_VOLUME_ATR"};
   const detail=examine(coin,coin==="SUI"?"sui_volume_4h":"night_volume_4h",book,profile,now);
   rows.push({coin,kind:"DEDICATED_4H_PAPER",engines:[detail],code:detail.code,
    reason:detail.reason});continue;
  }
  const profile=original?.coins?.[coin],book=original?.paper?.[coin];
  const item=challenger?.coins?.[coin];
  if(profile?.enabled!==true){
   rows.push({coin,kind:"SPOT",engines:[examine(coin,"baseline",book,profile,now)],
    code:"SCANNER_DISABLED",reason:"Spot paper scanner is disabled for this coin"});continue;
  }
  const engines=[examine(coin,"baseline",book,profile,now)];
  if(item?.profile)engines.push(examine(coin,"challenger",item.book,item.profile,now));
  rows.push({coin,kind:"SPOT",engines,
   code:engines.every(x=>x.code==="ALREADY_OPEN")?"ALL_ENGINES_OPEN":
    engines.some(x=>x.code==="SCAN_BEHIND")?"CHECK_SCANNER":
    engines.every(x=>x.savedSignals7d===0)?"NO_RETAINED_SIGNALS":
    "MIXED_INDEPENDENT_ENGINE_ACTIVITY",
   reason:"Each strategy, quote gate and paper book operates independently"});
 }
 return {mode:"READ_ONLY_SAVED_SIGNAL_FREQUENCY_AUDIT",at:new Date(now).toISOString(),
  since:new Date(now-WEEK_MS).toISOString(),windowDays:7,coins:rows.length,rows,
  liveOrders:false,paperOnly:true,autoChangedProfiles:false,
  warning:"Counts are from capped saved forward paper events, not full reconstructed candles. Entries require a new closed-bar signal, fresh observed bid/ask, spread/depth/cost checks, and no saved open same-engine position. Some signals happened while saved positions were open, so never divide entries by all signals to claim missed trades. Trailing events are retained samples and may have been truncated. Signals are not guaranteed fills. SUI/NIGHT are independent experimental 4H strategies; XAU/XAG are separate Futures paper. No automatic strategy/risk change."};
}
