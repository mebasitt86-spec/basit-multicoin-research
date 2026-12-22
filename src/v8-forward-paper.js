// Eight-coin market-confirmed forward paper pilot. Independent of V4/V5 and all old ledgers.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";
import {defaultCoinConfig} from "./config.js";
import {v8SignalSeries,V8_PROFILE,V8_COSTS} from "./v8-market-retest.js";
import {v9SignalSeries} from "./v9-transition-sweep.js";
import {v10SignalSeries} from "./v10-adaptive.js";
import {v11SignalSeries} from "./v11-structure-reversal.js";
import {advancePaper} from "./paper.js";
import {applySpotPaperEntry} from "./spot-paper-entry.js";
import {applySpotPaperExit} from "./spot-paper-exit.js";
import {hasUnprocessedClosedBar} from "./scan-schedule.js";
import {summarizePaperBook} from "./paper-performance.js";
import {selectiveV3Mark} from "./selective-v3-mark.js";
import {v8AnchoredEntryPlan} from "./v8-anchored-entry.js";
import {ema} from "./indicators.js";

export const V8_FORWARD_COINS=Object.freeze(["BTC","ETH","SOL","XRP","ADA","UNI","OP","DOGE"]);
export const V8_EXPANSION_COINS=Object.freeze(["LINK","LTC","AAVE","ETC","FIL","ATOM","BCH","NEAR"]);
const HOUR=1800000,FIVE_MIN=300000,ID="V8_MARKET_RETEST_FORWARD_20261130";
export const V8_ANCHORED_MAX_ENTRY_DELAY_MS=15*60*1000;
const SPECS=Object.freeze({V8:Object.freeze({id:ID,file:"v8-market-retest-forward.json",mode:"V8_MARKET_RETEST_FORWARD_PAPER",model:v8SignalSeries}),V8A:Object.freeze({id:"V8_ANCHORED_MARKET_RETEST_FORWARD_20261209",file:"v8-anchored-market-retest-forward.json",mode:"V8_ANCHORED_MARKET_RETEST_FORWARD_PAPER",model:v8SignalSeries}),V8B:Object.freeze({id:"V8B_CONFIRMED_EXECUTION_FORWARD_20261210",file:"v8b-confirmed-execution-forward.json",mode:"V8B_CONFIRMED_EXECUTION_FORWARD_PAPER",model:v8SignalSeries}),V9:Object.freeze({id:"V9_TRANSITION_SWEEP_FORWARD_20261130",file:"v9-transition-sweep-forward.json",mode:"V9_TRANSITION_SWEEP_FORWARD_PAPER",model:v9SignalSeries}),V10:Object.freeze({id:"V10_ADAPTIVE_FORWARD_20261130",file:"v10-adaptive-forward.json",mode:"V10_ADAPTIVE_FORWARD_PAPER",model:v10SignalSeries}),V11:Object.freeze({id:"V11_STRUCTURE_FORWARD_20261130",file:"v11-structure-forward.json",mode:"V11_STRUCTURE_FORWARD_PAPER",model:v11SignalSeries})});
const limits={maxAgeMs:1500,maxSpreadBps:18,minNetReferenceR:1.3};
const profile=coin=>({...defaultCoinConfig(coin),...V8_PROFILE,coin,
 enabled:true,strategy:"regime_adaptive",direction:"normal",exitMode:"fixed"});

