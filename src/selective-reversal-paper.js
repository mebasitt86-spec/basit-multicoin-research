// Isolated, independent, forward-only V3 selective failed-signal reversal PAPER.
// It never imports original trade records, never places broker orders, and is
// intentionally NOT part of the original or challenger P&L/account balances.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";
import {advancePaper} from "./paper.js";
import {applySpotPaperEntry} from "./spot-paper-entry.js";
import {applySpotPaperExit} from "./spot-paper-exit.js";
import {hasUnprocessedClosedBar} from "./scan-schedule.js";
import {summarizePaperBook} from "./paper-performance.js";
import {failedSignalReversalV3} from "./failed-signal-reversal-v3.js";
import {selectiveV3Mark} from "./selective-v3-mark.js";

export const SELECTIVE_V3_COINS=Object.freeze(["LINK","DOGE","XRP","ARB"]);
const EXPERIMENT="SELECTIVE_REVERSAL_AFTER_FAILED_CLOSED_SIGNAL_V3_20261123";
const TF="30m",MAX_OPEN=2;
const allowed=(p,c)=>p?.coin===c&&p.enabled===true&&p.timeframe===TF&&
 ["trend_pullback","channel_breakout","rsi_reversion","regime_adaptive"].includes(p.strategy)&&
 p.direction==="normal";
const initial=profiles=>({version:1,experiment:EXPERIMENT,createdAt:new Date().toISOString(),
 profiles,books:Object.fromEntries(Object.keys(profiles).map(c=>[c,null]))});
