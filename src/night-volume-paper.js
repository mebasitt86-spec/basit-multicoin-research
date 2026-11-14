// NIGHT-only independent 4h volume breakout/ATR trail research. Training failed profitability gates.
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
import {quoteIsFresh} from "./spot-quotes.js";
import {validCosts} from "./backtest.js";
import {hasUnprocessedClosedBar} from "./scan-schedule.js";
import {nightSignalFunnel} from "./night-signal-funnel.js";
const VERSION="NIGHT_4H_CHANNEL_RELATIVE_VOLUME_TRAIL_20261114_V1";
export const NIGHT_PAPER_PROFILE=Object.freeze({...defaultCoinConfig("NIGHT"),
 enabled:true,timeframe:"4h",strategy:"channel_breakout",direction:"normal",exitMode:"atr_trail",
 riskPct:0.15,maxExposurePct:8,
 comment:"NIGHT-only 4h breakout + relative volume + ATR trail, UNQUALIFIED historical training. Forward paper observation only."});
const initial=()=>({version:1,experiment:VERSION,createdAt:new Date().toISOString(),
 quoteOnlyEntry:true,capitalPerLedgerUSDT:1000,book:null});
function quoteEntryLimits(book,quote){
 const mid=(Number(quote?.ask)+Number(quote?.bid))/2,
  atr=Number(book?.pendingSignalAtr);
 const plannedStop=NIGHT_PAPER_PROFILE.stopAtr*atr;
 const spreadBudget=atr>0&&mid>0?plannedStop/mid*800:4;
 return {maxAgeMs:1500,maxSpreadBps:Math.min(25,Math.max(4,spreadBudget))};
}
export class NightVolumePaper{
 constructor(dir){this.dir=resolve(dir);this.path=join(this.dir,"night-4h-volume-canary.json");
  this.state=null;this.queue=Promise.resolve();this.lastGate=null;}
 async init(){
  await mkdir(this.dir,{recursive:true});
  let s=initial();
  try{
   const prior=JSON.parse(await readFile(this.path,"utf8"));
   if(prior.version!==1||prior.experiment!==VERSION||
     prior.book?.coin&&prior.book.coin!=="NIGHT"||
     prior.book?.timeframe&&prior.book.timeframe!=="4h")
    throw Error("Incompatible NIGHT canary state: existing file preserved, no auto-reset");
   s=prior;
  }catch(e){if(e.code!=="ENOENT")throw e;}
  this.state=s;await this.#save();return this;
 }
 async #save(){
  const tmp=join(this.dir,".night-canary-"+randomUUID()+".tmp");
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
   const series=multifactorSignals(bars,"4h",NIGHT_PAPER_PROFILE,
     "RELATIVE_VOLUME",null,"channel_breakout");
   const updated=advancePaper(s.book,bars,NIGHT_PAPER_PROFILE,costs,{
    quoteDrivenEntries:true,signals:series.signals});
   s.book=updated.book;
   s.lastScan=new Date(now).toISOString();
   return {changed:true,kind:"NIGHT_4H_CLOSED_CANDLE_SCAN",
    newCandles:updated.newCandles,pendingSignal:updated.book.pendingSignal,
    open:!!updated.book.position,simulated:true};
  });
 }
 async observedQuote(quote,costs={},now=Date.now()){
  if(!this.state?.book)return {changed:false,reason:"WAITING_FOR_FIRST_CLOSED_CANDLE"};
  if(!quote||quote.coin!=="NIGHT"||quote.symbol!=="NIGHTUSDT")
   return {changed:false,reason:"QUOTE_SYMBOL_MISMATCH"};
  const current=this.state.book;
  const preview=current.position?applySpotPaperExit(current,quote,costs,now,
    {maxAgeMs:1500,maxSpreadBps:25}):
    applySpotPaperEntry(current,quote,NIGHT_PAPER_PROFILE,costs,now,
      quoteEntryLimits(current,quote));
  if(!preview.changed){this.lastGate={at:new Date(now).toISOString(),reason:preview.reason};return preview;}
  return this.#edit(s=>{
   const book=s.book;if(!book)return {changed:false,reason:"NO_SAVED_CANARY_BOOK"};
   const result=book.position?applySpotPaperExit(book,quote,costs,now,
     {maxAgeMs:1500,maxSpreadBps:25}):
     applySpotPaperEntry(book,quote,NIGHT_PAPER_PROFILE,costs,now,quoteEntryLimits(book,quote));
   if(!result.changed)return result;
   s.book=result.book;
   this.lastGate={at:new Date(now).toISOString(),reason:result.reason};
   return {changed:true,kind:result.position?"ENTRY":"EXIT",side:result.position?.side??null,
    entry:result.position?.entry??null,netPnl:result.trade?.netPnl??null,simulated:true};
  });
 }
 snapshot(now=Date.now(),quote=null,costs={}){
  const b=this.state?.book,stats=summarizePaperBook(b,NIGHT_PAPER_PROFILE),p=b?.position;
  const mark={status:p?"QUOTE_NOT_AVAILABLE":"NO_OPEN_POSITION",
   quoteAgeMs:null,referencePrice:null,estimatedNetPnlUSDT:null,
   topBookSufficient:false,spreadBps:null,estimatedEquityUSDT:null,
   asOf:new Date(now).toISOString()};
  if(p){
   const side=Number(p.side),qty=Number(p.qty),entry=Number(p.entry);
   const entryFee=p.entryFee==null?NaN:Number(p.entryFee);
   const equity=Number(b.realizedEquity);
   const c=validCosts(costs);
   const rightSymbol=quote?.coin==="NIGHT"&&quote?.symbol==="NIGHTUSDT";
   if(!rightSymbol)mark.status="QUOTE_SYMBOL_MISMATCH_OR_MISSING";
   else if(!quoteIsFresh(quote,now,1500))mark.status="STALE_OR_FUTURE_QUOTE";
   else if(![-1,1].includes(side)||!(qty>0&&entry>0&&entryFee>=0&&
      Number.isFinite(entryFee)&&Number.isFinite(equity)))
    mark.status="INVALID_POSITION_OR_ENTRY_FEE";
   else{
    const price=side===1?quote.bid:quote.ask,
     depth=side===1?quote.bidQty:quote.askQty,
     spread=Number(quote.spreadBps);
    mark.quoteAgeMs=now-quote.receivedAt;
    mark.referencePrice=price;
    mark.spreadBps=Number.isFinite(spread)?spread:null;
    mark.topBookSufficient=Number.isFinite(depth)&&depth>=qty;
    if(!mark.topBookSufficient)mark.status="INSUFFICIENT_TOP_BOOK_DEPTH";
    else if(!Number.isFinite(spread)||spread>25)mark.status="SPREAD_TOO_WIDE";
    else{
     const exit=price*(1-side*c.slippageBps/10000);
     const exitFee=qty*exit*c.feeBps/10000;
     const pnl=side*qty*(exit-entry)-entryFee-exitFee;
     if(Number.isFinite(pnl)&&exit>0){
      mark.status="FRESH_EXECUTABLE_SIDE_ESTIMATE";
      mark.estimatedNetPnlUSDT=Math.round(pnl*10000)/10000;
      mark.estimatedEquityUSDT=Math.round((equity+pnl)*10000)/10000;
     }else mark.status="INVALID_MARK";
    }
   }
  }
  return {mode:"INDEPENDENT_FORWARD_NIGHT_4H_MULTIFACTOR_PAPER_CANARY",
   experiment:VERSION,at:new Date(now).toISOString(),
   enabled:true,simulated:true,liveOrders:false,approved:false,trainingApproved:false,
   historicalEvidence:"NIGHT_24_MODELS_ONE_TRAIN_PASS_FAILED_HOLDOUT_ACTIVE_TRAIN_LOSING",
   model:{coin:"NIGHT",timeframe:"4h",strategy:"channel_breakout",
    filter:"RELATIVE_VOLUME",exitMode:"atr_trail",
    riskPct:NIGHT_PAPER_PROFILE.riskPct,maxExposurePct:NIGHT_PAPER_PROFILE.maxExposurePct},
   initialized:!!b,lastProcessedCandleAt:b?.lastProcessedTime!=null?
    new Date(b.lastProcessedTime).toISOString():null,
   lastScanAt:b?.lastScanAt??null,
   pendingSignal:b?.pendingSignal===1?"LONG":b?.pendingSignal===-1?"SHORT":null,
   pendingSignalTime:Number.isSafeInteger(b?.pendingSignalTime)?b.pendingSignalTime:null,
   pendingSignalAtr:Number.isFinite(b?.pendingSignalAtr)&&b.pendingSignalAtr>0?b.pendingSignalAtr:null,
   open:p?{side:p.side===1?"LONG":"SHORT",entry:p.entry,
    entryTime:p.entryTime,stop:p.stop,trailActive:!!p.trailActive,qty:p.qty,
    note:"SIMULATED, use fresh bid/ask to estimate mark; no real order"}:null,
   realizedEquityUSDT:b?.realizedEquity??1000,
   signalFunnel:nightSignalFunnel(b),
   mark,performance:stats,lastQuoteGate:this.lastGate,
   lastExits:(b?.trades??[]).slice(-10).map(t=>({side:t.side,entryTime:t.entryTime,
    exitTime:t.exitTime,entryPrice:t.entryPrice??null,exitPrice:t.exitPrice??null,
    qty:t.qty??null,netPnl:t.netPnl??null,reason:t.reason,
    executionSource:t.executionSource??"UNKNOWN"})),
   separateFromBaseline:true,separateFromChallenger:true,
   autoPromotion:false,forwardProof:false,
   warnings:["No historical trades imported into this NEW forward canary.",
    "Spot bid/ask are paper price references; shorting, borrow costs and futures funding are NOT modeled.",
    "Any closed-bar exit fallback is modeled OHLC rather than a confirmed executable fill.",
    "Low 0.15% intended risk per independent 1,000 USDT paper allocation, subject to gap/slippage breach.",
    "NIGHT active volume+ATR candidate lost training. One other training-selected model lost holdout. NOT a qualified profitable model."]};
 }
}
