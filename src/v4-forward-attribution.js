// Read-only attribution of ACTUAL saved V4 forward exits, not historical data.
// Do not turn missing fields into zero cost, do not mix separate ledgers.
// Fee, spread, quote source and fallback differences remain visible.
const POLICIES=["V4_TREND_RECLAIM_LONG","V4_TREND_RECLAIM_SHORT",
 "V4_SWEEP_RECLAIM_LONG","V4_SWEEP_RECLAIM_SHORT"];
const round=(n,p=4)=>Number.isFinite(n)?Number(n.toFixed(p)):null;
const empty=policy=>({policy,closed:0,win:0,loss:0,flat:0,
 grossWin:0,grossLoss:0,net:0,
 normalizedRiskRows:0,normalizedNetR:0,normalizedGrossWinR:0,normalizedGrossLossR:0,
 observedRiskRows:0,observedNetR:0,
 feeReconciled:0,modeledFees:0,unreconciledFeeRows:0,
 stopExits:0,targetExits:0,timeExits:0,otherExits:0,
 quoteObservedExits:0,candleFallbackExits:0,unverifiedExitSource:0,
 quoteObservedNet:0,candleFallbackNet:0,unverifiedSourceNet:0,
 quoteObservedWins:0,quoteObservedLosses:0,quoteObservedGrossWin:0,quoteObservedGrossLoss:0,
 affectedCoins:new Set(),duplicateCandidates:0});
