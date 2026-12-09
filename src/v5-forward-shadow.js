// Four-coin forward research pilot. Independent of V4 and all old ledgers.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";
import {defaultCoinConfig} from "./config.js";
import {v5ExpansionSignals,V5_PROFILE,V5_BASE_COSTS} from "./v5-1h-expansion-research.js";
import {advancePaper} from "./paper.js";
import {applySpotPaperEntry} from "./spot-paper-entry.js";
import {applySpotPaperExit} from "./spot-paper-exit.js";
import {hasUnprocessedClosedBar} from "./scan-schedule.js";
import {summarizePaperBook} from "./paper-performance.js";
import {selectiveV3Mark} from "./selective-v3-mark.js";
import {v5RangeReclaimSignals,v5ReclaimPlan,v5ReclaimCohorts,V5_RECLAIM_RISK} from "./v5-range-reclaim.js";

export const V5_FORWARD_COINS=Object.freeze(["BTC","ETC","FIL","SOL"]);
const HOUR=3600000,ID="V5_1H_FOUR_COIN_SHADOW_20261127";
const limits={maxAgeMs:1500,maxSpreadBps:18,minNetReferenceR:1.2};
const profile=coin=>({...defaultCoinConfig(coin),...V5_PROFILE,coin,
 enabled:true,strategy:"regime_adaptive",direction:"normal",exitMode:"fixed"});
const seed=now=>({version:1,id:ID,startedAt:now,paperOnly:true,realOrders:false,
 books:Object.fromEntries(V5_FORWARD_COINS.map(c=>[c,null]))});
