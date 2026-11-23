import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";
import {INTERVAL_MS,validateCoinConfig} from "./config.js";
import {makeForwardChallenger,TRAIN_SELECTED,AUDIT_DATE} from "./coin-challengers.js";
import {advancePaper} from "./paper.js";
import {applySpotPaperEntry} from "./spot-paper-entry.js";
import {applySpotPaperExit} from "./spot-paper-exit.js";
import {summarizePaperBook} from "./paper-performance.js";
import {hasUnprocessedClosedBar} from "./scan-schedule.js";
import {paperEngineAdmission} from "./paper-admission.js";
import {originalLossRiskProfile} from "./original-loss-risk-guard.js";

const initial=()=>({version:1,createdAt:new Date().toISOString(),auditDate:AUDIT_DATE,coins:{}});
export function limitsForEntry(book,quote,profile){
 const mid=quote&&(Number(quote.ask)+Number(quote.bid))/2;
 const atr=Number(book?.pendingSignalAtr),stop=Number(profile?.stopAtr);
 // Cap spread relative to anticipated stop size, not a constant per coin.
 const spreadBudget=(atr>0&&mid>0&&stop>0)?(atr*stop/mid)*800:6;
 return {maxAgeMs:1500,maxSpreadBps:Math.min(25,Math.max(4,spreadBudget))};
}
export class ForwardChallengerStore{
 constructor(dir){this.dir=resolve(dir);this.file=join(this.dir,"coin-challengers.json");
  this.state=null;this.chain=Promise.resolve();this.lastGates=new Map();
  // Ephemeral bounded observations of entry gates DURING a valid next-bar
  // window. No mutation of saved paper ledgers, orders, or strategy profiles.
  this.entryGateWindows=new Map();}
 async init(){
  await mkdir(this.dir,{recursive:true});
  let s=initial();
  try{
   const raw=JSON.parse(await readFile(this.file,"utf8"));
   if(raw.version!==1||typeof raw.coins!=="object")throw Error("Incompatible challenger state; originals untouched");
   s={...s,createdAt:raw.createdAt??s.createdAt};
   for(const coin of Object.keys(TRAIN_SELECTED)){
    const saved=raw.coins[coin];if(!saved)continue;
    const {coin:_coin,symbol:_symbol,...editable}=saved.profile??{};
    const valid=validateCoinConfig(coin,editable);
    if(saved.book?.coin&&saved.book.coin!==coin)throw Error("Challenger book coin mismatch: "+coin);
    if(saved.book?.timeframe&&saved.book.timeframe!==valid.timeframe)throw Error("Challenger timeframe mismatch: "+coin);
    s.coins[coin]={...makeForwardChallenger(coin),...saved,profile:valid};
   }
  }catch(err){if(err.code!=="ENOENT")throw err;}
  for(const coin of Object.keys(TRAIN_SELECTED)){
   if(!s.coins[coin])s.coins[coin]={...makeForwardChallenger(coin),book:null};
  }
  this.state=s;
  // Avoid mutating legacy/incumbent store; independently persists all challenger metadata.
  await this.#save();
  return this;
 }
 async #save(){
  const file=join(this.dir,".challenger-"+randomUUID()+".tmp");
  await writeFile(file,JSON.stringify(this.state),{mode:0o600});
  await rename(file,this.file);
 }
 async updateCoin(coin,mutator){
  if(!this.state?.coins?.[coin])throw Error("Unsupported challenger coin");
  const job=this.chain.then(async()=>{
   const next=structuredClone(this.state),res=await mutator(next.coins[coin]);
   if(res?.changed!==true)return res;
   const prior=this.state;this.state=next;
   try{await this.#save();}catch(e){this.state=prior;throw e;}
   return res;
  });
  this.chain=job.catch(()=>{});
  return job;
 }
 // Record why an OBSERVED quote did not convert a confirmed signal into a
 // saved paper entry. Sample a repeated reason at most once every 10 seconds;
 // these are observations, never independent trade opportunities. Windows
 // disappear on process restart and are NEVER reconstructed as historical data.
 recordEntryGate(coin,book,profile,reason,now=Date.now()){
  const interval=INTERVAL_MS[profile?.timeframe],signalAt=Number(book?.pendingSignalTime);
  if(!interval||![-1,1].includes(Number(book?.pendingSignal))||
    !Number.isSafeInteger(signalAt)||signalAt<=0||!Number.isFinite(now)||
    now<signalAt+interval||now>=signalAt+2*interval)return false;
  const label=String(reason??"UNKNOWN").replace(/[^A-Z0-9_]/g,"").slice(0,64)||"UNKNOWN";
  const history=this.entryGateWindows.get(coin)??[];
  let row=history.at(-1);
  if(!row||row.signalAt!==signalAt){
   row={signalAt,expiresAt:signalAt+2*interval,side:Number(book.pendingSignal)===1?"LONG":"SHORT",
    reasonSamples:{},lastReason:null,lastSampleAt:null,samples:0,
    source:"EPHEMERAL_OBSERVED_QUOTES_ONLY"};
   this.entryGateWindows.set(coin,[...history,row].slice(-6));
  }
  if(row.lastReason===label&&row.lastSampleAt!==null&&now-row.lastSampleAt<10000)return false;
  row.reasonSamples[label]=(row.reasonSamples[label]??0)+1;
  row.samples++;row.lastReason=label;row.lastSampleAt=now;
  return true;
 }
 needsScan(coin,now=Date.now()){
  const v=this.state?.coins?.[coin];
  return !!v&&hasUnprocessedClosedBar(v.book?.lastProcessedTime??null,v.profile.timeframe,now);
 }
 async scan(coin,bars,costs,now=Date.now(),options={}){
  return this.updateCoin(coin,item=>{
   if(options.exitOnly===true&&!item.book?.position)
    return {changed:false,reason:"LEGACY_SUI_ARCHIVED_NO_NEW_ENTRIES"};
   if(!hasUnprocessedClosedBar(item.book?.lastProcessedTime??null,item.profile.timeframe,now))
    return {changed:false,reason:"ALREADY_PROCESSED"};
   // Zero every OLD SUI signal on closed bars; saved pre-switch positions
   // still update trailing stops, time exits and original stop-loss rules.
   const onlyExits=options.exitOnly===true;
   const result=advancePaper(item.book,bars,item.profile,costs,{
    quoteDrivenEntries:true,...(onlyExits?{signals:bars.map(()=>0)}:{})});
   item.book=result.book;
   return {changed:true,coin,newCandles:result.newCandles,
    pending:!!result.book.pendingSignal,open:!!result.book.position};
  });
 }
 async observedQuote(coin,quote,costs,now=Date.now(),options={}){
  const item=this.state?.coins?.[coin],book=item?.book;
  if(options.exitOnly===true&&!book?.position)
   return {changed:false,reason:"LEGACY_SUI_ARCHIVED_NO_NEW_ENTRIES"};
  if(!book||!quote)return {changed:false,reason:"WAITING_FOR_CLOSED_CANDLE_OR_QUOTE"};
  const limits=limitsForEntry(book,quote,item.profile);
  const capacity=book.position?null:this.entryCapacity(
    [-1,1].includes(Number(book.pendingSignal))?Number(book.pendingSignal):undefined);
  const risk=book.position?null:originalLossRiskProfile(book,item.profile,now);
  const preview=book.position?
    applySpotPaperExit(book,quote,costs,now,{maxAgeMs:1500,maxSpreadBps:25}):
    capacity.allowed?applySpotPaperEntry(book,quote,risk.profile,costs,now,limits):
      {changed:false,reason:capacity.reason};
  if(!book.position)
   this.recordEntryGate(coin,book,item.profile,
    preview.changed?"ENTRY_GATE_ELIGIBLE":preview.reason,now);
  if(!preview.changed){
   this.lastGates.set(coin,{at:now,reason:preview.reason,spreadBps:quote.spreadBps});
   return {changed:false,reason:preview.reason};
  }
  return this.updateCoin(coin,live=>{
   const before=live.book;if(!before)return {changed:false,reason:"NO_SAVED_BOOK"};
   if(options.exitOnly===true&&!before.position)
    return {changed:false,reason:"LEGACY_SUI_ARCHIVED_NO_NEW_ENTRIES"};
   // Recheck after queued ledger writes so parallel quote ticks cannot exceed cap.
   const capacity=before.position?null:this.entryCapacity(
     [-1,1].includes(Number(before.pendingSignal))?Number(before.pendingSignal):undefined);
   const effective=before.position?null:originalLossRiskProfile(before,live.profile,now);
   const change=before.position?
     applySpotPaperExit(before,quote,costs,now,{maxAgeMs:1500,maxSpreadBps:25}):
     capacity.allowed?applySpotPaperEntry(before,quote,effective.profile,costs,now,
       limitsForEntry(before,quote,live.profile)):
       {changed:false,reason:capacity.reason};
   if(!change.changed)return {changed:false,reason:change.reason};
   live.book=change.book;
   this.lastGates.set(coin,{at:now,reason:change.reason,spreadBps:quote.spreadBps});
   return {changed:true,coin,kind:change.position?"ENTRY":"EXIT",
    side:change.position?.side??null,entry:change.position?.entry??null,
    exit:change.trade?.exitPrice??null,netPnl:change.trade?.netPnl??null,reason:change.reason};
  });
 }
 entryCapacity(candidateSide){
  // SUI/NIGHT challenger histories are inactive archives and cannot take slots.
  return paperEngineAdmission(Object.fromEntries(
   Object.entries(this.state?.coins??{}).map(([coin,item])=>[coin,item.book])),{
    candidateSide
   });
 }
 snapshot(now=Date.now()){
  const coins={};let openCount=0,trailArmed=0,closed=0,ready=0;
  for(const [coin,item] of Object.entries(this.state?.coins??{})){
   const book=item.book,profile=item.profile,p=book?.position,stats=summarizePaperBook(book,profile);
   if(p){openCount++;if(p.trailActive)trailArmed++;}
   if(book)ready++;
   closed+=stats?.trades??0;
   coins[coin]={coin,timeframe:profile.timeframe,strategy:profile.strategy,
    direction:profile.direction,exitMode:profile.exitMode,
    riskPct:profile.riskPct,maxExposurePct:profile.maxExposurePct,
    effectiveNextEntryRiskPct:originalLossRiskProfile(book,profile,now).profile.riskPct,
    evidence:item.status,train:item.train,review:item.review,holdout:item.holdout,
    initialized:!!book,lastScanAt:book?.lastScanAt??null,
    currentGate:this.lastGates.get(coin)??null,
    // Counters are sampled during this process only; never persisted as fills.
    recentEntryGateWindows:this.entryGateWindows.get(coin)??[],
    pendingSignal:book?.pendingSignal===1?"LONG":book?.pendingSignal===-1?"SHORT":null,
    open:p?{side:p.side===1?"LONG":"SHORT",entry:p.entry,stop:p.stop,
      target:p.target,targetActive:p.exitMode!=="atr_trail",trailArmed:!!p.trailActive,
      entryTime:p.entryTime??null}:null,
    performance:stats};
  }
  return {mode:"INDEPENDENT_FORWARD_CHALLENGER_PAPER_ONLY",paperOnly:true,
   sourceAuditAt:AUDIT_DATE,at:new Date(now).toISOString(),
   markets:Object.keys(coins).length,initialized:ready,openCount,trailArmed,closedTrades:closed,
   entryCapacity:this.entryCapacity(),
   originalPaperPositionsModified:false,autoPromotion:false,
   testStatus:"NONE_OF_THE_HISTORICAL_CANDIDATES_WERE_QUALIFIED",
   coins,warnings:["Each coin starts in its OWN 1,000 USDT simulated ledger; balances are NOT one funded portfolio.",
    "Only fresh observed Binance Spot quotes create new entries/exits, never historical fill times.",
    "Shorts are hypothetical derivatives; no actual funding, borrow, broker execution, liquidation or leverage.",
    "Forward challenger trades are NOT an authorization to change existing paper settings or place real orders."]};
 }
}
