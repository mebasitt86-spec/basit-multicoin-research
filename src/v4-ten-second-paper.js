// Independent persistent paper ledger for the V4 10-second signal challenger.
// It never reads or mutates the active V4 book and never sends exchange orders.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {atr} from "./indicators.js";
import {sizeObservedPaperPosition} from "./forward-risk.js";

const VERSION=1;
const LEDGER_ID="V4_10S_SPOT_PAPER_CHALLENGER_20261218";
const STEP_10=10000,STEP_30=1800000;
const FEE_BPS=10,ENTRY_SLIP_BPS=2,EXIT_STRESS_SLIP_BPS=10;
const RISK_PCT=0.05,EXPOSURE_PCT=2.5;
const STOP_ATR30=0.35,TARGET_R=3.2,MAX_HOLD_MS=4*60*60*1000;
const MIN_NOTIONAL_USDT=5,MAX_SPREAD_BPS=18,MAX_QUOTE_AGE_MS=1500;
const finite=Number.isFinite,positive=x=>finite(x)&&x>0;
const allowedPolicy=new Set(["V4_10S_REGIME_PULLBACK_LONG","V4_10S_REGIME_PULLBACK_SHORT"]);
const quoteSourceOK=q=>typeof q?.source==="string"&&q.source.startsWith("BINANCE_SPOT_");
const sideName=s=>s===1?"LONG":"SHORT";
const round=(x,d=8)=>finite(x)?Number(x.toFixed(d)):null;

function seed(now=Date.now()){
 return {version:VERSION,id:LEDGER_ID,paperOnly:true,realOrders:false,
  startedAt:now,initialCapital:1000,equity:1000,signals:0,entries:0,exits:0,
  positions:{},trades:[],lastSignalBarByCoin:{},lastDecisionByCoin:{},
  rejectionCounts:{},lastUpdatedAt:now};
}
function validSavedState(s){
 return !!(s&&s.version===VERSION&&s.id===LEDGER_ID&&s.paperOnly===true&&
  s.realOrders===false&&positive(s.initialCapital)&&finite(s.equity)&&s.equity>=0&&
  Number.isSafeInteger(s.startedAt)&&Array.isArray(s.trades)&&
  s.positions&&typeof s.positions==="object"&&!Array.isArray(s.positions)&&
  s.lastSignalBarByCoin&&typeof s.lastSignalBarByCoin==="object"&&
  s.lastDecisionByCoin&&typeof s.lastDecisionByCoin==="object"&&
  s.rejectionCounts&&typeof s.rejectionCounts==="object"&&
  Object.entries(s.positions).every(([coin,p])=>/^[A-Z0-9]{2,16}$/.test(coin)&&
   p?.coin===coin&&[-1,1].includes(p.side)&&positive(p.qty)&&positive(p.entry)&&
   positive(p.stop)&&positive(p.target)&&Number.isSafeInteger(p.entryAt)&&
   p.paperOnly===true&&p.realOrders===false));
}
function currentQuote(q,now,maxAge=MAX_QUOTE_AGE_MS){
 return !!(q&&quoteSourceOK(q)&&Number.isSafeInteger(q.receivedAt)&&
  q.receivedAt<=now&&now-q.receivedAt>=0&&now-q.receivedAt<=maxAge&&
  positive(q.bid)&&positive(q.ask)&&q.ask>=q.bid&&
  finite(q.spreadBps)&&q.spreadBps>=0&&q.spreadBps<=MAX_SPREAD_BPS&&
  finite(q.bidQty)&&q.bidQty>0&&finite(q.askQty)&&q.askQty>0);
}
function pnlAtExit(side,qty,entry,rawExit,exitSlipBps=EXIT_STRESS_SLIP_BPS){
 const exit=rawExit*(1-side*exitSlipBps/10000);
 const gross=side*qty*(exit-entry);
 const fees=qty*(entry+exit)*FEE_BPS/10000;
 return {exit,fees,net:gross-fees};
}
function increment(map,key){map[key]=(map[key]??0)+1;}

