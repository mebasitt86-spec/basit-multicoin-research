import {chartTimeframes} from "./chart-market.js";
const INTERVAL_MS={"1m":60000,"5m":300000,"15m":900000,"30m":1800000,"1h":3600000,"4h":14400000,"1d":86400000};

// All chart annotations come only from SAVED ledgers; NEVER infer any trade from OHLC.
// Markers are snapped to their containing REAL provider candle (time alignment only).
const finite=x=>Number.isFinite(x);
const timestamp=x=>{const v=typeof x==="number"?x:Date.parse(x??"");return Number.isSafeInteger(v)&&v>0?v:null;};
export function chartTradingData(coin,timeframe,bars,baseBook,challengerBook,engine="both"){
 if(!/^[A-Z0-9]{2,16}$/.test(coin)||!chartTimeframes.includes(timeframe)||
   !["both","baseline","challenger"].includes(engine))throw Error("Invalid chart filters");
 if(!Array.isArray(bars)||!bars.length||bars.length>650)throw Error("Invalid chart candles");
 const interval=INTERVAL_MS[timeframe],first=bars[0].time,last=bars.at(-1).time;
 let prev=-Infinity;
 for(const b of bars){
  if(!Number.isSafeInteger(b.time)||b.time<=prev||!["open","high","low","close","volume"].every(k=>finite(b[k]))||
   !(b.low>0&&b.high>=Math.max(b.open,b.close)&&b.low<=Math.min(b.open,b.close)))throw Error("Invalid chart OHLC");
  prev=b.time;
 }
 const candles=bars.map(b=>({time:b.time/1000,open:b.open,high:b.high,low:b.low,close:b.close,
   volume:b.volume,provisional:b.provisional===true}));
 const trades=[],positions=[],events=[];
 const collect=(name,book)=>{
  if(!book)return;
  const oldTrades=Array.isArray(book.trades)?book.trades:[];
  for(const t of oldTrades.slice(-250)){
   const entryAt=timestamp(t.entryTime),exitAt=timestamp(t.exitTime);
   if(!entryAt||!exitAt||!(Number(t.entryPrice)>0)||!(Number(t.exitPrice)>0))continue;
   if(!["LONG","SHORT"].includes(t.side))continue;
   trades.push({engine:name,coin,side:t.side,entryAt,exitAt,entryPrice:Number(t.entryPrice),
    exitPrice:Number(t.exitPrice),netPnl:t.netPnl==null||(typeof t.netPnl==="string"&&!t.netPnl.trim())?null:
     finite(Number(t.netPnl))?Number(t.netPnl):null,
    reason:t.reason??"SAVED_EXIT",source:t.executionSource??"HISTORICAL_SIMULATION_UNVERIFIED",
    simulated:true});
  }
  const p=book.position;
  if(p&&[-1,1].includes(Number(p.side))&&Number(p.entry)>0&&Number(p.stop)>0){
   const entryAt=timestamp(p.entryTime);
   positions.push({engine:name,coin,side:p.side===1?"LONG":"SHORT",entryAt,
    entryPrice:p.entry,stop:p.stop,target:Number(p.target)>0?p.target:null,
    targetActive:p.exitMode!=="atr_trail",trailArmed:!!p.trailActive,
    exitMode:p.exitMode??"fixed",
    riskBudgetUSDT:p.feeAwareRiskSizing===true&&Number.isFinite(Number(p.riskBudgetUSDT))?Number(p.riskBudgetUSDT):null});
  }
  const movements=Array.isArray(book.events)?book.events:[];
  for(const e of movements.slice(-450)){
   const at=timestamp(e.time);
   if(!at||!["TRAIL_ARMED","TRAIL_STOP_UPDATED"].includes(e.type))continue;
   if(!Number.isFinite(Number(e.stop)))continue;
   events.push({engine:name,time:at,type:e.type,stop:Number(e.stop)});
  }
 };
 if(engine!=="challenger")collect("baseline",baseBook);
 if(engine!=="baseline")collect("challenger",challengerBook);
 const markers=[],unplaced=[];
 const add=(at,side,kind,name,price,detail)=>{
  if(!at)return;
  const candleStart=Math.floor(at/interval)*interval;
  const mark={engine:name,kind,exactTime:new Date(at).toISOString(),price,
    side,detail,time:candleStart/1000,position:kind==="TRAIL"?"aboveBar":
      kind==="ENTRY"?(side==="LONG"?"belowBar":"aboveBar"):(side==="LONG"?"aboveBar":"belowBar"),
    shape:kind==="TRAIL"?"circle":kind==="ENTRY"?(side==="LONG"?"arrowUp":"arrowDown"):(side==="LONG"?"arrowDown":"arrowUp"),
    color:kind==="ENTRY"?"#53deb3":kind==="EXIT"?"#ffab87":"#d7baf8",
    label:(name==="baseline"?"O":"C")+" "+(kind==="ENTRY"?"OPEN":kind==="EXIT"?"CLOSE":"TRAIL")};
  // Never place a marker on a candle that doesn't actually exist in the provider bars.
  if(candleStart<first||candleStart>last||!bars.some(b=>b.time===candleStart)){unplaced.push(mark);return;}
  markers.push(mark);
 };
 for(const t of trades){
  add(t.entryAt,t.side,"ENTRY",t.engine,t.entryPrice,"Saved entry; "+t.source);
  add(t.exitAt,t.side,"EXIT",t.engine,t.exitPrice,"Saved "+t.reason+"; net "+(t.netPnl==null?"unverified":t.netPnl+" USDT")+"; "+t.source);
 }
 for(const p of positions)
  add(p.entryAt,p.side,"ENTRY",p.engine,p.entryPrice,"Active saved paper position");
 for(const e of events)
  add(e.time,"LONG","TRAIL",e.engine,e.stop,"Saved "+e.type);
 markers.sort((a,b)=>a.time-b.time||a.label.localeCompare(b.label));
 trades.sort((a,b)=>b.exitAt-a.exitAt);
 return {mode:"PAPER_ONLY_INTERACTIVE_CANDLE_CHART",coin,timeframe,engine,
  source:"BINANCE_SPOT_PUBLIC_OHLC",bars:bars.length,candles,markers,
  trades,positions,trailingEvents:events,
  unplacedMarkers:unplaced.length,unplacedRecent:unplaced.slice(-8).map(x=>({engine:x.engine,kind:x.kind,exactTime:x.exactTime,
    reason:x.time>last/1000?"CANDLE_NOT_CLOSED_OR_PROVIDER_NOT_AVAILABLE":"OUTSIDE_VISIBLE_HISTORY"})),
  warnings:["Price bars are genuine Binance Spot candles, including provisional last candle when marked. Provisional OHLC changes until candle close.",
   "OPEN/CLOSE arrows are SAVED simulated trades; symbols are snapped to matching provider candles, while exact fill time and price remain in the detail panel.",
   "No candle is invented to show a trade opened in the current candle. Pending markers are listed until a matching real provider candle exists.",
   "Price lines for stop/target are saved paper levels, not broker orders. ATR-trail targets are references and are not active take-profit orders.",
   "Hypothetical Spot shorts omit funding, borrow, and futures liquidation; no broker execution is claimed."]};
}


