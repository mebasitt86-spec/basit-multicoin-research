// Same-venue Bitget closed-candle metals research. No simulated trade ledger,
// order actions or promotion. First observation is a baseline, not a signal.
import {ema,atr} from "./indicators.js";
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
const SPEC={XAUUSDT:{step:1800000,tf:"30m",name:"GOLD_TREND_CHANNEL",maxBars:16},XAGUSDT:{step:900000,tf:"15m",name:"SILVER_TREND_RECLAIM",maxBars:24}};
const n=Number.isFinite,blank=()=>({last:null,signals:0,missed:0,busy:0,pending:null,resolved:0,unavailable:0,baseNet:0,stressNet:0,baseWins:0,stressWins:0,recent:[]});
const valid=(b,p,now)=>Array.isArray(b)&&b.length>=80&&b.at(-1).time===Math.floor(now/p.step)*p.step-p.step&&b.every((x,i)=>Number.isSafeInteger(x.time)&&x.time%p.step===0&&[x.open,x.high,x.low,x.close].every(v=>n(v)&&v>0)&&n(x.volume)&&x.volume>=0&&x.high>=Math.max(x.open,x.close,x.low)&&x.low<=Math.min(x.open,x.close,x.high)&&(!i||x.time-b[i-1].time===p.step));
export function metalResearchSignal(symbol,b){
 const p=SPEC[symbol];if(!p||b.length<80)return null;
 const c=b.map(x=>x.close),fast=ema(c,20),slow=ema(c,50),vol=atr(b,14),i=b.length-1,x=b[i],prev=b[i-1],a=vol[i];
 if(![fast[i],fast[i-1],slow[i],slow[i-3],a].every(n)||!(a>0)||a/x.close<.0005||a/x.close>.035||x.high-x.low>2.7*a)return null;
 const up=fast[i]>slow[i]&&slow[i]>slow[i-3],down=fast[i]<slow[i]&&slow[i]<slow[i-3],hist=b.slice(i-20,i);
 let side=0;
 if(symbol==="XAUUSDT"){
  if(up&&x.close>Math.max(...hist.map(v=>v.high))+.03*a&&x.close>x.open)side=1;
  if(down&&x.close<Math.min(...hist.map(v=>v.low))-.03*a&&x.close<x.open)side=-1;
 }else{
  if(up&&prev.low<=fast[i-1]+.2*a&&x.close>prev.high+.03*a&&x.close>x.open)side=1;
  if(down&&prev.high>=fast[i-1]-.2*a&&x.close<prev.low-.03*a&&x.close<x.open)side=-1;
 }
 return side?{side,atr:a,policy:p.name}:null;
}
export function metalOutcome(symbol,pending,b,stress=false){
 const p=SPEC[symbol],first=pending.signalAt+p.step,i=b.findIndex(x=>x.time===first);
 if(i<0)return b[0].time>first?{state:"UNAVAILABLE"}:{state:"PENDING"};
 const side=pending.side,slip=(stress?19:8)/10000,fee=.001,entry=b[i].open*(1+side*slip),dist=1.7*pending.atr;
 const stop=entry-side*dist,target=entry+side*3.1*pending.atr;
 if(!(stop>0&&target>0&&dist>0))return {state:"UNAVAILABLE"};
 // Fixed reference notional, not a contract-size or leverage model.
 const qty=20/entry;
 for(let j=i;j<Math.min(b.length,i+p.maxBars);j++){
  const x=b[j],hitStop=side===1?x.low<=stop:x.high>=stop,hitTarget=side===1?x.high>=target:x.low<=target;
  let ref,reason;if(hitStop){ref=side===1?Math.min(stop,x.open):Math.max(stop,x.open);reason="STOP";}else if(hitTarget){ref=target;reason="TARGET";}else if(j===i+p.maxBars-1){ref=x.close;reason="TIME";}
  if(reason){const exit=ref*(1-side*slip),net=side*qty*(exit-entry)-fee*qty*(entry+exit);return {state:"RESOLVED",net,reason,at:x.time+p.step};}
 }
 return {state:"PENDING"};
}
export function advanceMetalResearch(symbol,r,b,now,signalFn=metalResearchSignal){
 const p=SPEC[symbol];if(!p||!valid(b,p,now))throw Error("INVALID_METAL_CANDLES");
 const latest=b.at(-1).time;if(r.last===null){r.last=latest;return;}if(latest<=r.last)return;
 r.missed+=Math.max(0,(latest-r.last)/p.step-1);r.last=latest;
 if(r.pending){
  const a=r.pending.base??metalOutcome(symbol,r.pending,b),s=r.pending.stress??metalOutcome(symbol,r.pending,b,true);
  if(a.state!=="PENDING")r.pending.base=a;if(s.state!=="PENDING")r.pending.stress=s;
  if(a.state!=="PENDING"&&s.state!=="PENDING"){
   if(a.state==="RESOLVED"&&s.state==="RESOLVED"){r.resolved++;r.baseNet+=a.net;r.stressNet+=s.net;if(a.net>0)r.baseWins++;if(s.net>0)r.stressWins++;}
   else r.unavailable++;
   r.recent=[...r.recent,r.pending].slice(-20);r.pending=null;
  }
 }
 const sig=signalFn(symbol,b);if(!sig||![-1,1].includes(sig.side)||!n(sig.atr)||sig.atr<=0)return;
 r.signals++;if(r.pending){r.busy++;return;}r.pending={signalAt:latest,observedAt:now,...sig,base:null,stress:null};
}
export class MetalsResearchObserver{
 constructor(dir){this.dir=dir;this.file=join(dir,"bitget-metals-research-v1.json");this.state=null;this.errors={};}
 async init(){
  await mkdir(this.dir,{recursive:true});let d;try{d=JSON.parse(await readFile(this.file,"utf8"));}catch(e){if(e.code!=="ENOENT")throw e;}
  if(d){if(d.mode!=="BITGET_METALS_FORWARD_RESEARCH_ONLY"||d.version!==1||!Object.keys(SPEC).every(k=>{const r=d.rows?.[k];return r&&Array.isArray(r.recent)&&[r.signals,r.resolved,r.missed,r.busy,r.unavailable].every(v=>Number.isSafeInteger(v)&&v>=0)&&[r.baseNet,r.stressNet].every(n)&&(r.last===null||Number.isSafeInteger(r.last));}))throw Error("INVALID_METALS_RESEARCH_STATE");this.state=d;}
  else this.state={version:1,mode:"BITGET_METALS_FORWARD_RESEARCH_ONLY",startedAt:new Date().toISOString(),rows:Object.fromEntries(Object.keys(SPEC).map(k=>[k,blank()]))};
  return this;
 }
 async observe(samples){
  if(!this.state)return;const next=structuredClone(this.state);let changed=false;
  for(const [symbol,v] of Object.entries(samples??{})){
   if(!SPEC[symbol])continue;
   try{const r=structuredClone(next.rows[symbol]),last=r.last;advanceMetalResearch(symbol,r,v.bars,v.now);next.rows[symbol]=r;delete this.errors[symbol];changed ||= last!==r.last;}catch(e){this.errors[symbol]=String(e?.message??e).slice(0,100);}
  }
  if(changed){const tmp=this.file+"."+randomUUID()+".tmp";await writeFile(tmp,JSON.stringify(next),{mode:0o600});await rename(tmp,this.file);this.state=next;}
 }
 report(now=Date.now()){
  return {mode:"BITGET_METALS_FORWARD_RESEARCH_ONLY",asOf:new Date(now).toISOString(),startedAt:this.state?.startedAt??null,rows:Object.entries(SPEC).map(([symbol,p])=>{const r=this.state?.rows[symbol];return {symbol,timeframe:p.tf,policy:p.name,state:this.errors[symbol]?"ERROR":r?.last===Math.floor(now/p.step)*p.step-p.step?"CURRENT":r?.last!=null?"LAGGING":"INITIALIZING",error:this.errors[symbol]??null,signals:r?.signals??null,pending:r?.pending??null,resolved:r?.resolved??null,baseNet:r?.baseNet??null,stressNet:r?.stressNet??null,baseWins:r?.baseWins??null,stressWins:r?.stressWins??null,missed:r?.missed??null,unavailable:r?.unavailable??null};}),paperEntriesCreated:false,realOrders:false,qualified:false,warning:"New hypotheses only. Same-venue Bitget completed market candles, counterfactual next-open fills, fixed 20 USDT reference notional, modeled 36/58 bps round-trip costs, no contract multiplier, funding, leverage or executable depth."};
 }
}