export class V4TenSecondPaper{
 constructor(dir,{clock=Date.now,initialCapital=1000,entriesEnabled=true,
  entryPauseReason="NEW_ENTRIES_PAUSED"}={}){
  if(typeof entriesEnabled!=="boolean")throw Error("V4 10s entriesEnabled must be boolean");
  this.dir=dir;this.file=join(dir,"v4-10s-paper-v1.json");
  this.clock=clock;this.initialCapital=initialCapital;
  this.entriesEnabled=entriesEnabled;
  this.entryPauseReason=String(entryPauseReason||"NEW_ENTRIES_PAUSED");
  this.state=null;this.queue=Promise.resolve();this.disabled=false;
 }
 async init(){
  if(!positive(this.initialCapital))throw Error("INVALID_V4_10S_INITIAL_CAPITAL");
  await mkdir(this.dir,{recursive:true});
  let saved;
  try{saved=JSON.parse(await readFile(this.file,"utf8"));}
  catch(e){if(e.code!=="ENOENT")throw e;}
  if(saved===undefined)saved=seed(this.clock());
  if(!validSavedState(saved))throw Error("INVALID_V4_10S_PAPER_LEDGER_PRESERVED");
  this.state=saved;
  await this.#save(saved);
  return this;
 }
 async #save(state){
  const tmp=join(this.dir,".v4-10s-paper-"+randomUUID()+".tmp");
  await writeFile(tmp,JSON.stringify(state),{mode:0o600});
  await rename(tmp,this.file);
 }
 async #mutate(change){
  const job=this.queue.then(async()=>{
   if(this.disabled)return {changed:false,reason:"PAPER_LEDGER_DISABLED"};
   const draft=structuredClone(this.state);
   const result=change(draft);
   if(result?.changed!==true)return result??{changed:false};
   draft.lastUpdatedAt=this.clock();
   try{await this.#save(draft);this.state=draft;return result;}
   catch(e){this.disabled=true;throw e;}
  });
  this.queue=job.catch(()=>{});
  return job;
 }
 #reject(state,coin,reason,extra={}){
  increment(state.rejectionCounts,reason);
  state.lastDecisionByCoin[coin]={at:new Date(this.clock()).toISOString(),
   coin,reason,...extra,paperOnly:true,realOrders:false};
  return {changed:true,created:false,coin,reason};
 }
 async processDecision(coin,decision,quote,contextBars,now=this.clock()){
  if(this.disabled||!this.state)return {changed:false,reason:"PAPER_LEDGER_DISABLED"};
  if(!this.entriesEnabled)return {changed:false,created:false,reason:"NEW_ENTRIES_PAUSED",
   pauseReason:this.entryPauseReason,paperOnly:true,realOrders:false};
  if(!/^[A-Z0-9]{2,16}$/.test(coin)||!Number.isSafeInteger(now)||
     !decision||![1,-1].includes(decision.side))return {changed:false,reason:"NO_CANDIDATE"};
  return this.#mutate(state=>{
   const barAt=decision.microBarAt;
   if(!Number.isSafeInteger(barAt)||barAt%STEP_10!==0||
      state.lastSignalBarByCoin[coin]>=barAt)
    return {changed:false,reason:"DUPLICATE_OR_INVALID_SIGNAL_BAR"};
   state.lastSignalBarByCoin[coin]=barAt;
   state.signals++;
   if(!allowedPolicy.has(decision.policy)||
      (decision.side===1)!==(decision.policy==="V4_10S_REGIME_PULLBACK_LONG"))
    return this.#reject(state,coin,"UNAPPROVED_10S_POLICY",{side:decision.side,policy:decision.policy});
   if(state.positions[coin])
    return this.#reject(state,coin,"POSITION_ALREADY_OPEN",{side:sideName(decision.side),policy:decision.policy});
   if(!Number.isSafeInteger(decision.contextAt)||
      !Array.isArray(contextBars)||contextBars.length<30||
      contextBars.at(-1)?.time!==decision.contextAt||
      !Number.isSafeInteger(contextBars.at(-1)?.time)||
      contextBars.at(-1).time+STEP_30>now)
    return this.#reject(state,coin,"MISSING_OR_STALE_30M_CONTEXT");
   const atr30=atr(contextBars,14).at(-1),atr10=Number(decision.atr10s);
   if(!positive(atr30)||!positive(atr10))
    return this.#reject(state,coin,"INVALID_ATR_CONTEXT");
   if(!currentQuote(quote,now))
    return this.#reject(state,coin,"STALE_OR_UNSAFE_SPOT_QUOTE",{
     quoteAgeMs:Number.isSafeInteger(quote?.receivedAt)?now-quote.receivedAt:null,
     spreadBps:quote?.spreadBps??null,quoteSource:quote?.source??null});
   if(quote.receivedAt<barAt+STEP_10)
    return this.#reject(state,coin,"QUOTE_NOT_AFTER_SIGNAL_BAR");
   const side=decision.side;
   const displayedDepth=side===1?quote.askQty:quote.bidQty;
   const rawEntry=side===1?quote.ask:quote.bid;
   const entry=rawEntry*(1+side*ENTRY_SLIP_BPS/10000);
   const stopDistance=Math.max(STOP_ATR30*atr30,4*atr10);
   const targetDistance=TARGET_R*stopDistance;
   if(!(entry>stopDistance&&stopDistance>0))
    return this.#reject(state,coin,"INVALID_STOP_DISTANCE");
   const size=sizeObservedPaperPosition({side,entry,stopDistance,
    equity:state.equity,riskPct:RISK_PCT,maxExposurePct:EXPOSURE_PCT,
    feeBps:FEE_BPS,slippageBps:EXIT_STRESS_SLIP_BPS});
   if(!size||!positive(size.qty))
    return this.#reject(state,coin,"RISK_SIZING_REJECTED");
   if(size.notional<MIN_NOTIONAL_USDT)
    return this.#reject(state,coin,"BELOW_MINIMUM_PAPER_NOTIONAL",{
     notional:round(size.notional,4),minimumNotional:MIN_NOTIONAL_USDT});
   if(size.qty>displayedDepth)
    return this.#reject(state,coin,"TOP_OF_BOOK_DEPTH_TOO_SMALL",{
     requiredQty:round(size.qty),displayedQty:round(displayedDepth)});
   const stop=entry-side*stopDistance,target=entry+side*targetDistance;
   const stressedStop=pnlAtExit(side,size.qty,entry,stop);
   const stressedTarget=pnlAtExit(side,size.qty,entry,target);
   const netR=stressedTarget.net/Math.max(1e-12,-stressedStop.net);
   if(!(stressedStop.net<0&&stressedTarget.net>0&&
      -stressedStop.net<=size.effectiveRiskBudgetUSDT+1e-8&&netR>=1.05))
    return this.#reject(state,coin,"COST_OR_STRESSED_REWARD_RISK_REJECTED",{
     stressedStopNetUSDT:round(stressedStop.net,6),
     stressedTargetNetUSDT:round(stressedTarget.net,6),
     stressedNetR:round(netR,4),riskBudgetUSDT:round(size.effectiveRiskBudgetUSDT,6)});
   const p={coin,venue:"BINANCE_SPOT_OBSERVED_QUOTE",side,sideName:sideName(side),
    policy:decision.policy,entry,entryQuotePrice:rawEntry,entryAt:now,
    entryQuoteAt:quote.receivedAt,entryBarAt:barAt,contextAt:decision.contextAt,
    qty:size.qty,notional:size.notional,stop,target,stopDistance,targetDistance,
    atr10s:atr10,atr30m:atr30,entrySpreadBps:quote.spreadBps,
    entryQuoteSource:quote.source,entryDisplayedQty:displayedDepth,
    entryFeeUSDT:size.entryFee,plannedStressedStopLossUSDT:-stressedStop.net,
    riskBudgetUSDT:size.effectiveRiskBudgetUSDT,stressedNetR:netR,
    maxHoldingMs:MAX_HOLD_MS,paperOnly:true,realOrders:false,
    fillDisclosure:"Estimated paper entry from a fresh observed Binance Spot top-of-book quote; not a broker fill."};
   state.positions[coin]=p;state.entries++;
   state.lastDecisionByCoin[coin]={at:new Date(now).toISOString(),coin,
    reason:"PAPER_ENTRY",side:sideName(side),policy:decision.policy,
    entry:round(entry),qty:round(size.qty),stop:round(stop),target:round(target),
    stressedNetR:round(netR,4),riskBudgetUSDT:round(size.effectiveRiskBudgetUSDT,6),
    quoteAgeMs:now-quote.receivedAt,spreadBps:quote.spreadBps,
    paperOnly:true,realOrders:false};
   return {changed:true,created:true,coin,position:structuredClone(p),
    reason:"PAPER_ENTRY",paperOnly:true,realOrders:false};
  });
 }
 async observeQuotes(quotes,now=this.clock()){
  if(this.disabled||!this.state||!Number.isSafeInteger(now))return {changed:false,reason:"PAPER_LEDGER_DISABLED"};
  return this.#mutate(state=>{
   let changed=false,closed=[];
   for(const [coin,p] of Object.entries(state.positions)){
    const q=quotes?.get?.(coin);
    if(!currentQuote(q,now)||q.receivedAt<=p.entryQuoteAt)continue;
    const rawExit=p.side===1?q.bid:q.ask;
    const stopHit=p.side===1?rawExit<=p.stop:rawExit>=p.stop;
    const targetHit=p.side===1?rawExit>=p.target:rawExit<=p.target;
    const timeHit=now-p.entryAt>=p.maxHoldingMs;
    if(!stopHit&&!targetHit&&!timeHit)continue;
    const depth=p.side===1?q.bidQty:q.askQty;
    if(depth<p.qty)continue;
    const result=pnlAtExit(p.side,p.qty,p.entry,rawExit);
    const trade={...p,exitAt:now,exitQuoteAt:q.receivedAt,
     exitQuotePrice:rawExit,exitPrice:result.exit,exitQuoteSource:q.source,
     exitSpreadBps:q.spreadBps,exitDisplayedQty:depth,
     exitFeeUSDT:p.qty*result.exit*FEE_BPS/10000,
     totalEstimatedFeesUSDT:p.entryFeeUSDT+p.qty*result.exit*FEE_BPS/10000,
     netPnlUSDT:result.net,reason:stopHit?"STOP":targetHit?"TARGET":"TIME",
     quoteObservedExit:true,paperOnly:true,realOrders:false,
     fillDisclosure:"Estimated paper exit from a later fresh Binance Spot quote; not an executed broker fill."};
    state.trades.push(trade);if(state.trades.length>1000)state.trades=state.trades.slice(-1000);
    delete state.positions[coin];state.exits++;state.equity+=result.net;
    state.lastDecisionByCoin[coin]={at:new Date(now).toISOString(),coin,
     reason:"PAPER_EXIT",exitReason:trade.reason,netPnlUSDT:round(result.net,6),
     paperOnly:true,realOrders:false};
    closed.push(trade);changed=true;
   }
   return changed?{changed:true,closed}: {changed:false,closed:[]};
  });
 }
 snapshot(now=this.clock(),quotes=null){
  const s=this.state??seed(now),positions=Object.entries(s.positions).map(([coin,p])=>{
   const q=quotes?.get?.(coin);let unrealized=null;
   if(currentQuote(q,now)&&q.receivedAt>p.entryQuoteAt){
    const exitQuote=p.side===1?q.bid:q.ask;
    unrealized=pnlAtExit(p.side,p.qty,p.entry,exitQuote).net;
   }
   return {...structuredClone(p),unrealizedNetUSDT:unrealized};
  });
  const wins=s.trades.filter(t=>t.netPnlUSDT>0),losses=s.trades.filter(t=>t.netPnlUSDT<0);
  const grossWin=wins.reduce((n,t)=>n+t.netPnlUSDT,0);
  const grossLoss=-losses.reduce((n,t)=>n+t.netPnlUSDT,0);
  const unrealized=positions.reduce((n,p)=>n+(p.unrealizedNetUSDT??0),0);
  const rejections=Object.fromEntries(Object.entries(s.rejectionCounts).sort((a,b)=>b[1]-a[1]));
  const breakdown=(keyOf)=>{
   const groups=new Map();
   for(const trade of s.trades){
    const key=String(keyOf(trade)??"UNKNOWN");
    const list=groups.get(key)??[];list.push(trade);groups.set(key,list);
   }
   return Object.fromEntries([...groups.entries()].map(([key,trades])=>{
    const groupWins=trades.filter(t=>t.netPnlUSDT>0);
    const groupLosses=trades.filter(t=>t.netPnlUSDT<0);
    const net=trades.reduce((n,t)=>n+t.netPnlUSDT,0);
    const grossPositive=groupWins.reduce((n,t)=>n+t.netPnlUSDT,0);
    const grossNegative=-groupLosses.reduce((n,t)=>n+t.netPnlUSDT,0);
    return [key,{closed:trades.length,wins:groupWins.length,losses:groupLosses.length,
     breakeven:trades.length-groupWins.length-groupLosses.length,
     winRatePct:trades.length?100*groupWins.length/trades.length:null,
     netUSDT:round(net,6),averageNetUSDT:round(net/trades.length,6),
     averageWinUSDT:groupWins.length?round(grossPositive/groupWins.length,6):null,
     averageLossUSDT:groupLosses.length?round(-grossNegative/groupLosses.length,6):null,
     profitFactor:grossNegative>0?round(grossPositive/grossNegative,4):null}];
   }).sort((a,b)=>a[0].localeCompare(b[0])));
  };
  const totalNet=s.trades.reduce((n,t)=>n+t.netPnlUSDT,0);
  const averageWin=wins.length?grossWin/wins.length:null;
  const averageLoss=losses.length?grossLoss/losses.length:null;
  return {mode:"V4_10_SECOND_SEPARATE_PAPER_CHALLENGER",id:LEDGER_ID,
   asOf:new Date(now).toISOString(),startedAt:new Date(s.startedAt).toISOString(),
   enabled:!this.disabled&&!!this.state,entriesEnabled:this.entriesEnabled,
   entryPaused:!this.entriesEnabled,entryPauseReason:this.entriesEnabled?null:this.entryPauseReason,
   paperOnly:true,realOrders:false,
   separateFromActiveV4:true,activeV4LedgerModified:false,autoPromotion:false,
   initialCapital:s.initialCapital,equity:s.equity,realizedNetUSDT:s.equity-s.initialCapital,
   unrealizedNetUSDT:unrealized,markedEquity:s.equity+unrealized,
   signals:s.signals,entries:s.entries,exits:s.exits,openCount:positions.length,
   openPositions:positions,closedTrades:s.trades.slice(-30).map(t=>structuredClone(t)),
   lastDecisionByCoin:structuredClone(s.lastDecisionByCoin),rejectionCounts:rejections,
   stats:{closed:s.trades.length,wins:wins.length,losses:losses.length,
    breakeven:s.trades.length-wins.length-losses.length,
    winRatePct:s.trades.length?100*wins.length/s.trades.length:null,
    netUSDT:round(totalNet,6),
    averageNetUSDT:s.trades.length?round(totalNet/s.trades.length,6):null,
    averageWinUSDT:averageWin===null?null:round(averageWin,6),
    averageLossUSDT:averageLoss===null?null:round(-averageLoss,6),
    profitFactor:grossLoss>0?round(grossWin/grossLoss,4):null,
    bySide:breakdown(t=>t.sideName),
    byCoin:breakdown(t=>t.coin),
    byExitReason:breakdown(t=>t.reason),
    sampleQualifiedForProfitClaims:false},
   risk:{riskPct:RISK_PCT,maxExposurePct:EXPOSURE_PCT,
    feeBpsPerSide:FEE_BPS,entrySlippageBps:ENTRY_SLIP_BPS,
    stressedExitSlippageBps:EXIT_STRESS_SLIP_BPS,
    stopAtr30m:STOP_ATR30,targetR:TARGET_R,maxHoldingHours:MAX_HOLD_MS/3600000,
    perCoinSinglePosition:true,globalPositionCap:null},
   note:this.entriesEnabled?
    "Independent simulated Spot quote challenger. Top-of-book observations are not broker fills; costs, depth, gaps and future market impact are estimates. No live orders or automatic promotion.":
    "New paper entries are paused after negative forward results. Existing open positions remain managed by fresh-quote stop/target/time exits. Saved trade history and positions are preserved; no live orders."};
 }
}
