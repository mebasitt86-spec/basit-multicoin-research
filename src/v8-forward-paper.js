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

export const V8_FORWARD_COINS=Object.freeze(["BTC","ETH","SOL","XRP","ADA","UNI","OP","DOGE"]);
export const V8_EXPANSION_COINS=Object.freeze(["LINK","LTC","AAVE","ETC","FIL","ATOM","BCH","NEAR"]);
const HOUR=1800000,ID="V8_MARKET_RETEST_FORWARD_20261130";
const SPECS=Object.freeze({V8:Object.freeze({id:ID,file:"v8-market-retest-forward.json",mode:"V8_MARKET_RETEST_FORWARD_PAPER",model:v8SignalSeries}),V8A:Object.freeze({id:"V8_ANCHORED_MARKET_RETEST_FORWARD_20261209",file:"v8-anchored-market-retest-forward.json",mode:"V8_ANCHORED_MARKET_RETEST_FORWARD_PAPER",model:v8SignalSeries}),V9:Object.freeze({id:"V9_TRANSITION_SWEEP_FORWARD_20261130",file:"v9-transition-sweep-forward.json",mode:"V9_TRANSITION_SWEEP_FORWARD_PAPER",model:v9SignalSeries}),V10:Object.freeze({id:"V10_ADAPTIVE_FORWARD_20261130",file:"v10-adaptive-forward.json",mode:"V10_ADAPTIVE_FORWARD_PAPER",model:v10SignalSeries}),V11:Object.freeze({id:"V11_STRUCTURE_FORWARD_20261130",file:"v11-structure-forward.json",mode:"V11_STRUCTURE_FORWARD_PAPER",model:v11SignalSeries})});
const limits={maxAgeMs:1500,maxSpreadBps:18,minNetReferenceR:1.3};
const profile=coin=>({...defaultCoinConfig(coin),...V8_PROFILE,coin,
 enabled:true,strategy:"regime_adaptive",direction:"normal",exitMode:"fixed"});
const seed=(now,id)=>({version:1,id,startedAt:now,paperOnly:true,realOrders:false,
 books:Object.fromEntries(V8_FORWARD_COINS.map(c=>[c,null]))});
export class V8ForwardShadow {
 constructor(dir,{clock=Date.now,signalFn,variant="V8",expand=false,entriesEnabled=true}={}){
  if(!Object.hasOwn(SPECS,variant))throw Error("UNKNOWN_FORWARD_VARIANT");
  this.variant=variant;this.entriesEnabled=entriesEnabled!==false;this.anchoredEntries=variant==="V8A";this.expanded=variant==="V8"&&expand===true;this.coins=this.anchoredEntries?[...V8_FORWARD_COINS]:this.expanded?[...V8_FORWARD_COINS,...V8_EXPANSION_COINS]:V8_FORWARD_COINS;this.spec=SPECS[variant];this.dir=resolve(dir);this.file=join(this.dir,this.spec.file);
  this.clock=clock;this.signalFn=signalFn??this.spec.model;this.state=null;this.queue=Promise.resolve();
  this.errors={};this.denials={};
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
   result.book.lastResearchDecision={...model.decision,at:last+HOUR};
   d.books[coin]=result.book;delete this.errors[coin];delete this.denials[coin];
   return {changed:true,coin,newCandles:result.newCandles,
    pending:result.book.pendingSignal,policy:result.book.pendingSignalPolicy,decision:model.decision,
    researchOnly:true};
  });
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
  // V8A requires the fixed signal-candle plan; original V8 stays unchanged.
  const anchorLimits=book=>this.anchoredEntries?{requireAnchoredPlan:true,anchoredEntryPlan:book?.pendingEntryPlan??null}:{};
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
    current.events=[...(current.events??[]),{time:new Date(plan.invalidatedAt).toISOString(),type:"V8A_ENTRY_PLAN_INVALIDATED",signalTime:plan.signalAt,reason:candidate.reason}].slice(-800);
    return {changed:true,coin,kind:"ENTRY_PLAN_INVALIDATED",reason:candidate.reason,researchOnly:true,realOrders:false};
   });
   return Promise.resolve(candidate);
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
   const result=current.position?applySpotPaperExit(current,quote,V8_COSTS,commitAt,limits):
    applySpotPaperEntry(current,quote,profile(coin),V8_COSTS,commitAt,{...limits,...anchorLimits(current)});
   if(!result.changed){
    this.denials[coin]=result.reason;
    if(this.anchoredEntries&&result.reason==="ANCHOR_STRUCTURE_INVALIDATED"){
     const plan=current.pendingEntryPlan;
     if(plan&&plan.invalidatedAt===null&&plan.signalAt===current.pendingSignalTime){
      plan.invalidatedAt=commitAt;
      current.events=[...(current.events??[]),{time:new Date(commitAt).toISOString(),type:"V8A_ENTRY_PLAN_INVALIDATED",signalTime:plan.signalAt,reason:result.reason}].slice(-800);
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
     revision:"V8A_ENTRY_OBSERVATION_20261209",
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
     usedAsEntryGate:false
    };
    result.book.position=p;
   }
   d.books[coin]=result.book;delete this.denials[coin];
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
    error:this.errors[coin]??null,lastGate:this.denials[coin]??b?.lastResearchDecision?.reason??null,lastDecision:b?.lastResearchDecision??null};
  });
  return {mode:this.spec.mode,startedAt:new Date(this.state.startedAt).toISOString(),
   paperOnly:true,realOrders:false,autoPromoted:false,provenProfitable:false,
   entriesEnabled:this.entriesEnabled,entryPaused:!this.entriesEnabled,
   anchoredEntries:this.anchoredEntries,entryModel:this.anchoredEntries?"FIXED_SIGNAL_CANDLE_STRUCTURE_AND_OBSERVED_QUOTE":"V8_MARKET_RETEST_OBSERVED_QUOTE",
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
   note:this.anchoredEntries?"Separate V8A execution challenger using the exact V8 signal with fixed structural stop/target and fresh observed Spot quote. Independent 1000 USDT virtual wallets; no V4/V8 PnL mixing; no borrow, leverage or funding modeled.":"Separate "+this.variant+" bidirectional research pilot; "+this.coins.length+" independent 1000 USDT virtual wallets; no V4/V5 PnL mixing; independent labeled Telegram alerts when enabled. Entry uses observed Spot quotes; OHLC fallback exits separately counted; no borrow/funding modeled."};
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
