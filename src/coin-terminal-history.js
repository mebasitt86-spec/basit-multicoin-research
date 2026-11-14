// Read-only per-coin independent paper ledgers. Never merge their 1,000 USDT balances.
const finite=v=>v!==null&&v!==undefined&&!(typeof v==="string"&&!v.trim())&&
  Number.isFinite(Number(v))?Number(v):null;
const time=v=>{const t=typeof v==="number"?v:Date.parse(v??"");return Number.isFinite(t)&&t>0?t:null;};
const round=v=>Number.isFinite(v)?Math.round(v*1e6)/1e6:null;

export function buildCoinHistory(coin,rows,options={}){
 if(!/^[A-Z0-9]{2,16}$/.test(coin)||!Array.isArray(rows))
  throw Error("Invalid per-coin history input");
 const filtered=rows.filter(t=>t?.coin===coin).map(t=>({
  ...t,netPnl:finite(t.netPnl),entryPrice:finite(t.entryPrice),
  exitPrice:finite(t.exitPrice),quantity:finite(t.quantity),
  entryAt:time(t.entryAt)?new Date(time(t.entryAt)).toISOString():null,
  exitAt:time(t.exitAt)?new Date(time(t.exitAt)).toISOString():null,
  engine:String(t.engine??"UNVERIFIED_ENGINE")
 })).sort((a,b)=>(time(b.exitAt)??0)-(time(a.exitAt)??0));
 const groups={};
 for(const t of filtered)(groups[t.engine]??=[]).push(t);
 // An active ledger with zero saved exits still has a real recorded equity.
 // Return it as zero closed trades rather than manufacturing a flat trade.
 for(const [engine,equity] of Object.entries(options.realizedEquityByEngine??{})){
  // Extra defense against accidentally attaching SUI/NIGHT account equity to
  // every other coin when building all-coin diagnostics.
  if((engine==="sui_volume_4h"&&coin!=="SUI")||
     (engine==="night_volume_4h"&&coin!=="NIGHT"))continue;
  if(finite(equity)!==null&&!(engine in groups))groups[engine]=[];
 }
 const engines=Object.entries(groups).map(([engine,items])=>{
  const seen=new Set(),unique=[];let duplicateCandidates=0;
  for(const t of items){
   const at=time(t.entryAt),end=time(t.exitAt);
   if(at&&end&&["LONG","SHORT"].includes(t.side)){
    const signature=[at,end,t.side,t.entryPrice,t.exitPrice,t.reason].join("|");
    if(seen.has(signature)){duplicateCandidates++;continue;}
    seen.add(signature);
   }
   unique.push(t);
  }
  const known=unique.filter(t=>t.netPnl!==null&&t.exitAt);
  const ordered=known.slice().sort((a,b)=>time(a.exitAt)-time(b.exitAt));
  const net=known.reduce((n,t)=>n+t.netPnl,0);
  const wins=known.filter(t=>t.netPnl>0),losses=known.filter(t=>t.netPnl<0);
  const gains=wins.reduce((n,t)=>n+t.netPnl,0),
   loss=-losses.reduce((n,t)=>n+t.netPnl,0);
  let running=0,peak=0,maxDrawdown=0;
  for(const t of ordered){running+=t.netPnl;peak=Math.max(peak,running);
   maxDrawdown=Math.max(maxDrawdown,peak-running);}
  const initial=finite(options.initialCapitalByEngine?.[engine]);
  const recordedEquity=finite(options.realizedEquityByEngine?.[engine]);
  const recordedNet=initial>0&&recordedEquity!==null?round(recordedEquity-initial):null;
  const retainedComplete=known.length===items.length&&duplicateCandidates===0;
  const difference=initial>0&&recordedEquity!==null&&retainedComplete?
   round(recordedEquity-initial-net):null;
  const tolerance=Math.max(.01,Math.abs(recordedEquity??0)*0.000001);
  const reconciliation=recordedNet===null?"NO_SAVED_EQUITY_OR_SEED":
   !retainedComplete?"INCOMPLETE_OR_DUPLICATE_SAVED_EXITS":
   Math.abs(difference)<=tolerance?"MATCHED":"RETAINED_EXITS_DO_NOT_MATCH_LEDGER_EQUITY";
  return {engine,closed:items.length,pricedClosed:known.length,
   unpricedClosed:items.length-known.length,duplicateCandidateExits:duplicateCandidates,
   netPnl:known.length?round(net):null,
   retainedExitNetUSDT:known.length?round(net):null,
   recordedRealizedEquityUSDT:recordedEquity,
   realizedNetFromEquityUSDT:recordedNet,
   differenceAgainstRecordedEquityUSDT:difference,
   equityReconciliation:reconciliation,
   wins:wins.length,losses:losses.length,flat:known.length-wins.length-losses.length,
   winRatePct:known.length?round(100*wins.length/known.length):null,
   profitFactor:loss>0?round(gains/loss):null,
   expectancy:known.length?round(net/known.length):null,
   avgWin:wins.length?round(gains/wins.length):null,
   avgLoss:losses.length?round(-loss/losses.length):null,
   maxClosedDrawdownUSDT:known.length?round(maxDrawdown):null,
   initialCapitalUSDT:initial>0?initial:null,
   realizedEquityFromTradesUSDT:initial>0&&retainedComplete?
     round(initial+net):null,
   stops:items.filter(t=>/STOP/i.test(t.reason??"")).length,
   recordedQuotes:items.filter(t=>t.executionSource==="BINANCE_SPOT_BEST_BID_ASK").length};
 }).sort((a,b)=>a.engine.localeCompare(b.engine));
 return {mode:"READ_ONLY_COIN_PAPER_HISTORY",coin,paperOnly:true,liveOrders:false,
  source:options.source??"RETAINED_SAVED_PAPER_LEDGER_EXITS",
  records:filtered.length,trades:filtered,engines,
  providerClosedCount:Number.isSafeInteger(options.providerClosedCount)?options.providerClosedCount:null,
  historyComplete:options.historyComplete??null,
  warning:"Independent original/challenger and dedicated 4h PAPER accounts are never a single funded portfolio. Retained closed-trade sum may differ from the SAVED ledger equity after retention rotation or inconsistent records; recorded cumulative equity is shown separately. Duplicate-looking exits are excluded from statistics but remain visible for audit. Unknown P&L is not zero; broker fills are not verified."};
}
