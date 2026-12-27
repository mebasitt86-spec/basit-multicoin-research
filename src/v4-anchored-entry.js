// Fixed structural plan for a newly confirmed V4 retest. A pending price
// does not slide stop or target with each quote. No modification of open trades.
export const V4_ANCHORED_ENTRY="V4_ANCHORED_RETEST_20261201";
export const V8_ANCHORED_ENTRY="V8_MARKET_RETEST_ANCHORED_20261209";
const finite=Number.isFinite;
export function v4AnchoredEntryPlan(bars,decision,book,profile,observedAt){
 const x=bars?.at(-1),setup=bars?.at(-2),side=book?.pendingSignal,a=book?.pendingSignalAtr;
 if(!x||!setup||![-1,1].includes(side)||!decision?.retestConfirmed||decision.side!==side||
    book.pendingSignalTime!==x.time||setup.time+1800000!==x.time||
    !Number.isSafeInteger(observedAt)||observedAt<x.time+1800000||
    ![a,x.close,x.low,x.high,setup.low,setup.high,decision.retestLevel,profile.targetAtr].every(finite)||!(a>0&&x.close>0&&profile.targetAtr>0))return null;
 const hist=bars.slice(-22,-2);
 if(hist.length!==20||hist.some(b=>![b.low,b.high].every(finite)||b.low<=0||b.high<b.low))return null;
 const referenceClose=x.close,stop=side===1?Math.min(x.low,setup.low)-.15*a:Math.max(x.high,setup.high)+.15*a;
 const projection=referenceClose+side*profile.targetAtr*a;
 const edge=side===1?Math.max(...hist.map(b=>b.high)):Math.min(...hist.map(b=>b.low));
 const priorEdgeAhead=side*(edge-referenceClose)>0;
 const target=priorEdgeAhead?(side===1?Math.min(projection,edge):Math.max(projection,edge)):projection;
 if(!(stop>0&&target>0&&side*(referenceClose-stop)>0&&side*(target-referenceClose)>0))return null;
 return {revision:V4_ANCHORED_ENTRY,side,signalAt:x.time,observedAt,referenceClose,stop,target,
  retestLevel:decision.retestLevel,retestHigh:x.high,retestLow:x.low,atr:a,maxChase:.15*a,targetKind:priorEdgeAhead?"PRIOR_RANGE_EDGE_CAPPED_BY_ATR":"MEASURED_ATR_PROJECTION",invalidatedAt:null};
}
export function validateAnchoredPlan(p,side,signalAt,interval=1800000){
 return !!(p&&(((p.revision===V4_ANCHORED_ENTRY||p.revision===V8_ANCHORED_ENTRY)&&interval===1800000)||(p.revision==="V5_RANGE_RECLAIM_20261201"&&interval===3600000))&&p.side===side&&p.signalAt===signalAt&&Number.isSafeInteger(p.observedAt)&&p.observedAt>=signalAt+interval&&[p.referenceClose,p.stop,p.target,p.atr,p.maxChase].every(finite)&&p.referenceClose>0&&p.stop>0&&p.target>0&&p.atr>0&&p.maxChase>=0&&side*(p.referenceClose-p.stop)>0&&side*(p.target-p.referenceClose)>0);
}
export function anchoredEntryCohorts(books,activatedAt){
 const rows=Object.values(books??{}).flatMap(b=>b?.trades??[]).filter(t=>finite(t.netPnl));
 return {revision:V4_ANCHORED_ENTRY,activatedAt:new Date(activatedAt).toISOString(),
  cohorts:["PRIOR","ANCHORED"].map(name=>{
   const a=rows.filter(t=>(t.entryPlan?.revision===V4_ANCHORED_ENTRY)===(name==="ANCHORED")),gain=a.reduce((s,t)=>s+Math.max(0,t.netPnl),0),loss=a.reduce((s,t)=>s+Math.max(0,-t.netPnl),0);
   return {name,closed:a.length,wins:a.filter(t=>t.netPnl>0).length,netUSDT:gain-loss,profitFactor:loss>0?gain/loss:null,expectancy:a.length?(gain-loss)/a.length:null};
  }),provenProfitable:false,existingPositionsUnchanged:true};
}

// Observational evidence only: no quote admission, sizing, or exit rule uses it.
// Legacy pending plans lack high/low; keep that classification unknown.
export function v4ObservedAnchorEvidence(plan,quote,now,position=null){
 if(!plan||![-1,1].includes(plan.side)||![plan.stop,plan.target,plan.referenceClose,plan.atr,
    plan.signalAt,plan.observedAt,quote?.bid,quote?.ask,quote?.receivedAt,now].every(finite))return null;
 const short=plan.side===-1,entrySide=short?quote.bid:quote.ask,exitSide=short?quote.ask:quote.bid;
 const level=finite(plan.retestLevel)?plan.retestLevel:null;
 const edge=short?plan.retestHigh:plan.retestLow,known=finite(edge)&&level!==null;
 const stopCrossed=short?exitSide>=plan.stop:exitSide<=plan.stop;
 const targetCrossed=short?exitSide<=plan.target:exitSide>=plan.target;
 return {revision:"V4_OBSERVED_ANCHOR_EVIDENCE_20261227",paperOnly:true,changesEntryRules:false,
  signalAt:plan.signalAt,observedAt:plan.observedAt,quoteAt:quote.receivedAt,checkedAt:now,
  bid:quote.bid,ask:quote.ask,quoteAgeMs:now-quote.receivedAt,delayMs:quote.receivedAt-plan.observedAt,
  spreadBps:finite(quote.spreadBps)?quote.spreadBps:null,referenceClose:plan.referenceClose,
  stop:plan.stop,target:plan.target,atr:plan.atr,retestLevel:level,
  retestHigh:finite(plan.retestHigh)?plan.retestHigh:null,retestLow:finite(plan.retestLow)?plan.retestLow:null,
  entrySideQuote:entrySide,exitSideQuote:exitSide,
  retestStructurePass:known?(short?entrySide<=Math.min(edge,level):entrySide>=Math.max(edge,level)):null,
  terminalCross:stopCrossed?"STOP_CROSSED":targetCrossed?"TARGET_CROSSED":null,
  modeledEntry:finite(position?.entry)?position.entry:null,
  modeledNetReferenceR:finite(position?.entryQuality?.referenceRewardRisk)?position.entryQuality.referenceRewardRisk:null,
  minimumNetReferenceR:finite(position?.defensiveMinimumNetReferenceR)?position.defensiveMinimumNetReferenceR:null};
}
