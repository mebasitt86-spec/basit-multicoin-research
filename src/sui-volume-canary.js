// Isolated SUI 4h volume/channel ATR trail forward PAPER candidate.
// Independent persistent ledger. Never imports/mutates incumbent or challenger state.
// Start on most recent CLOSED candle only; never backfill historical paper fills.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";
import {defaultCoinConfig} from "./config.js";
import {advancePaper} from "./paper.js";
import {multifactorSignals} from "./multifactor-research.js";
import {applySpotPaperEntry} from "./spot-paper-entry.js";
import {applySpotPaperExit} from "./spot-paper-exit.js";
import {summarizePaperBook} from "./paper-performance.js";
import {hasUnprocessedClosedBar} from "./scan-schedule.js";
const VERSION="SUI_4H_CHANNEL_RELATIVE_VOLUME_TRAIL_20261114_V1";
export const SUI_CANARY_PROFILE=Object.freeze({...defaultCoinConfig("SUI"),
 timeframe:"4h",strategy:"channel_breakout",direction:"normal",exitMode:"atr_trail",
 riskPct:0.15,maxExposurePct:8,
 comment:"Independent SUI 4h forward paper experiment. Historical candidate only; no proven forward profit."});
const initial=()=>({version:1,experiment:VERSION,createdAt:new Date().toISOString(),
 quoteOnlyEntry:true,capitalPerLedgerUSDT:1000,book:null});
