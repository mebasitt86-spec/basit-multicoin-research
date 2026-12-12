// Authenticated, read-only unified view of the three active paper ledgers.
// User watchlist is browser-local; no order routing, live-trade recommendations,
// historical imports, or changes to saved trades.
import {selectiveV3Mark} from "./selective-v3-mark.js";
import {validCosts} from "./backtest.js";
const ENGINES=["V4","V5","FAILED LONG"];
export const ALL_DESK_ENGINES=Object.freeze([...ENGINES,"V8","V8A","V8B","V9","V10","V11"]);
const timestamp=v=>typeof v==="number"?v:typeof v==="string"&&v.trim()?Date.parse(v):NaN;
const positive=v=>typeof v==="number"&&Number.isFinite(v)&&v>0;
const finite=v=>typeof v==="number"&&Number.isFinite(v);
const safe=(v)=>finite(v)?v:null;
const tradeId=(engine,coin,side,t)=>[engine,coin,side,t].join("|");
// Display only: use a bounded recent observation, even when too old or wide
// for the strict execution gate. Never inject REST quotes into trading engines.
export function deskIndicativeMark(coin,p,ws,rest,costs,now){
 const maxAgeMs=1500;
 const valid=q=>q?.coin===coin&&q.symbol===coin+"USDT"&&positive(q.bid)&&positive(q.ask)&&q.ask>=q.bid&&
  Number.isSafeInteger(q.receivedAt)&&now>=q.receivedAt&&now-q.receivedAt<=maxAgeMs;
 const candidates=[{q:ws,source:"SPOT_WEBSOCKET"},{q:rest,source:"SPOT_REST_SAMPLE"}].filter(x=>valid(x.q)&&(x.source!=="SPOT_REST_SAMPLE"||x.q.restLatencyMs==null||finite(x.q.restLatencyMs)&&x.q.restLatencyMs>=0&&x.q.restLatencyMs<=1500)).sort((a,b)=>b.q.receivedAt-a.q.receivedAt);
 const x=candidates[0];
 if(!x||![-1,1].includes(p?.side)||!positive(p.entry)||!positive(p.qty)||!finite(p.entryFee)||p.entryFee<0)return null;
 const q=x.q,c=validCosts(costs),side=p.side,price=side===1?q.bid:q.ask,depth=side===1?q.bidQty:q.askQty;
 const exit=price*(1-side*c.slippageBps/10000),exitFee=p.qty*exit*c.feeBps/10000;
 const gross=side*p.qty*(exit-p.entry),net=gross-p.entryFee-exitFee;
 if(!positive(exit)||!finite(net))return null;
 const spread=10000*(q.ask-q.bid)/((q.ask+q.bid)/2);
 return {source:x.source,observedAt:new Date(q.receivedAt).toISOString(),ageMs:now-q.receivedAt,maxAgeMs,
  bidPrice:q.bid,askPrice:q.ask,midPrice:(q.bid+q.ask)/2,
  observedSidePrice:price,indicativeExitPrice:exit,grossPnlUSDT:gross,netUnrealizedUSDT:net,
  entryFeeUSDT:p.entryFee,estimatedExitFeeUSDT:exitFee,returnOnNotionalPct:100*net/(p.qty*p.entry),
  wideSpread:spread>15,depthInsufficient:!finite(depth)||depth<p.qty,spreadBps:spread,displayOnly:true,executionEligible:false};
}
export function activeTradeDesk(groups,quotes,now=Date.now(),restQuotes=null,{includeResearch=false}={}){
 const open=[],closed=[],engines=[],invalid=[];
 for(const engine of includeResearch?ALL_DESK_ENGINES:ENGINES){
  const group=groups?.[engine];
  const stats={engine,available:!!group?.books,open:0,closed:0,realizedNetUSDT:group?.books?0:null,ledgerRealizedNetUSDT:group?.books?0:null,markedOpen:0,unrealizedNetUSDT:group?.books?0:null,wins:0,losses:0};
  const seen=new Set();
  for(const [coin,b] of Object.entries(group?.books??{})){
   if(!b)continue;
   if(!/^[A-Z0-9]{2,16}$/.test(coin)||b.coin!==coin){invalid.push({engine,coin,reason:"BOOK_IDENTITY"});continue;}
   if(finite(stats.ledgerRealizedNetUSDT)){
    if(finite(b.realizedEquity)&&positive(b.capital))stats.ledgerRealizedNetUSDT+=b.realizedEquity-b.capital;
    else stats.ledgerRealizedNetUSDT=null;
   }
   const p=b.position,t=timestamp(p?.entryTime),side=p?.side===1?"LONG":p?.side===-1?"SHORT":null;
   if(p){
    if(!side||!Number.isSafeInteger(t)||t<=0||t>now||![p.entry,p.qty,p.stop,p.target].every(positive)){
     invalid.push({engine,coin,reason:"INVALID_POSITION"});
    }else{
     const mark=selectiveV3Mark(coin,p,quotes?.get?.(coin),group.costs,now);
     open.push({id:tradeId(engine,coin,side,t),engine,coin,side,entryAt:new Date(t).toISOString(),
      timeframe:b.timeframe,policy:p.signalPolicy??null,entry:p.entry,qty:p.qty,notional:p.qty*p.entry,
      stop:p.stop,target:p.target,riskBudgetUSDT:safe(p.riskBudgetUSDT),entryFee:safe(p.entryFee),
      entryCohort:p.entryCohort??"V4_CORE",
       entryExecutionSource:p.entryQuoteSource??"LEGACY_OR_UNVERIFIED_ENTRY",
      entryQuoteTransport:p.entryQuoteTransport??null,
      entryQuoteDataSource:p.entryQuoteDataSource??null,
      mark,displayMark:deskIndicativeMark(coin,p,quotes?.get?.(coin),restQuotes?.get?.(coin),group.costs,now),experimental:!!p.experimentalPilot||engine!=="V4"});
     stats.open++;
     if(mark.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE"&&finite(mark.netUnrealizedUSDT))stats.markedOpen++;
    }
   }
   for(const v of b.trades??[]){
    const start=timestamp(v.entryTime),end=timestamp(v.exitTime),id=tradeId(engine,coin,v.side,start);
    if(!["LONG","SHORT"].includes(v.side)||!Number.isSafeInteger(start)||start<=0||!Number.isSafeInteger(end)||end<start||end>now||
      ![v.entryPrice,v.exitPrice,v.qty].every(positive)||!finite(v.netPnl)||seen.has(id)){
      invalid.push({engine,coin,reason:"INVALID_OR_DUPLICATE_EXIT"});continue;
    }
    seen.add(id);
    closed.push({id,engine,coin,side:v.side,entryAt:new Date(start).toISOString(),exitAt:new Date(end).toISOString(),
     timeframe:v.timeframe??b.timeframe,policy:v.signalPolicy??null,entry:v.entryPrice,exit:v.exitPrice,qty:v.qty,
     stop:safe(v.savedStopAtExit),target:safe(v.savedTargetAtExit),netPnl:v.netPnl,reason:v.reason??"UNKNOWN",
     entryFee:safe(v.entryFee),exitFee:safe(v.exitFee),
     entryCohort:v.entryCohort??"V4_CORE",
      entryExecutionSource:v.entryExecutionSource??"LEGACY_OR_UNVERIFIED_ENTRY",
     entryQuoteTransport:v.entryQuoteTransport??null,
     entryQuoteDataSource:v.entryQuoteDataSource??null,
     executionSource:v.executionSource??"UNKNOWN",experimental:!!v.experimentalPilot||engine!=="V4"});
    stats.closed++;stats.realizedNetUSDT+=v.netPnl;if(v.netPnl>0)stats.wins++;if(v.netPnl<0)stats.losses++;
   }
  }
  const rows=open.filter(x=>x.engine===engine);
  if(stats.available)stats.unrealizedNetUSDT=stats.open===stats.markedOpen?rows.reduce((a,x)=>a+x.mark.netUnrealizedUSDT,0):null;
  stats.invalidRows=invalid.filter(x=>x.engine===engine).length;
  stats.displayMarkedOpen=rows.filter(x=>x.displayMark!==null).length;
  stats.indicativeUnrealizedNetUSDT=stats.available&&!stats.invalidRows&&stats.displayMarkedOpen===stats.open?rows.reduce((a,x)=>a+x.displayMark.netUnrealizedUSDT,0):null;
  stats.indicativeCombinedNetUSDT=finite(stats.ledgerRealizedNetUSDT)&&finite(stats.indicativeUnrealizedNetUSDT)?stats.ledgerRealizedNetUSDT+stats.indicativeUnrealizedNetUSDT:null;
  if(includeResearch){
   const trades=closed.filter(x=>x.engine===engine).sort((a,b)=>a.exitAt.localeCompare(b.exitAt));
   let gain=0,loss=0,peak=0,net=0,drawdown=0,fee=0,feeKnown=0;
   for(const t of trades){net+=t.netPnl;peak=Math.max(peak,net);drawdown=Math.max(drawdown,peak-net);if(t.netPnl>0)gain+=t.netPnl;else loss-=t.netPnl;
    if(finite(t.entryFee)&&finite(t.exitFee)){fee+=t.entryFee+t.exitFee;feeKnown++;}}
   const summarizeExecutionSource=rows=>{
    let grossGain=0,grossLoss=0,total=0,sourceFees=0,sourceFeeRows=0;
    for(const row of rows){
     total+=row.netPnl;
     if(row.netPnl>0)grossGain+=row.netPnl;else grossLoss-=row.netPnl;
     if(finite(row.entryFee)&&finite(row.exitFee)){sourceFees+=row.entryFee+row.exitFee;sourceFeeRows++;}
    }
    return {closed:rows.length,wins:rows.filter(row=>row.netPnl>0).length,
     losses:rows.filter(row=>row.netPnl<0).length,netUSDT:total,
     profitFactor:grossLoss>0?grossGain/grossLoss:null,
     expectancyUSDT:rows.length?total/rows.length:null,
     recordedFeesUSDT:sourceFeeRows===rows.length?sourceFees:null,feeKnown:sourceFeeRows,
     observedEntryCount:rows.filter(row=>row.entryExecutionSource==="OBSERVED_SPOT_BOOK").length,
     websocketEntryCount:rows.filter(row=>row.entryExecutionSource==="OBSERVED_SPOT_BOOK"&&row.entryQuoteTransport!=="REST_FALLBACK").length,
     restFallbackEntryCount:rows.filter(row=>row.entryExecutionSource==="OBSERVED_SPOT_BOOK"&&row.entryQuoteTransport==="REST_FALLBACK").length,
     unverifiedEntryCount:rows.filter(row=>row.entryExecutionSource!=="OBSERVED_SPOT_BOOK").length};
   };
   const observedQuoteExits=trades.filter(row=>row.executionSource==="BINANCE_SPOT_BEST_BID_ASK");
   const candleFallbackExits=trades.filter(row=>row.executionSource==="CLOSED_SPOT_OHLC_FALLBACK");
   const otherExits=trades.filter(row=>!["BINANCE_SPOT_BEST_BID_ASK","CLOSED_SPOT_OHLC_FALLBACK"].includes(row.executionSource));
   stats.performance={retainedClosed:trades.length,winRatePct:trades.length?100*stats.wins/trades.length:null,profitFactor:loss>0?gain/loss:null,expectancyUSDT:trades.length?net/trades.length:null,closedDrawdownUSDT:trades.length?drawdown:null,recordedFeesUSDT:feeKnown===trades.length?fee:null,feeKnown,historyReconciled:finite(stats.ledgerRealizedNetUSDT)&&Math.abs(stats.ledgerRealizedNetUSDT-net)<1e-7,assessment:!stats.available?"UNAVAILABLE":trades.length<30?"INSUFFICIENT_SAMPLE":net<=0?"NEGATIVE_RETAINED_NET":"REVIEW_ONLY",qualified:false,
    executionBreakdown:{observedQuoteExit:summarizeExecutionSource(observedQuoteExits),
     candleFallbackExit:summarizeExecutionSource(candleFallbackExits),
     otherOrUnknownExit:summarizeExecutionSource(otherExits)},
    warning:"Exit-source cohorts are descriptive only. Candle-fallback exits are hypothetical OHLC outcomes, not observed executable fills; observed top-of-book paper exits are not broker fills."};
  }
  engines.push(stats);
 }
 open.sort((a,b)=>b.entryAt.localeCompare(a.entryAt));
 closed.sort((a,b)=>b.exitAt.localeCompare(a.exitAt));
 // Same symbol, direction and modeled entry/exit prices within 2 seconds.
 // This flags likely repeated outcomes, not statistically independent samples.
 const matched=new Map();
 if(includeResearch)for(const t of closed){
  const k=[t.coin,t.side,t.entry,t.exit].join("|"),a=matched.get(k)??[];
  const g=a.find(g=>Math.abs(timestamp(t.entryAt)-g.start)<=2000&&Math.abs(timestamp(t.exitAt)-g.end)<=2000);
  const record={engine:t.engine,id:t.id,entryAt:t.entryAt,exitAt:t.exitAt,netPnl:t.netPnl,executionSource:t.executionSource};
  if(g){g.engines.add(t.engine);g.records.push(record);}
  else a.push({coin:t.coin,side:t.side,entry:t.entry,exit:t.exit,start:timestamp(t.entryAt),end:timestamp(t.exitAt),engines:new Set([t.engine]),records:[record]});
  matched.set(k,a);
 }
 const overlapSets=[...matched.values()].flat().filter(g=>g.engines.size>1);
 const overlappingClosedGroups=overlapSets.length;
 const overlapDetails=overlapSets.map(g=>({
  coin:g.coin,side:g.side,entry:g.entry,exit:g.exit,
  entryAtRange:[new Date(Math.min(...g.records.map(x=>timestamp(x.entryAt)))).toISOString(),
   new Date(Math.max(...g.records.map(x=>timestamp(x.entryAt)))).toISOString()],
  exitAtRange:[new Date(Math.min(...g.records.map(x=>timestamp(x.exitAt)))).toISOString(),
   new Date(Math.max(...g.records.map(x=>timestamp(x.exitAt)))).toISOString()],
  engines:[...g.engines].sort(),records:g.records
 }));
 const duplicateRowsRemoved=overlapSets.reduce((sum,g)=>sum+Math.max(0,g.records.length-1),0);
 const allResearchNet=closed.reduce((sum,row)=>sum+row.netPnl,0);
 const overlapCorrections=overlapSets.reduce((sum,g)=>{
  const total=g.records.reduce((s,row)=>s+Number(row.netPnl??0),0);
  const mean=g.records.length?total/g.records.length:0;
  return sum+mean-total;
 },0);
 const duplicateNeutralizedOutcome=includeResearch?{
  closedOutcomeRows:closed.length,
  uniqueOutcomeRows:closed.length-duplicateRowsRemoved,
  duplicateRowsRemoved,
  summedEngineNetUSDT:allResearchNet,
  deduplicatedOutcomeNetUSDT:allResearchNet+overlapCorrections,
  method:"For each cross-engine overlap group, count one mean net outcome; leave every engine ledger and PnL unchanged.",
  warning:"Research comparison only. This is not a funded portfolio PnL and does not merge wallets."
 }:null;
 return {mode:"ACTIVE_PAPER_TRADE_DESK",...(includeResearch?{scope:"ALL_CURRENT_PAPER_ENGINES",overlappingClosedGroups,overlapDetails,duplicateNeutralizedOutcome,automaticPromotion:false}:{}),paperOnly:true,realOrders:false,historyImported:false,asOf:new Date(now).toISOString(),
  open,closed,engines,invalidCount:invalid.length,retainedHistoryOnly:true,
  historyRevision:JSON.stringify(engines.map(g=>[g.engine,g.available,g.closed,g.realizedNetUSDT,closed.find(x=>x.engine===g.engine)?.id??null])),
  note:"Independent simulated ledgers. No recommendation or WEEX execution; compare the actual exchange contract, quote, fees, leverage and risk separately. No proof of profitability."};
}

// Use the exact same desk valuation path as the authenticated dashboard.
// Bounded aggregate counters, no new orders, no book mutation.
export function deskLiveCoverage(d){
 const rows=d.open.map(r=>({engine:r.engine,coin:r.coin,side:r.side,entry:r.entry,stop:r.stop,target:r.target,
  entryExecutionSource:r.entryExecutionSource??null,entryQuoteTransport:r.entryQuoteTransport??null,
  currentPrice:r.displayMark?.observedSidePrice??null,displayAgeMs:r.displayMark?.ageMs??null,
  displaySource:r.displayMark?.source??null,netUnrealizedUSDT:r.displayMark?.netUnrealizedUSDT??null,
  strictStatus:r.mark?.markStatus??"UNKNOWN",wideSpread:r.displayMark?.wideSpread??null}));
 const engines=d.engines.map(g=>({engine:g.engine,available:g.available,open:g.open,closed:g.closed,
  realized:g.invalidRows?null:g.ledgerRealizedNetUSDT,unrealized:g.indicativeUnrealizedNetUSDT,
  combined:g.indicativeCombinedNetUSDT,displayMarked:g.displayMarkedOpen,strictMarked:g.markedOpen,invalid:g.invalidRows}));
 const sum=k=>engines.every(x=>x.available&&!x.invalid&&finite(x[k]))?engines.reduce((a,x)=>a+x[k],0):null;
 return {mode:"DESK_LIVE_DISPLAY_AUDIT",asOf:d.asOf,open:rows.length,displayMarked:rows.filter(x=>finite(x.currentPrice)&&finite(x.netUnrealizedUSDT)).length,
 strictMarked:engines.reduce((a,x)=>a+x.strictMarked,0),invalid:d.invalidCount,
 realized:sum("realized"),unrealized:sum("unrealized"),combined:sum("combined"),engines,rows,
  overlappingClosedGroups:d.overlappingClosedGroups??0,overlapDetails:d.overlapDetails??[],
  duplicateNeutralizedOutcome:d.duplicateNeutralizedOutcome??null,
  aggregationScope:"SUM_OF_ISOLATED_VIRTUAL_WALLETS_NOT_A_FUNDED_PORTFOLIO",displayOnly:true,realOrders:false};
}
