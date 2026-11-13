// Observational forward-only cohort review of SAVED paper exits.
// Bins are fixed before review; selecting a winner among bins would overfit.
const round=(n,p=3)=>Number.isFinite(n)?Math.round(n*10**p)/10**p:null;
const finiteTime=t=>{
 const ms=typeof t==="number"?t:Date.parse(t??"");
 return Number.isFinite(ms)&&ms>0?ms:null;
};
const normalizeSide=side=>side===1||side==="1"||String(side).toUpperCase()==="LONG"?"LONG":
 side===-1||side==="-1"||String(side).toUpperCase()==="SHORT"?"SHORT":"UNKNOWN";
const reasonGroup=reason=>{
 const s=String(reason??"").toUpperCase();
 return s.includes("TRAIL_STOP")?"TRAIL_STOP":s.includes("STOP")?"STOP":
 s.includes("TARGET")?"TARGET":s.includes("TIME")?"TIME":
 s.includes("OPPOSITE")?"OPPOSITE":"OTHER";
};
const sourceGroup=t=>t.executionSource==="BINANCE_SPOT_BEST_BID_ASK"?"OBSERVED_QUOTE":
 t.executionSource==="CLOSED_SPOT_OHLC_FALLBACK"||/FALLBACK/i.test(String(t.reason??""))?
  "CANDLE_FALLBACK":"UNVERIFIED_SOURCE";
const roundTripGroup=t=>{
 const entry=t.entryExecutionSource==="OBSERVED_SPOT_BOOK";
 const exit=t.executionSource==="BINANCE_SPOT_BEST_BID_ASK";
 const fallback=t.executionSource==="CLOSED_SPOT_OHLC_FALLBACK"||
    /FALLBACK/i.test(String(t.reason??""));
 return entry&&exit?"ENTRY_AND_EXIT_OBSERVED_QUOTES":
   entry&&fallback?"OBSERVED_ENTRY_CANDLE_EXIT":
   exit?"OBSERVED_EXIT_ENTRY_UNVERIFIED":"LEGACY_OR_UNVERIFIED_BOTH";
};
const durationGroup=t=>{
 const entry=finiteTime(t.entryTime),exit=finiteTime(t.exitTime);
 if(entry===null||exit===null||exit<entry)return "UNKNOWN";
 const ms=exit-entry;
 return ms<3600000?"UNDER_1H":ms<4*3600000?"1_TO_4H":
  ms<24*3600000?"4_TO_24H":"AT_LEAST_24H";
};
const entryUTCGroup=t=>{
 const entry=finiteTime(t.entryTime);
 if(entry===null)return "UNKNOWN";
 return ["00_TO_05","06_TO_11","12_TO_17","18_TO_23"][Math.floor(new Date(entry).getUTCHours()/6)];
};
function metrics(trades){
 let net=0,gains=0,loss=0,wins=0,losses=0,flat=0;
 const days=new Set();
 for(const t of trades){
  const p=Number(t.pnl??t.netPnl);
  if(!Number.isFinite(p))continue;
  net+=p;
  if(p>0){wins++;gains+=p;}
  else if(p<0){losses++;loss+=-p;}else flat++;
  const exit=finiteTime(t.exitTime);
  if(exit!==null)days.add(new Date(exit).toISOString().slice(0,10));
 }
 const count=wins+losses+flat;
 return {trades:count,net:round(net),wins,losses,flat,days:days.size,
  winRatePct:count?round(100*wins/count,1):null,
  expectancy:count?round(net/count):null,
  profitFactor:loss>0?round(gains/loss):null,
  avgWin:wins?round(gains/wins):null,avgLoss:losses?round(-loss/losses):null};
}
function groupBy(trades,select){
 const bins=new Map();
 for(const t of trades){
  const k=select(t),rows=bins.get(k)??[];rows.push(t);bins.set(k,rows);
 }
 return Object.fromEntries([...bins].map(([key,rows])=>[key,metrics(rows)]));
}
export function forwardTradeConditions(trades=[]){
 // Caller supplies validated, distinct saved trades in exit-time order.
 const ordered=[...trades].filter(t=>{
  const p=t?.pnl??t?.netPnl;
  return p!=null&&(typeof p!=="string"||p.trim()!=="")&&
    Number.isFinite(Number(p))&&finiteTime(t?.exitTime)!==null;
 }).sort((a,b)=>finiteTime(a.exitTime)-finiteTime(b.exitTime));
 const split=Math.floor(ordered.length/2);
 const earlier=metrics(ordered.slice(0,split)),later=metrics(ordered.slice(split));
 const verifiedRoundTrips=ordered.filter(t=>
  roundTripGroup(t)==="ENTRY_AND_EXIT_OBSERVED_QUOTES").length;
 let status="TOO_FEW_SAVED_FORWARD_EXITS";
 if(ordered.length>=30){
  if(earlier.days<5||later.days<5)status="INSUFFICIENT_DISTINCT_FORWARD_DAYS";
  else if(later.net<=0||later.profitFactor===null||later.profitFactor<1.2)
   status="LATEST_SAVED_FORWARD_HALF_UNFAVORABLE";
  else if(earlier.net<=0||earlier.profitFactor===null||earlier.profitFactor<1.2)
   status="EARLIER_SAVED_FORWARD_HALF_UNFAVORABLE";
  else status="BOTH_HALVES_POSITIVE_DESCRIPTIVE_ONLY";
 }
 return {mode:"READ_ONLY_FIXED_COHORT_OBSERVATIONS",count:ordered.length,
  byDirection:groupBy(ordered,t=>normalizeSide(t.side)),
  byExitReason:groupBy(ordered,t=>reasonGroup(t.reason)),
  byQuoteEvidence:groupBy(ordered,t=>sourceGroup(t)),
  byExecutionRoundTrip:groupBy(ordered,roundTripGroup),
  verifiedRoundTrips,requireVerifiedBothEndsForWatch:true,
  byEntryUTCSession:groupBy(ordered,entryUTCGroup),
  byHoldingDuration:groupBy(ordered,durationGroup),
  chronologicalHalves:{earlier,later,status},
  eligibility:"DESCRIPTIVE_ONLY_NOT_A_FORWARD_TRADING_APPROVAL",
  enoughToInspectBuckets:ordered.length>=30,
  caution:"An observed EXIT quote does not verify the ENTRY. Old records without saved entry provenance remain unverified and cannot qualify as independently observed quote-to-quote results. Inspected cohorts are not independent tests; no winner is approved."};
}
