// Independent V5 replacement: fade a failed 1h range breakout, not every
// losing direction. Fixed pre-entry structural invalidation and target.
import {atr,ema} from "./indicators.js";
import {validateCandles} from "./market.js";
export const V5_RECLAIM_REVISION="V5_RANGE_RECLAIM_20261201";
export const V5_RECLAIM_RISK={riskPct:.05,maxExposurePct:2.5};
const STEP=3600000;
export function v5RangeReclaimSignals(bars){
 validateCandles(bars,"1h");
 const side=Array(bars.length).fill(0),policies=Array(bars.length).fill("");
 const none=reason=>({side,policies,decision:{reason}});
 if(bars.length<80)return none("WARMUP");
 const i=bars.length-1,x=bars[i],a=atr(bars,14)[i-1],closes=bars.map(b=>b.close),f=ema(closes,20),s=ema(closes,50);
 if(!(a>0&&a/x.close>=.001&&a/x.close<=.07&&x.high-x.low<=3*a))return none("VOLATILITY");
 const h=bars.slice(i-16,i),hi=Math.max(...h.map(b=>b.high)),lo=Math.min(...h.map(b=>b.low)),width=hi-lo,median=h.map(b=>b.volume).sort((a,b)=>a-b)[8];
 // A range setup, not a fade of an established directional expansion.
 if(!(width>=2*a&&width<=10*a&&Math.abs(f[i-1]-s[i-1])<=1.5*a&&median>0&&x.volume>=.8*median&&x.volume<=4*median))return none("RANGE_OR_VOLUME");
 const range=x.high-x.low;
 const long=x.low<lo-.05*a&&x.close>lo+.05*a&&x.close>x.open&&(x.close-x.low)/range>=.65&&x.close<=lo+width*.35;
 const short=x.high>hi+.05*a&&x.close<hi-.05*a&&x.close<x.open&&(x.high-x.close)/range>=.65&&x.close>=hi-width*.35;
 if(long===short)return none("WAIT_FAILED_BREAKOUT");
 const dir=long?1:-1,stop=long?x.low-.15*a:x.high+.15*a,target=long?hi:lo;
 if(!(stop>0&&target>0&&dir*(x.close-stop)>0&&dir*(target-x.close)>0))return none("INVALID_STRUCTURE");
 side[i]=dir;policies[i]="V5_RANGE_RECLAIM_"+(long?"LONG":"SHORT");
 return {side,policies,decision:{reason:"CONFIRMED_FAILED_BREAKOUT",side:dir,referenceClose:x.close,stop,target,atr:a,maxChase:.15*a,rangeWidth:width}};
}
export function v5ReclaimPlan(model,book,now){
 const d=model?.decision;
 if(!d||d.reason!=="CONFIRMED_FAILED_BREAKOUT"||d.side!==book.pendingSignal||!Number.isSafeInteger(book.pendingSignalTime)||now<book.pendingSignalTime+STEP)return null;
 return {revision:V5_RECLAIM_REVISION,side:d.side,signalAt:book.pendingSignalTime,observedAt:now,referenceClose:d.referenceClose,stop:d.stop,target:d.target,atr:d.atr,maxChase:d.maxChase,targetKind:"OPPOSITE_PRIOR_RANGE_EDGE",invalidatedAt:null};
}
export function v5ReclaimCohorts(books,at){
 const all=Object.values(books).flatMap(b=>b?.trades??[]).filter(t=>Number.isFinite(t.netPnl));
 return {revision:V5_RECLAIM_REVISION,activatedAt:new Date(at).toISOString(),cohorts:["PRIOR","RECLAIM"].map(name=>{const rows=all.filter(t=>(t.entryPlan?.revision===V5_RECLAIM_REVISION)===(name==="RECLAIM")),gain=rows.reduce((s,t)=>s+Math.max(0,t.netPnl),0),loss=rows.reduce((s,t)=>s+Math.max(0,-t.netPnl),0);return {name,closed:rows.length,wins:rows.filter(t=>t.netPnl>0).length,netUSDT:gain-loss,profitFactor:loss?gain/loss:null};}),provenProfitable:false};
}
