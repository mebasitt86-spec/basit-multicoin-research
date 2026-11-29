// Independent research scanner. Never imports or writes a paper trading book.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {validateCandles} from "./market.js";
import {activeRegimeV4Signals} from "./active-regime-v4-signals.js";
import {v5ExpansionSignals} from "./v5-1h-expansion-research.js";
import {sizeObservedPaperPosition} from "./forward-risk.js";
import {evaluatePaperEntryQuality} from "./entry-quality.js";
export const EXPANSION_COINS=Object.freeze(["TAO","FET","INJ","SEI","RENDER","WIF","JUP","PENDLE","ONDO","ENA","WLD","TIA","APT","STX"]);
const profile=(coin,tf,model,side=-1)=>Object.freeze({id:coin+"_"+tf+(side===1?"_LONG":""),coin,tf,model,side,step:{"15m":900000,"30m":1800000,"1h":3600000}[tf],maxBars:tf==="1h"?48:tf==="15m"?16:32,stopAtr:model==="V5"?1.8:1.7,targetAtr:model==="V5"?3.4:3.1,minR:model==="V5"?1.2:1.3});
export const EXPANSION_PROFILES=Object.freeze([...EXPANSION_COINS.map(c=>profile(c,"30m","V4")), ...["TAO","FET"].map(c=>profile(c,"1h","V5")), ...["UNI","FIL","AAVE","ICP"].map(c=>profile(c,"15m","V4")), ...["NIGHT","LTC"].map(c=>profile(c,"30m","V4",1))]);
const finite=Number.isFinite;
const blank=()=>({lastClosedAt:null,signals:0,skippedBusy:0,missedWindows:0,pending:null,recent:[],base:{n:0,wins:0,losses:0,net:0,gain:0,loss:0,rejected:0},stress:{n:0,wins:0,losses:0,net:0,gain:0,loss:0,rejected:0},unavailable:0});
const expected=(p,now)=>Math.floor(now/p.step)*p.step-p.step;
export async function fetchExpansionBars(p,now,fetcher=fetch){
 if(!EXPANSION_PROFILES.includes(p))throw Error("UNAPPROVED_PROFILE");
 const url=new URL("https://data-api.binance.vision/api/v3/klines");
 for(const [k,v] of Object.entries({symbol:p.coin+"USDT",interval:p.tf,limit:500,endTime:expected(p,now)+p.step-1}))url.searchParams.set(k,String(v));
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),12000);
 try{
  const r=await fetcher(url,{signal:ctl.signal,headers:{Accept:"application/json"}});
  if(!r.ok)throw Error("BINANCE_HTTP_"+r.status);
  const rows=await r.json();if(!Array.isArray(rows))throw Error("INVALID_KLINES");
  const b=rows.map(x=>({time:Number(x[0]),open:Number(x[1]),high:Number(x[2]),low:Number(x[3]),close:Number(x[4]),volume:Number(x[5])}));
  validateExpansionBars(p,b,now);return b;
 }finally{clearTimeout(timer);}
}
export function validateExpansionBars(p,b,now){
 validateCandles(b,p.tf);
 if(b.length<250||b.some(x=>x.time%p.step!==0)||b.at(-1).time!==expected(p,now))throw Error("STALE_OR_INCOMPLETE_CANDLES");
}
// Only evaluate after future completed candles exist. No actual fills.
export function expansionOutcome(p,pending,bars,stress){
 const first=pending.signalAt+p.step,ix=bars.findIndex(b=>b.time===first);
 if(ix<0)return bars[0].time>first?{state:"UNAVAILABLE"}:{state:"PENDING"};
 const side=p.side??-1,slipBps=stress?19:8,slip=slipBps/10000,fee=.001,entry=bars[ix].open*(1+side*slip),dist=p.stopAtr*pending.atr;
 const size=sizeObservedPaperPosition({side,entry,stopDistance:dist,equity:1000,riskPct:.05,maxExposurePct:2,feeBps:10,slippageBps:slipBps});
 if(!size)return {state:"REJECTED"};
 const quality=evaluatePaperEntryQuality({side,entry,qty:size.qty,entryFee:size.entryFee,referenceDistance:p.targetAtr*pending.atr,plannedStopLossAtEntryUSDT:size.plannedStopLossAtEntryUSDT,feeBps:10,slippageBps:slipBps,referenceKind:"FIXED_TARGET"});
 if(!quality.eligible||quality.referenceRewardRisk<p.minR)return {state:"REJECTED"};
 const stop=entry-side*dist,target=entry+side*p.targetAtr*pending.atr;
 if(!(target>0))return {state:"REJECTED"};
 for(let i=ix;i<Math.min(ix+p.maxBars,bars.length);i++){
  const b=bars[i];let ref,reason;
  if(side===1?b.low<=stop:b.high>=stop){ref=side===1?Math.min(stop,b.open):Math.max(stop,b.open);reason="STOP";}
  else if(side===1?b.high>=target:b.low<=target){ref=target;reason="TARGET";}
  else if(i===ix+p.maxBars-1){ref=b.close;reason="TIME";}
  if(reason){const exit=ref*(1-side*slip),net=side*size.qty*(exit-entry)-size.entryFee-size.qty*exit*fee;
   return {state:"RESOLVED",reason,net,entry,exit,at:b.time+p.step};}
 }
 return {state:"PENDING"};
}
function account(s,x){
 if(x.state==="REJECTED"){s.rejected++;return;}
 if(x.state!=="RESOLVED")return;
 s.n++;s.net+=x.net;if(x.net>0){s.wins++;s.gain+=x.net;}else if(x.net<0){s.losses++;s.loss-=x.net;}
}
export function advanceExpansion(p,row,bars,now,signalModel=null,contextAt=null){
 validateExpansionBars(p,bars,now);
 const latest=bars.at(-1).time;
 if(row.lastClosedAt===null){row.lastClosedAt=latest;return;} // baseline, never backfill
 if(latest<=row.lastClosedAt)return;
 const missed=(latest-row.lastClosedAt)/p.step-1;row.missedWindows+=Math.max(0,missed);row.lastClosedAt=latest;
 if(row.pending){
  const outcomes=["base","stress"].map(k=>row.pending[k]??expansionOutcome(p,row.pending,bars,k==="stress"));
  for(let i=0;i<2;i++){const k=i?"stress":"base";if(!row.pending[k]&&outcomes[i].state!=="PENDING"){row.pending[k]=outcomes[i];account(row[k],outcomes[i]);}}
  if(outcomes.every(x=>x.state!=="PENDING")){
   if(outcomes.some(x=>x.state==="UNAVAILABLE"))row.unavailable++;
   row.recent=[...row.recent,row.pending].slice(-20);row.pending=null;
  }
 }
 const sig=signalModel?signalModel(bars):p.model==="V5"?v5ExpansionSignals(bars):activeRegimeV4Signals(bars);
 const side=(sig.side??sig.signals).at(-1),policy=sig.policies.at(-1),a=sig.atr.at(-1);
 if(side!==(p.side??-1)||typeof policy!=="string"||!policy||!finite(a)||a<=0)return;
 row.signals++;
 if(row.pending){row.skippedBusy++;return;}
 const context=typeof contextAt==="function"?contextAt(p.coin+"USDT",latest+p.step):null;
 row.pending={signalAt:latest,observedAt:now,policy,atr:a,base:null,stress:null,context};
}
// Retained outcomes only; no retrospective joining or strategy promotion.
export function summarizeContextOutcomes(recent){
 const rows=Array.isArray(recent)?recent:[],cohorts={};let matched=0,missing=0;
 for(const x of rows){
  const c=x.context,cutoff=Date.parse(c?.cutoff??""),at=Date.parse(c?.at??"");
  if(!c||c.state!=="CURRENT"||!Number.isFinite(cutoff)||!Number.isFinite(at)||at>cutoff||cutoff-at>330000||cutoff>x.observedAt){missing++;continue;}
  matched++;
  const key=(c.fundingRatePct<0?"NEG_FUNDING":c.fundingRatePct>0?"POS_FUNDING":"ZERO_FUNDING")+" / "+c.interpretation;
  const v=cohorts[key]??{n:0,baseN:0,baseNet:0,stressN:0,stressNet:0};
  v.n++;for(const k of ["base","stress"])if(x[k]?.state==="RESOLVED"&&Number.isFinite(x[k].net)){v[k+"N"]++;v[k+"Net"]+=x[k].net;}cohorts[key]=v;
 }
 return {retained:rows.length,matched,missing,cohorts,qualified:false};
}
export class ExpansionObserver{
 constructor(dir,{clock=Date.now,fetcher=fetch,contextAt=null}={}){this.dir=dir;this.file=join(dir,"expansion-observer-v1.json");this.clock=clock;this.fetcher=fetcher;this.contextAt=contextAt;this.state=null;this.busy=false;this.errors={};}
 async init(){
  await mkdir(this.dir,{recursive:true});
  let data;try{data=JSON.parse(await readFile(this.file,"utf8"));}catch(e){if(e.code!=="ENOENT")throw e;}
  if(data){
   if(data.version!==1||data.mode!=="EXPANSION_SIGNAL_RESEARCH_ONLY"||!data.rows||!EXPANSION_PROFILES.every(p=>{const r=data.rows[p.id];if(!r&&p.side===1&&!Object.hasOwn(data.rows,p.id))return true;return r&&Array.isArray(r.recent)&&r.base&&r.stress&&[r.signals,r.skippedBusy,r.missedWindows,r.unavailable].every(x=>Number.isSafeInteger(x)&&x>=0)&&(r.lastClosedAt===null||Number.isSafeInteger(r.lastClosedAt));}))throw Error("INVALID_EXPANSION_RESEARCH_FILE");
   this.state=data;
   for(const p of EXPANSION_PROFILES)if(!this.state.rows[p.id])this.state.rows[p.id]=blank();
  }else this.state={version:1,mode:"EXPANSION_SIGNAL_RESEARCH_ONLY",startedAt:new Date(this.clock()).toISOString(),rows:Object.fromEntries(EXPANSION_PROFILES.map(p=>[p.id,blank()]))};
  return this;
 }
 async scan(){
  if(this.busy||!this.state)return;this.busy=true;
  try{
   const now=this.clock(),next=structuredClone(this.state);
   const due=EXPANSION_PROFILES.filter(p=>next.rows[p.id].lastClosedAt!==expected(p,now));
   if(!due.length)return;
   for(let i=0;i<due.length;i+=3)await Promise.all(due.slice(i,i+3).map(async p=>{
    try{const bars=await fetchExpansionBars(p,now,this.fetcher),row=structuredClone(next.rows[p.id]);advanceExpansion(p,row,bars,now,null,this.contextAt);next.rows[p.id]=row;delete this.errors[p.id];}
    catch(e){this.errors[p.id]=String(e?.message??e).slice(0,120);}
   }));
   const tmp=this.file+"."+randomUUID()+".tmp";await writeFile(tmp,JSON.stringify(next),{mode:0o600});await rename(tmp,this.file);this.state=next;
  }finally{this.busy=false;}
 }
 report(now=this.clock()){
  const rows=EXPANSION_PROFILES.map(p=>{const r=this.state?.rows[p.id];return {coin:p.coin,tf:p.tf,model:p.model,side:p.side===1?"LONG":"SHORT",id:p.id,state:this.errors[p.id]?"ERROR":r?.lastClosedAt===expected(p,now)?"CURRENT":r?.lastClosedAt!=null?"LAGGING":"INITIALIZING",error:this.errors[p.id]??null,lastClosedAt:r?.lastClosedAt==null?null:new Date(r.lastClosedAt+p.step).toISOString(),signals:r?.signals??null,skippedBusy:r?.skippedBusy??null,missedWindows:r?.missedWindows??null,pending:r?.pending??null,base:r?.base??null,stress:r?.stress??null,unavailable:r?.unavailable??null,contextOutcomes:summarizeContextOutcomes(r?.recent)};});
  return {mode:"EXPANSION_SIGNAL_RESEARCH_ONLY",asOf:new Date(now).toISOString(),startedAt:this.state?.startedAt??null,additionalCoins:EXPANSION_COINS.length,profiles:rows.length,current:rows.filter(r=>r.state==="CURRENT").length,errors:rows.filter(r=>r.state==="ERROR").length,signals:rows.reduce((a,r)=>a+(r.signals??0),0),rows,realOrders:false,paperEntriesCreated:false,qualified:false,automaticPromotion:false,warning:"Prospective closed-candle hypothetical observations only, separate from V4/V5 PnL. Fixed $1000 reference, 0.05% risk, 2% notional cap, 36/58 bps modeled round trip costs, no funding or depth."};
 }
}
