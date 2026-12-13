const isNumber=value=>typeof value==="number"&&Number.isFinite(value);
const positive=value=>isNumber(value)&&value>0;
const sum=(rows,fn)=>rows.reduce((total,row)=>total+(isNumber(fn(row))?fn(row):0),0);
const sideSign=side=>String(side).toUpperCase()==="LONG"?1:String(side).toUpperCase()==="SHORT"?-1:0;

function markFor(position,{snapshotReceivedAt,now,maximumQuoteAgeMs}){
 const elapsed=Math.max(0,now-snapshotReceivedAt);
 const age=isNumber(position.quoteAgeMs)?position.quoteAgeMs+elapsed:Infinity;
 const fresh=position.markStatus==="FRESH_SPOT_TOP_OF_BOOK_INDICATIVE"&&
  age>=0&&age<=maximumQuoteAgeMs&&
  isNumber(position.indicativeNetPnlUSDT)&&isNumber(position.spotPrice);
 return {fresh,age,pnl:fresh?position.indicativeNetPnlUSDT:null};
}

/**
 * Produces display-only portfolio statistics from the independent V4/V8 overlay
 * records. It never estimates an account balance or combines the overlay with
 * source-strategy P&L.
 */
export function buildLeveragePortfolioAnalytics({
 positions=[],closed=[],snapshotReceivedAt=Date.now(),now=Date.now(),
 maximumQuoteAgeMs=1500
}={}){
 const open=Array.isArray(positions)?positions:[];
 const history=(Array.isArray(closed)?closed:[]).filter(row=>isNumber(row.netPnlUSDT));
 const marks=open.map(position=>markFor(position,{snapshotReceivedAt,now,maximumQuoteAgeMs}));
 const freshCount=marks.filter(mark=>mark.fresh).length;
 const unrealizedComplete=freshCount===open.length;
 const realizedNetPnl=sum(history,row=>row.netPnlUSDT);
 const realizedGrossPnl=sum(history,row=>{
  const sign=sideSign(row.side);
  return sign&&positive(row.qty)&&isNumber(row.entryPrice)&&isNumber(row.exitPrice)?
   sign*row.qty*(row.exitPrice-row.entryPrice):null;
 });
 const closedFees=sum(history,row=>
  (isNumber(row.entryFeeUSDT)?row.entryFeeUSDT:0)+
  (isNumber(row.exitFeeUSDT)?row.exitFeeUSDT:0));
 const winners=history.filter(row=>row.netPnlUSDT>0);
 const losers=history.filter(row=>row.netPnlUSDT<0);
 const grossWins=sum(winners,row=>row.netPnlUSDT);
 const grossLosses=Math.abs(sum(losers,row=>row.netPnlUSDT));
 const profitFactor=grossLosses>0?grossWins/grossLosses:null;
 const closedMargin=sum(history,row=>row.marginUSDT);
 const avgTradePnl=history.length?realizedNetPnl/history.length:null;
 const avgWinPnl=winners.length?grossWins/winners.length:null;
 const avgLossPnl=losers.length?sum(losers,row=>row.netPnlUSDT)/losers.length:null;
 const validHoldRows=history.filter(row=>{
  const entry=Date.parse(row.entryAt??""),exit=Date.parse(row.exitAt??"");
  return Number.isFinite(entry)&&Number.isFinite(exit)&&exit>=entry;
 });
 const averageHoldMinutes=validHoldRows.length?sum(validHoldRows,row=>
  (Date.parse(row.exitAt)-Date.parse(row.entryAt))/60000)/validHoldRows.length:null;
 const margin=sum(open,row=>row.marginUSDT);
 const notional=sum(open,row=>row.notionalUSDT);
 const unrealizedNetPnl=freshCount?sum(open.map((p,i)=>({p,m:marks[i]})).filter(x=>x.m.fresh),x=>x.m.pnl):
  (open.length===0?0:null);
 const unrealizedGrossPnl=freshCount?sum(open.map((p,i)=>({p,m:marks[i]})).filter(x=>x.m.fresh),x=>x.p.indicativeGrossPnlUSDT): 
  (open.length===0?0:null);
 const combinedNetPnl=unrealizedComplete?realizedNetPnl+(unrealizedNetPnl??0):null;
 const pricedMargin=sum(open.map((p,i)=>({p,m:marks[i]})).filter(x=>x.m.fresh),x=>x.p.marginUSDT);
 const stopRiskRows=open.filter(row=>isNumber(row.plannedStopLossUSDT)&&row.plannedStopLossUSDT>=0);
 const stopRisk=sum(stopRiskRows,row=>row.plannedStopLossUSDT);
 const stopRiskComplete=stopRiskRows.length===open.length;
 const openEntryFees=sum(open,row=>row.entryFeeUSDT);
 const estimatedOpenExitFees=sum(open.map((p,i)=>({p,m:marks[i]})).filter(x=>x.m.fresh),x=>x.p.estimatedExitFeeUSDT);
 const averageLeverage=margin>0?notional/margin:null;
 const onePercentAdverseLoss=notional*.01;
 const closedReturnOnMargin=closedMargin>0?realizedNetPnl/closedMargin*100:null;

 const byEngine=["V4","V8"].map(engine=>{
  const engineOpen=open.map((position,index)=>({position,mark:marks[index]}))
   .filter(row=>row.position.engine===engine);
  const priced=engineOpen.filter(row=>row.mark?.fresh);
  const engineClosed=history.filter(row=>row.engine===engine);
  const realizedEngineNetPnl=sum(engineClosed,row=>row.netPnlUSDT);
  const unrealizedComplete=priced.length===engineOpen.length;
  return {
   key:engine,count:engineOpen.length,openCount:engineOpen.length,
   closedCount:engineClosed.length,
   margin:sum(engineOpen,row=>row.position.marginUSDT),
   notional:sum(engineOpen,row=>row.position.notionalUSDT),
   realizedNetPnl:realizedEngineNetPnl,
   unrealizedNetPnl:unrealizedComplete?
    sum(priced,row=>row.mark.pnl):null,
   unrealizedComplete,
   freshCount:priced.length,
   unpricedCount:engineOpen.length-priced.length
  };
 });
 const bySide=["LONG","SHORT"].map(side=>{
  const rows=open.filter(row=>String(row.side).toUpperCase()===side);
  return {key:side,count:rows.length,margin:sum(rows,row=>row.marginUSDT),
   notional:sum(rows,row=>row.notionalUSDT)};
 });
 const coinMap=new Map();
 for(let i=0;i<open.length;i++){
  const row=open[i],key=String(row.coin??"UNKNOWN");
  const current=coinMap.get(key)??{key,count:0,margin:0,notional:0,
   pnl:0,pricedCount:0,leverageNotional:0};
  current.count++;
  current.margin+=isNumber(row.marginUSDT)?row.marginUSDT:0;
  current.notional+=isNumber(row.notionalUSDT)?row.notionalUSDT:0;
  if(marks[i].fresh){current.pnl+=marks[i].pnl;current.pricedCount++;}
  coinMap.set(key,current);
 }
 const byCoin=[...coinMap.values()].map(row=>({
  ...row,pnl:row.pricedCount===row.count?row.pnl:null,
  sharePct:notional>0?row.notional/notional*100:0
 })).sort((a,b)=>b.notional-a.notional);
 const curve=buildCumulativePnlCurve(history);
 const maxDrawdown=curve.reduce((worst,point)=>Math.max(worst,point.drawdown),0);
 const maxDrawdownPct=closedMargin>0?maxDrawdown/closedMargin*100:null;
 return {
  asOf:new Date(now).toISOString(),openCount:open.length,closedCount:history.length,
  margin,notional,averageLeverage,onePercentAdverseLoss,
  realizedNetPnl,realizedGrossPnl,closedFees,closedMargin,
  closedReturnOnMargin,avgTradePnl,avgWinPnl,avgLossPnl,
  winnerCount:winners.length,loserCount:losers.length,
  breakEvenCount:history.length-winners.length-losers.length,
  winRatePct:history.length?winners.length/history.length*100:null,
  profitFactor,profitFactorHasNoNetLosses:history.length>0&&grossLosses===0&&grossWins>0,
  unrealizedNetPnl,unrealizedGrossPnl,unrealizedComplete,
  combinedNetPnl,freshCount,unpricedCount:open.length-freshCount,
  pricedMargin,unrealizedCoveragePct:open.length?freshCount/open.length*100:100,
  openRoePct:unrealizedComplete&&margin>0?(unrealizedNetPnl??0)/margin*100:null,
  stopRisk,stopRiskComplete,stopRiskCoverageCount:stopRiskRows.length,
  stopRiskPctOfMargin:stopRiskComplete&&margin>0?stopRisk/margin*100:null,
  openEntryFees,estimatedOpenExitFees,
  averageHoldMinutes,maxDrawdown,maxDrawdownPct,
  byEngine,bySide,byCoin,curve
 };
}

export function buildCumulativePnlCurve(closed=[]){
 const rows=(Array.isArray(closed)?closed:[]).filter(row=>
  isNumber(row?.netPnlUSDT)&&Number.isFinite(Date.parse(row?.exitAt??"")))
  .slice().sort((a,b)=>Date.parse(a.exitAt)-Date.parse(b.exitAt));
 let cumulative=0,peak=0;
 return rows.map(row=>{
  cumulative+=row.netPnlUSDT;
  peak=Math.max(peak,cumulative);
  return {at:row.exitAt,netPnlUSDT:row.netPnlUSDT,
   cumulativeNetPnlUSDT:cumulative,drawdown:Math.max(0,peak-cumulative)};
 });
}