export function evaluateV8BShortTermTrend(bars,side,now=Date.now()){
 if(![-1,1].includes(Number(side))||!Number.isSafeInteger(now)||!Array.isArray(bars))
  return {ok:false,reason:"V8B_WAIT_5M_CONFIRMATION",bars:0};
 const closed=bars.filter(b=>Number.isSafeInteger(b?.time)&&b.time%FIVE_MIN===0&&
  b.time+FIVE_MIN<=now&&[b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite)&&
  b.low>0&&b.high>=Math.max(b.open,b.close)&&b.low<=Math.min(b.open,b.close)&&b.volume>=0);
 const rows=closed.slice(-30);
 if(rows.length<24||rows.some((b,i)=>i>0&&b.time-rows[i-1].time!==FIVE_MIN))
  return {ok:false,reason:"V8B_WAIT_5M_HISTORY",bars:rows.length};
 const latest=rows.at(-1),previous=rows.at(-2),closedAt=latest.time+FIVE_MIN,ageMs=now-closedAt;
 if(ageMs<0||ageMs>7.5*60*1000)
  return {ok:false,reason:"V8B_5M_CONFIRMATION_STALE",bars:rows.length,closedAt,ageMs};
 const closes=rows.map(x=>x.close),fast=ema(closes,9),slow=ema(closes,21),i=rows.length-1;
 const fastSlope=fast[i]-fast[i-3],lastMove=latest.close-previous.close;
 const confirmed=side===1?
  fast[i]>slow[i]&&fastSlope>0&&latest.close>fast[i]&&lastMove>0:
  fast[i]<slow[i]&&fastSlope<0&&latest.close<fast[i]&&lastMove<0;
 return {ok:confirmed,reason:confirmed?"V8B_5M_CONFIRMED":"V8B_5M_CONFLICT",
  side,bars:rows.length,closedAt,ageMs,close:latest.close,ema9:fast[i],ema21:slow[i],
  ema9Slope3:fastSlope,lastMove};
}

export function evaluateV8BOrderBookConfirmation(samples,side,now=Date.now()){
 if(![-1,1].includes(Number(side))||!Number.isSafeInteger(now)||!Array.isArray(samples))
  return {ok:false,reason:"V8B_WAIT_ORDERBOOK_CONFIRMATION",samples:0};
 const rows=samples.filter(x=>Number.isSafeInteger(x?.receivedAt)&&
  now>=x.receivedAt&&now-x.receivedAt<=5000&&
  [x.bidQty,x.askQty].every(Number.isFinite)&&x.bidQty>=0&&x.askQty>=0&&
  x.bidQty+x.askQty>0).sort((a,b)=>a.receivedAt-b.receivedAt).slice(-3);
 if(rows.length<3)return {ok:false,reason:"V8B_WAIT_ORDERBOOK_SNAPSHOTS",samples:rows.length};
 const spanMs=rows.at(-1).receivedAt-rows[0].receivedAt;
 const gaps=rows.slice(1).map((x,i)=>x.receivedAt-rows[i].receivedAt);
 if(spanMs<1000||gaps.some(x=>x<400||x>2500))
  return {ok:false,reason:"V8B_WAIT_ORDERBOOK_SPAN",samples:rows.length,spanMs};
 const aligned=rows.map(x=>side*(x.bidQty-x.askQty)/(x.bidQty+x.askQty));
 const favorable=aligned.filter(x=>x>=.10).length;
 const mean=aligned.reduce((a,b)=>a+b,0)/aligned.length;
 const ok=favorable>=2&&mean>=.12;
 return {ok,reason:ok?"V8B_ORDERBOOK_CONFIRMED":"V8B_ORDERBOOK_CONFLICT",
  samples:rows.length,spanMs,favorableSamples:favorable,meanSideAlignedImbalance:mean,
  minimumFavorableImbalance:.10,minimumMeanImbalance:.12};
}

const seed=(now,id)=>({version:1,id,startedAt:now,paperOnly:true,realOrders:false,
 books:Object.fromEntries(V8_FORWARD_COINS.map(c=>[c,null]))});
