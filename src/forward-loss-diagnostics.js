// Read-only diagnostics from SAVED, completed paper exits. Never changes strategy or ledger.
import {COINS,NON_BINANCE} from "./config.js";
import {forwardTradeConditions} from "./forward-trade-conditions.js";
const round=(v,p=3)=>Number.isFinite(v)?Math.round(v*10**p)/10**p:null;

function auditModeledCosts(trades){
 // Trade.entryPrice and exitPrice are ALREADY adjusted for modeled slippage.
 // Only separately saved entry/exit fees may be subtracted from their price P&L.
 const a={reconciledTrades:0,missingFields:0,inconsistentTrades:0,
   pricePnlAfterSlippage:0,modeledFeesUSDT:0,reconciledNetUSDT:0};
 for(const t of trades){
  const side=t.side===1||t.side==="1"||String(t.side).toUpperCase()==="LONG"?1:
    t.side===-1||t.side==="-1"||String(t.side).toUpperCase()==="SHORT"?-1:0;
  const known=v=>v!==null&&v!==undefined&&
    (typeof v!=="string"||v.trim()!=="")&&Number.isFinite(Number(v));
  if(!side||!known(t.qty)||!known(t.entryPrice)||!known(t.exitPrice)||
     !known(t.entryFee)||!known(t.exitFee)||Number(t.qty)<=0||
     Number(t.entryPrice)<=0||Number(t.exitPrice)<=0||
     Number(t.entryFee)<0||Number(t.exitFee)<0){
   a.missingFields++;continue;
  }
  const gross=side*Number(t.qty)*(Number(t.exitPrice)-Number(t.entryPrice));
  const fees=Number(t.entryFee)+Number(t.exitFee);
  const saved=Number(t.pnl),recomputed=gross-fees;
  // A corrupted/mismatched saved tuple must not appear as reconciled cost evidence.
  if(!Number.isFinite(recomputed)||Math.abs(recomputed-saved)>
     Math.max(0.00001,Math.abs(saved)*0.000001)){
   a.inconsistentTrades++;continue;
  }
  a.reconciledTrades++;a.pricePnlAfterSlippage+=gross;
  a.modeledFeesUSDT+=fees;a.reconciledNetUSDT+=saved;
 }
 for(const name of ["pricePnlAfterSlippage","modeledFeesUSDT","reconciledNetUSDT"])
  a[name]=round(a[name]);
 return {...a,slippageIncludedInPrices:true,
  note:"Price-movement component already includes modeled adverse slippage. Fees are modeled, not independently verified broker charges; unreconciled trades are excluded from this cost split."};
}

