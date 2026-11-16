// Independently persisted, FORWARD-ONLY research paper for stricter SHORT
// trend-pullback entries on LINK and NEAR. Does not modify Original/Challenger.
// No backfill of saved trades, no live orders, no automatic promotion.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";
import {INTERVAL_MS} from "./config.js";
import {ema,rsi,atr} from "./indicators.js";
import {signalSeries} from "./strategy.js";
import {advancePaper} from "./paper.js";
import {applySpotPaperEntry} from "./spot-paper-entry.js";
import {applySpotPaperExit} from "./spot-paper-exit.js";
import {summarizePaperBook} from "./paper-performance.js";
import {hasUnprocessedClosedBar} from "./scan-schedule.js";

export const SHORT_REGIME_COINS=Object.freeze(["LINK","NEAR"]);
export const SHORT_REGIME_EXPERIMENT="LINK_NEAR_DECLINING_EMA55_SHORT_V1_20261116";
const TF="30m",CAPITAL=1000;
export function eligibleOriginalShortProfile(profile,coin){
 return SHORT_REGIME_COINS.includes(coin)&&profile?.coin===coin&&
  profile?.enabled===true&&profile.timeframe===TF&&
  profile.strategy==="trend_pullback"&&profile.direction==="normal"&&
  profile.exitMode==="fixed";
}
export function independentShortProfile(original,coin){
 if(!eligibleOriginalShortProfile(original,coin))
  throw Error("Original profile is not enabled 30m normal trend_pullback fixed: "+coin);
 return {...original,coin,enabled:true,timeframe:TF,strategy:"trend_pullback",
  direction:"normal",exitMode:"fixed",
  // Deliberately SMALLER independent PAPER sizing than Original; never shares wallet.
  riskPct:Math.min(0.25,original.riskPct),
  maxExposurePct:Math.min(8,original.maxExposurePct),
  comment:"Forward-only isolated SHORT-entry-regime experiment. NOT qualified for Original."};
}
// A preregistered filter, identical for LINK and NEAR, only using CLOSED bars.
// Not tuned on train/review/holdout. Baseline strategy is called unchanged.
export function stricterShortSignals(bars,profile){
 if(!eligibleOriginalShortProfile(profile,profile?.coin))
  throw Error("Short regime only supports verified 30m normal trend_pullback fixed model");
 const raw=signalSeries(bars,profile),closes=bars.map(x=>x.close);
 const slow=ema(closes,55),vol=atr(bars,14),osc=rsi(closes,14);
 const signals=raw.signals.map((s,i)=>{
  if(s!==-1||i<70)return 0;  // This independent candidate NEVER opens LONG.
  const b=bars[i],v=vol[i],slope=slow[i]-slow[i-4];
  if(!Number.isFinite(v)||v<=0||!Number.isFinite(slow[i])||
    !Number.isFinite(slow[i-4])||!Number.isFinite(osc[i]))return 0;
  // Slope down, bearish close below slow EMA by at least 0.20 ATR,
  // and RSI below 49 (but above 28 to avoid chasing oversold extremes).
  return slope<0&&b.close<slow[i]-0.20*v&&
   osc[i]>=28&&osc[i]<49?-1:0;
 });
 const originalShortSignals=raw.signals.filter(x=>x===-1).length,
  accepted=signals.filter(x=>x===-1).length;
 return {signals,originalShortSignals,accepted,
  blocked:originalShortSignals-accepted,
  conditions:"EMA55_DOWN_4_CLOSED_BARS_AND_CLOSE_BELOW_EMA55_BY_0_20_ATR_AND_28_LE_RSI14_LT_49",
  source:"CLOSED_30M_CANDLES_ONLY",noLookahead:true};
}
const initial=profiles=>({version:1,experiment:SHORT_REGIME_EXPERIMENT,
 createdAt:new Date().toISOString(),capitalPerIndependentLedgerUSDT:CAPITAL,
 profiles,books:Object.fromEntries(Object.keys(profiles).map(coin=>[coin,null]))});
