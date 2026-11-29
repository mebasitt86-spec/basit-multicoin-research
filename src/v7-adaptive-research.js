// V7 prospective adaptive research. No order routing, paper wallet or promotion.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {ema,atr} from "./indicators.js";
import {fetchCandles,validateCandles} from "./market.js";
import {sizeObservedPaperPosition} from "./forward-risk.js";
import {evaluatePaperEntryQuality} from "./entry-quality.js";
export const V7_COINS=Object.freeze(["BTC","ETH","SOL","DOGE","NIGHT","LTC","ETC","FIL"]);
const STEP=1800000,HORIZON=12,finite=Number.isFinite;
const expected=now=>Math.floor(now/STEP)*STEP-STEP;
const policies=["TREND_PULLBACK","RANGE_SWEEP","VOLUME_BREAKOUT"];
export function adaptiveSignal(b){
 const i=b.length-1;if(i<79)return {regime:"WARMUP",signal:null};
 const x=b[i],prev=b[i-1],c=b.map(v=>v.close),fast=ema(c,20),slow=ema(c,50),a=atr(b,14)[i];
 if(![fast[i],slow[i],slow[i-4],a].every(finite)||a<=0)return {regime:"INVALID",signal:null};
 const v=a/x.close,sep=(fast[i]-slow[i])/a,slope=(slow[i]-slow[i-4])/a;
 if(v<.001||v>.035||x.high-x.low>2.8*a)return {regime:v<.001?"QUIET":"VOLATILE",signal:null};
 const hist=b.slice(i-20,i),hi=Math.max(...hist.map(t=>t.high)),lo=Math.min(...hist.map(t=>t.low));
 const meanVol=hist.reduce((s,t)=>s+t.volume,0)/hist.length,vr=meanVol>0?x.volume/meanVol:0;
 if(vr<=0)return {regime:"NO_VOLUME",signal:null};
 const up=sep>.35&&slope>.08,down=sep<-.35&&slope<-.08,range=Math.abs(sep)<.55&&Math.abs(slope)<.2;
 const regime=up?"UPTREND":down?"DOWNTREND":range?"RANGE":"TRANSITION";
 let side=0,policy=null;
 if(vr>=1.5&&up&&x.close>hi+.03*a&&x.close>x.open){side=1;policy="VOLUME_BREAKOUT";}
 else if(vr>=1.5&&down&&x.close<lo-.03*a&&x.close<x.open){side=-1;policy="VOLUME_BREAKOUT";}
 else if(up&&prev.low<=fast[i-1]+.2*a&&x.close>prev.high+.03*a&&x.close>x.open){side=1;policy="TREND_PULLBACK";}
 else if(down&&prev.high>=fast[i-1]-.2*a&&x.close<prev.low-.03*a&&x.close<x.open){side=-1;policy="TREND_PULLBACK";}
 else if(range&&x.low<lo-.05*a&&x.close>lo+.05*a&&x.close>x.open){side=1;policy="RANGE_SWEEP";}
 else if(range&&x.high>hi+.05*a&&x.close<hi-.05*a&&x.close<x.open){side=-1;policy="RANGE_SWEEP";}
 return {regime,signal:side?{side,policy,atr:a,regime,volumeRatio:vr}:null};
}
const metrics=()=>({n:0,wins:0,losses:0,net:0,gain:0,loss:0,peak:0,maxDrawdown:0});
const cohort=()=>({matched:0,rejected:0,unavailable:0,fixed:metrics(),trailing:metrics(),stressFixed:metrics(),stressTrailing:metrics(),partialMatched:0,partialFixed:metrics(),partial:metrics(),stressPartialFixed:metrics(),stressPartial:metrics()});
const row=()=>({last:null,regime:"INITIALIZING",signals:0,missed:0,busy:0,pending:null,cohorts:Object.fromEntries(policies.map(p=>[p,cohort()]))});
const seed=()=>({version:1,mode:"V7_ADAPTIVE_RESEARCH_ONLY",startedAt:new Date().toISOString(),rows:Object.fromEntries(V7_COINS.map(c=>[c,row()]))});
function validated(b,now){validateCandles(b,"30m");if(b.length<100||b.some(x=>x.time%STEP!==0)||b.at(-1).time!==expected(now))throw Error("V7_STALE_OR_INCOMPLETE");}
// Same next-open reference and size for each exit method within a cost scenario.
// Trailing updates only after a completed bar, effective on the following bar.
export function compareV7Exit(p,b,stress=false,trailing=false){
 const partial=trailing==="PARTIAL";if(partial)trailing=false;
 const ix=b.findIndex(x=>x.time===p.signalAt+STEP);
 if(ix<0)return {state:b[0].time>p.signalAt+STEP?"UNAVAILABLE":"PENDING"};
 const side=p.side,slipBps=stress?19:8,slip=slipBps/10000,fee=.001,entry=b[ix].open*(1+side*slip),dist=1.7*p.atr,targetDist=3.1*p.atr;
 const size=sizeObservedPaperPosition({side,entry,stopDistance:dist,equity:1000,riskPct:.05,maxExposurePct:2,feeBps:10,slippageBps:slipBps});
 if(!size)return {state:"REJECTED"};
 const q=evaluatePaperEntryQuality({side,entry,qty:size.qty,entryFee:size.entryFee,referenceDistance:targetDist,plannedStopLossAtEntryUSDT:size.plannedStopLossAtEntryUSDT,feeBps:10,slippageBps:slipBps,referenceKind:"FIXED_TARGET"});
 if(!q.eligible||q.referenceRewardRisk<1.3)return {state:"REJECTED"};
 let stop=entry-side*dist,remaining=size.qty,netPartial=0,partialTaken=false;const target=entry+side*targetDist,firstTarget=entry+side*dist;
 if(!(stop>0&&target>0))return {state:"REJECTED"};
 for(let j=ix;j<Math.min(ix+HORIZON,b.length);j++){
  const x=b[j];let ref,reason;
  if(side===1?x.low<=stop:x.high>=stop){ref=side===1?Math.min(stop,x.open):Math.max(stop,x.open);reason="STOP";}
  else if(partial&&!partialTaken&&(side===1?x.high>=firstTarget:x.low<=firstTarget)){
   // Stop-first; partial and final target cannot both fill in the same candle.
   const qty=size.qty/2,exit=firstTarget*(1-side*slip);
   netPartial+=side*qty*(exit-entry)-qty*exit*fee;remaining-=qty;partialTaken=true;
   if(j===ix+HORIZON-1){ref=x.close;reason="TIME";}
   // Move remaining stop only for the following bar, to modeled cost breakeven.
   else{const be=(entry*(1+side*fee))/(1-side*fee)/(1-side*slip);stop=side===1?Math.max(stop,be):Math.min(stop,be);continue;}
  }
  else if(!trailing&&(side===1?x.high>=target:x.low<=target)){ref=target;reason="TARGET";}
  else if(j===ix+HORIZON-1){ref=x.close;reason="TIME";}
  if(reason){const exit=ref*(1-side*slip),net=netPartial+side*remaining*(exit-entry)-size.entryFee-remaining*exit*fee;return {state:"RESOLVED",net,reason,entry,exit,at:x.time+STEP};}
  if(trailing&&side*(x.close-entry)>=1.2*dist){const next=x.close-side*1.4*p.atr;stop=side===1?Math.max(stop,next):Math.min(stop,next);}
 }
 return {state:"PENDING"};
}
function account(m,x){m.n++;m.net+=x.net;if(x.net>0){m.wins++;m.gain+=x.net;}if(x.net<0){m.losses++;m.loss-=x.net;}m.peak=Math.max(m.peak,m.net);m.maxDrawdown=Math.max(m.maxDrawdown,m.peak-m.net);}
export function advanceV7(r,b,now,model=adaptiveSignal){
 validated(b,now);const latest=b.at(-1).time;
 if(r.last===null){r.last=latest;r.regime=model(b).regime;return;}
 if(latest<=r.last)return;
 r.missed+=Math.max(0,(latest-r.last)/STEP-1);r.last=latest;
 if(r.pending){const p=r.pending,keys=["fixed","trailing","stressFixed","stressTrailing",...(p.partialEnabled?["partial","stressPartial"]:[])];
  for(const k of keys)if(!p[k]){const x=compareV7Exit(p,b,k.startsWith("stress"),k.toLowerCase().endsWith("partial")?"PARTIAL":k.toLowerCase().endsWith("trailing"));if(x.state!=="PENDING")p[k]=x;}
  if(keys.every(k=>p[k])){const c=r.cohorts[p.policy];if(keys.every(k=>p[k].state==="RESOLVED")){c.matched++;for(const k of ["fixed","trailing","stressFixed","stressTrailing"])account(c[k],p[k]);if(p.partialEnabled){c.partialMatched++;account(c.partialFixed,p.fixed);account(c.partial,p.partial);account(c.stressPartialFixed,p.stressFixed);account(c.stressPartial,p.stressPartial);}}else if(keys.some(k=>p[k].state==="UNAVAILABLE"))c.unavailable++;else c.rejected++;r.pending=null;}
 }
 const d=model(b);r.regime=d.regime;const s=d.signal;
 if(!s||!policies.includes(s.policy)||![-1,1].includes(s.side)||!finite(s.atr)||s.atr<=0)return;
 r.signals++;if(r.pending){r.busy++;return;}
 // Only accept a promptly observed close. Next-open is a hypothetical reference, not an executable or observed fill.
 if(now-(latest+STEP)>120000){r.missed++;return;}
 r.pending={...s,signalAt:latest,observedAt:now,partialEnabled:true};
}
const validMetric=m=>m&&["n","wins","losses","net","gain","loss","peak","maxDrawdown"].every(k=>finite(m[k]))&&m.n>=0&&m.wins>=0&&m.losses>=0&&m.wins+m.losses<=m.n;
const summary=m=>({...m,profitFactor:m.loss>0?m.gain/m.loss:null,expectancy:m.n?m.net/m.n:null,winRate:m.n?100*m.wins/m.n:null});
export class V7AdaptiveResearch{
 constructor(dir,{clock=Date.now,fetcher=fetchCandles}={}){this.dir=dir;this.file=join(dir,"v7-adaptive-research-v1.json");this.clock=clock;this.fetcher=fetcher;this.state=null;this.errors={};this.busy=false;}
 async init(){await mkdir(this.dir,{recursive:true});try{this.state=JSON.parse(await readFile(this.file,"utf8"));}catch(e){if(e.code!=="ENOENT")throw e;this.state=seed();}
  const d=this.state;if(d.version!==1||d.mode!=="V7_ADAPTIVE_RESEARCH_ONLY"||!V7_COINS.every(c=>{const r=d.rows?.[c];return r&&(r.last===null||Number.isSafeInteger(r.last))&&["signals","missed","busy"].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0)&&policies.every(p=>{const v=r.cohorts?.[p];return v&&["matched","rejected","unavailable"].every(k=>Number.isSafeInteger(v[k])&&v[k]>=0)&&["fixed","trailing","stressFixed","stressTrailing"].every(k=>validMetric(v[k])&&v[k].n===v.matched);});}))throw Error("INVALID_V7_STATE");for(const r of Object.values(d.rows))for(const c of Object.values(r.cohorts)){if(!Object.hasOwn(c,"partialMatched")){c.partialMatched=0;for(const k of ["partialFixed","partial","stressPartialFixed","stressPartial"])c[k]=metrics();}if(!Number.isSafeInteger(c.partialMatched)||c.partialMatched<0||c.partialMatched>c.matched||!["partialFixed","partial","stressPartialFixed","stressPartial"].every(k=>validMetric(c[k])&&c[k].n===c.partialMatched))throw Error("INVALID_V7_PARTIAL_STATE");}return this;}
 async scan(){if(this.busy||!this.state)return;this.busy=true;try{const now=this.clock(),next=structuredClone(this.state),due=V7_COINS.filter(c=>next.rows[c].last!==expected(now));if(!due.length)return;
  for(let i=0;i<due.length;i+=2)await Promise.all(due.slice(i,i+2).map(async c=>{try{const b=await this.fetcher(c,"30m",300,{now,noCache:true}),r=structuredClone(next.rows[c]);advanceV7(r,b,this.clock());next.rows[c]=r;delete this.errors[c];}catch(e){this.errors[c]=String(e?.message??e).slice(0,120);}}));
  const tmp=this.file+"."+randomUUID()+".tmp";await writeFile(tmp,JSON.stringify(next),{mode:0o600});await rename(tmp,this.file);this.state=next;
 }finally{this.busy=false;}}
 report(now=this.clock()){const rows=V7_COINS.map(coin=>{const r=this.state?.rows[coin];return {coin,state:this.errors[coin]?"ERROR":r?.last===expected(now)?"CURRENT":"LAGGING",error:this.errors[coin]??null,regime:r?.regime??null,signals:r?.signals??0,missed:r?.missed??0,busy:r?.busy??0,pending:r?.pending?{policy:r.pending.policy,side:r.pending.side}:null,cohorts:policies.map(policy=>{const c=r?.cohorts[policy]??cohort();return {policy,matched:c.matched,rejected:c.rejected,unavailable:c.unavailable,partialMatched:c.partialMatched,...Object.fromEntries(["fixed","trailing","stressFixed","stressTrailing","partialFixed","partial","stressPartialFixed","stressPartial"].map(k=>[k,summary(c[k])]))};})};});
 return {mode:"V7_ADAPTIVE_RESEARCH_ONLY",asOf:new Date(now).toISOString(),startedAt:this.state?.startedAt??null,markets:rows.length,current:rows.filter(r=>r.state==="CURRENT").length,signals:rows.reduce((a,r)=>a+r.signals,0),rows,qualified:false,paperEntriesCreated:false,realOrders:false,automaticPromotion:false,warning:"Hypothetical matched next-open reference outcomes; only windows observed within 120s of close. Not actual observed fills. Same 12-bar horizon, 36/58 bps costs, stop first; new partial cohort uses 50% at 1R and next-bar cost-breakeven stop; earlier cohorts unchanged; no funding, borrow, executable depth or portfolio simulation."};}
}
