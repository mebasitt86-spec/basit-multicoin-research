// Deterministic, read-only attribution of a gold sweep paper candidate.
// Every candle inspected is CLOSED at runtime; never produces or executes orders.
// Mirrors thresholds in goldSweepConfirm without weakening them.
import {goldSweepConfirm} from "./gold-sweep-challenger.js";

const HALF_HOUR=1800000;
const round=(n,p=3)=>Number(n.toFixed(p));
const finite=n=>typeof n==="number"&&Number.isFinite(n);
const val=b=>b&&Number.isSafeInteger(b.t)&&b.t>0&&
 [b.o,b.h,b.l,b.c,b.v].every(finite)&&b.l>0&&b.v>=0&&
 b.h>=Math.max(b.o,b.c)&&b.l<=Math.min(b.o,b.c);

export const GOLD_FUNNEL_STAGES=[
 "UNUSABLE_CANDLES","NO_SWEEP","SWEEP_WICK_REJECTED",
 "NO_CONFIRMATION","ATR_OUTSIDE_RANGE","VOLUME_TOO_LOW",
 "CONFIRMATION_EXTENDED","OPPOSING_STRONG_TREND","QUALIFIED"
];

export function goldRegimeSnapshot(rows) {
 if(!Array.isArray(rows)||rows.length<80||!rows.slice(-80).every(val))return null;
 const i=rows.length-1;
 let ema20=rows[0].c,ema50=ema20;
 for(let j=1;j<=i;j++){
  ema20+=(rows[j].c-ema20)*2/21;
  ema50+=(rows[j].c-ema50)*2/51;
 }
 let atr=0;
 for(let j=i-13;j<=i;j++){
  const b=rows[j],p=rows[j-1];
  atr+=Math.max(b.h-b.l,Math.abs(b.h-p.c),Math.abs(b.l-p.c))/14;
 }
 if(!(atr>0))return null;
 const emaGapAtr=(ema20-ema50)/atr;
 const mode=emaGapAtr <= -1?"STRONG_BEARISH":
  emaGapAtr >= 1?"STRONG_BULLISH":"MIXED_TREND";
 return {mode,emaGapAtr:round(emaGapAtr),atr:round(atr),
  ema20:round(ema20),ema50:round(ema50),
  asOf:new Date(rows[i].t+HALF_HOUR).toISOString(),
  experimental:true,signalPermission:false,
  description:"EMA20-EMA50 difference scaled by 30m ATR; descriptive, not proof of a profitable trade."};
}

export function auditGoldSweepCandidate(rows) {
 if(!Array.isArray(rows)||rows.length<80)return {stage:"UNUSABLE_CANDLES",side:null};
 const i=rows.length-1,b=rows[i],s=rows[i-1],prior=rows.slice(i-17,i-1);
 const last=rows.slice(i-25,i+1);
 if(last.some((v,k)=>!val(v)||(k>0&&v.t-last[k-1].t!==HALF_HOUR)))
  return {stage:"UNUSABLE_CANDLES",side:null};
 const regime=goldRegimeSnapshot(rows);
 const minLow=Math.min(...prior.map(x=>x.l)),
  maxHigh=Math.max(...prior.map(x=>x.h));
 const rawLong=s.l<minLow,rawShort=s.h>maxHigh;
 const base={candleAt:new Date(b.t).toISOString(),side:null,
  regime:regime?.mode??null,
  emaGapATR:regime?.emaGapAtr??null,
  accepted:false,realOrders:false,orderBookObserved:false};
 if(!rawLong&&!rawShort)return {...base,stage:"NO_SWEEP"};
 const range=s.h-s.l;
 if(!(range>0))return {...base,stage:"SWEEP_WICK_REJECTED"};
 const lowerWick=(Math.min(s.o,s.c)-s.l)/range;
 const upperWick=(s.h-Math.max(s.o,s.c))/range;
 const closeLocation=(s.c-s.l)/range;
 const long=rawLong&&lowerWick>=.38&&closeLocation>=.56;
 const short=rawShort&&upperWick>=.38&&closeLocation<=.44;
 const side=long?"LONG":short?"SHORT":rawLong?"LONG":"SHORT";
 const out={...base,side,sweepPrice:round(side==="LONG"?s.l:s.h),
  swingLevel:round(side==="LONG"?minLow:maxHigh),
  rejectionWickPct:round((side==="LONG"?lowerWick:upperWick)*100,2)};
 if(!long&&!short)return {...out,stage:"SWEEP_WICK_REJECTED"};
 const confirmed=long&&b.c>s.h&&b.c>b.o||short&&b.c<s.l&&b.c<b.o;
 if(!confirmed)return {...out,stage:"NO_CONFIRMATION"};
 const currentRegime=regime??goldRegimeSnapshot(rows.slice(-80));
 const atr=currentRegime?.atr??0;
 if(!(atr>0&&atr/b.c*100>=.06&&atr/b.c*100<=1.5))
  return {...out,stage:"ATR_OUTSIDE_RANGE"};
 const average=rows.slice(i-25,i).reduce((t,v)=>t+v.v,0)/25;
 const volumeRatio=average>0?b.v/average:0;
 out.relativeVolume=round(volumeRatio,2);
 if(!(average>0&&volumeRatio>=.8))
  return {...out,stage:"VOLUME_TOO_LOW"};
 const extension=Math.abs(b.c-s.c)/atr;
 out.confirmationExtensionATR=round(extension,2);
 if(extension>2.5)return {...out,stage:"CONFIRMATION_EXTENDED"};
 if(side==="LONG"&&currentRegime.emaGapAtr < -1 ||
    side==="SHORT"&&currentRegime.emaGapAtr > 1)
  return {...out,stage:"OPPOSING_STRONG_TREND"};
 const signal=goldSweepConfirm(rows);
 if(!signal||signal.side!==side)return {...out,stage:"UNUSABLE_CANDLES"};
 return {...out,stage:"QUALIFIED",accepted:true};
}