// A third paper experiment is displayed as an independent overlay. Reuse the
// same REAL candle-alignment and SAVED trade checks as the established chart.
// Never merge canary positions, realized balances or exit counts with incumbents.
export function chartIndependentSuiCanary(coin,timeframe,bars,book){
 if(coin!=="SUI"||!book||book.coin!=="SUI"||book.timeframe!=="4h")
  throw Error("Invalid independent SUI canary source");
 const data=chartTradingData(coin,timeframe,bars,book,null,"baseline");
 const rename=p=>({...p,engine:"sui_canary"});
 return {engine:"sui_canary",label:"SUI 4H FORWARD PAPER CANARY",
  separateFromBaseline:true,separateFromChallenger:true,simulated:true,liveOrders:false,
  positions:data.positions.map(rename),trades:data.trades.map(rename),
  trailingEvents:data.trailingEvents.map(rename),
  markers:data.markers.map(m=>({...rename(m),label:m.label.replace(/^O /,"S4 "),
   color:"#f6c56c",detail:"Independent SUI 4h forward canary · "+m.detail})),
  unplacedMarkers:data.unplacedMarkers,
  unplacedRecent:data.unplacedRecent.map(rename)};
}


// Real NIGHT paper annotations, saved from NIGHT's independent ledger only.
export function chartIndependentNightPaper(coin,timeframe,bars,book){
 if(coin!=="NIGHT"||!book||book.coin!=="NIGHT"||book.timeframe!=="4h")
  throw Error("Invalid independent NIGHT paper source");
 const data=chartTradingData(coin,timeframe,bars,book,null,"baseline");
 const rename=x=>({...x,engine:"night_volume_4h"});
 return {engine:"night_volume_4h",label:"NIGHT 4H UNQUALIFIED FORWARD PAPER",
  simulated:true,liveOrders:false,trainingApproved:false,independentLedger:true,
  positions:data.positions.map(rename),trades:data.trades.map(rename),
  trailingEvents:data.trailingEvents.map(rename),
  markers:data.markers.map(m=>({...rename(m),label:m.label.replace(/^O /,"N4 "),
   color:"#dcbcff",detail:"NIGHT 4h unqualified forward paper · "+m.detail})),
  unplacedMarkers:data.unplacedMarkers,
  unplacedRecent:data.unplacedRecent.map(rename)};
}

