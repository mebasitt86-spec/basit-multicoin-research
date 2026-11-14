// Read-only multi-ledger concentration and quote completeness report.
// These are INDEPENDENT 1000-USDT paper ledgers. Never a funded portfolio.
const clean=(n,d=2)=>Number.isFinite(n)?Math.round(n*10**d)/10**d:null;
export function portfolioRiskRadar(audit,marks,gates,at=Date.now()){
 const positions=Array.isArray(audit?.positions)?audit.positions:[];
 const marked=Array.isArray(marks?.positions)?marks.positions:[];
 const open=positions.length;
 const long=positions.filter(p=>p.side==="LONG").length;
 const short=positions.filter(p=>p.side==="SHORT").length;
 // Join saved positions and marks by BOTH engine and coin. A missing mark is
 // unknown P&L, never implicitly zero. Duplicate or alien marks fail closed.
 const key=p=>String(p?.engine??"")+"|"+String(p?.coin??"");
 const grouped=new Map();
 for(const mark of marked){
  const id=key(mark),rows=grouped.get(id)??[];rows.push(mark);grouped.set(id,rows);
 }
 const known=new Set(positions.map(key));
 const unexpectedMarks=marked.filter(p=>!known.has(key(p)));
 const identities=positions.map(p=>{
  const found=grouped.get(key(p))??[];
  return found.length===1?found[0]:{engine:p.engine,coin:p.coin,
   markStatus:found.length?"DUPLICATE_QUOTE_MARK":"MISSING_QUOTE_MARK"};
 });
 const count=identities.filter(p=>p.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE").length;
 const missing=identities.filter(p=>p.markStatus!=="FRESH_EXECUTABLE_SIDE_ESTIMATE");
 const coverage=open?100*count/open:100;
 const topSide=open?Math.max(long,short)/open*100:null;
 const concentration=open>=6&&topSide>=65;
 const mismatch=!!(audit&&marks)&&(
  positions.length!==marked.length||unexpectedMarks.length>0||
  identities.some(p=>p.markStatus==="MISSING_QUOTE_MARK"||
   p.markStatus==="DUPLICATE_QUOTE_MARK"));
 const engine={};
 for(const name of ["baseline","challenger"]){
  const list=positions.filter(p=>p.engine===name);
  const qualified=identities.filter(p=>p.engine===name&&p.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE");
  const identityProblem=identities.some(p=>p.engine===name&&
   (p.markStatus==="MISSING_QUOTE_MARK"||p.markStatus==="DUPLICATE_QUOTE_MARK"))||
   unexpectedMarks.some(p=>p.engine===name);
  const net=marks?.byEngine?.[name]?.netForMarkedOnlyUSDT;
  engine[name]={open:list.length,marked:qualified.length,unmarked:list.length-qualified.length,
    markedOnlyUnrealizedUSDT:!identityProblem&&qualified.length&&Number.isFinite(net)?clean(net):null,
    grossNotionalAcrossLedgersUSDT:clean(list.reduce((a,p)=>a+(Number.isFinite(p.notionalUSDT)?p.notionalUSDT:0),0)),
    grossRecordedStopLossUSDT:clean(list.reduce((a,p)=>a+(Number.isFinite(p.estimatedRemainingStopLossUSDT)?p.estimatedRemainingStopLossUSDT:0),0)),
    openLong:list.filter(p=>p.side==="LONG").length,openShort:list.filter(p=>p.side==="SHORT").length};
 }
 const unknownReasons={};
 for(const p of missing)unknownReasons[p.markStatus??"UNKNOWN"]=(unknownReasons[p.markStatus??"UNKNOWN"]||0)+1;
 const warnings=[];
 if(mismatch)warnings.push("MARK_COUNT_MISMATCH");
 if(concentration)warnings.push("DIRECTION_CROWDING");
 if(missing.length)warnings.push("PARTIAL_UNREALIZED_COVERAGE");
 if(Number(gates?.blockedTouchCount)>0)warnings.push("TOUCHED_STOP_OR_TARGET_BLOCKED");
 if(Number(gates?.quoteUncertain)>0)warnings.push("STOP_GATE_QUOTE_UNCERTAIN");
 const duplicates=new Map();
 for(const p of positions)duplicates.set(p.coin,(duplicates.get(p.coin)||0)+1);
 const multiLedgerCoins=[...duplicates].filter(([,n])=>n>1).map(([coin,n])=>({coin,count:n}));
 return {mode:"READ_ONLY_INDEPENDENT_PAPER_RISK_RADAR",at:new Date(at).toISOString(),
  paperOnly:true,liveOrders:false,combinedFundedPortfolio:false,
  open,long,short,concentration,majoritySide:long>short?"LONG":short>long?"SHORT":"BALANCED",
  majorityPct:clean(topSide,1),quoteMarked:count,quoteUnmarked:missing.length,
  quoteCoveragePct:clean(coverage,1),partialUnrealized:missing.length>0,
  quoteUnknownByReason:unknownReasons,
  unmatchedProviderMarks:unexpectedMarks.length,
  blockedTouchCount:Number(gates?.blockedTouchCount)||0,
  stopGateUncertain:Number(gates?.quoteUncertain)||0,
  estimatedRecordedStopLossUSDT:clean(positions.reduce((n,p)=>n+(Number.isFinite(p.estimatedRemainingStopLossUSDT)?p.estimatedRemainingStopLossUSDT:0),0)),
  grossNotionalAcrossIndependentLedgersUSDT:clean(positions.reduce((n,p)=>n+(Number.isFinite(p.notionalUSDT)?p.notionalUSDT:0),0)),
  multipleLedgerCoins:multiLedgerCoins,
  engine,warnings,
  disclosure:"Read-only, separate independently funded-in-simulation ledgers; exposures are descriptive, not a single real portfolio. Quoted P&L is only for positions with fresh and sufficiently deep bid/ask. Costs, true futures fills and correlation are not verified."};
}
