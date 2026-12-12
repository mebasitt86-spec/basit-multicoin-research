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
 const targetR=Number.isFinite(profile.targetR)&&profile.targetR>0?profile.targetR:null;
 const projection=targetR!==null?referenceClose+side*Math.abs(referenceClose-stop)*targetR:
  referenceClose+side*profile.targetAtr*a;
 const edge=side===1?Math.max(...hist.map(b=>b.high)):Math.min(...hist.map(b=>b.low));
 const priorEdgeAhead=side*(edge-referenceClose)>0;
 const edgeCapsTarget=priorEdgeAhead&&(side===1?edge<projection:edge>projection);
 const target=edgeCapsTarget?edge:projection;
 if(!(stop>0&&target>0&&side*(referenceClose-stop)>0&&side*(target-referenceClose)>0))return null;
 return {revision:V4_ANCHORED_ENTRY,side,signalAt:x.time,observedAt,referenceClose,stop,target,
  retestLevel:decision.retestLevel,atr:a,maxChase:.15*a,targetKind:edgeCapsTarget?(targetR!==null?"PRIOR_RANGE_EDGE_CAPPED_BY_2R":"PRIOR_RANGE_EDGE_CAPPED_BY_ATR"):(targetR!==null?"MEASURED_2R_RISK_PROJECTION":"MEASURED_ATR_PROJECTION"),targetR,invalidatedAt:null};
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