function summarize(book){
 const raw=Array.isArray(book?.trades)?book.trades:[];
 const retainedSignals=Array.isArray(book?.events)?book.events:[];
 const unfilledSignals=retainedSignals.filter(e=>e?.type==="CLOSED_SIGNAL_UNFILLED").length;
 const unique=new Map();let invalid=0,duplicates=0;
 for(const t of raw){
  const pnl=t?.netPnl===null||t?.netPnl===undefined||
   (typeof t.netPnl==="string"&&!t.netPnl.trim())?NaN:Number(t.netPnl);
  const ended=Date.parse(t?.exitTime??"");
  if(!Number.isFinite(pnl)||!Number.isFinite(ended)){invalid++;continue;}
  const key=[t.entryTime,t.exitTime,t.side,t.entryPrice,t.exitPrice,t.reason].join("|");
  if(unique.has(key)){duplicates++;continue;}
  unique.set(key,{...t,pnl,ended});
 }
 const trades=[...unique.values()].sort((a,b)=>a.ended-b.ended);
 let wins=0,losses=0,flat=0,gain=0,loss=0,stops=0,targets=0,trailingStops=0,timeExits=0,otherExits=0;
 let fallback=0,observed=0,unknownSource=0,streak=0,maxLosingStreak=0;
 const side={LONG:{trades:0,net:0,wins:0,losses:0},SHORT:{trades:0,net:0,wins:0,losses:0},UNKNOWN:{trades:0,net:0,wins:0,losses:0}};
 for(const t of trades){
  const pnl=t.pnl,reason=String(t.reason??"").toUpperCase();
  if(pnl>0){wins++;gain+=pnl;streak=0;}
  else if(pnl<0){losses++;loss+=-pnl;streak++;maxLosingStreak=Math.max(maxLosingStreak,streak);}
  else{flat++;streak=0;}
  const classification=reason.includes("TRAIL_STOP")?"TRAIL_STOP":
    reason.includes("STOP")?"STOP":reason.includes("TARGET")?"TARGET":
    reason.includes("TIME")?"TIME":"OTHER";
  if(classification==="TRAIL_STOP")trailingStops++;
  else if(classification==="STOP")stops++;
  else if(classification==="TARGET")targets++;
  else if(classification==="TIME")timeExits++;else otherExits++;
  if(t.executionSource==="BINANCE_SPOT_BEST_BID_ASK")observed++;
  else if(t.executionSource==="CLOSED_SPOT_OHLC_FALLBACK"||reason.includes("FALLBACK"))fallback++;
  else unknownSource++;
  const k=t.side===1||t.side==="1"?"LONG":t.side===-1||t.side==="-1"?"SHORT":
   String(t.side??"").toUpperCase();
  const d=side[k]??side.UNKNOWN;
  d.trades++;d.net+=pnl;if(pnl>0)d.wins++;else if(pnl<0)d.losses++;
 }
 const last10=trades.slice(-10),last10Net=last10.reduce((a,t)=>a+t.pnl,0);
 const last10Stops=last10.filter(t=>/STOP/i.test(t.reason??"")).length;
 const recentLosingStreak=(()=>{let n=0;for(let i=trades.length-1;i>=0&&trades[i].pnl<0;i--)n++;return n;})();
 return {trades:trades.length,invalid,duplicates,unfilledSignals,retainedEventCount:retainedSignals.length,
  wins,losses,flat,net:round(gain-loss),
  winRatePct:trades.length?round(100*wins/trades.length,1):null,
  profitFactor:loss>0?round(gain/loss):null,avgWin:wins?round(gain/wins):null,
  avgLoss:losses?round(-loss/losses):null,expectancy:trades.length?round((gain-loss)/trades.length):null,
  exits:{stops,targets,trailingStops,timeExits,other:otherExits},
  evidence:{observedQuote:observed,candleFallback:fallback,unknownSource},
  maxLosingStreak,recentLosingStreak,last10:{trades:last10.length,net:round(last10Net),
   wins:last10.filter(t=>t.pnl>0).length,losses:last10.filter(t=>t.pnl<0).length,stopExits:last10Stops},
  bySide:Object.fromEntries(Object.entries(side).map(([k,v])=>[k,{...v,net:round(v.net)}])),
  costAttribution:auditModeledCosts(trades),
  conditions:forwardTradeConditions(trades),
  sampleTruncated:raw.length>=300,
  lastExitAt:trades.at(-1)?.exitTime??null,insufficientSample:trades.length<30};
}
// Combine READ-ONLY completed exits for descriptive strategy diagnosis.
 // Duplicate keys apply WITHIN each coin ledger; identical trades across coins are not duplicates.
function collectEngineExits(book,coin,destination){
 const seen=new Set();
 for(const t of Array.isArray(book?.trades)?book.trades:[]){
  const p=t?.netPnl;
  if(p===null||p===undefined||(typeof p==="string"&&!p.trim())||
    !Number.isFinite(Number(p))||!Number.isFinite(Date.parse(t?.exitTime??"")))continue;
  const key=[t.entryTime,t.exitTime,t.side,t.entryPrice,t.exitPrice,t.reason].join("|");
  if(seen.has(key))continue;
  seen.add(key);
  destination.push({...t,coin,pnl:Number(p)});
 }
}
function entryPolicyCohorts(trades){
 const groups={};
 for(const t of trades){
  const policy=typeof t.signalPolicy==="string"&&t.signalPolicy.startsWith("V3_")?
    t.signalPolicy:"ORIGINAL_OR_LEGACY_UNKNOWN";
  const row=groups[policy]??{trades:0,wins:0,losses:0,net:0,grossWin:0,grossLoss:0};
  const pnl=Number(t.pnl??t.netPnl);
  row.trades++;row.net+=pnl;
  if(pnl>0){row.wins++;row.grossWin+=pnl;}
  else if(pnl<0){row.losses++;row.grossLoss+=-pnl;}
  groups[policy]=row;
 }
 return Object.fromEntries(Object.entries(groups).map(([policy,row])=>
  [policy,{trades:row.trades,wins:row.wins,losses:row.losses,
   net:round(row.net),winRatePct:row.trades?round(100*row.wins/row.trades):null,
   profitFactor:row.grossLoss>0?round(row.grossWin/row.grossLoss):null}]));
}