export function emptyGoldSignalAudit(){
 return {version:1,processed:0,stages:Object.fromEntries(GOLD_FUNNEL_STAGES.map(k=>[k,0])),
  recent:[],latestAt:null};
}

export function recordGoldSignalAudit(existing,attribution) {
 const a=existing?.version===1&&existing.stages&&
  Number.isSafeInteger(existing.processed)&&Array.isArray(existing.recent)?
  structuredClone(existing):emptyGoldSignalAudit();
 const k=GOLD_FUNNEL_STAGES.includes(attribution?.stage)?attribution.stage:"UNUSABLE_CANDLES";
 a.stages[k]=(a.stages[k]??0)+1;
 a.processed++;a.latestAt=attribution?.candleAt??a.latestAt;
 if(k!=="NO_SWEEP"){
  a.recent.push({...attribution,stage:k});
  if(a.recent.length>24)a.recent=a.recent.slice(-24);
 }
 return a;
}

/** Read-only explanation of recent historical bars, NOT past paper fills or a backtest. */
export function reviewRecentGoldCandleFunnel(rows,limit=160) {
 if(!Array.isArray(rows)||rows.length<80)return null;
 const end=rows.length-1,start=Math.max(79,end-Math.max(1,Math.min(300,limit))+1);
 const stages=Object.fromEntries(GOLD_FUNNEL_STAGES.map(k=>[k,0]));
 const recent=[],sides={LONG:0,SHORT:0};
 for(let i=start;i<=end;i++){
  const x=auditGoldSweepCandidate(rows.slice(0,i+1));
  const k=GOLD_FUNNEL_STAGES.includes(x.stage)?x.stage:"UNUSABLE_CANDLES";
  stages[k]++;
  if(x.side)sides[x.side]++;
  if(k!=="NO_SWEEP"&&k!=="UNUSABLE_CANDLES"){
   recent.push(x);
   if(recent.length>12)recent.shift();
  }
 }
 const sample=end-start+1;
 return {source:"CLOSED_HISTORICAL_XAU_30M_CANDLE_RULE_REPLAY_ONLY",
  paperTradesCreated:0,paperOnly:true,realOrders:false,notPerformance:true,
  candles:sample,from:new Date(rows[start].t).toISOString(),
  to:new Date(rows[end].t+HALF_HOUR).toISOString(),
  stages,recent,sides,
  disclaimer:"Explains how saved signal thresholds filter past closed candles; does NOT constitute historical fills, backtested profitability, or the saved ORIGINAL ledger."};
}
