// Forward-only XAUUSDT paper strategy. NEVER sends exchange orders.
// Signal: completed 30m liquidity sweep candle + next completed confirmation candle.
// Independent saved ledger, separate from ORIGINAL gold, XAG and cryptocurrency.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {goldSweepConfirm,planGoldSweepPaperEntry} from "./gold-sweep-challenger.js";
import {GoldOrderflowResearch,assessGoldCostAndRisk} from "./gold-orderflow-risk.js";
import {summarizeGoldForwardEvidence} from "./gold-forward-metrics.js";
import {goldRegimeSnapshot,auditGoldSweepCandidate,recordGoldSignalAudit,
 emptyGoldSignalAudit,reviewRecentGoldCandleFunnel} from "./gold-signal-funnel.js";

const TF=1800000,PAIR="XAUUSDT";
const HISTORY_URL="https://basit-futures-research-lab-production.up.railway.app/metals/api/candles?coin=XAU&tf=30m";
const round=n=>Math.round(n*1e8)/1e8;
const seed=()=>({version:1,coin:"XAU",symbol:PAIR,strategy:"gold_sweep_confirmation_v1",
 paperOnly:true,realOrders:false,qualified:false,experimental:true,
 initialCapital:1000,equity:1000,realizedPnl:0,tradeCount:0,
 lastBar:0,position:null,pending:null,trades:[],events:[],lastSignal:null,
 createdAt:new Date().toISOString()});
const validBar=b=>b&&Number.isSafeInteger(b.t)&&b.t>0&&
 [b.o,b.h,b.l,b.c,b.v].every(v=>typeof v==="number"&&Number.isFinite(v))&&
 b.l>0&&b.h>=Math.max(b.o,b.c)&&b.l<=Math.min(b.o,b.c)&&b.v>=0;
const validBook=g=>g?.version===1&&g.coin==="XAU"&&
 g.strategy==="gold_sweep_confirmation_v1"&&g.paperOnly===true&&g.realOrders===false&&
 Number.isFinite(g.equity)&&g.equity>=0&&Number.isInteger(g.tradeCount)&&
 Array.isArray(g.trades)&&Array.isArray(g.events);

