// Forward-PAPER evidence, not optimized historical performance or AI profit guarantees.
// Treat truncated trade tails and incomplete costs as unverified.
const round=n=>Number(n.toFixed(4));
const finite=n=>typeof n==="number"&&Number.isFinite(n);
export function summarizeGoldForwardEvidence(state){
 const trades=Array.isArray(state?.trades)?state.trades:[];
 const valid=trades.filter(t=>finite(t.netPnl)&&finite(t.fees)&&
  Number.isFinite(Date.parse(t.entryTime??""))&&Number.isFinite(Date.parse(t.exitTime??""))&&
  ["LONG","SHORT"].includes(t.side)&&["STOP","TARGET","TIME"].includes(t.reason));
 const complete=Number.isSafeInteger(state?.tradeCount)&&state.tradeCount===trades.length&&
  valid.length===trades.length;
 const chronological=[...valid].sort((a,b)=>Date.parse(a.exitTime)-Date.parse(b.exitTime));
 const analyze=ts=>{
  let wins=0,losses=0,pos=0,neg=0,net=0,peak=0,equity=0,drawdown=0,fees=0;
  for(const x of ts){
   net+=x.netPnl;fees+=x.fees;equity+=x.netPnl;
   if(x.netPnl>0){wins++;pos+=x.netPnl;}
   else if(x.netPnl<0){losses++;neg+=-x.netPnl;}
   peak=Math.max(peak,equity);drawdown=Math.max(drawdown,peak-equity);
  }
  return {trades:ts.length,wins,losses,winPct:ts.length?round(wins*100/ts.length):null,
   netUSDT:round(net),feesUSDT:round(fees),profitFactor:neg>0?round(pos/neg):pos>0?null:null,
   expectancyUSDT:ts.length?round(net/ts.length):null,
   averageWinUSDT:wins?round(pos/wins):null,
   averageLossUSDT:losses?round(-neg/losses):null,
   maxClosedEquityDrawdownUSDT:round(drawdown)};
 };
 const sides=Object.fromEntries(["LONG","SHORT"].map(side=>
  [side,analyze(chronological.filter(t=>t.side===side))]));
 const key=t=>{
  const flow=t.entryOrderflow?.taker60s;
  return flow?.evidenceReady===true&&finite(flow.aggressiveDelta)?
    flow.aggressiveDelta>.12?"BUYER_TAKER_DOMINANCE":
    flow.aggressiveDelta<-.12?"SELLER_TAKER_DOMINANCE":"BALANCED_TAKER_FLOW":"UNOBSERVED";
 };
 const orderflowBuckets=Object.fromEntries([
 "BUYER_TAKER_DOMINANCE","SELLER_TAKER_DOMINANCE","BALANCED_TAKER_FLOW","UNOBSERVED"
 ].map(k=>[k,analyze(chronological.filter(t=>key(t)===k))]));
 const first=chronological.slice(0,Math.floor(chronological.length/2)),
  second=chronological.slice(Math.floor(chronological.length/2));
 // This is not a backtest selection or independent validation until enough
 // chronologically saved, fee-verified *forward* paper exits exist.
 const enough=complete&&chronological.length>=40&&first.length>=20&&second.length>=20;
 return {source:"PERSISTED_ORIGINAL_XAU_CHALLENGER_FORWARD_PAPER_EXITS",
  paperOnly:true,realOrders:false,provenProfitable:false,autoPromote:false,
  reportedClosed:state?.tradeCount??null,historyComplete:complete,
  includedVerifiedClosed:valid.length,invalidOrUnverified:trades.length-valid.length,
  retainedAllTime:complete,
  overall:analyze(chronological),bySide:sides,byTakerFlow:orderflowBuckets,
  chronologicalFirstHalf:analyze(first),chronologicalSecondHalf:analyze(second),
  evidenceStatus:!complete?"INCOMPLETE_TAIL":
   !enough?"INSUFFICIENT_FORWARD_SAMPLE":"FORWARD_SAMPLE_AVAILABLE_NOT_PROVEN",
  warnings:["Trading costs and spread modeled; exchange fills, funding and liquidation are not verified.",
    "Profits from paper data and a chronological half-split do not establish a tradable edge.",
    "Real XAUUSDT order-book levels can be cancelled; no hidden stop orders are visible."]};
}