export class V5ForwardShadow {
 constructor(dir,{clock=Date.now,signalFn=v5ExpansionSignals,reclaim=false,entriesEnabled=true}={}){
  this.reclaim=reclaim;this.entriesEnabled=entriesEnabled!==false;
  this.dir=resolve(dir);this.file=join(this.dir,"v5-four-coin-forward-shadow.json");
  this.clock=clock;this.signalFn=reclaim?v5RangeReclaimSignals:signalFn;this.state=null;this.queue=Promise.resolve();
  this.errors={};this.denials={};
 }
 async init(){
  await mkdir(this.dir,{recursive:true});
  try{this.state=JSON.parse(await readFile(this.file,"utf8"));}
  catch(e){if(e.code!=="ENOENT")throw e;this.state=seed(this.clock());}
  const d=this.state;
  if(d?.version!==1||d.id!==ID||d.paperOnly!==true||d.realOrders!==false||
     !Number.isSafeInteger(d.startedAt)||!d.books||
     Object.keys(d.books).length!==4||V5_FORWARD_COINS.some(c=>
     !Object.hasOwn(d.books,c)||(d.books[c]&&(d.books[c].coin!==c||
      d.books[c].timeframe!=="1h"||!Array.isArray(d.books[c].trades)))))
   throw Error("V5_SHADOW_INVALID_STATE_NO_RESET");
  if(this.reclaim&&d.reclaimAt===undefined)d.reclaimAt=this.clock();
  if(d.reclaimAt!==undefined&&(!Number.isSafeInteger(d.reclaimAt)||d.reclaimAt<d.startedAt))throw Error("INVALID_V5_RECLAIM_BOUNDARY");
  await this.save(d);return this;
 }
 async save(d){
  const temp=join(this.dir,".v5-shadow-"+randomUUID()+".tmp");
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
  return V5_FORWARD_COINS.includes(coin)&&
   hasUnprocessedClosedBar(this.state.books[coin]?.lastProcessedTime??null,"1h",now);
 }
 scan(coin,bars,now=this.clock()){
  if(!V5_FORWARD_COINS.includes(coin))return Promise.resolve({changed:false,reason:"OUTSIDE_PILOT"});
  return this.edit(d=>{
   const old=d.books[coin],last=bars.at(-1)?.time;
   if(!Number.isSafeInteger(last)||last+HOUR>now)throw Error("V5_UNCLOSED_BAR");
   if(old&&last<=old.lastProcessedTime)return {changed:false,reason:"ALREADY_SCANNED"};
   const model=this.signalFn(bars);
   // Historical warmup and outage catch-up never generate new old entries.
   // Only the newest completed candle strictly after the pilot start qualifies.
   const signals=model.side.map((s,i)=>i===bars.length-1&&
    bars[i].time+HOUR>(this.reclaim?d.reclaimAt:d.startedAt)&&bars[i].time+2*HOUR>now?s:0);
   const result=advancePaper(old,bars,profile(coin),V5_BASE_COSTS,{
    quoteDrivenEntries:true,signals,signalPolicies:model.policies});
   if(this.reclaim){result.book.pendingEntryPlan=result.book.pendingSignal?v5ReclaimPlan(model,result.book,now):null;result.book.lastReclaimDecision=model.decision;}
   d.books[coin]=result.book;delete this.errors[coin];
   return {changed:true,coin,newCandles:result.newCandles,
    pending:result.book.pendingSignal,policy:result.book.pendingSignalPolicy,
    ...(this.reclaim?{decision:model.decision}:{}),researchOnly:true};
  });
 }
 observedQuote(coin,quote,now=this.clock()){
  if(!V5_FORWARD_COINS.includes(coin))return Promise.resolve({changed:false,reason:"OUTSIDE_PILOT"});
  const b=this.state.books[coin];
  if(!b||(!b.position&&!b.pendingSignal))return Promise.resolve({changed:false,reason:"IDLE"});
  // Entry-only pause: retain the full ledger and keep exit handling live.
  if(!b.position&&!this.entriesEnabled){
   this.denials[coin]="V5_NEW_ENTRIES_PAUSED";
   return Promise.resolve({changed:false,reason:"V5_NEW_ENTRIES_PAUSED"});
  }
  // Avoid serializing or persisting on every idle quote.
  const entryOptions=(book,d)=>this.reclaim&&book.pendingSignalTime+HOUR>d.reclaimAt?{profile:{...profile(coin),...V5_RECLAIM_RISK},limits:{...limits,requireAnchoredPlan:true,anchoredEntryPlan:book.pendingEntryPlan}}:{profile:profile(coin),limits};
  const e=entryOptions(b,this.state);
  const candidate=b.position?applySpotPaperExit(b,quote,V5_BASE_COSTS,now,limits):
   applySpotPaperEntry(b,quote,e.profile,V5_BASE_COSTS,now,e.limits);
  if(!candidate.changed){this.denials[coin]=candidate.reason;
   if(candidate.reason==="ANCHOR_STRUCTURE_INVALIDATED")return this.edit(d=>{const current=d.books[coin],plan=current?.pendingEntryPlan;if(!current||current.position||!plan||plan.invalidatedAt!==null||plan.signalAt!==b.pendingSignalTime)return candidate;const opt=entryOptions(current,d);const again=applySpotPaperEntry(current,quote,opt.profile,V5_BASE_COSTS,Math.max(now,this.clock()),opt.limits);if(again.reason!=="ANCHOR_STRUCTURE_INVALIDATED")return candidate;plan.invalidatedAt=now;return {changed:true,coin,kind:"ENTRY_PLAN_INVALIDATED",reason:candidate.reason};});
   return Promise.resolve(candidate);}
  return this.edit(d=>{
   const current=d.books[coin];if(!current)return {changed:false};
   if(!current.position&&Object.values(d.books).filter(x=>x?.position).length>=2){
    this.denials[coin]="V5_SHADOW_TWO_POSITION_LIMIT";
    return {changed:false,reason:this.denials[coin]};
   }
   // The serialized write may wait behind a candle scan. Recheck the actual
   // clock so an initially fresh quote cannot become a stale saved fill.
   const commitAt=Math.max(now,this.clock());
   const opt=entryOptions(current,d);
   const result=current.position?applySpotPaperExit(current,quote,V5_BASE_COSTS,commitAt,limits):
    applySpotPaperEntry(current,quote,opt.profile,V5_BASE_COSTS,commitAt,opt.limits);
   if(!result.changed){this.denials[coin]=result.reason;return result;}
   d.books[coin]=result.book;delete this.denials[coin];
   return {changed:true,coin,kind:result.trade?"EXIT":"ENTRY",
    price:result.trade?.exitPrice??result.position?.entry,
    netPnl:result.trade?.netPnl??null,policy:result.trade?.signalPolicy??result.position?.signalPolicy,
    researchOnly:true,realOrders:false};
  });
 }
 snapshot(now=this.clock(),quotes=null){
  const coins=V5_FORWARD_COINS.map(coin=>{
   const b=this.state.books[coin],p=b?.position,stats=summarizePaperBook(b,profile(coin));
   return {coin,initialized:!!b,lastClosedAt:b?new Date(b.lastProcessedTime).toISOString():null,
    pending:b?.pendingSignal??0,policy:b?.pendingSignalPolicy??null,
    open:p?{side:p.side===1?"LONG":"SHORT",entry:p.entry,stop:p.stop,target:p.target,qty:p.qty,
      enteredAt:new Date(p.entryTime).toISOString()}:null,
    mark:p?selectiveV3Mark(coin,p,quotes?.get?.(coin),V5_BASE_COSTS,now):null,
    realizedNetUSDT:b?b.realizedEquity-b.capital:0,closed:b?.trades?.length??0,
    quoteExits:(b?.trades??[]).filter(t=>t.executionSource==="BINANCE_SPOT_BEST_BID_ASK").length,
    fallbackExits:(b?.trades??[]).filter(t=>t.executionSource==="CLOSED_SPOT_OHLC_FALLBACK").length,
    profitFactor:stats?.profitFactor??null,winRatePct:stats?.winRatePct??null,
    expectancy:stats?.expectancy??null,drawdownPct:stats?.maxClosedDrawdownPct??null,
    lastExit:b?.trades?.length?b.trades.at(-1):null,
    error:this.errors[coin]??null,lastGate:this.denials[coin]??null,lastDecision:b?.lastReclaimDecision??null};
  });
  return {mode:"V5_FOUR_COIN_FORWARD_SHADOW",startedAt:new Date(this.state.startedAt).toISOString(),
   paperOnly:true,realOrders:false,autoPromoted:false,provenProfitable:false,
   entriesEnabled:this.entriesEnabled,entryPaused:!this.entriesEnabled,
   separateFromV4:true,historyImported:false,coins,
   initialized:coins.filter(c=>c.initialized).length,open:coins.filter(c=>c.open).length,
   closed:coins.reduce((a,c)=>a+c.closed,0),netUSDT:coins.reduce((a,c)=>a+c.realizedNetUSDT,0),
   asOf:new Date(now).toISOString(),
   markedOpen:coins.filter(c=>c.open&&c.mark?.markStatus==="FRESH_EXECUTABLE_SIDE_ESTIMATE").length,
   unpricedOpen:coins.filter(c=>c.open&&c.mark?.markStatus!=="FRESH_EXECUTABLE_SIDE_ESTIMATE").length,
   unrealizedNetUSDT:coins.some(c=>c.open&&c.mark?.markStatus!=="FRESH_EXECUTABLE_SIDE_ESTIMATE")?null:coins.reduce((a,c)=>a+(c.mark?.netUnrealizedUSDT??0),0),
   maxOpen:2,riskPct:this.reclaim ? .05 : .12,maxExposurePct:this.reclaim?2.5:6,
   ...(this.reclaim?{entryRevision:v5ReclaimCohorts(this.state.books,this.state.reclaimAt)}:{}),
   note:"Separate research pilot; four independent 1000 USDT virtual wallets; no V4 PnL mixing; V5 Telegram alerts labeled and counted separately. Entry uses observed Spot quotes; OHLC fallback exits separately counted; no borrow/funding modeled. An entry pause preserves history and still permits exits."};
 }
}
