// Diagnostic-only combined paper risk view. Two independent simulated ledger sets;
// totals are NOT a single real trading account and never imply broker-level netting.
const n=v=>Number(v),round=(v,d=3)=>Number.isFinite(v)?Math.round(v*10**d)/10**d:null;
const time=v=>{const ms=typeof v==="number"?v:Date.parse(v??"");return Number.isFinite(ms)?ms:0;};
export function buildPaperSystemAudit(baselineState,challengerState,now=Date.now()){
 const positions=[],exits=[],ledgerStats={baseline:{markets:0,closed:0},challenger:{markets:0,closed:0}};
 const push=(engine,coin,book,profile)=>{
  if(!book)return;
  ledgerStats[engine].markets++;
  const trades=Array.isArray(book.trades)?book.trades:[];
  ledgerStats[engine].closed+=trades.length;
  for(const t of trades){
   // Number(null) and Number("") are zero, NOT evidence of a completed flat exit.
   if(t?.netPnl===null||t?.netPnl===undefined||
      (typeof t.netPnl==="string"&&!t.netPnl.trim()))continue;
   const pnl=n(t.netPnl);
   if(!Number.isFinite(pnl)||!t.exitTime)continue;
   exits.push({engine,coin,side:t.side??null,entryTime:t.entryTime??null,
    exitTime:t.exitTime,entryPrice:n(t.entryPrice),exitPrice:n(t.exitPrice),
    netPnl:round(pnl,6),reason:t.reason??"UNSPECIFIED",
    executionSource:t.executionSource??"LEGACY_UNVERIFIED",
    simulated:true,feeAwareRiskSizing:t.feeAwareRiskSizing===true,
    riskBudgetUSDT:t.feeAwareRiskSizing===true&&t.riskBudgetUSDT!=null&&
      String(t.riskBudgetUSDT).trim()!==""&&Number.isFinite(Number(t.riskBudgetUSDT))&&
      Number(t.riskBudgetUSDT)>0?round(Number(t.riskBudgetUSDT),6):null,
    riskBudgetBreachedAtExit:t.feeAwareRiskSizing===true&&
      t.riskBudgetUSDT!=null&&String(t.riskBudgetUSDT).trim()!==""&&
      Number.isFinite(Number(t.riskBudgetUSDT))&&Number(t.riskBudgetUSDT)>0&&
      -pnl>Number(t.riskBudgetUSDT)+0.00000001});
  }
  const p=book.position;
  if(!p)return;
  const side=n(p.side),entry=n(p.entry),qty=n(p.qty),stop=n(p.stop),target=n(p.target);
  const valid=[-1,1].includes(side)&&entry>0&&qty>0&&stop>0&&target>0&&
    [side,entry,qty,stop,target].every(Number.isFinite);
  const dist=valid?side*(entry-stop)*qty:null;
  positions.push({engine,coin,side:side===1?"LONG":side===-1?"SHORT":"INVALID",
   entry:valid?entry:null,stop:valid?stop:null,target:valid?target:null,
   targetActive:p.exitMode!=="atr_trail",trailArmed:!!p.trailActive,
   timeframe:profile?.timeframe??book.timeframe??null,
   strategy:profile?.strategy??null,
   notionalUSDT:valid?round(entry*qty):null,
   estimatedRemainingStopLossUSDT:valid?round(Math.max(0,dist)):null,
   entryAt:p.entryTime??null,valid,
   feeAwareRiskSizing:p.feeAwareRiskSizing===true,
   riskBudgetUSDT:p.feeAwareRiskSizing===true&&p.riskBudgetUSDT!=null&&
     Number.isFinite(Number(p.riskBudgetUSDT))&&Number(p.riskBudgetUSDT)>0?
      round(Number(p.riskBudgetUSDT),6):null,
   plannedStopLossAtEntryUSDT:p.feeAwareRiskSizing===true&&Number.isFinite(Number(p.plannedStopLossAtEntryUSDT))?round(Number(p.plannedStopLossAtEntryUSDT),6):null});
 };
 for(const [coin,profile] of Object.entries(baselineState?.coins??{}))
  if(profile?.enabled===true)push("baseline",coin,baselineState?.paper?.[coin],profile);
 for(const [coin,c] of Object.entries(challengerState?.coins??{}))
  if(baselineState?.coins?.[coin]?.enabled===true)
   push("challenger",coin,c?.book,c?.profile);
 const baselinePositions=positions.filter(p=>p.engine==="baseline");
 const challengerPositions=positions.filter(p=>p.engine==="challenger");
 const short=positions.filter(p=>p.side==="SHORT").length;
 const long=positions.filter(p=>p.side==="LONG").length;
 const invalid=positions.filter(p=>!p.valid).map(p=>p.engine+":"+p.coin);
 const pairs=[];
 for(const bp of baselinePositions){
  const cp=challengerPositions.find(x=>x.coin===bp.coin);
  if(cp&&bp.side!==cp.side)pairs.push({coin:bp.coin,baseline:bp.side,challenger:cp.side});
 }
 const recognized=exits.filter(t=>t.engine==="challenger");
 const matched=recognized.filter(t=>t.executionSource==="BINANCE_SPOT_BEST_BID_ASK").length;
 const fallback=recognized.filter(t=>t.executionSource==="CLOSED_SPOT_OHLC_FALLBACK"||
   /FALLBACK/i.test(t.reason)).length;
 const unverifiable=recognized.length-matched-fallback;
 const result=recognized.reduce((a,t)=>{
  a.netPnl+=t.netPnl;
  if(t.netPnl>0){a.wins++;a.grossWin+=t.netPnl;}
  else if(t.netPnl<0){a.losses++;a.grossLoss+=-t.netPnl;}
  else a.flat++;
  return a;
 },{netPnl:0,wins:0,losses:0,flat:0,grossWin:0,grossLoss:0});
 const riskAssessedExits=exits.filter(t=>t.feeAwareRiskSizing&&t.riskBudgetUSDT!==null);
 // Independently compare saved realized loss with the recorded entry budget.
 // Avoid blindly trusting old/missing precomputed breach flags.
 const riskBudgetBreaches=riskAssessedExits.filter(t=>
  -t.netPnl>t.riskBudgetUSDT+0.00000001).sort((a,b)=>time(a.exitTime)-time(b.exitTime));
 const feeAwareOpen=positions.filter(p=>p.feeAwareRiskSizing).length;
 const legacyOpen=positions.length-feeAwareOpen;
 const grossStopRisk=positions.reduce((a,p)=>a+(p.estimatedRemainingStopLossUSDT??0),0);
 const grossNotional=positions.reduce((a,p)=>a+(p.notionalUSDT??0),0);
 exits.sort((a,b)=>time(b.exitTime)-time(a.exitTime));
 const sampleStatus=recognized.length<30?"INSUFFICIENT_FORWARD_EXIT_SAMPLE":"REQUIRES_OUT_OF_SAMPLE_REVIEW";
 const crowding=positions.length>=6&&Math.max(long,short)/positions.length>=0.65;
 const warnings=[];
 if(crowding)warnings.push("DIRECTION_CROWDING: too many separate PAPER positions share the same trade side; cross-market correlation is unverified.");
 if(pairs.length)warnings.push("OPPOSITE_SAME_COIN: baseline and challenger simulate opposing positions; these separate ledgers do NOT net.");
 if(invalid.length)warnings.push("INVALID_POSITION_LEVELS: inspect saved positions before further promotion.");
 if(recognized.length&&fallback)warnings.push("CANDLE_FALLBACK: simulated closed-candle exits are not verified executable quotes.");
 if(riskBudgetBreaches.length)warnings.push("MODELED_RISK_BUDGET_EXCEEDED: a saved trade exceeded fee-aware stop-level budget, likely a gap or adverse executable quote.");
 if(legacyOpen)warnings.push("LEGACY_OPEN_RISK: older open positions predate fee-aware forward entry sizing and are unchanged; do not infer their stop risk was fee-budgeted.");
 return {asOf:new Date(now).toISOString(),mode:"READ_ONLY_PAPER_SYSTEM_AUDIT",
  liveOrders:false,ledgerSets:ledgerStats,open:positions.length,
  baselineOpen:baselinePositions.length,challengerOpen:challengerPositions.length,
  sides:{long,short},crowding,oppositeSameCoin:pairs,invalidPositions:invalid,
  riskBudgetAudit:{feeAwareOpen,legacyOpen,assessedClosed:riskAssessedExits.length,
    unassessedClosed:exits.length-riskAssessedExits.length,
    riskBreaches:riskBudgetBreaches.length,
    totalExceededUSDT:round(riskBudgetBreaches.reduce((sum,t)=>
      sum+(-t.netPnl-t.riskBudgetUSDT),0),4),
    breachedExits:riskBudgetBreaches.slice(-10).map(t=>({engine:t.engine,coin:t.coin,exitTime:t.exitTime,
      netPnl:t.netPnl,riskBudgetUSDT:t.riskBudgetUSDT,reason:t.reason,
      exceededByUSDT:round(-t.netPnl-t.riskBudgetUSDT,4),
      overBudgetPct:round(100*(-t.netPnl-t.riskBudgetUSDT)/t.riskBudgetUSDT,2)}))},
  totalNotionalAcrossIndependentLedgersUSDT:round(grossNotional,2),
  estimatedStopLossAcrossIndependentLedgersUSDT:round(grossStopRisk,2),
  challengerClosed:{count:recognized.length,quoteDriven:matched,candleFallback:fallback,
   sourceUnverified:unverifiable,netPnl:round(result.netPnl,2),
   wins:result.wins,losses:result.losses,flat:result.flat,
   winRatePct:recognized.length?round(result.wins/recognized.length*100,2):null,
   expectancy:recognized.length?round(result.netPnl/recognized.length,4):null,
   profitFactor:result.grossLoss>0?round(result.grossWin/result.grossLoss,3):null,
   qualification:sampleStatus},
  positions,latestExits:exits.slice(0,45),
  warnings,
  disclosure:"Diagnostics from SAVED independent PAPER ledgers, no funding, borrow, liquidation, guaranteed fills or common funded portfolio. No trades changed."};
}