export class ShortRegimePaper{
 constructor(dir){this.dir=resolve(dir);this.path=join(this.dir,"short-regime-link-near-v1.json");
  this.state=null;this.queue=Promise.resolve();this.gates=new Map();}
 async init(originalProfiles){
  await mkdir(this.dir,{recursive:true});
  let s=null;
  try{s=JSON.parse(await readFile(this.path,"utf8"));}
  catch(e){if(e.code!=="ENOENT")throw e;}
  if(!s){
   const profiles={};
   for(const coin of SHORT_REGIME_COINS){
    const item=originalProfiles?.[coin];
    if(eligibleOriginalShortProfile(item,coin))
     profiles[coin]=independentShortProfile(item,coin);
   }
   s=initial(profiles);
  }else{
   if(s.version!==1||s.experiment!==SHORT_REGIME_EXPERIMENT||
    !s.profiles||!s.books||typeof s.profiles!=="object"||
    typeof s.books!=="object"||Object.keys(s.profiles).some(c=>
     !SHORT_REGIME_COINS.includes(c)||!eligibleOriginalShortProfile(s.profiles[c],c))||
    Object.keys(s.books).some(c=>!SHORT_REGIME_COINS.includes(c))||
    Object.entries(s.books).some(([c,b])=>b&&
      (b.coin!==c||b.timeframe!==TF)))
    throw Error("Incompatible short-regime file; retained, never reset");
  }
  this.state=s;await this.#save();return this;
 }
 async #save(){
  const tmp=join(this.dir,".short-regime-"+randomUUID()+".tmp");
  await writeFile(tmp,JSON.stringify(this.state),{mode:0o600});
  await rename(tmp,this.path);
 }
 async #edit(fn){
  const job=this.queue.then(async()=>{
   const draft=structuredClone(this.state),result=fn(draft);
   if(result.changed!==true)return result;
   const previous=this.state;this.state=draft;
   try{await this.#save();}catch(err){this.state=previous;throw err;}
   return result;
  });
  this.queue=job.catch(()=>{});return job;
 }
 needsScan(coin,now=Date.now()){
  if(!this.state?.profiles?.[coin])return false;
  return hasUnprocessedClosedBar(this.state.books[coin]?.lastProcessedTime??null,TF,now);
 }
 async scan(coin,bars,costs={},now=Date.now()){
  if(!this.state?.profiles?.[coin])return {changed:false,reason:"COIN_NOT_INITIALIZED"};
  return this.#edit(s=>{
   if(!hasUnprocessedClosedBar(s.books[coin]?.lastProcessedTime??null,TF,now))
    return {changed:false,reason:"ALREADY_PROCESSED"};
   const profile=s.profiles[coin],computed=stricterShortSignals(bars,profile);
   const out=advancePaper(s.books[coin],bars,profile,costs,{
    quoteDrivenEntries:true,signals:computed.signals});
   s.books[coin]=out.book;
   return {changed:true,kind:"CLOSED_CANDLE_FILTERED_SHORT_SCAN",coin,
    candles:out.newCandles,pending:out.book.pendingSignal,
    originalShortSignalsInLoadedWindow:computed.originalShortSignals,
    acceptedSignalsInLoadedWindow:computed.accepted,
    open:!!out.book.position,simulated:true,liveOrders:false};
  });
 }
 async observedQuote(coin,quote,costs={},now=Date.now()){
  if(!this.state?.profiles?.[coin]||!this.state.books[coin])
   return {changed:false,reason:"WAITING_FOR_FIRST_CLOSED_CANDLE"};
  if(!quote||quote.coin!==coin||quote.symbol!==coin+"USDT")
   return {changed:false,reason:"QUOTE_SYMBOL_MISMATCH"};
  const profile=this.state.profiles[coin];
  const limits={maxAgeMs:1500,maxSpreadBps:25};
  const preliminary=this.state.books[coin].position?
   applySpotPaperExit(this.state.books[coin],quote,costs,now,limits):
   applySpotPaperEntry(this.state.books[coin],quote,profile,costs,now,limits);
  if(!preliminary.changed){this.gates.set(coin,{at:now,reason:preliminary.reason});return preliminary;}
  return this.#edit(s=>{
   const book=s.books[coin];
   const r=book.position?applySpotPaperExit(book,quote,costs,now,limits):
    applySpotPaperEntry(book,quote,profile,costs,now,limits);
   if(!r.changed)return r;
   s.books[coin]=r.book;
   this.gates.set(coin,{at:now,reason:r.reason});
   return {changed:true,kind:r.trade?"EXIT":"ENTRY",coin,
    side:r.trade?.side??(r.position?.side===-1?"SHORT":null),
    entry:r.position?.entry??null,netPnl:r.trade?.netPnl??null,
    simulated:true,liveOrders:false,source:"OBSERVED_SPOT_BID_ASK",
    independentPaperLedger:true};
  });
 }
 snapshot(originalProfiles={},now=Date.now()){
  const rows=SHORT_REGIME_COINS.map(coin=>{
   const cfg=this.state?.profiles?.[coin],b=this.state?.books?.[coin],
    summary=cfg?summarizePaperBook(b,cfg):null,
    open=b?.position;
   return {coin,initialized:!!b,configured:!!cfg,
    originalSettingsMatch:!!cfg&&eligibleOriginalShortProfile(originalProfiles[coin],coin)&&
     ["stopAtr","targetAtr","maxHoldingBars","timeframe","strategy","direction","exitMode"]
      .every(k=>originalProfiles[coin][k]===cfg[k]),
    timeframe:cfg?.timeframe??null,strategy:cfg?.strategy??null,
    direction:"SHORT_ONLY",exitMode:cfg?.exitMode??null,
    riskPct:cfg?.riskPct??null,maxExposurePct:cfg?.maxExposurePct??null,
    lastProcessedAt:b?.lastProcessedTime==null?null:
     new Date(b.lastProcessedTime).toISOString(),
    lastScannedAt:b?.lastScanAt??null,
    pendingSignal:b?.pendingSignal===-1?"SHORT":null,
    open:open?{side:"SHORT",entry:open.entry,
      entryAt:new Date(open.entryTime).toISOString(),stop:open.stop,
      target:open.target,exitMode:open.exitMode,qty:open.qty}:null,
    closed:summary?.trades??0,netPnlUSDT:summary?.netPnl??0,
    initialCapitalUSDT:CAPITAL,
    recordedEquityUSDT:b?.realizedEquity??CAPITAL,
    lastGate:this.gates.get(coin)??null,
    recentExits:(b?.trades??[]).slice(-6).map(t=>({
      side:t.side,entryAt:t.entryTime,exitAt:t.exitTime,
      netPnlUSDT:t.netPnl,reason:t.reason,
      entrySource:t.entryExecutionSource??"UNKNOWN",
      exitSource:t.executionSource??"UNKNOWN"}))};
  });
  return {mode:"INDEPENDENT_FORWARD_SHORT_REGIME_PAPER",
   experiment:SHORT_REGIME_EXPERIMENT,asOf:new Date(now).toISOString(),
   enabled:true,simulated:true,liveOrders:false,autoPromotion:false,
   noExistingOriginalChanges:true,independentCapitalPerCoinUSDT:CAPITAL,
   coins:rows,filter:"SHORT_ONLY_EMA55_DOWN_AND_0_20_ATR_BELOW_AND_RSI_28_TO_49",
   forwardStartsFromFirstNewClosedCandle:true,
   historyNotImported:true,
   warning:"Separate forward paper canaries for LINK and NEAR. Smaller independent risk. Retained Original/Challenger ledgers never read or modified by canary trade execution. New signals only after initialization. Observed Spot best bid/ask does not prove a real SHORT fill, borrow or funding. No winning strategy has been confirmed."};
 }
}