const plausibleTrade=t=>{
 if(!t||typeof t!=="object"||!["LONG","SHORT"].includes(t.side))return false;
 const n=t.netPnl;
 if(n===null||n===undefined||(typeof n==="string"&&!n.trim())||
   !Number.isFinite(Number(n)))return false;
 if(!Number.isFinite(Date.parse(t.entryTime))||
   !Number.isFinite(Date.parse(t.exitTime))||
   Date.parse(t.exitTime)<Date.parse(t.entryTime))return false;
 return Number(t.qty)>0&&Number(t.entryPrice)>0&&Number(t.exitPrice)>0;
};
export function v4SavedForwardAttribution(books){
 const all=Object.fromEntries(POLICIES.map(x=>[x,empty(x)]));
 const byCoin={},invalid=[],unknownPolicy=[];
 for(const [coin,book] of Object.entries(books??{})){
  if(!book||typeof book!=="object")continue;
  if(!Array.isArray(book.trades)){invalid.push({coin,reason:"MISSING_TRADE_LIST"});continue;}
  const local=Object.fromEntries(POLICIES.map(x=>[x,empty(x)])),seen=new Set();
  for(const t of book.trades){
   if(!plausibleTrade(t)){invalid.push({coin,reason:"INVALID_SAVED_EXIT"});continue;}
   const policy=String(t.signalPolicy??"");
   if(!POLICIES.includes(policy)){
    unknownPolicy.push({coin,exitTime:t.exitTime,policy:policy.slice(0,60)});
    continue;
   }
   const key=[coin,t.entryTime,t.exitTime,t.side,t.entryPrice,t.exitPrice,t.qty].join("|");
   if(seen.has(key)){all[policy].duplicateCandidates++;
    local[policy].duplicateCandidates++;continue;}
   seen.add(key);
   for(const agg of [all[policy],local[policy]]){
    const v=Number(t.netPnl);agg.closed++;agg.net+=v;
    agg.affectedCoins.add(coin);
    if(v>0){agg.win++;agg.grossWin+=v;}
    else if(v<0){agg.loss++;agg.grossLoss+=-v;}
    else agg.flat++;
    const reason=String(t.reason??"").toUpperCase();
    if(reason.includes("STOP"))agg.stopExits++;
    else if(reason.includes("TARGET"))agg.targetExits++;
    else if(reason.includes("TIME"))agg.timeExits++;
    else agg.otherExits++;
    const src=String(t.executionSource??"");
    // Equal planned-loss units expose sizing bias; missing/invalid risk stays unknown.
    const rawRisk=t.plannedStopLossAtEntryUSDT;
    const risk=(typeof rawRisk==="number"||(typeof rawRisk==="string"&&rawRisk.trim()))?Number(rawRisk):NaN;
    const r=Number.isFinite(risk)&&risk>0?v/risk:NaN;
    if(Number.isFinite(r)){
     agg.normalizedRiskRows++;agg.normalizedNetR+=r;
     if(r>0)agg.normalizedGrossWinR+=r;else if(r<0)agg.normalizedGrossLossR-=r;
     if(src==="BINANCE_SPOT_BEST_BID_ASK"){agg.observedRiskRows++;agg.observedNetR+=r;}
    }
    if(src==="BINANCE_SPOT_BEST_BID_ASK"){
     agg.quoteObservedExits++;agg.quoteObservedNet+=v;
     if(v>0){agg.quoteObservedWins++;agg.quoteObservedGrossWin+=v;}
     else if(v<0){agg.quoteObservedLosses++;agg.quoteObservedGrossLoss+=-v;}
    }else if(src==="CLOSED_SPOT_OHLC_FALLBACK"){
     agg.candleFallbackExits++;agg.candleFallbackNet+=v;
    }else{agg.unverifiedExitSource++;agg.unverifiedSourceNet+=v;}
    const ef=t.entryFee,xf=t.exitFee;
    if(ef!==null&&ef!==undefined&&xf!==null&&xf!==undefined&&
     Number.isFinite(Number(ef))&&Number.isFinite(Number(xf))&&
     Number(ef)>=0&&Number(xf)>=0){
     agg.feeReconciled++;
     agg.modeledFees+=Number(ef)+Number(xf);
    }else agg.unreconciledFeeRows++;
   }
  }
  byCoin[coin]=Object.fromEntries(Object.entries(local).filter(([,x])=>x.closed)
   .map(([k,v])=>[k,finalize(v)]));
 }
 const policies=Object.fromEntries(Object.entries(all).map(([k,x])=>[k,finalize(x)]));
 const groups=Object.values(all),sum=k=>groups.reduce((n,row)=>n+row[k],0);
 const sources={observedQuoteExitCount:sum("quoteObservedExits"),
  observedQuoteExitNetUSDT:round(sum("quoteObservedNet")),
  observedQuoteExitWins:sum("quoteObservedWins"),
  observedQuoteExitLosses:sum("quoteObservedLosses"),
  observedQuoteExitProfitFactor:sum("quoteObservedGrossLoss")>0?
   round(sum("quoteObservedGrossWin")/sum("quoteObservedGrossLoss")):null,
  closedOHLCFallbackExitCount:sum("candleFallbackExits"),
  closedOHLCFallbackExitNetUSDT:round(sum("candleFallbackNet")),
  unverifiedExitSourceCount:sum("unverifiedExitSource"),
  unverifiedExitSourceNetUSDT:round(sum("unverifiedSourceNet")),
  totalValidAttributedNetUSDT:round(sum("net")),
  sourcePnlReconciled:Math.abs(sum("quoteObservedNet")+
   sum("candleFallbackNet")+sum("unverifiedSourceNet")-sum("net"))<1e-8,
  quoteSourceIsNotBrokerFill:true,
  fallbackIsNotObservedExecutableQuote:true};
 return {mode:"SAVED_V4_FORWARD_POLICY_ATTRIBUTION",
  paperOnly:true,brokerOrders:false,historicalBacktestsIncluded:false,
  noOldEnginesIncluded:true,tradeSource:"ACTIVE_REGIME_V4_SAVED_FORWARD_LEDGER",
  retainedClosedCount:Object.values(policies).reduce((n,x)=>n+x.closed,0),
  independentSeedPerCoinUSDT:1000,policies,byCoin,
  exitEvidenceBreakdown:sources,
  riskNormalized:normalizedRisk({closed:sum("closed"),normalizedRiskRows:sum("normalizedRiskRows"),normalizedNetR:sum("normalizedNetR"),normalizedGrossWinR:sum("normalizedGrossWinR"),normalizedGrossLossR:sum("normalizedGrossLossR"),quoteObservedExits:sum("quoteObservedExits"),observedRiskRows:sum("observedRiskRows"),observedNetR:sum("observedNetR")}),
  invalidCount:invalid.length,invalid:invalid.slice(0,8),
  unknownPolicyCount:unknownPolicy.length,unknownPolicies:unknownPolicy.slice(0,8),
  sampleQualifiedForProfitClaims:false,
  warning:"Saved forward PAPER exits only. Profit factor does not prove future returns. Funding/borrow omitted; closed exits may use OHLC fallback. Historical V4 audit is displayed separately."};
}
function normalizedRisk(x){
 return {riskKnownRows:x.normalizedRiskRows,riskUnknownRows:x.closed-x.normalizedRiskRows,
  sumNetR:x.normalizedRiskRows?round(x.normalizedNetR,6):null,
  expectancyR:x.normalizedRiskRows?round(x.normalizedNetR/x.normalizedRiskRows,6):null,
  profitFactorR:x.normalizedGrossLossR>0?round(x.normalizedGrossWinR/x.normalizedGrossLossR,6):null,
  observedQuoteRiskKnownRows:x.observedRiskRows,observedQuoteRiskUnknownRows:x.quoteObservedExits-x.observedRiskRows,
  observedQuoteSumNetR:x.observedRiskRows?round(x.observedNetR,6):null,
  observedQuoteExpectancyR:x.observedRiskRows?round(x.observedNetR/x.observedRiskRows,6):null,
  denominator:"SAVED_PLANNED_STOP_LOSS_AT_ENTRY_USDT",paperOnly:true,
  complete:x.closed>0&&x.normalizedRiskRows===x.closed,
  note:"Equal-risk descriptive units, not realized portfolio returns; excludes missing or invalid denominators. Never use alone for profitability claims."};
}
function finalize(x){
 return {policy:x.policy,closed:x.closed,affectedCoins:x.affectedCoins.size,
  wins:x.win,losses:x.loss,flats:x.flat,
  netUSDT:round(x.net),profitFactor:x.grossLoss>0?round(x.grossWin/x.grossLoss):null,
  winRatePct:x.closed?round(100*x.win/x.closed,2):null,
  expectancyUSDT:x.closed?round(x.net/x.closed,5):null,
  riskNormalized:normalizedRisk(x),
  modeledFeesUSDT:x.feeReconciled?round(x.modeledFees):null,
  feeReconciledRows:x.feeReconciled,
  unverifiedFeeRows:x.unreconciledFeeRows,
  stopExits:x.stopExits,targetExits:x.targetExits,
  timeExits:x.timeExits,otherExits:x.otherExits,
  quoteObservedExits:x.quoteObservedExits,
  quoteObservedExitNetUSDT:round(x.quoteObservedNet),
  quoteObservedExitWins:x.quoteObservedWins,
  quoteObservedExitLosses:x.quoteObservedLosses,
  quoteObservedExitProfitFactor:x.quoteObservedGrossLoss>0?
   round(x.quoteObservedGrossWin/x.quoteObservedGrossLoss):null,
  candleFallbackExits:x.candleFallbackExits,
  closedOHLCFallbackExitNetUSDT:round(x.candleFallbackNet),
  unverifiedExitSources:x.unverifiedExitSource,
  unverifiedExitSourceNetUSDT:round(x.unverifiedSourceNet),
  sourcePnlReconciled:Math.abs(x.quoteObservedNet+x.candleFallbackNet+
   x.unverifiedSourceNet-x.net)<1e-8,
  duplicateCandidateExits:x.duplicateCandidates,
  sufficientForwardSample:x.closed>=30&&x.affectedCoins.size>=8,
  provenProfitability:false};
}
