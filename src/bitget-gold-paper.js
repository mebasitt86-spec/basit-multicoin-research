// Independent Bitget XAU sampled-quote paper pilot. Never routes orders.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {ema,atr} from "./indicators.js";
import {metalResearchSignal} from "./metals-research-observer.js";
import {sizeObservedPaperPosition} from "./forward-risk.js";
import {evaluatePaperEntryQuality} from "./entry-quality.js";
const STEP=1800000, FEE=10, SLIP=8, SYMBOL="XAUUSDT";
export const BITGET_GOLD_MAX_CANDLE_LATENESS_MS=12*60*1000;
const seed=()=>({version:1,venue:"BITGET",symbol:SYMBOL,paperOnly:true,realOrders:false,initialCapital:1000,equity:1000,lastBar:null,position:null,trades:[],decisions:[],signals:0});
const finite=Number.isFinite;
export function goldBitgetSignal(b){
 if(!Array.isArray(b)||b.length<80)return null;
 const i=b.length-1,x=b[i],prev=b[i-1],f=ema(b.map(v=>v.close),20),s=ema(b.map(v=>v.close),50),a=atr(b,14)[i];
 if(![f[i],f[i-1],s[i],s[i-3],a].every(finite)||a<=0||a/x.close<.0005||a/x.close>.035||x.high-x.low>2.7*a)return null;
 const trend=metalResearchSignal(SYMBOL,b);if(trend)return trend;
 const hist=b.slice(i-20,i),lo=Math.min(...hist.map(v=>v.low)),hi=Math.max(...hist.map(v=>v.high));
 if(x.low<lo-.05*a&&x.close>lo+.05*a&&x.close>x.open)return {side:1,atr:a,policy:"GOLD_LIQUIDITY_SWEEP"};
 if(x.high>hi+.05*a&&x.close<hi-.05*a&&x.close<x.open)return {side:-1,atr:a,policy:"GOLD_LIQUIDITY_SWEEP"};
 if(f[i]>s[i]&&s[i]>s[i-3]&&prev.low<=f[i-1]+.2*a&&x.close>prev.high+.03*a&&x.close>x.open)return {side:1,atr:a,policy:"GOLD_TREND_PULLBACK"};
 if(f[i]<s[i]&&s[i]<s[i-3]&&prev.high>=f[i-1]-.2*a&&x.close<prev.low-.03*a&&x.close<x.open)return {side:-1,atr:a,policy:"GOLD_TREND_PULLBACK"};
 return null;
}
const validBars=(b,now)=>Array.isArray(b)&&b.length>=80&&b.at(-1).time===Math.floor(now/STEP)*STEP-STEP&&b.every((v,i)=>Number.isSafeInteger(v.time)&&v.time%STEP===0&&[v.open,v.high,v.low,v.close].every(x=>finite(x)&&x>0)&&v.high>=Math.max(v.open,v.close,v.low)&&v.low<=Math.min(v.open,v.close,v.high)&&(!i||v.time-b[i-1].time===STEP));
export function validGoldQuote(q,now){
 const at=Date.parse(q?.quoteAt??"");
 return q?.symbol===SYMBOL&&q?.venue==="BITGET"&&q?.state==="SAMPLE_VERIFIED"&&[q.bid,q.ask,q.bidQty,q.askQty].every(v=>finite(v)&&v>0)&&q.ask>=q.bid&&finite(at)&&at<=now&&now-at<=10000;
}
// Keep the freshest valid book, but never let quote ordering suppress candle processing.
export function freshestValidGoldQuote(current,incoming,now){
 const currentValid=validGoldQuote(current,now)?current:null;
 const incomingValid=validGoldQuote(incoming,now)?incoming:null;
 if(!currentValid)return incomingValid?structuredClone(incomingValid):null;
 if(!incomingValid)return structuredClone(currentValid);
 return structuredClone(Date.parse(incomingValid.quoteAt)>Date.parse(currentValid.quoteAt)
  ?incomingValid:currentValid);
}
const decision=(g,now,reason,detail={})=>{g.decisions.push({at:new Date(now).toISOString(),reason,...detail});g.decisions=g.decisions.slice(-100);};
export function advanceBitgetGold(g,b,q,now,signalFn=goldBitgetSignal){
 if(!validGoldQuote(q,now))return false;
 let changed=false;const spread=10000*(q.ask-q.bid)/((q.ask+q.bid)/2);
 if(g.position){
  const p=g.position,px=p.side===1?q.bid:q.ask,stop=p.side===1?px<=p.stop:px>=p.stop,target=p.side===1?px>=p.target:px<=p.target;
  if((stop||target||now-p.entryAt>=8*3600000)&&(p.side===1?q.bidQty:q.askQty)>=p.qty&&Date.parse(q.quoteAt)>Date.parse(p.entryQuoteAt)){
   const exit=px*(1-p.side*SLIP/10000),net=p.side*p.qty*(exit-p.entry)-p.entryFee-p.qty*exit*FEE/10000;
   g.trades.push({...p,exit,exitAt:now,net,reason:stop?"STOP":target?"TARGET":"TIME",exitQuoteAt:q.quoteAt,exitDisplayedQty:p.side===1?q.bidQty:q.askQty});
   g.equity+=net;g.position=null;decision(g,now,"PAPER_EXIT",{net});changed=true;
  }
 }
 if(!validBars(b,now))return changed;
 const latest=b.at(-1).time;if(g.lastBar===latest)return changed;
 const prior=g.lastBar;g.lastBar=latest;changed=true;
 const lateByMs=now-(latest+STEP);
 if(prior===null||latest-prior!==STEP||lateByMs>BITGET_GOLD_MAX_CANDLE_LATENESS_MS){
  decision(g,now,"BASELINE_OR_MISSED_WINDOW",{priorBarAt:Number.isSafeInteger(prior)?new Date(prior).toISOString():null,
   latestBarAt:new Date(latest).toISOString(),barClosedAt:new Date(latest+STEP).toISOString(),
   lateByMs:Math.max(0,lateByMs),maxLateMs:BITGET_GOLD_MAX_CANDLE_LATENESS_MS});
  return changed;
 }
 const sig=signalFn(b);if(!sig||![-1,1].includes(sig.side)||!finite(sig.atr)||sig.atr<=0){decision(g,now,"NO_SIGNAL");return changed;}
 g.signals++;if(g.position){decision(g,now,"POSITION_OPEN",{policy:sig.policy});return changed;}
 const today=g.trades.filter(t=>new Date(t.exitAt).toISOString().slice(0,10)===new Date(now).toISOString().slice(0,10));
 if(today.length>=5||today.reduce((a,t)=>a+t.net,0)<=-g.initialCapital*.005||today.filter(t=>t.net<0).length>=3){decision(g,now,"DAILY_RISK_LIMIT");return changed;}
 if(spread>3.5){decision(g,now,"WIDE_SPREAD");return changed;}
 const entry=(sig.side===1?q.ask:q.bid)*(1+sig.side*SLIP/10000),dist=1.7*sig.atr;
 const size=sizeObservedPaperPosition({side:sig.side,entry,stopDistance:dist,equity:g.equity,riskPct:.05,maxExposurePct:2,feeBps:FEE,slippageBps:SLIP});
 if(!size){decision(g,now,"SIZE_REJECTED");return changed;}
 // Require at least 1.3R under both ordinary and stressed exit-cost assumptions.
 const quality=evaluatePaperEntryQuality({side:sig.side,entry,qty:size.qty,entryFee:size.entryFee,referenceDistance:3.1*sig.atr,plannedStopLossAtEntryUSDT:size.plannedStopLossAtEntryUSDT,feeBps:FEE,slippageBps:SLIP,referenceKind:"FIXED_TARGET"});
 const stressStopExit=(entry-sig.side*dist)*(1-sig.side*19/10000);
 const stressLoss=sig.side*size.qty*(entry-stressStopExit)+size.entryFee+size.qty*stressStopExit*FEE/10000;
 const stress=evaluatePaperEntryQuality({side:sig.side,entry,qty:size.qty,entryFee:size.entryFee,referenceDistance:3.1*sig.atr,plannedStopLossAtEntryUSDT:stressLoss,feeBps:FEE,slippageBps:19,referenceKind:"FIXED_TARGET"});
 if(!quality.eligible||quality.referenceRewardRisk<1.3||!stress.eligible||stress.referenceRewardRisk<1){decision(g,now,"COST_RISK_REJECTED",{policy:sig.policy,netR:quality.referenceRewardRisk??null,stressR:stress.referenceRewardRisk??null});return changed;}
 if(size.qty>(sig.side===1?q.askQty:q.bidQty)){decision(g,now,"DISPLAYED_DEPTH_TOO_SMALL");return changed;}
 g.position={symbol:SYMBOL,venue:"BITGET",side:sig.side,policy:sig.policy,entry,entryAt:now,entryQuoteAt:q.quoteAt,qty:size.qty,entryFee:size.entryFee,stop:entry-sig.side*dist,target:entry+sig.side*3.1*sig.atr,netR:quality.referenceRewardRisk};
 decision(g,now,"PAPER_ENTRY",{policy:sig.policy,side:sig.side,entry});return changed;
}
export class BitgetGoldPaper {
 constructor(dir){this.file=join(dir,"bitget-xau-paper-v1.json");this.dir=dir;this.state=null;this.quote=null;this.disabled=false;}
 async init(){await mkdir(this.dir,{recursive:true});try{this.state=JSON.parse(await readFile(this.file,"utf8"));}catch(e){if(e.code!=="ENOENT")throw e;this.state=seed();}
 const g=this.state;if(g.version!==1||g.venue!=="BITGET"||g.symbol!==SYMBOL||g.realOrders!==false||g.paperOnly!==true||!finite(g.equity)||g.equity<0||!Array.isArray(g.trades)||!Array.isArray(g.decisions))throw Error("INVALID_BITGET_GOLD_LEDGER");return this;}
 async observe(b,q,now){if(this.disabled||!this.state)return;this.quote=freshestValidGoldQuote(this.quote,q,now);const next=structuredClone(this.state);if(!advanceBitgetGold(next,b,this.quote,now))return;
 try{const tmp=this.file+"."+randomUUID()+".tmp";await writeFile(tmp,JSON.stringify(next),{mode:0o600});await rename(tmp,this.file);this.state=next;}catch(e){this.disabled=true;throw e;}}
 report(now=Date.now()){const g=this.state??seed(),p=g.position,q=this.quote,valid=validGoldQuote(q,now),exit=p&&valid?(p.side===1?q.bid:q.ask)*(1-p.side*SLIP/10000):null,unrealized=p?(exit===null?null:p.side*p.qty*(exit-p.entry)-p.entryFee-p.qty*exit*FEE/10000):0;
 return {...structuredClone(g),asOf:new Date(now).toISOString(),quoteAt:q?.quoteAt??null,quoteSource:q?.source??"BITGET_REST_SAMPLE",bid:valid?q.bid:null,ask:valid?q.ask:null,enabled:!this.disabled&&!!this.state,quoteFresh:valid,exitDepthSufficient:p&&valid?(p.side===1?q.bidQty:q.askQty)>=p.qty:null,unrealizedPnl:unrealized,realizedPnl:g.equity-g.initialCapital,markedEquity:unrealized===null?null:g.equity+unrealized,qualified:false,warning:"Sampled Bitget quotes (not continuous execution); stops may be missed between samples; fees/slippage assumed, no funding, liquidation or real orders. Independent from V4/V5 and Binance."};}
}