export class GoldSweepForwardPaper {
 constructor(directory,{fetcher=fetch,clock=Date.now,WebSocketCtor=globalThis.WebSocket}={}){
  this.directory=directory;this.file=join(directory,"gold-sweep-forward-v1.json");
  this.fetcher=fetcher;this.clock=clock;this.WebSocketCtor=WebSocketCtor;
  this.state=null;this.bars=[];this.market=null;this.book=null;
  this.orderflow=new GoldOrderflowResearch();
  this.lastFunnelResult=null;this.historicalFunnel=null;
  this.sockets={market:false,book:false};this.running=false;this.disabled=false;
  this.lastError=null;this.lastCandleAt=null;this.lastQuoteAt=null;this.writeQueue=Promise.resolve();
 }
 async init(){
  await mkdir(this.directory,{recursive:true});
  try{this.state=JSON.parse(await readFile(this.file,"utf8"));}
  catch(err){if(err.code!=="ENOENT")throw err;this.state=seed();await this.persist();}
  if(!validBook(this.state))throw Error("XAU_CHALLENGER_INVALID_SAVED_LEDGER_FAIL_CLOSED");
  return this;
 }
 event(type,details={}){
  if(!this.state)return;
  this.state.events.push({time:new Date(this.clock()).toISOString(),type,...details});
  if(this.state.events.length>500)this.state.events=this.state.events.slice(-500);
 }
 persist(){
  if(this.disabled||!this.state)return Promise.resolve();
  const snapshot=JSON.stringify(this.state);
  const task=this.writeQueue.then(async()=>{
   const tmp=join(this.directory,".gold-sweep-"+randomUUID()+".tmp");
   await writeFile(tmp,snapshot,{mode:0o600});
   await rename(tmp,this.file);
  });
  this.writeQueue=task.catch(err=>{
   this.disabled=true;this.lastError="PERSISTENCE_FAILED_"+String(err.message).slice(0,100);
   console.error("GOLD_FORWARD_PERSISTENCE_FAILED "+this.lastError);
  });
  return this.writeQueue;
 }
 async bootstrap(){
  const response=await this.fetcher(HISTORY_URL,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error("XAU_ARCHIVE_HTTP_"+response.status);
  const raw=await response.json();
  if(raw.coin!=="XAU"||raw.tf!=="30m"||raw.paperOnly!==true||raw.realOrders!==false||
    !Array.isArray(raw.bars))throw Error("XAU_ARCHIVE_UNVERIFIED");
  const rows=raw.bars.map(x=>({t:Number(x.time)*1000,
   o:Number(x.open),h:Number(x.high),l:Number(x.low),c:Number(x.close),v:Number(x.volume)}))
    .filter(x=>validBar(x)&&x.t+TF<=this.clock()).sort((a,b)=>a.t-b.t);
  const last=rows.slice(-320);
  if(last.length<80||last.some((b,i)=>i>0&&b.t-last[i-1].t!==TF))
   throw Error("XAU_ARCHIVE_INCOMPLETE_OR_GAPPED");
  this.bars=last;
  this.historicalFunnel=reviewRecentGoldCandleFunnel(last,160);
  const latest=last.at(-1).t;
  // Explicitly NEVER replay past missed entries after a restart/feed outage.
  if(this.state.lastBar!==latest){
   this.state.lastBar=latest;this.state.pending=null;
   this.event("NO_RETROACTIVE_BOOTSTRAP",{latest});
   await this.persist();
  }
  this.lastCandleAt=this.clock();
  return last.length;
 }
 async start(){
  if(this.running||this.disabled)return;
  this.running=true;
  try{await this.bootstrap();}
  catch(err){this.lastError=String(err.message).slice(0,160);console.warn("GOLD_FORWARD_ARCHIVE_ERROR "+this.lastError);}
  this.connect("market");this.connect("book");
  // A lost websocket must never result in retroactive signals.
  this.recovery=setInterval(()=>{
   if(this.disabled||!this.running)return;
   if(!this.bars.length||this.clock()-(this.bars.at(-1).t+TF)>3*TF)
    this.bootstrap().catch(err=>{this.lastError=String(err.message).slice(0,140);});
  },30000);this.recovery.unref?.();
 }
 connect(kind){
  if(!this.running||this.disabled||!this.WebSocketCtor)return;
  const streams=kind==="market"?
   "xauusdt@markPrice@1s/xauusdt@kline_30m/xauusdt@aggTrade":
   "xauusdt@bookTicker/xauusdt@depth20@100ms";
  const url="wss://fstream.binance.com/"+(kind==="market"?"market":"public")+"/stream?streams="+streams;
  try{
   const socket=new this.WebSocketCtor(url);
   this.sockets[kind]=false;
   socket.onopen=()=>{this.sockets[kind]=true;};
   socket.onmessage=e=>{try{
    const outer=JSON.parse(String(e.data)),d=outer.data??outer;
    if(d.s!==PAIR||(d.st!=null&&d.st!==1))return;
    if(kind==="market"&&d.e==="kline"){
     if(d.k?.x===true)this.acceptClosedBar({
      t:Number(d.k.t),o:+d.k.o,h:+d.k.h,l:+d.k.l,c:+d.k.c,v:+d.k.v});
     return;
    }
    const now=this.clock();
    if(kind==="market"&&d.e==="aggTrade"){
     this.orderflow.ingestAggTrade(d,now);return;
    }
    if(kind==="book"&&(d.e==="depthUpdate"||
       Array.isArray(d.b)&&Array.isArray(d.a))){
     this.orderflow.ingestDepth(d,now);return;
    }
    const at=Number(d.E??d.T);
    if(!Number.isSafeInteger(at)||Math.abs(now-at)>4500)return;
    if(kind==="market"&&d.e==="markPriceUpdate"&&Number(d.p)>0)
      this.market={price:+d.p,at};
    if(kind==="book"&&d.e==="bookTicker"&&Number(d.b)>0&&Number(d.a)>=Number(d.b))
      this.book={bid:+d.b,ask:+d.a,at};
    this.tick();
   }catch(err){this.lastError="XAU_FEED_PARSE_"+String(err.message).slice(0,90);}};
   socket.onerror=()=>{this.sockets[kind]=false;};
   socket.onclose=()=>{
    this.sockets[kind]=false;
    if(this.running&&!this.disabled){const timer=setTimeout(()=>this.connect(kind),3500);timer.unref?.();}
   };
  }catch(err){
   this.sockets[kind]=false;this.lastError="XAU_WS_"+String(err.message).slice(0,90);
   const timer=setTimeout(()=>this.connect(kind),5000);timer.unref?.();
  }
 }
 acceptClosedBar(row){
  if(this.disabled||!this.state||!validBar(row)||row.t<=this.state.lastBar)return false;
  const previous=this.bars.at(-1);
  if(!previous||row.t!==previous.t+TF||this.clock()-(row.t+TF)>120000){
   this.state.lastBar=row.t;this.state.pending=null;this.bars=[];
   this.historicalFunnel=null;
   this.event("GAP_NO_BACKDATED_ENTRIES",{bar:row.t});void this.persist();
   this.bootstrap().catch(err=>{this.lastError="XAU_GAP_RECOVERY_"+String(err.message).slice(0,90);});
   return false;
  }
  this.bars.push(row);if(this.bars.length>320)this.bars.shift();
  this.historicalFunnel=reviewRecentGoldCandleFunnel(this.bars,160);
  this.state.lastBar=row.t;this.lastCandleAt=this.clock();
  const audit=auditGoldSweepCandidate(this.bars);
  this.state.signalAudit=recordGoldSignalAudit(this.state.signalAudit,audit);
  this.lastFunnelResult={...audit,hasOpenPaperPosition:!!this.state.position,
   hasPendingPaperSignal:!!this.state.pending};
  if(!this.state.position&&!this.state.pending){
   const signal=goldSweepConfirm(this.bars);
   if(signal){
    this.state.pending={...signal,expiresAt:signal.closeAt+90000};
    this.state.lastSignal={...signal,detectedAt:new Date(this.clock()).toISOString(),
     preEntryOrderflow:this.orderflow.snapshot(this.clock())};
    this.event("CONFIRMED_SWEEP_SIGNAL",{side:signal.side,sweepAt:signal.sweepAt,
      sweepLevel:signal.sweepLevel,confirmationAt:signal.signalAt});
   }
  }
  void this.persist();
  return true;
 }
 freshQuote(){
  const a=this.market,b=this.book,now=this.clock();
  if(!a||!b||!this.sockets.market||!this.sockets.book||
   now<a.at||now<b.at||now-a.at>4500||now-b.at>4500||Math.abs(a.at-b.at)>2200)
   return null;
  // Fresh positive bid/ask prices are still evidence for EXITS when spread widens.
  // Widening spread must block NEW entries, not suppress an existing STOP/TIME exit.
  if(!(a.price>0&&b.bid>0&&b.ask>=b.bid))return null;
  const spreadPct=(b.ask-b.bid)/a.price*100;
  if(!Number.isFinite(spreadPct)||spreadPct<0)return null;
  return {mark:a.price,bid:b.bid,ask:b.ask,spreadPct,
   entryEligible:spreadPct<=0.035};
 }
 tick(){
  if(this.disabled||!this.state)return;
  const now=this.clock(),g=this.state;
  if(g.pending&&now>g.pending.expiresAt){
   this.event("SIGNAL_EXPIRED",{side:g.pending.side});g.pending=null;void this.persist();
  }
  const q=this.freshQuote();if(!q)return;
  this.lastQuoteAt=now;
  if(g.position){
   const x=g.position,long=x.side==="LONG";
   // Exit trigger and modeled execution must use the same observed side:
   // LONG closes at BID, SHORT at ASK. Mark price alone is not executable.
   const observedExitSide=long?q.bid:q.ask;
   const stopHit=long?observedExitSide<=x.stop:observedExitSide>=x.stop;
   const targetHit=long?observedExitSide>=x.target:observedExitSide<=x.target;
   const timeHit=now-Date.parse(x.entryTime)>=6*3600000;
   if(stopHit||targetHit||timeHit){
    const price=(long?q.bid:q.ask)*(1+(long?-1:1)*0.00025);
    const gross=(long?price-x.entry:x.entry-price)*x.qty,exitFee=x.qty*price*0.0005;
    const net=round(gross-x.entryFee-exitFee),reason=stopHit?"STOP":targetHit?"TARGET":"TIME";
    g.trades.push({...x,exitPrice:round(price),exitTime:new Date(now).toISOString(),
     grossPnl:round(gross),fees:round(x.entryFee+exitFee),netPnl:net,
     executionSource:"BINANCE_FUTURES_OBSERVED_QUOTE_PAPER",reason,mode:"PAPER_ONLY",
     triggerQuoteSide:long?"BID":"ASK",observedExitSideAtTrigger:observedExitSide,
     referenceMarkAtTrigger:q.mark});
    if(g.trades.length>400)g.trades=g.trades.slice(-400);
    g.equity=round(g.equity+net);g.realizedPnl=round(g.realizedPnl+net);g.tradeCount++;
    g.position=null;this.event("PAPER_EXIT",{net,reason,side:x.side});void this.persist();
   }else{
    const favorable=long?observedExitSide-x.entry:x.entry-observedExitSide;
    // A trailing stop is armed by a realizable executable-side paper quote,
    // never a more favorable mark. No stop tightening on wide spreads.
    if(q.entryEligible&&favorable>=1.2*x.initialRisk){
     const be=long?x.entry*(1+0.0015):x.entry*(1-0.0015);
     const next=long?Math.max(x.stop,be,observedExitSide-x.atr*1.2):
      Math.min(x.stop,be,observedExitSide+x.atr*1.2);
     if(long?next>x.stop+1e-8:next<x.stop-1e-8){
      x.stop=round(next);x.trailingUpdates++;
      this.event("TRAIL_STOP_UPDATED",{stop:x.stop});void this.persist();
     }
    }
   }
  }
  if(!g.position&&g.pending&&now>=g.pending.closeAt&&now<=g.pending.expiresAt){
   // A temporary wide spread must not spend the only valid paper-entry
   // opportunity. Wait up to the ORIGINAL 90s deadline for a safe quote.
   if(!q.entryEligible){
    if(!g.pending.spreadWaitLogged){
     g.pending.spreadWaitLogged=true;
     this.event("ENTRY_WAIT_WIDE_SPREAD",{side:g.pending.side,
      spreadPct:q.spreadPct,maxSpreadPct:0.035,expiresAt:g.pending.expiresAt});
     void this.persist();
    }
    return;
   }
   const sig=g.pending;
   const plan=planGoldSweepPaperEntry(sig,q.bid,q.ask,g.equity,{
    riskPct:0.25,maxNotional:1200,feeRate:0.0005,slippageRate:0.00025,targetR:1.6});
   const review=assessGoldCostAndRisk({
    equity:g.equity,startingCapital:g.initialCapital,plan,signal:sig,
    quote:q,trades:g.trades,now,riskPct:0.25
   });
   g.lastRiskReview={...review,at:new Date(now).toISOString(),signalAt:sig.signalAt};
   g.pending=null;
   if(!plan||!review.allowed){
    this.event("ENTRY_SKIPPED_RISK_OR_COST",{side:sig.side,
     reasons:review.reasons,estimatedWorstLossUSDT:review.estimatedWorstLossUSDT});
   }else{
    g.position={coin:"XAU",symbol:PAIR,side:plan.side,qty:plan.qty,
     entry:plan.entry,entryPrice:plan.entry,stop:plan.stop,initialStop:plan.stop,
     target:plan.target,initialRisk:plan.initialRisk,atr:plan.atr,
     entryFee:plan.entryFee,notional:plan.notional,initialMargin:plan.initialMargin,
     leverage:2,trailingUpdates:0,entryTime:new Date(now).toISOString(),
     timeframe:"30m",strategy:"gold_sweep_confirmation_v1",
     source:"BINANCE_FUTURES_OBSERVED_QUOTE_PAPER",fundingModeled:false,
     liquidationModeled:false,paperOnly:true,
     riskReview:review,entryOrderflow:this.orderflow.snapshot(now),
     sweepAt:sig.sweepAt,
     sweepLevel:sig.sweepLevel,confirmationAt:sig.signalAt};
    this.event("PAPER_ENTRY",{side:plan.side,entry:plan.entry,
     stop:plan.stop,target:plan.target});
   }
   void this.persist();
  }
 }
 snapshot(){
  const g=this.state??seed(),q=this.freshQuote(),p=g.position;
  let net=p?null:0;
  if(p&&q){
   const px=(p.side==="LONG"?q.bid:q.ask)*(1+(p.side==="LONG"?-1:1)*0.00025);
   net=round((p.side==="LONG"?px-p.entry:p.entry-px)*p.qty-p.entryFee-p.qty*px*0.0005);
  }
  return {...structuredClone(g),enabled:this.running&&!this.disabled,
   quoteFresh:!!q,entryQuoteEligible:!!q?.entryEligible,
   observedSpreadPct:q?.spreadPct??null,marketPriceFresh:!!q,
   orderflow:this.orderflow.snapshot(this.clock()),
   forwardEvidence:summarizeGoldForwardEvidence(g),
   goldRegime:goldRegimeSnapshot(this.bars),
   signalAudit:structuredClone(g.signalAudit??emptyGoldSignalAudit()),
   historicalFunnel:this.historicalFunnel?structuredClone(this.historicalFunnel):null,
   lastSignalDecision:this.lastFunnelResult,
   riskPolicy:{maxCostAdjustedStopRiskPct:0.25,minEstimatedNetRewardRisk:1.20,
    maxSpreadPct:0.035,maxRealizedDailyLossPct:1,maxClosedTradesPerDay:5,
    threeLossesTodayLock:true,autoOptimized:false},
   unrealizedNetExitEstimateUSDT:net,
   markedEquityUSDT:net===null?null:round(g.equity+net),
   issues:this.lastError?[this.lastError]:[],
   paperOnly:true,realOrders:false,experimental:true,qualified:false};
 }
}