// Inactive SUI original/challenger trades are a READ-ONLY ARCHIVE layer.
// Open old positions, pending setups, stop levels, and trailing events are
// explicitly EXCLUDED. Historical arrows are never new live orders.
export function chartArchivedSuiPaper(coin,timeframe,bars,originalBook,challengerBook){
 if(coin!=="SUI")throw Error("SUI archive is SUI-only");
 const closedOnly=book=>book?{coin:"SUI",timeframe:book.timeframe,
  position:null,trades:Array.isArray(book.trades)?book.trades:[],events:[]}:null;
 const data=chartTradingData(coin,timeframe,bars,
  closedOnly(originalBook),closedOnly(challengerBook),"both");
 const name=n=>n==="baseline"?"sui_legacy_baseline":"sui_legacy_challenger";
 return {engine:"sui_archived_paper",label:"OLD SUI PAPER · ARCHIVE ONLY",
  archiveOnly:true,active:false,liveOrders:false,
  positions:[],trades:data.trades.map(t=>({...t,engine:name(t.engine),archiveOnly:true})),
  markers:data.markers.map(m=>({...m,engine:name(m.engine),
    label:(m.engine==="baseline"?"OLD O ":"OLD C ")+
      (m.kind==="ENTRY"?"IN":"OUT"),color:m.kind==="ENTRY"?"#889eaf":"#bd919e",
    detail:"ARCHIVED old SUI paper only · "+m.detail})),
  unplacedMarkers:data.unplacedMarkers,
  unplacedRecent:data.unplacedRecent.map(x=>({...x,engine:name(x.engine)})),
  notice:"Archived saved paper exits only, not active positions or the new 4h strategy."};
}


// Independent selective-reversal V3 chart annotations ONLY from saved
// forward paper entries/exits, never from the OHLC research trigger itself.
// The V3 account is not ORIGINAL or Challenger and is not auto-promoted.
export function chartIndependentSelectiveV3(coin,timeframe,bars,book){
 if(!["LINK","DOGE","XRP","ARB"].includes(coin)||!book||
    book.coin!==coin||book.timeframe!=="30m")
  throw Error("Invalid independent V3 paper chart source");
 const data=chartTradingData(coin,timeframe,bars,book,null,"baseline");
 const rename=x=>({...x,engine:"selective_v3_forward"});
 return {engine:"selective_v3_forward",label:"V3 SELECTIVE REVERSAL · FORWARD PAPER ONLY",
  simulated:true,liveOrders:false,autoPromotion:false,
  originalUntouched:true,challengerUntouched:true,provenProfitability:false,
  positions:data.positions.map(rename),trades:data.trades.map(rename),
  markers:data.markers.map(m=>({...rename(m),
   label:m.label.replace(/^O /,"V3 "),
   color:"#80caff",
   detail:"Independent V3 selective-reversal saved forward paper · "+m.detail})),
  trailingEvents:[],unplacedMarkers:data.unplacedMarkers,
  unplacedRecent:data.unplacedRecent.map(rename)};
}
