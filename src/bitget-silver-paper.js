// Isolated XAGUSDT forward paper wallet. No real orders, no leverage.
// Silver continuation hypothesis: compression break, successful retest and
// relative movement versus contemporaneous completed gold 30-minute bars.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {atr,ema} from "./indicators.js";
import {sizeObservedPaperPosition} from "./forward-risk.js";
const SYMBOL="XAGUSDT",STEP=900000,HOUR=3600000,FEE=10,SLIP=8,STRESS=19;
const finite=Number.isFinite,positive=x=>finite(x)&&x>0;
const numeric=x=>x!==null&&x!==undefined&&String(x).trim()!==""?Number(x):NaN;
function validBars(b,step,now,n=80){
 return Array.isArray(b)&&b.length>=n&&b.at(-1).time===Math.floor(now/step)*step-step&&b.every((x,i)=>Number.isSafeInteger(x.time)&&x.time%step===0&&(!i||x.time-b[i-1].time===step)&&[x.open,x.high,x.low,x.close].every(positive)&&x.high>=Math.max(x.open,x.close,x.low)&&x.low<=Math.min(x.open,x.close,x.high)&&finite(x.volume)&&x.volume>=0);
}
export function silverRotationSignal(s,g,now){
 if(!validBars(s,STEP,now)||!validBars(g,2*STEP,now))return {reason:"MISSING_ALIGNED_METAL_CANDLES"};
 const i=s.length-1,x=s[i],p=s[i-1],a=atr(s,14)[i-2],f=ema(s.map(v=>v.close),20),slow=ema(s.map(v=>v.close),50);
 if(!positive(a)||a/x.close<.0005||a/x.close>.035||[p,x].some(v=>v.high-v.low>3*a))return {reason:"VOLATILITY"};
 // Use only gold bars fully closed at the SILVER decision boundary.
 const end=x.time+STEP,closedGold=g.filter(v=>v.time+2*STEP<=end),gold=closedGold.at(-1);
 const goldOld=closedGold.at(-9),silverAt=t=>s.find(v=>v.time+STEP===t)?.close;
 const rs0=silverAt(goldOld?.time+2*STEP),rs1=silverAt(gold?.time+2*STEP);
 if(![gold?.close,goldOld?.close,rs0,rs1].every(positive))return {reason:"RELATIVE_CONTEXT_UNAVAILABLE"};
 const relative=Math.log(rs1/rs0)-Math.log(gold.close/goldOld.close),goldMove=Math.log(gold.close/goldOld.close);
 const hist=s.slice(i-13,i-1),hi=Math.max(...hist.map(v=>v.high)),lo=Math.min(...hist.map(v=>v.low)),width=hi-lo;
 const avg=hist.reduce((n,v)=>n+v.volume,0)/hist.length;
 const evidence={relativePct:100*Math.expm1(relative),goldMovePct:100*Math.expm1(goldMove),rangeAtr:width/a,volumeRatio:avg>0?p.volume/avg:null};
 if(!(width>0&&width<=4*a&&avg>0&&p.volume>=1.2*avg&&p.volume<=4*avg&&x.volume>=.5*avg))return {reason:"COMPRESSION_OR_VOLUME",evidence};
 const long=f[i]>slow[i]&&slow[i]>slow[i-3]&&relative>0&&p.close>hi+.05*a&&p.close>p.open&&x.low<=hi+.25*a&&x.low>=hi-.4*a&&x.close>hi+.05*a&&x.close>x.open&&x.close<=hi+.9*a;
 const short=f[i]<slow[i]&&slow[i]<slow[i-3]&&relative<0&&p.close<lo-.05*a&&p.close<p.open&&x.high>=lo-.25*a&&x.high<=lo+.4*a&&x.close<lo-.05*a&&x.close<x.open&&x.close>=lo-.9*a;
 if(!long&&!short)return {reason:"WAIT_RELATIVE_BREAKOUT_RETEST",evidence};
 const side=long?1:-1,level=long?hi:lo;
 // Measured range projection, not claimed observed future resistance.
 const stop=long?Math.min(x.low,level-.45*a)-.15*a:Math.max(x.high,level+.45*a)+.15*a,target=level+side*width;
 if(side*(x.close-stop)<=0||side*(target-x.close)<=0)return {reason:"INVALID_STRUCTURAL_LEVELS",evidence};
 return {reason:"SIGNAL",side,policy:"SILVER_GOLD_RELATIVE_RETEST",atr:a,stop,target,reference:x.close,evidence};
}
export function parseSilverInstrument(row,now){
 if(row?.symbol!==SYMBOL||row.category!=="USDT-FUTURES"||row.quoteCoin!=="USDT"||row.type!=="perpetual"||row.status!=="online")return null;
 const minQty=numeric(row.minOrderQty),step=numeric(row.quantityMultiplier),minNotional=numeric(row.minOrderAmount),fundInterval=numeric(row.fundInterval),precision=numeric(row.quantityPrecision);
 if(![minQty,step].every(positive)||!finite(minNotional)||minNotional<0||!positive(fundInterval)||!Number.isInteger(precision)||precision<0||precision>12||!Number.isSafeInteger(now))return null;
 return {symbol:SYMBOL,category:row.category,minQty,step,minNotional,fundInterval,precision,checkedAt:now,baseCoin:row.baseCoin??null};
}
export async function fetchSilverInstrument({fetcher=fetch,clock=Date.now}={}){
 const url=new URL("https://api.bitget.com/api/v3/market/instruments");url.searchParams.set("category","USDT-FUTURES");url.searchParams.set("symbol",SYMBOL);
 const r=await fetcher(url,{signal:AbortSignal.timeout(10000),headers:{Accept:"application/json"}});if(!r.ok)throw Error("SILVER_INSTRUMENT_HTTP_"+r.status);
 const j=await r.json(),rows=j?.code==="00000"&&Array.isArray(j.data)?j.data.filter(x=>x.symbol===SYMBOL&&x.category==="USDT-FUTURES"):[];
 const meta=rows.length===1?parseSilverInstrument(rows[0],clock()):null;if(!meta)throw Error("SILVER_INSTRUMENT_UNVERIFIED");return meta;
}
const seed=now=>({version:1,symbol:SYMBOL,venue:"BITGET",paperOnly:true,realOrders:false,startedAt:now,initialCapital:1000,equity:1000,lastBar:null,pending:null,position:null,trades:[],decisions:[],signals:0});
const fresh=(q,now)=>q?.symbol===SYMBOL&&q.venue==="BITGET"&&q.source==="BITGET_PUBLIC_WEBSOCKET"&&[q.bid,q.ask,q.bidQty,q.askQty].every(positive)&&q.ask>=q.bid&&Number.isSafeInteger(q.receivedAt)&&q.receivedAt<=now&&now-q.receivedAt<=1500&&finite(Date.parse(q.quoteAt))&&Date.parse(q.quoteAt)<=now&&now-Date.parse(q.quoteAt)<=3000;
const pnl=(side,qty,entry,exit,fee)=>side*qty*(exit-entry)-qty*(entry+exit)*fee/10000;
const decision=(d,now,reason,extra={})=>{d.decisions=[...d.decisions,{at:new Date(now).toISOString(),reason,...extra}].slice(-100);};
export function advanceSilver(d,s,g,q,meta,now,signalFn=silverRotationSignal,contextAt=()=>null){
 let changed=false;
 if(validBars(s,STEP,now)&&s.at(-1).time!==d.lastBar){
  const latest=s.at(-1).time,old=d.lastBar;d.lastBar=latest;changed=true;
  if(old===null||latest-old!==STEP||latest+STEP<=d.startedAt||now-latest-STEP>180000)decision(d,now,"BASELINE_OR_MISSED_WINDOW");
  else{
   const sig=signalFn(s,g,now);
   if(!sig.side)decision(d,now,sig.reason,{evidence:sig.evidence??null});
   else {d.signals++;if(d.position||d.pending)decision(d,now,"BUSY");
    else {d.pending={...sig,signalAt:latest,observedAt:now,expiresAt:Math.min(latest+2*STEP,now+300000),derivativesAtClose:contextAt(SYMBOL,latest+STEP)};decision(d,now,"WAIT_PRICE_ZONE",{policy:sig.policy,evidence:sig.evidence});}}
  }
 }
 if(d.pending&&now>=d.pending.expiresAt){d.pending=null;decision(d,now,"ENTRY_WINDOW_EXPIRED");changed=true;}
 if(!fresh(q,now))return changed;
 if(d.position){
  const p=d.position,at=Date.parse(q.quoteAt),px=p.side===1?q.bid:q.ask,depth=p.side===1?q.bidQty:q.askQty;
  if(at<=Date.parse(p.entryQuoteAt)||q.receivedAt<=p.entryAt)return changed;
  const stop=p.side*(px-p.stop)<=0,target=p.side*(px-p.target)>=0,time=now-p.entryAt>=8*HOUR;
  if((stop||target||time)&&depth>=p.qty){
   const exit=px*(1-p.side*SLIP/10000),net=pnl(p.side,p.qty,p.entry,exit,FEE),stressNet=pnl(p.side,p.qty,p.entry,px*(1-p.side*STRESS/10000),FEE);
   // Explicit adverse funding sensitivity, not actual settlement or credit.
   const fundingReserve=p.qty*p.entry*.0005*(Math.floor((now-p.entryAt)/(p.fundInterval*HOUR))+1);
   d.trades.push({...p,exit,exitAt:now,exitQuoteAt:q.quoteAt,exitDisplayedQty:depth,net,stressNet,venueFeeNet:pnl(p.side,p.qty,p.entry,exit,6),fundingReserve,stressAfterFundingReserve:stressNet-fundingReserve,reason:stop?"STOP":target?"TARGET":"TIME"});
   d.equity+=net;d.position=null;decision(d,now,"PAPER_EXIT",{net});changed=true;
  }
  return changed;
 }
 const p=d.pending;if(!p||q.receivedAt<p.observedAt||Date.parse(q.quoteAt)<p.observedAt)return changed;
 if(!meta||meta.symbol!==SYMBOL||now<meta.checkedAt||now-meta.checkedAt>6*HOUR)return changed;
 const side=p.side,px=side===1?q.ask:q.bid,entry=px*(1+side*SLIP/10000),exitQuote=side===1?q.bid:q.ask;
 if(side*(exitQuote-p.stop)<=0||side*(p.target-exitQuote)<=0){d.pending=null;decision(d,now,"STRUCTURE_INVALIDATED");return true;}
 if(side*(entry-p.reference)>.1*p.atr)return changed;
 const spread=10000*(q.ask-q.bid)/((q.ask+q.bid)/2);
 if(spread>8||side*(entry-p.stop)<=0||side*(p.target-entry)<=0)return changed;
 const size=sizeObservedPaperPosition({side,entry,stopDistance:side*(entry-p.stop),equity:d.equity,riskPct:.05,maxExposurePct:2,feeBps:FEE,slippageBps:STRESS});
 if(!size)return changed;
 const fundingPerUnit=entry*.0005*(Math.floor(8/meta.fundInterval)+1);
 const cappedQty=Math.min(size.qty,size.riskBudgetUSDT/(size.stopLossPerUnit+fundingPerUnit));
 const qty=Number((Math.floor(cappedQty/meta.step+1e-10)*meta.step).toFixed(meta.precision));
 if(!positive(qty)||qty>cappedQty+1e-10||qty<meta.minQty||qty*entry<meta.minNotional||qty>(side===1?q.askQty:q.bidQty))return changed;
 const stopNet=pnl(side,qty,entry,p.stop*(1-side*STRESS/10000),FEE),targetNet=pnl(side,qty,entry,p.target*(1-side*STRESS/10000),FEE);
 const reserve=qty*entry*.0005*(Math.floor(8/meta.fundInterval)+1);
 if(!(stopNet<0&&targetNet>reserve&&(targetNet-reserve)/(-stopNet+reserve)>=1.3&&-stopNet+reserve<=size.riskBudgetUSDT))return changed;
 d.position={...p,entry,entryAt:now,entryQuoteAt:q.quoteAt,qty,entryFee:qty*entry*FEE/10000,entrySpreadBps:spread,entryDisplayedQty:side===1?q.askQty:q.bidQty,netR:(targetNet-reserve)/(-stopNet+reserve),fundInterval:meta.fundInterval,fundingReserveAtEntry:reserve,contractRules:meta};
 d.pending=null;decision(d,now,"PAPER_ENTRY",{entry,qty,netR:d.position.netR});return true;
}
export class BitgetSilverPaper{
 constructor(dir,{clock=Date.now,contextAt=()=>null}={}){this.dir=dir;this.file=join(dir,"bitget-xag-relative-paper.json");this.clock=clock;this.contextAt=contextAt;this.state=null;this.quote=null;this.meta=null;this.metaError=null;this.busy=false;this.disabled=false;}
 async init(){await mkdir(this.dir,{recursive:true});try{this.state=JSON.parse(await readFile(this.file,"utf8"));}catch(e){if(e.code!=="ENOENT")throw e;this.state=seed(this.clock());}
 const d=this.state;if(d.version!==1||d.symbol!==SYMBOL||d.venue!=="BITGET"||d.paperOnly!==true||d.realOrders!==false||!positive(d.initialCapital)||!finite(d.equity)||d.equity<0||!Number.isSafeInteger(d.startedAt)||!Array.isArray(d.trades)||!Array.isArray(d.decisions))throw Error("INVALID_SILVER_LEDGER");return this;}
 async refreshInstrument(){try{this.meta=await fetchSilverInstrument({clock:this.clock});this.metaError=null;}catch(e){this.meta=null;this.metaError=String(e?.message??e).slice(0,120);}}
 async observe(s,g,q,now=this.clock()){
 if(this.busy||this.disabled||!this.state)return;this.busy=true;
 try{if(fresh(q,now))this.quote=q;const next=structuredClone(this.state);
  if(!advanceSilver(next,s,g,q,this.meta,now,silverRotationSignal,this.contextAt))return;
  const tmp=this.file+"."+randomUUID()+".tmp";await writeFile(tmp,JSON.stringify(next),{mode:0o600});await rename(tmp,this.file);this.state=next;
 }catch(e){this.disabled=true;throw e;}finally{this.busy=false;}}
 report(now=this.clock()){const d=this.state??seed(now),q=this.quote,p=d.position,valid=fresh(q,now),exit=p&&valid?(p.side===1?q.bid:q.ask)*(1-p.side*SLIP/10000):null,unrealized=p?(exit===null?null:pnl(p.side,p.qty,p.entry,exit,FEE)):0;
 return {...structuredClone(d),enabled:!this.disabled&&!!this.state,asOf:new Date(now).toISOString(),quoteAt:q?.quoteAt??null,quoteFresh:valid,bid:valid?q.bid:null,ask:valid?q.ask:null,exitDepthSufficient:p&&valid?(p.side===1?q.bidQty:q.askQty)>=p.qty:null,unrealizedPnl:unrealized,realizedPnl:d.equity-d.initialCapital,markedEquity:unrealized===null?null:d.equity+unrealized,instrument:this.meta,instrumentError:this.metaError,qualified:false,warning:"Independent quote-based simulated silver wallet. No real fills or leverage. 10bps fee/8bps slippage each side; stress exit 19bps, 6bps fee sensitivity and adverse 5bps per possible funding interval reserve. Actual funding and liquidation not modeled."};}
}