function quoteEntryLimits(book,quote){
 const mid=(Number(quote?.ask)+Number(quote?.bid))/2,
  atr=Number(book?.pendingSignalAtr);
 const plannedStop=SUI_CANARY_PROFILE.stopAtr*atr;
 const spreadBudget=atr>0&&mid>0?plannedStop/mid*800:4;
 return {maxAgeMs:1500,maxSpreadBps:Math.min(25,Math.max(4,spreadBudget))};
}
export class SuiVolumeCanary{
 constructor(dir){this.dir=resolve(dir);this.path=join(this.dir,"sui-4h-volume-canary.json");
  this.state=null;this.queue=Promise.resolve();this.lastGate=null;}
 async init(){
  await mkdir(this.dir,{recursive:true});
  let s=initial();
  try{
   const prior=JSON.parse(await readFile(this.path,"utf8"));
   if(prior.version!==1||prior.experiment!==VERSION||
     prior.book?.coin&&prior.book.coin!=="SUI"||
     prior.book?.timeframe&&prior.book.timeframe!=="4h")
    throw Error("Incompatible SUI canary state: existing file preserved, no auto-reset");
   s=prior;
  }catch(e){if(e.code!=="ENOENT")throw e;}
  this.state=s;await this.#save();return this;
 }
 async #save(){
  const tmp=join(this.dir,".sui-canary-"+randomUUID()+".tmp");
  await writeFile(tmp,JSON.stringify(this.state),{mode:0o600});
  await rename(tmp,this.path);
 }
 async #edit(fn){
  const job=this.queue.then(async()=>{
   const draft=structuredClone(this.state);
   const result=await fn(draft);
   if(result.changed!==true)return result;
   const original=this.state;this.state=draft;
   try{await this.#save();}catch(e){this.state=original;throw e;}
   return result;
  });
  this.queue=job.catch(()=>{});return job;
 }
 needsScan(now=Date.now()){
  return hasUnprocessedClosedBar(this.state?.book?.lastProcessedTime??null,"4h",now);
 }
 async scan(bars,costs={},now=Date.now()){
  return this.#edit(s=>{
   if(!hasUnprocessedClosedBar(s.book?.lastProcessedTime??null,"4h",now))
    return {changed:false,reason:"ALREADY_PROCESSED"};
   const series=multifactorSignals(bars,"4h",SUI_CANARY_PROFILE,
     "RELATIVE_VOLUME",null,"channel_breakout");
   const updated=advancePaper(s.book,bars,SUI_CANARY_PROFILE,costs,{
    quoteDrivenEntries:true,signals:series.signals});
   s.book=updated.book;
   s.lastScan=new Date(now).toISOString();
   return {changed:true,kind:"SUI_4H_CLOSED_CANDLE_SCAN",
    newCandles:updated.newCandles,pendingSignal:updated.book.pendingSignal,
    open:!!updated.book.position,simulated:true};
  });
 }
 async observedQuote(quote,costs={},now=Date.now()){
  if(!this.state?.book)return {changed:false,reason:"WAITING_FOR_FIRST_CLOSED_CANDLE"};
  if(!quote||quote.coin!=="SUI"||quote.symbol!=="SUIUSDT")
   return {changed:false,reason:"QUOTE_SYMBOL_MISMATCH"};
  const current=this.state.book;
  const preview=current.position?applySpotPaperExit(current,quote,costs,now,
    {maxAgeMs:1500,maxSpreadBps:25}):
    applySpotPaperEntry(current,quote,SUI_CANARY_PROFILE,costs,now,
      quoteEntryLimits(current,quote));
  if(!preview.changed){this.lastGate={at:new Date(now).toISOString(),reason:preview.reason};return preview;}
  return this.#edit(s=>{
   const book=s.book;if(!book)return {changed:false,reason:"NO_SAVED_CANARY_BOOK"};
   const result=book.position?applySpotPaperExit(book,quote,costs,now,
     {maxAgeMs:1500,maxSpreadBps:25}):
     applySpotPaperEntry(book,quote,SUI_CANARY_PROFILE,costs,now,quoteEntryLimits(book,quote));
   if(!result.changed)return result;
   s.book=result.book;
   this.lastGate={at:new Date(now).toISOString(),reason:result.reason};
   return {changed:true,kind:result.position?"ENTRY":"EXIT",side:result.position?.side??null,
    entry:result.position?.entry??null,netPnl:result.trade?.netPnl??null,simulated:true};
  });
 }
 snapshot(now=Date.now()){
  const b=this.state?.book,stats=summarizePaperBook(b,SUI_CANARY_PROFILE),p=b?.position;
  return {mode:"INDEPENDENT_FORWARD_SUI_4H_MULTIFACTOR_PAPER_CANARY",
   experiment:VERSION,at:new Date(now).toISOString(),
   enabled:true,simulated:true,liveOrders:false,
   historicalEvidence:"ONE_TRAIN_SELECTED_MODEL_PASSED_HISTORY_NOT_FORWARD_PROOF",
   model:{coin:"SUI",timeframe:"4h",strategy:"channel_breakout",
    filter:"RELATIVE_VOLUME",exitMode:"atr_trail",
    riskPct:SUI_CANARY_PROFILE.riskPct,maxExposurePct:SUI_CANARY_PROFILE.maxExposurePct},
   initialized:!!b,lastProcessedCandleAt:b?.lastProcessedTime!=null?
    new Date(b.lastProcessedTime).toISOString():null,
   lastScanAt:b?.lastScanAt??null,
   pendingSignal:b?.pendingSignal===1?"LONG":b?.pendingSignal===-1?"SHORT":null,
   open:p?{side:p.side===1?"LONG":"SHORT",entry:p.entry,
    entryTime:p.entryTime,stop:p.stop,trailActive:!!p.trailActive,qty:p.qty,
    note:"SIMULATED, use fresh bid/ask to estimate mark; no real order"}:null,
   realizedEquityUSDT:b?.realizedEquity??1000,
   performance:stats,lastQuoteGate:this.lastGate,
   lastExits:(b?.trades??[]).slice(-10).map(t=>({side:t.side,entryTime:t.entryTime,
    exitTime:t.exitTime,netPnl:t.netPnl,reason:t.reason,
    executionSource:t.executionSource??"UNKNOWN"})),
   separateFromBaseline:true,separateFromChallenger:true,
   autoPromotion:false,forwardProof:false,
   warnings:["No historical trades imported into this NEW forward canary.",
    "Spot bid/ask are paper price references; shorting, borrow costs and futures funding are NOT modeled.",
    "Any closed-bar exit fallback is modeled OHLC rather than a confirmed executable fill.",
    "Low 0.15% intended risk per independent 1,000 USDT paper allocation, subject to gap/slippage breach.",
    "Historical model was chosen after many comparisons. No profit guarantee and NO real orders."]};
 }
}