export class SelectiveReversalPaper{
 constructor(dir){this.dir=resolve(dir);this.file=join(this.dir,"selective-reversal-v3-paper.json");
  this.state=null;this.queue=Promise.resolve();this.lastGate=new Map();}
 async init(originalProfiles){
  await mkdir(this.dir,{recursive:true});let data;
  try{data=JSON.parse(await readFile(this.file,"utf8"));}
  catch(e){if(e.code!=="ENOENT")throw e;}
  if(!data){
   const profiles={};
   for(const coin of SELECTIVE_V3_COINS){
    const p=originalProfiles?.[coin];if(!allowed(p,coin))continue;
    // Separate 1000 USDT seed per coin; smaller paper risk than Original.
    profiles[coin]={...p,riskPct:Math.min(.15,p.riskPct),
      maxExposurePct:Math.min(5,p.maxExposurePct),exitMode:"fixed",
      comment:"V3 failed-signal reversal forward PAPER candidate; unproven."};
   }
   data=initial(profiles);
  }else if(data.version!==1||data.experiment!==EXPERIMENT||
   !data.profiles||!data.books||Object.keys(data.profiles).some(c=>
    !SELECTIVE_V3_COINS.includes(c)||!allowed(data.profiles[c],c))||
   Object.entries(data.books).some(([c,b])=>
    !SELECTIVE_V3_COINS.includes(c)||(b&&(b.coin!==c||b.timeframe!==TF)))){
   throw Error("V3 persisted ledger incompatible: never reset existing data");
  }
  this.state=data;await this.#save();return this;
 }
 async #save(){
  const tmp=join(this.dir,".selective-v3-"+randomUUID()+".tmp");
  await writeFile(tmp,JSON.stringify(this.state),{mode:0o600});
  await rename(tmp,this.file);
 }
 async #edit(fn){
  const job=this.queue.then(async()=>{
   const draft=structuredClone(this.state),r=fn(draft);
   if(r?.changed!==true)return r;
   const old=this.state;this.state=draft;
   try{await this.#save();}catch(e){this.state=old;throw e;}
   return r;
  });this.queue=job.catch(()=>{});return job;
 }
 needsScan(coin,now=Date.now()){
  return !!this.state?.profiles?.[coin]&&
    hasUnprocessedClosedBar(this.state.books[coin]?.lastProcessedTime??null,TF,now);
 }
 async scan(coin,bars,costs={},now=Date.now()){
  if(!this.state?.profiles?.[coin])return {changed:false,reason:"UNCONFIGURED"};
  return this.#edit(s=>{
   const old=s.books[coin];
   if(old?.lastProcessedTime!=null&&bars?.at(-1)?.time<=old.lastProcessedTime)
    return {changed:false,reason:"NO_NEW_CLOSED_CANDLE_FROM_SOURCE"};
   if(!hasUnprocessedClosedBar(old?.lastProcessedTime??null,TF,now))
    return {changed:false,reason:"ALREADY_PROCESSED"};
   const p=s.profiles[coin],research=failedSignalReversalV3(bars,p);
   const result=advancePaper(old,bars,p,costs,{quoteDrivenEntries:true,
    signals:research.signals,signalPolicies:research.policies});
   s.books[coin]=result.book;
   return {changed:true,kind:"CLOSED_CANDLE_SCAN",coin,
    newCandles:result.newCandles,open:!!result.book.position,
    pending:result.book.pendingSignal===1?"LONG":result.book.pendingSignal===-1?"SHORT":null,
    confirmedInFetchedHistory:research.confirmed,
    currentPolicy:result.book.pendingSignalPolicy??null,
    source:"SAVED_FORWARD_CANDLES_ONLY_NO_REPLAY_FILLS"};
  });
 }
 async observedQuote(coin,quote,costs={},now=Date.now()){
  if(!this.state?.profiles?.[coin]||!this.state.books?.[coin])
   return {changed:false,reason:"WAITING_FOR_FIRST_CLOSED_CANDLE"};
  if(quote?.coin!==coin||quote?.symbol!==coin+"USDT")
   return {changed:false,reason:"QUOTE_SYMBOL_MISMATCH"};
  const limits={maxAgeMs:1500,maxSpreadBps:15};
  // Preview is never authoritative; the serialized writer rechecks caps,
  // quote freshness and current position before saving a simulated fill.
  const previewBook=this.state.books[coin],p=this.state.profiles[coin];
  const preview=previewBook.position?applySpotPaperExit(previewBook,quote,costs,now,limits):
   applySpotPaperEntry(previewBook,quote,p,costs,now,limits);
  if(!preview.changed){this.lastGate.set(coin,{at:now,reason:preview.reason});return preview;}
  return this.#edit(s=>{
   const b=s.books[coin],open=Object.values(s.books)
     .filter(book=>book?.position).length;
   if(!b.position&&open>=MAX_OPEN)return {changed:false,reason:"V3_FORWARD_CAPACITY_REACHED"};
   const r=b.position?applySpotPaperExit(b,quote,costs,now,limits):
    applySpotPaperEntry(b,quote,s.profiles[coin],costs,now,limits);
   if(!r.changed)return r;
   s.books[coin]=r.book;
   this.lastGate.set(coin,{at:now,reason:r.reason});
   return {changed:true,kind:r.trade?"EXIT":"ENTRY",coin,
    side:r.trade?.side??(r.position?.side===1?"LONG":"SHORT"),
    netPnl:r.trade?.netPnl??null,price:r.position?.entry??r.trade?.exitPrice??null,
    signalPolicy:r.trade?.signalPolicy??r.position?.signalPolicy??null,
    forwardPaper:true,noRealOrders:true};
  });
 }
 snapshot(now=Date.now(),quotes=null,costs={}){
  const coins=SELECTIVE_V3_COINS.map(coin=>{
   const profile=this.state?.profiles?.[coin],book=this.state?.books?.[coin],
    stats=profile?summarizePaperBook(book,profile):null,
    marked=book?.position?selectiveV3Mark(coin,book.position,quotes?.get?.(coin),costs,now):null;
   return {coin,enabled:!!profile,initialized:!!book,
    baseStrategy:profile?.strategy??null,forwardOnly:true,
    open:book?.position?{side:book.position.side===1?"LONG":"SHORT",
      entry:book.position.entry,stop:book.position.stop,
      target:book.position.target,qty:book.position.qty,
      policy:book.position.signalPolicy,
      enteredAt:new Date(book.position.entryTime).toISOString()}:null,
    mark:marked,
    pendingSignal:book?.pendingSignal===1?"LONG":book?.pendingSignal===-1?"SHORT":null,
    pendingPolicy:book?.pendingSignalPolicy??null,
    closed:stats?.trades??0,
    // Cumulative realized equity is authoritative; the retained exit tail
    // can rotate at 300 records and must never be called lifetime PnL.
    realizedNetUSDT:book&&Number.isFinite(Number(book.realizedEquity))&&
      Number.isFinite(Number(book.capital))?
      Number(book.realizedEquity)-Number(book.capital):null,
    retainedExitNetUSDT:stats?.netPnl??null,
    profitFactor:stats?.profitFactor??null,winRatePct:stats?.winRatePct??null,
    maxClosedDrawdownPct:stats?.maxClosedDrawdownPct??null,
    recordedEquityUSDT:book?.realizedEquity??null,
    lastScanAt:book?.lastScanAt??null,
    lastGate:this.lastGate.get(coin)??null,
    lastExits:(book?.trades??[]).slice(-6).map(x=>({side:x.side,
      policy:x.signalPolicy,netPnl:x.netPnl,at:x.exitTime,
      entryTime:x.entryTime,exitTime:x.exitTime,
      entryPrice:x.entryPrice,exitPrice:x.exitPrice,
      qty:x.qty,entryFee:x.entryFee,exitFee:x.exitFee,
      stopAtEntry:x.initialStop??null,
      reason:x.reason,executionSource:x.executionSource}))};
  });
  return {mode:"INDEPENDENT_V3_SELECTIVE_REVERSAL_PAPER",experiment:EXPERIMENT,
   asOf:new Date(now).toISOString(),paperOnly:true,liveOrders:false,
   provenProfitability:false,autoPromotion:false,originalUntouched:true,
   challengerUntouched:true,initialCapitalPerCoinUSDT:1000,
   maxConcurrentNewPaperPositions:MAX_OPEN,coins,
   warning:"New separate forward paper ledger only. Failed LONG/SHORT breakout confirmation is not a proven profitable edge. Original paper settings, trades and positions are never changed. Simulated shorts do not include borrowing/funding."};
 }
}
