// Independent Bitget XAU sampled-quote paper pilot. Never routes orders.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {ema,atr} from "./indicators.js";
import {metalResearchSignal} from "./metals-research-observer.js";
import {sizeObservedPaperPosition} from "./forward-risk.js";
import {evaluatePaperEntryQuality} from "./entry-quality.js";
const STEP=1800000, HOUR=3600000, FEE=10, SLIP=8, SYMBOL="XAUUSDT";
export const BITGET_GOLD_H1_ENGINE="XAU_BITGET_H1_FORWARD_CHALLENGER";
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
const validBars=(b,now,step=STEP)=>Array.isArray(b)&&b.length>=80&&b.at(-1).time===Math.floor(now/step)*step-step&&b.every((v,i)=>Number.isSafeInteger(v.time)&&v.time%step===0&&[v.open,v.high,v.low,v.close].every(x=>finite(x)&&x>0)&&v.high>=Math.max(v.open,v.close,v.low)&&v.low<=Math.min(v.open,v.close,v.high)&&(!i||v.time-b[i-1].time===step));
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
const numeric=x=>x!==null&&x!==undefined&&String(x).trim()!==""?Number(x):NaN;
export function parseGoldInstrument(row,now){
 if(row?.symbol!==SYMBOL||row.category!=="USDT-FUTURES"||row.baseCoin!=="XAU"||
    row.quoteCoin!=="USDT"||row.type!=="perpetual"||row.status!=="online"||
    row.symbolType!=="metal"||row.instrumentType!=="metal")return null;
 const minQty=numeric(row.minOrderQty),step=numeric(row.quantityMultiplier),
  minNotional=numeric(row.minOrderAmount),maxQty=numeric(row.maxOrderQty),
  precision=numeric(row.quantityPrecision),pricePrecision=numeric(row.pricePrecision),
  priceStep=numeric(row.priceMultiplier),fundInterval=numeric(row.fundInterval),
  makerFeeRate=numeric(row.makerFeeRate),takerFeeRate=numeric(row.takerFeeRate),
  feeRateUpRatio=numeric(row.feeRateUpRatio),maxMarketOrderQty=numeric(row.maxMarketOrderQty);
 if(![minQty,step,minNotional,maxQty,fundInterval,makerFeeRate,takerFeeRate,feeRateUpRatio,maxMarketOrderQty,priceStep].every(Number.isFinite)||
    !(minQty>0&&step>0&&minNotional>=0&&maxQty>=minQty&&fundInterval>0&&makerFeeRate>=0&&takerFeeRate>=0&&
      feeRateUpRatio>=0&&maxMarketOrderQty>=minQty&&priceStep>0)||
    !Number.isInteger(precision)||precision<0||precision>12||
    !Number.isInteger(pricePrecision)||pricePrecision<0||pricePrecision>12||
    !Number.isSafeInteger(now))return null;
 return {symbol:SYMBOL,venue:"BITGET",category:row.category,baseCoin:row.baseCoin,quoteCoin:row.quoteCoin,
  symbolType:row.symbolType,instrumentType:row.instrumentType,type:row.type,status:row.status,
  minQty,step,minNotional,maxQty,maxMarketOrderQty,precision,pricePrecision,priceStep,
  fundInterval,makerFeeRate,takerFeeRate,feeRateUpRatio,checkedAt:now};
}
export function validGoldInstrument(meta,now){
 return meta?.symbol===SYMBOL&&meta.venue==="BITGET"&&meta.category==="USDT-FUTURES"&&
  meta.baseCoin==="XAU"&&meta.quoteCoin==="USDT"&&meta.type==="perpetual"&&meta.status==="online"&&
  [meta.minQty,meta.step,meta.minNotional,meta.maxQty,meta.fundInterval].every(Number.isFinite)&&
  meta.minQty>0&&meta.step>0&&meta.minNotional>=0&&meta.maxQty>=meta.minQty&&meta.fundInterval>0&&
  Number.isSafeInteger(meta.checkedAt)&&now>=meta.checkedAt&&now-meta.checkedAt<=6*3600000;
}
export async function fetchGoldInstrument({fetcher=fetch,clock=Date.now}={}){
 const url=new URL("https://api.bitget.com/api/v3/market/instruments");
 url.searchParams.set("category","USDT-FUTURES");url.searchParams.set("symbol",SYMBOL);
 const r=await fetcher(url,{signal:AbortSignal.timeout(10000),headers:{Accept:"application/json"}});
 if(!r.ok)throw Error("GOLD_INSTRUMENT_HTTP_"+r.status);
 const j=await r.json(),rows=j?.code==="00000"&&Array.isArray(j.data)?
  j.data.filter(x=>x.symbol===SYMBOL&&x.category==="USDT-FUTURES"):[];
 const meta=rows.length===1?parseGoldInstrument(rows[0],clock()):null;
 if(!meta)throw Error("GOLD_INSTRUMENT_UNVERIFIED");
 return meta;
}
const decision=(g,now,reason,detail={})=>{g.decisions.push({at:new Date(now).toISOString(),reason,...detail});g.decisions=g.decisions.slice(-100);};
export function advanceBitgetGold(g,b,q,now,signalFn=goldBitgetSignal,instrument=null,requireInstrumentRules=false,step=STEP){
 if(![STEP,HOUR].includes(step))throw Error("BITGET_GOLD_UNSUPPORTED_TIMEFRAME");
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
 if(!validBars(b,now,step))return changed;
 const latest=b.at(-1).time;if(g.lastBar===latest)return changed;
 const prior=g.lastBar;g.lastBar=latest;changed=true;
 const lateByMs=now-(latest+step);
 if(prior===null||latest-prior!==step||lateByMs>BITGET_GOLD_MAX_CANDLE_LATENESS_MS){
  decision(g,now,"BASELINE_OR_MISSED_WINDOW",{priorBarAt:Number.isSafeInteger(prior)?new Date(prior).toISOString():null,
   latestBarAt:new Date(latest).toISOString(),barClosedAt:new Date(latest+step).toISOString(),
   lateByMs:Math.max(0,lateByMs),maxLateMs:BITGET_GOLD_MAX_CANDLE_LATENESS_MS});
  return changed;
 }
 const sig=signalFn(b);if(!sig||![-1,1].includes(sig.side)||!finite(sig.atr)||sig.atr<=0){decision(g,now,"NO_SIGNAL");return changed;}
 g.signals++;if(g.position){decision(g,now,"POSITION_OPEN",{policy:sig.policy});return changed;}
 if(requireInstrumentRules&&!validGoldInstrument(instrument,now)){
  decision(g,now,"INSTRUMENT_UNVERIFIED");return changed;
 }
 const today=g.trades.filter(t=>new Date(t.exitAt).toISOString().slice(0,10)===new Date(now).toISOString().slice(0,10));
 if(today.length>=5||today.reduce((a,t)=>a+t.net,0)<=-g.initialCapital*.005||today.filter(t=>t.net<0).length>=3){decision(g,now,"DAILY_RISK_LIMIT");return changed;}
 if(spread>3.5){decision(g,now,"WIDE_SPREAD");return changed;}
 const entry=(sig.side===1?q.ask:q.bid)*(1+sig.side*SLIP/10000),dist=1.7*sig.atr;
 const rawSize=sizeObservedPaperPosition({side:sig.side,entry,stopDistance:dist,equity:g.equity,
  riskPct:.10,maxExposurePct:5,feeBps:FEE,slippageBps:SLIP});
 if(!rawSize){decision(g,now,"SIZE_REJECTED");return changed;}
 let size=rawSize;
 if(requireInstrumentRules){
  const steps=Math.floor((rawSize.qty+1e-10)/instrument.step);
  const qty=Number((steps*instrument.step).toFixed(instrument.precision));
  if(!finite(qty)||qty<instrument.minQty-1e-10){
   decision(g,now,"BELOW_MINIMUM_CONTRACT_QUANTITY",{minimumQty:instrument.minQty,step:instrument.step,maximumRiskSizedQty:rawSize.qty});
   return changed;
  }
  const notional=qty*entry,entryFee=notional*FEE/10000;
  const plannedStopLossAtEntryUSDT=qty*rawSize.stopLossPerUnit;
  if(qty>instrument.maxQty+1e-10||notional>rawSize.maxExposureUSDT+1e-8||
     plannedStopLossAtEntryUSDT>rawSize.effectiveRiskBudgetUSDT+1e-8){
   decision(g,now,"CONTRACT_SIZE_EXCEEDS_RISK_CAP",{qty,notional,plannedStopLossAtEntryUSDT,
    maxExposureUSDT:rawSize.maxExposureUSDT,effectiveRiskBudgetUSDT:rawSize.effectiveRiskBudgetUSDT});
   return changed;
  }
  if(notional<instrument.minNotional-1e-8){
   decision(g,now,"BELOW_MINIMUM_CONTRACT_NOTIONAL",{notional,minimumNotional:instrument.minNotional});
   return changed;
  }
  size={...rawSize,qty,notional,entryFee,plannedStopLossAtEntryUSDT,
   plannedStopLossPct:100*plannedStopLossAtEntryUSDT/g.equity,contractQuantityRounded:true};
 }
 // Risk remains capped at 0.10% of paper equity; 5% is a notional ceiling to fit
 // Bitget's verified 0.01 XAU minimum lot, not borrowed leverage.
 // Require at least 1.3R under both ordinary and stressed exit-cost assumptions.
 const quality=evaluatePaperEntryQuality({side:sig.side,entry,qty:size.qty,entryFee:size.entryFee,referenceDistance:3.1*sig.atr,plannedStopLossAtEntryUSDT:size.plannedStopLossAtEntryUSDT,feeBps:FEE,slippageBps:SLIP,referenceKind:"FIXED_TARGET"});
 const stressStopExit=(entry-sig.side*dist)*(1-sig.side*19/10000);
 const stressLoss=sig.side*size.qty*(entry-stressStopExit)+size.entryFee+size.qty*stressStopExit*FEE/10000;
 const stress=evaluatePaperEntryQuality({side:sig.side,entry,qty:size.qty,entryFee:size.entryFee,referenceDistance:3.1*sig.atr,plannedStopLossAtEntryUSDT:stressLoss,feeBps:FEE,slippageBps:19,referenceKind:"FIXED_TARGET"});
 if(!quality.eligible||quality.referenceRewardRisk<1.3||!stress.eligible||stress.referenceRewardRisk<1){decision(g,now,"COST_RISK_REJECTED",{policy:sig.policy,netR:quality.referenceRewardRisk??null,stressR:stress.referenceRewardRisk??null});return changed;}
 if(size.qty>(sig.side===1?q.askQty:q.bidQty)){decision(g,now,"DISPLAYED_DEPTH_TOO_SMALL");return changed;}
 g.position={symbol:SYMBOL,venue:"BITGET",side:sig.side,policy:sig.policy,entry,entryAt:now,entryQuoteAt:q.quoteAt,qty:size.qty,entryFee:size.entryFee,stop:entry-sig.side*dist,target:entry+sig.side*3.1*sig.atr,netR:quality.referenceRewardRisk,
  ...(requireInstrumentRules?{contractRules:{minQty:instrument.minQty,step:instrument.step,minNotional:instrument.minNotional,
    quantityPrecision:instrument.precision,maxQty:instrument.maxQty,fundInterval:instrument.fundInterval}}:{})};
 decision(g,now,"PAPER_ENTRY",{policy:sig.policy,side:sig.side,entry});return changed;
}
export class BitgetGoldPaper {
 constructor(dir,{timeframe="30m"}={}){
  if(!["30m","1h"].includes(timeframe))throw Error("BITGET_GOLD_UNSUPPORTED_TIMEFRAME");
  this.timeframe=timeframe;this.step=timeframe==="1h"?HOUR:STEP;
  this.file=join(dir,timeframe==="1h"?"bitget-xau-h1-forward-v1.json":"bitget-xau-paper-v1.json");this.dir=dir;this.state=null;this.quote=null;this.disabled=false;
  this.instrument=null;this.instrumentError=null;this.instrumentBusy=false;}
 async init(){await mkdir(this.dir,{recursive:true});try{this.state=JSON.parse(await readFile(this.file,"utf8"));}catch(e){if(e.code!=="ENOENT")throw e;this.state=seed();if(this.timeframe==="1h")Object.assign(this.state,{timeframe:"1h",engine:BITGET_GOLD_H1_ENGINE,researchOnly:true,qualified:false,autoPromotion:false});}
 const g=this.state;
 if(this.timeframe==="1h"&&(g.timeframe!=="1h"||g.engine!==BITGET_GOLD_H1_ENGINE||g.researchOnly!==true||g.autoPromotion!==false||g.qualified!==false)||this.timeframe==="30m"&&g.timeframe==="1h")throw Error("INVALID_BITGET_GOLD_TIMEFRAME_LEDGER");if(g.version!==1||g.venue!=="BITGET"||g.symbol!==SYMBOL||g.realOrders!==false||g.paperOnly!==true||!finite(g.equity)||g.equity<0||!Array.isArray(g.trades)||!Array.isArray(g.decisions))throw Error("INVALID_BITGET_GOLD_LEDGER");return this;}
 async refreshInstrument(){
  if(this.instrumentBusy)return;
  this.instrumentBusy=true;
  try{this.instrument=await fetchGoldInstrument();this.instrumentError=null;}
  catch(e){this.instrument=null;this.instrumentError=String(e?.message??e).slice(0,120);}
  finally{this.instrumentBusy=false;}
 }
 async observe(b,q,now){if(this.disabled||!this.state)return;this.quote=freshestValidGoldQuote(this.quote,q,now);const next=structuredClone(this.state);
  if(!advanceBitgetGold(next,b,this.quote,now,goldBitgetSignal,this.instrument,true,this.step))return;
 try{const tmp=this.file+"."+randomUUID()+".tmp";await writeFile(tmp,JSON.stringify(next),{mode:0o600});await rename(tmp,this.file);this.state=next;}catch(e){this.disabled=true;throw e;}}
 report(now=Date.now()){const g=this.state??seed(),p=g.position,q=this.quote,valid=validGoldQuote(q,now),exit=p&&valid?(p.side===1?q.bid:q.ask)*(1-p.side*SLIP/10000):null,unrealized=p?(exit===null?null:p.side*p.qty*(exit-p.entry)-p.entryFee-p.qty*exit*FEE/10000):0;
 return {...structuredClone(g),asOf:new Date(now).toISOString(),quoteAt:q?.quoteAt??null,quoteSource:q?.source??"BITGET_REST_SAMPLE",bid:valid?q.bid:null,ask:valid?q.ask:null,enabled:!this.disabled&&!!this.state,quoteFresh:valid,exitDepthSufficient:p&&valid?(p.side===1?q.bidQty:q.askQty)>=p.qty:null,unrealizedPnl:unrealized,realizedPnl:g.equity-g.initialCapital,markedEquity:unrealized===null?null:g.equity+unrealized,
  instrument:this.instrument,instrumentError:this.instrumentError,instrumentReady:validGoldInstrument(this.instrument,now),
  qualified:false,warning:"Sampled Bitget quotes (not continuous execution); stops may be missed between samples; fees/slippage assumed, no funding, liquidation or real orders. Independent from V4/V5 and Binance."};}
}