export class V8ForwardShadow {
 constructor(dir,{clock=Date.now,signalFn,variant="V8",expand=false,entriesEnabled=true}={}){
  if(!Object.hasOwn(SPECS,variant))throw Error("UNKNOWN_FORWARD_VARIANT");
  this.variant=variant;this.entriesEnabled=entriesEnabled!==false;this.anchoredEntries=variant==="V8A"||variant==="V8B";this.confirmedExecution=variant==="V8B";this.expanded=variant==="V8"&&expand===true;this.coins=this.anchoredEntries?[...V8_FORWARD_COINS]:this.expanded?[...V8_FORWARD_COINS,...V8_EXPANSION_COINS]:V8_FORWARD_COINS;this.spec=SPECS[variant];this.dir=resolve(dir);this.file=join(this.dir,this.spec.file);
  this.clock=clock;this.signalFn=signalFn??this.spec.model;this.state=null;this.queue=Promise.resolve();
  this.errors={};this.denials={};this.shortTermBars=new Map();this.entryObservations=new Map();
 }
 async init(){
  await mkdir(this.dir,{recursive:true});
  try{this.state=JSON.parse(await readFile(this.file,"utf8"));}
  catch(e){if(e.code!=="ENOENT")throw e;this.state=seed(this.clock(),this.spec.id);}
  const d=this.state;
  // Migrate only the exact original eight-wallet identity. New wallets start now.
  if(this.expanded&&d?.version===1&&d.id===this.spec.id&&d.books&&Object.keys(d.books).length===V8_FORWARD_COINS.length&&V8_FORWARD_COINS.every(c=>Object.hasOwn(d.books,c))&&d.expansionStartedAt===undefined){d.expansionStartedAt=this.clock();for(const c of V8_EXPANSION_COINS)d.books[c]=null;}
  if(d?.version!==1||d.id!==this.spec.id||d.paperOnly!==true||d.realOrders!==false||
     !Number.isSafeInteger(d.startedAt)||!d.books||
     (this.expanded&&(!Number.isSafeInteger(d.expansionStartedAt)||d.expansionStartedAt<d.startedAt))||
     Object.keys(d.books).length!==this.coins.length||this.coins.some(c=>
     !Object.hasOwn(d.books,c)||(d.books[c]&&(d.books[c].coin!==c||
      d.books[c].timeframe!=="30m"||!Array.isArray(d.books[c].trades)))))
   throw Error("V8_SHADOW_INVALID_STATE_NO_RESET");
  await this.save(d);return this;
 }
 async save(d){
  const temp=join(this.dir,"."+this.variant.toLowerCase()+"-shadow-"+randomUUID()+".tmp");
  await writeFile(temp,JSON.stringify(d),{mode:0o600});await rename(temp,this.file);
 }
 edit(fn){
  const job=this.queue.then(async()=>{
   const draft=structuredClone(this.state),r=fn(draft);
   if(!r.changed)return r;
   await this.save(draft);this.state=draft;return r;
  });
  this.queue=job.catch(()=>{});return job;
 }
 needsScan(coin,now=this.clock()){
  return this.coins.includes(coin)&&
   hasUnprocessedClosedBar(this.state.books[coin]?.lastProcessedTime??null,"30m",now);
 }
 scan(coin,bars,btcBars,now=this.clock()){
  if(!this.coins.includes(coin))return Promise.resolve({changed:false,reason:"OUTSIDE_PILOT"});
  return this.edit(d=>{
   const old=d.books[coin],last=bars.at(-1)?.time;
   if(!Number.isSafeInteger(last)||last+HOUR>now)throw Error("V8_UNCLOSED_BAR");
   if(old&&last<=old.lastProcessedTime)return {changed:false,reason:"ALREADY_SCANNED"};
   const model=this.signalFn(bars,btcBars,last+HOUR,coin,now);
   // Missing BTC/own context is a temporary data failure, not a strategy rejection.
   // A flat, idle V11 book must not advance the candle cursor on that failure.
   // The regular 30s scan retries; only the newest still-live closed bar can
   // produce an entry. Existing positions/pending windows still receive their
   // normal candle reconciliation so exits and expiry are never delayed here.
   if(this.variant==="V11"&&!old?.position&&!old?.pendingSignal&&
      ["MISSING_CONTEXT","MISSING_HOUR_CONTEXT"].includes(model.decision?.reason)){
    this.errors[coin]="V11_CONTEXT_RETRY_"+model.decision.reason;
    return {changed:false,coin,reason:this.errors[coin],contextDeferred:true,
      retryOnNextScan:true,researchOnly:true,realOrders:false};
   }
   // Historical warmup and outage catch-up never generate new old entries.
   // Only the newest completed candle strictly after the pilot start qualifies.
   const signals=model.side.map((s,i)=>i===bars.length-1&&
    bars[i].time+HOUR>(this.expanded&&V8_EXPANSION_COINS.includes(coin)?d.expansionStartedAt:d.startedAt)&&bars[i].time+2*HOUR>now?s:0);
   const result=advancePaper(old,bars,profile(coin),V8_COSTS,{
    quoteDrivenEntries:true,signals,signalPolicies:model.policies});
   if(this.anchoredEntries){
    result.book.pendingEntryPlan=null;
    if(result.book.pendingSignal&&result.book.pendingSignalTime===last)
     result.book.pendingEntryPlan=v8AnchoredEntryPlan(bars,model.decision,result.book,profile(coin),now);
   }
   if(this.confirmedExecution)this.entryObservations.delete(coin);
   result.book.lastResearchDecision={...model.decision,at:last+HOUR};
   d.books[coin]=result.book;delete this.errors[coin];delete this.denials[coin];
   return {changed:true,coin,newCandles:result.newCandles,
    pending:result.book.pendingSignal,policy:result.book.pendingSignalPolicy,decision:model.decision,
    researchOnly:true};
  });
 }
 updateShortTermBars(coin,bars,now=this.clock()){
  if(!this.confirmedExecution||!this.coins.includes(coin)||!Array.isArray(bars))
   return {ok:false,reason:"V8B_SHORT_TERM_UPDATE_NOT_APPLICABLE"};
  this.shortTermBars.set(coin,bars.slice(-60));
  const side=Number(this.state?.books?.[coin]?.pendingSignal);
  return [-1,1].includes(side)?evaluateV8BShortTermTrend(this.shortTermBars.get(coin),side,now):
   {ok:false,reason:"V8B_NO_PENDING_SIGNAL",bars:bars.length};
 }
 recordV8BOrderBookSample(coin,quote,now){
  if(!this.confirmedExecution||!quote||!Number.isSafeInteger(quote.receivedAt)||
    quote.receivedAt>now||now-quote.receivedAt>1500||quote.coin!==coin||
    quote.symbol!==coin+"USDT"||!Number.isFinite(quote.spreadBps)||quote.spreadBps<0||
    quote.spreadBps>18||![quote.bidQty,quote.askQty].every(Number.isFinite)||
    quote.bidQty<0||quote.askQty<0||quote.bidQty+quote.askQty<=0)return;
  const rows=this.entryObservations.get(coin)??[];
  if(rows.at(-1)?.receivedAt===quote.receivedAt)return;
  if(rows.length&&quote.receivedAt-rows.at(-1).receivedAt<400)return;
  rows.push({receivedAt:quote.receivedAt,bidQty:quote.bidQty,askQty:quote.askQty});
  this.entryObservations.set(coin,rows.filter(x=>now-x.receivedAt<=7000).slice(-5));
 }
 v8bEntryConfirmation(coin,book,quote,now){
  if(!this.confirmedExecution)return {ok:true};
  const side=Number(book?.pendingSignal);
  if(![-1,1].includes(side))return {ok:false,reason:"V8B_NO_PENDING_SIGNAL"};
  const shortTerm=evaluateV8BShortTermTrend(this.shortTermBars.get(coin)??[],side,now);
  if(!shortTerm.ok)return {ok:false,reason:shortTerm.reason,shortTerm};
  const orderBook=evaluateV8BOrderBookConfirmation(this.entryObservations.get(coin)??[],side,now);
  if(!orderBook.ok)return {ok:false,reason:orderBook.reason,shortTerm,orderBook};
  return {ok:true,shortTerm,orderBook,revision:"V8B_ENTRY_CONFIRMATION_20261210"};
 }
 observedQuote(coin,quote,now=this.clock()){
  if(!this.coins.includes(coin))return Promise.resolve({changed:false,reason:"OUTSIDE_PILOT"});
  const b=this.state.books[coin];
  if(!b||(!b.position&&!b.pendingSignal))return Promise.resolve({changed:false,reason:"IDLE"});
  // Entry-only pause: saved positions can always exit, and candle scans continue.
  if(!b.position&&!this.entriesEnabled){
   this.denials[coin]=this.variant+"_NEW_ENTRIES_PAUSED";
   return Promise.resolve({changed:false,reason:this.denials[coin]});
  }
  // V8A/V8B require a fixed signal-candle plan; original V8 stays unchanged.
  const anchorLimits=book=>this.anchoredEntries?{
   requireAnchoredPlan:true,anchoredEntryPlan:book?.pendingEntryPlan??null,
   maxAnchoredEntryDelayMs:V8_ANCHORED_MAX_ENTRY_DELAY_MS
  }:{};
  if(this.confirmedExecution&&!b.position)this.recordV8BOrderBookSample(coin,quote,now);
  // Avoid serializing or persisting on every idle quote.
  const candidate=b.position?applySpotPaperExit(b,quote,V8_COSTS,now,limits):
   applySpotPaperEntry(b,quote,profile(coin),V8_COSTS,now,{...limits,...anchorLimits(b)});
  if(!candidate.changed){
   this.denials[coin]=candidate.reason;
   if(this.anchoredEntries&&candidate.reason==="ANCHOR_STRUCTURE_INVALIDATED")return this.edit(d=>{
    const current=d.books[coin],plan=current?.pendingEntryPlan;
    if(current?.position||!plan||plan.invalidatedAt!==null||plan.signalAt!==b.pendingSignalTime)return candidate;
    const again=applySpotPaperEntry(current,quote,profile(coin),V8_COSTS,Math.max(now,this.clock()),{...limits,...anchorLimits(current)});
    if(again.reason!=="ANCHOR_STRUCTURE_INVALIDATED")return candidate;
    plan.invalidatedAt=Math.max(now,this.clock());
    current.events=[...(current.events??[]),{time:new Date(plan.invalidatedAt).toISOString(),type:this.variant+"_ENTRY_PLAN_INVALIDATED",signalTime:plan.signalAt,reason:candidate.reason}].slice(-800);
    return {changed:true,coin,kind:"ENTRY_PLAN_INVALIDATED",reason:candidate.reason,researchOnly:true,realOrders:false};
   });
   return Promise.resolve(candidate);
  }
  const initialConfirmation=!b.position&&this.confirmedExecution?
   this.v8bEntryConfirmation(coin,b,quote,now):null;
  if(initialConfirmation&&!initialConfirmation.ok){
   this.denials[coin]=initialConfirmation.reason;
   return Promise.resolve({changed:false,reason:initialConfirmation.reason,entryConfirmation:initialConfirmation,researchOnly:true,realOrders:false});
  }
  return this.edit(d=>{
   const current=d.books[coin];if(!current)return {changed:false};
   const extension=this.expanded&&V8_EXPANSION_COINS.includes(coin);
   const cohort=extension?V8_EXPANSION_COINS:V8_FORWARD_COINS;
   if(!current.position&&cohort.filter(c=>d.books[c]?.position).length>=(extension?1:2)){
    this.denials[coin]=this.variant+(extension?"_EXPANSION_ONE_POSITION_LIMIT":"_SHADOW_TWO_POSITION_LIMIT");
    return {changed:false,reason:this.denials[coin]};
   }
   // The serialized write may wait behind a candle scan. Recheck the actual
   // clock so an initially fresh quote cannot become a stale saved fill.
   const commitAt=Math.max(now,this.clock());
   const commitConfirmation=!current.position&&this.confirmedExecution?
    this.v8bEntryConfirmation(coin,current,quote,commitAt):null;
   if(commitConfirmation&&!commitConfirmation.ok){
    this.denials[coin]=commitConfirmation.reason;
    return {changed:false,reason:commitConfirmation.reason,entryConfirmation:commitConfirmation,researchOnly:true,realOrders:false};
   }
   const result=current.position?applySpotPaperExit(current,quote,V8_COSTS,commitAt,limits):
    applySpotPaperEntry(current,quote,profile(coin),V8_COSTS,commitAt,{...limits,...anchorLimits(current)});
   if(!result.changed){
    this.denials[coin]=result.reason;
    if(this.anchoredEntries&&result.reason==="ANCHOR_STRUCTURE_INVALIDATED"){
     const plan=current.pendingEntryPlan;
     if(plan&&plan.invalidatedAt===null&&plan.signalAt===current.pendingSignalTime){
      plan.invalidatedAt=commitAt;
      current.events=[...(current.events??[]),{time:new Date(commitAt).toISOString(),type:this.variant+"_ENTRY_PLAN_INVALIDATED",signalTime:plan.signalAt,reason:result.reason}].slice(-800);
      return {changed:true,coin,kind:"ENTRY_PLAN_INVALIDATED",reason:result.reason,researchOnly:true,realOrders:false};
     }
    }
    return result;
   }
   if(this.anchoredEntries&&!current.position&&result.position){
    const p=result.position,plan=current.pendingEntryPlan;
    const depth=Number(p.side===1?quote.askQty:quote.bidQty),sum=Number(quote.bidQty)+Number(quote.askQty);
    const imbalance=sum>0?(Number(quote.bidQty)-Number(quote.askQty))/sum:null;
    p.entryAnchoredEvidence={
     revision:this.confirmedExecution?"V8B_ENTRY_OBSERVATION_20261210":"V8A_ENTRY_OBSERVATION_20261209",
     localQuoteReceivedAt:new Date(quote.receivedAt).toISOString(),
     quoteAgeMs:commitAt-quote.receivedAt,
     spreadBps:Number.isFinite(quote.spreadBps)?quote.spreadBps:null,
     referenceClose:plan?.referenceClose??null,
     anchorDeviationAtr:plan&&plan.atr>0?p.side*(p.entry-plan.referenceClose)/plan.atr:null,
     adverseChaseBps:plan&&plan.referenceClose>0?Math.max(0,p.side*(p.entry-plan.referenceClose)/plan.referenceClose*10000):null,
     bidQty:Number.isFinite(quote.bidQty)?quote.bidQty:null,
     askQty:Number.isFinite(quote.askQty)?quote.askQty:null,
     topBookImbalance:imbalance,
     sideAlignedTopBookImbalance:imbalance===null?null:p.side*imbalance,
     entrySideTopDepthQty:Number.isFinite(depth)?depth:null,
     entrySideDepthMultiple:Number.isFinite(depth)&&p.qty>0?depth/p.qty:null,
     usedAsEntryGate:this.confirmedExecution,
     ...(this.confirmedExecution?{entryConfirmation:commitConfirmation}: {})
    };
    result.book.position=p;
   }
   d.books[coin]=result.book;delete this.denials[coin];
   if(this.confirmedExecution&&!current.position&&result.position)this.entryObservations.delete(coin);
   return {changed:true,coin,kind:result.trade?"EXIT":"ENTRY",
    price:result.trade?.exitPrice??result.position?.entry,
    netPnl:result.trade?.netPnl??null,policy:result.trade?.signalPolicy??result.position?.signalPolicy,
    researchOnly:true,realOrders:false};
  });
 }
 snapshot(now=this.clock(),quotes=null){
  const coins=this.coins.map(coin=>{
   const b=this.state.books[coin],p=b?.position,stats=summarizePaperBook(b,profile(coin));
   const lastBarStart=b?.lastProcessedTime??null;
   const validBar=Number.isSafeInteger(lastBarStart)&&lastBarStart>=0;
   const expectedClose=Math.floor(now/HOUR)*HOUR;
   return {coin,cohort:this.expanded&&V8_EXPANSION_COINS.includes(coin)?"EXPANSION":"ORIGINAL",initialized:!!b,lastClosedAt:b?new Date(b.lastProcessedTime).toISOString():null,
    lastCandleClosedAt:validBar?new Date(lastBarStart+HOUR).toISOString():null,
    expectedCandleClosedAt:new Date(expectedClose).toISOString(),
    missingClosedCandles:validBar?Math.max(0,Math.floor((expectedClose-lastBarStart-HOUR)/HOUR)):null,
    candleState:!validBar?"UNINITIALIZED":lastBarStart+HOUR>expectedClose?"INVALID_FUTURE":lastBarStart+HOUR<expectedClose?"LAGGING":"CURRENT",
    pending:b?.pendingSignal??0,policy:b?.pendingSignalPolicy??null,
    open:p?{side:p.side===1?"LONG":"SHORT",entry:p.entry,stop:p.stop,target:p.target,qty:p.qty,
      enteredAt:new Date(p.entryTime).toISOString()}:null,
    mark:p?selectiveV3Mark(coin,p,quotes?.get?.(coin),V8_COSTS,now):null,
    realizedNetUSDT:b?b.realizedEquity-b.capital:0,closed:b?.trades?.length??0,
    quoteExits:(b?.trades??[]).filter(t=>t.executionSource==="BINANCE_SPOT_BEST_BID_ASK").length,
    fallbackExits:(b?.trades??[]).filter(t=>t.executionSource==="CLOSED_SPOT_OHLC_FALLBACK").length,
    profitFactor:stats?.profitFactor??null,winRatePct:stats?.winRatePct??null,
    expectancy:stats?.expectancy??null,drawdownPct:stats?.maxClosedDrawdownPct??null,
    lastExit:b?.trades?.length?b.trades.at(-1):null,
    entryConfirmation:this.confirmedExecution&&b?.pendingSignal?{
     shortTerm:evaluateV8BShortTermTrend(this.shortTermBars.get(coin)??[],Number(b.pendingSignal),now),
     orderBook:evaluateV8BOrderBookConfirmation(this.entryObservations.get(coin)??[],Number(b.pendingSignal),now),
     samples:(this.entryObservations.get(coin)??[]).length}:null,
    error:this.errors[coin]??null,lastGate:this.denials[coin]??b?.lastResearchDecision?.reason??null,lastDecision:b?.lastResearchDecision??null};
  });
  return {mode:this.spec.mode,startedAt:new Date(this.state.startedAt).toISOString(),
   paperOnly:true,realOrders:false,autoPromoted:false,provenProfitable:false,
   entriesEnabled:this.entriesEnabled,entryPaused:!this.entriesEnabled,
   anchoredEntries:this.anchoredEntries,
   maxAnchoredEntryDelayMs:this.anchoredEntries?V8_ANCHORED_MAX_ENTRY_DELAY_MS:null,
   entryModel:this.confirmedExecution?"ANCHORED_5M_TREND_AND_PERSISTENT_ORDERBOOK":this.anchoredEntries?"FIXED_SIGNAL_CANDLE_STRUCTURE_AND_OBSERVED_QUOTE":"V8_MARKET_RETEST_OBSERVED_QUOTE",
   separateFromV4:true,historyImported:false,coins,
   initialized:coins.filter(c=>c.initialized).length,
   candleCoverage:Object.fromEntries(["CURRENT","LAGGING","INVALID_FUTURE","UNINITIALIZED"].map(k=>[k,coins.filter(c=>c.candleState===k).length])),
   open:coins.filter(c=>c.open).length,
   closed:coins.reduce((a,c)=>a+c.closed,0),netUSDT:coins.reduce((a,c)=>a+c.realizedNetUSDT,0),
   asOf:new Date(now).toISOString(),
   markedOpen:coins.filter(c=>c.open&&c.mark?.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE").length,
   unpricedOpen:coins.filter(c=>c.open&&c.mark?.markStatus!=="FRESH_EXECUTABLE_SIDE_ESTIMATE").length,
   unrealizedNetUSDT:coins.some(c=>c.open&&c.mark?.markStatus!=="FRESH_EXECUTABLE_SIDE_ESTIMATE")?null:coins.reduce((a,c)=>a+(c.mark?.netUnrealizedUSDT??0),0),
   maxOpen:this.expanded?3:2,riskPct:.05,maxExposurePct:2.5,
   ...(this.expanded?{expansionStartedAt:new Date(this.state.expansionStartedAt).toISOString(),cohorts:["ORIGINAL","EXPANSION"].map(name=>{const rows=coins.filter(c=>c.cohort===name);return {name,markets:rows.length,open:rows.filter(c=>c.open).length,closed:rows.reduce((a,c)=>a+c.closed,0),netUSDT:rows.reduce((a,c)=>a+c.realizedNetUSDT,0),maxOpen:name==="ORIGINAL"?2:1};})}:{}),
   note:this.confirmedExecution?"Separate V8B paper challenger using the exact V8 signal, fixed structural entry, aligned 5m trend and three persistent observed order-book snapshots. Eight new independent 1000 USDT virtual wallets; no V4/V8/V8A PnL mixing; no leverage, funding or real orders.":this.anchoredEntries?"Separate V8A execution challenger using the exact V8 signal with fixed structural stop/target and fresh observed Spot quote. Independent 1000 USDT virtual wallets; no V4/V8 PnL mixing; no borrow, leverage or funding modeled.":"Separate "+this.variant+" bidirectional research pilot; "+this.coins.length+" independent 1000 USDT virtual wallets; no V4/V5 PnL mixing; independent labeled Telegram alerts when enabled. Entry uses observed Spot quotes; OHLC fallback exits separately counted; no borrow/funding modeled."};
 }
}

export class V9ForwardShadow extends V8ForwardShadow{
 constructor(dir,options={}){super(dir,{...options,variant:"V9"});}
}

export class V10ForwardShadow extends V8ForwardShadow{
 constructor(dir,options={}){super(dir,{...options,variant:"V10"});}
}

export class V11ForwardShadow extends V8ForwardShadow{
 constructor(dir,options={}){super(dir,{...options,variant:"V11"});}
}