export function buildForwardLossDiagnostics(baseline,challengers,now=Date.now()){
 const perCoin={},totals={baseline:{closed:0,net:0,stops:0,targets:0,losses:0,fallback:0,unfilledSignals:0},
  challenger:{closed:0,net:0,stops:0,targets:0,losses:0,fallback:0,unfilledSignals:0}};
 const lists={baseline:[],challenger:[]};
 const pooled={baseline:[],challenger:[]};
 const feeTotals={baseline:{reconciledTrades:0,missingFields:0,inconsistentTrades:0,
   pricePnlAfterSlippage:0,modeledFeesUSDT:0,reconciledNetUSDT:0},
  challenger:{reconciledTrades:0,missingFields:0,inconsistentTrades:0,
   pricePnlAfterSlippage:0,modeledFeesUSDT:0,reconciledNetUSDT:0}};
 for(const coin of COINS){
  if(NON_BINANCE.has(coin))continue; // metals are separate futures paper accounts
  const b=summarize(baseline?.paper?.[coin]),c=summarize(challengers?.coins?.[coin]?.book);
  collectEngineExits(baseline?.paper?.[coin],coin,pooled.baseline);
  collectEngineExits(challengers?.coins?.[coin]?.book,coin,pooled.challenger);
  perCoin[coin]={baseline:b,challenger:c};
  for(const [engine,a] of [["baseline",b],["challenger",c]]){
   const t=totals[engine];t.closed+=a.trades;t.net+=a.net??0;t.stops+=a.exits.stops;
   t.targets+=a.exits.targets;t.losses+=a.losses;t.fallback+=a.evidence.candleFallback;
   t.unfilledSignals+=a.unfilledSignals;
   for(const key of Object.keys(feeTotals[engine]))
    feeTotals[engine][key]+=a.costAttribution[key]??0;
   if(a.trades)lists[engine].push({coin,net:a.net,trades:a.trades,losses:a.losses,
    recent10Net:a.last10.net,last10Stops:a.last10.stopExits});
  }
 }
 for(const engine of ["baseline","challenger"]){
  totals[engine].net=round(totals[engine].net);
  for(const k of ["pricePnlAfterSlippage","modeledFeesUSDT","reconciledNetUSDT"])
   feeTotals[engine][k]=round(feeTotals[engine][k]);
  totals[engine].costAttribution=feeTotals[engine];
  lists[engine].sort((a,b)=>a.net-b.net||a.coin.localeCompare(b.coin));
 }
 return {mode:"READ_ONLY_SAVED_PAPER_LOSS_DIAGNOSTICS",at:new Date(now).toISOString(),
  paperOnly:true,liveOrders:false,autoStrategyPromotion:false,
  notes:["Realized net is a sum of SEPARATE independent simulated ledgers, not one funded portfolio.",
   "An unfilled saved signal is NOT proof an executable trade was missed. Counts cover only retained ledger events.",
   "Stopped trades alone do not prove a bad stop distance; compare direction, regime and sample size.",
   "Quote-driven synthetic exits are not verified broker fills. Legacy and fallback records may lack fill evidence.",
   "An observed Spot EXIT alone does not prove an observed Spot ENTRY; count saved quote-to-quote paper round trips separately.",
   "Fixed entry UTC and holding-time bins are retrospective descriptive evidence, not trading-hour recommendations.",
   "Engine-wide cohort stats pool separate saved paper exits for diagnostic grouping only; they are not one traded portfolio, and are not new strategy approval evidence.",
   "Early/latest saved halves are reused observations, NOT a truly untouched future holdout.",
   "Saved entry/exit prices already include modeled slippage. Cost attribution subtracts only separately saved modeled fees, and only for reconciled trades.",
   "Unreconciled or missing fee/quantity fields are excluded from cost attribution; their saved net P&L remains in overall realized results.",
   "All net P&L figures include saved paper execution-cost assumptions; actual exchange fees, borrow and funding are unknown.",
   "V3 selective-reversal attribution applies to NEW forward paper exits only. Legacy histories are not relabeled. Cohorts are descriptive, not a controlled profitability test.",
   "No strategy is changed and no historical winner is automatically promoted."],
  totals,entryPolicyCohorts:{baseline:entryPolicyCohorts(pooled.baseline),
    challenger:entryPolicyCohorts(pooled.challenger)},
  aggregateCohorts:{baseline:forwardTradeConditions(pooled.baseline),
   challenger:forwardTradeConditions(pooled.challenger)},
  topLosingCoins:{baseline:lists.baseline.slice(0,5),challenger:lists.challenger.slice(0,5)},
  perCoin};
}
