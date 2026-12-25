// Separate persistent paper ledger for the 1m pullback + 10s Spot confirmation challenger.
// This ledger is independent of active V4 and the paused legacy 10s challenger.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {atr} from "./indicators.js";
import {contiguousCompletedPriceBars,V4_1M_DATA_INTEGRITY_REVISION} from "./v4-one-minute-pullback.js";
import {sizeObservedPaperPosition} from "./forward-risk.js";

const VERSION=1;
const LEDGER_ID="V4_1M_PULLBACK_10S_CONFIRM_PAPER_20261219";
const STEP_1M=60000,STEP_10=10000,STEP_30=1800000;
const FEE_BPS=10,ENTRY_SLIP_BPS=2,EXIT_STRESS_SLIP_BPS=10;
const RISK_PCT=.025,EXPOSURE_PCT=2;
const TARGET_R=3.2,MAX_HOLD_MS=90*60*1000;
const MIN_NOTIONAL_USDT=5,MAX_SPREAD_BPS=18,MAX_QUOTE_AGE_MS=1500;
// Independent forward hypothesis: never chase a trigger by more than a quarter of its modeled risk.
const ENTRY_REVISION="V4_1M_ENTRY_INTEGRITY_20261221",MAX_CHASE_R=.25;
const ENTRY_PAUSE_REASON="V4_1M_NEGATIVE_FORWARD_EVIDENCE_20261223";
const EXCURSION_REVISION="V4_1M_OBSERVED_QUOTE_EXCURSIONS_20261222";
const excursionKey=p=>[p.coin,p.entryAt,p.entryQuoteAt].join("|");
const newExcursion=(p,startedAtEntry)=>({revision:EXCURSION_REVISION,
 key:excursionKey(p),startedAtEntry,entryAt:p.entryAt,sampleCount:0,
 firstQuoteAt:null,lastQuoteAt:null,maxObservationGapMs:null,
 maxNetR:null,minNetR:null,maxNetUSDT:null,minNetUSDT:null,
 evidence:"SAMPLED_EXECUTABLE_SIDE_QUOTES_AFTER_MODELED_COSTS_NOT_BROKER_FILLS",
 paperOnly:true,realOrders:false});
const finite=Number.isFinite,positive=x=>finite(x)&&x>0;
const allowedPolicy=new Set(["V4_1M_PULLBACK_LONG","V4_1M_PULLBACK_SHORT"]);
const quoteSourceOK=q=>typeof q?.source==="string"&&q.source.startsWith("BINANCE_SPOT_");
const sideName=s=>s===1?"LONG":"SHORT";
const quoteMatchesCoin=(q,coin)=>q?.coin===coin&&q?.symbol===coin+"USDT";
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
   p?.coin===coin&&[-1,1].includes(p.side)&&positive(p.qty)&&
   positive(p.entry)&&positive(p.stop)&&positive(p.target)&&
   Number.isSafeInteger(p.entryAt)&&p.paperOnly===true&&p.realOrders===false));
}
function currentQuote(q,now,maxAge=MAX_QUOTE_AGE_MS,maxSpread=MAX_SPREAD_BPS){
 return !!(q&&quoteSourceOK(q)&&Number.isSafeInteger(q.receivedAt)&&
  q.receivedAt<=now&&now-q.receivedAt>=0&&now-q.receivedAt<=maxAge&&
  positive(q.bid)&&positive(q.ask)&&q.ask>=q.bid&&
  finite(q.spreadBps)&&q.spreadBps>=0&&q.spreadBps<=maxSpread&&
  finite(q.bidQty)&&q.bidQty>0&&finite(q.askQty)&&q.askQty>0);
}
function pnlAtExit(side,qty,entry,rawExit,exitSlipBps=EXIT_STRESS_SLIP_BPS){
 const exit=rawExit*(1-side*exitSlipBps/10000);
 const gross=side*qty*(exit-entry);
 const fees=qty*(entry+exit)*FEE_BPS/10000;
 return {exit,fees,net:gross-fees};
}
function increment(map,key){map[key]=(map[key]??0)+1;}

export class V4OneMinutePullbackPaper{
 constructor(dir,{clock=Date.now,initialCapital=1000,entriesEnabled=true}={}){
  if(!positive(initialCapital))throw Error("INVALID_V4_1M_INITIAL_CAPITAL");
  this.dir=dir;this.file=join(dir,"v4-1m-pullback-10s-confirm-paper-v1.json");
  this.clock=clock;this.initialCapital=initialCapital;this.entriesEnabled=entriesEnabled===true;
  this.state=null;this.queue=Promise.resolve();this.disabled=false;this.excursions=new Map();
 }
 async init(){
  await mkdir(this.dir,{recursive:true});
  let saved;
  try{saved=JSON.parse(await readFile(this.file,"utf8"));}
  catch(e){if(e.code!=="ENOENT")throw e;}
  if(saved===undefined)saved=seed(this.clock());
  if(!validSavedState(saved))
   throw Error("INVALID_V4_1M_PULLBACK_PAPER_LEDGER_PRESERVED");
  this.state=saved;await this.#save(saved);return this;
 }
 async #save(state){
  const tmp=join(this.dir,".v4-1m-pullback-"+randomUUID()+".tmp");
  await writeFile(tmp,JSON.stringify(state),{mode:0o600});
  await rename(tmp,this.file);
 }
 async #mutate(change){
  const job=this.queue.then(async()=>{
   if(this.disabled)return {changed:false,reason:"PAPER_LEDGER_DISABLED"};
   const draft=structuredClone(this.state),result=change(draft);
   if(result?.changed!==true)return result??{changed:false};
   draft.lastUpdatedAt=this.clock();
   try{await this.#save(draft);this.state=draft;
    if(result.created&&result.position)this.excursions.set(result.position.coin,newExcursion(result.position,true));
    for(const p of result.closed??[])this.excursions.delete(p.coin);
    return result;}
   catch(err){this.disabled=true;throw err;}
  });
  this.queue=job.catch(()=>{});return job;
 }
 #reject(state,coin,reason,extra={}){
  increment(state.rejectionCounts,reason);
  state.lastDecisionByCoin[coin]={at:new Date(this.clock()).toISOString(),
   coin,reason,...extra,paperOnly:true,realOrders:false};
  return {changed:true,created:false,coin,reason};
 }
 async processDecision(coin,decision,quote,contextBars,now=this.clock()){
  if(this.disabled||!this.state)return {changed:false,reason:"PAPER_LEDGER_DISABLED"};
  if(!/^[A-Z0-9]{2,16}$/.test(coin)||!Number.isSafeInteger(now)||
     !decision||![1,-1].includes(decision.side))
   return {changed:false,reason:"NO_CANDIDATE"};
  return this.#mutate(state=>{
   const barAt=decision.microBarAt;
   if(!Number.isSafeInteger(barAt)||barAt%STEP_10!==0||
      state.lastSignalBarByCoin[coin]>=barAt)
    return {changed:false,reason:"DUPLICATE_OR_INVALID_SIGNAL_BAR"};
   state.lastSignalBarByCoin[coin]=barAt;state.signals++;
   if(!allowedPolicy.has(decision.policy)||
      (decision.side===1)!==(decision.policy==="V4_1M_PULLBACK_LONG"))
    return this.#reject(state,coin,"UNAPPROVED_1M_PULLBACK_POLICY",{
     side:decision.side,policy:decision.policy});
   if(state.positions[coin])
    return this.#reject(state,coin,"POSITION_ALREADY_OPEN",{
     side:sideName(decision.side),policy:decision.policy});
   // Admission-only pause: keep recording fresh candidate signals and managing
   // persisted positions. Never change the primary V4 ledger or exit rules.
   if(!this.entriesEnabled)
    return this.#reject(state,coin,ENTRY_PAUSE_REASON,{side:sideName(decision.side),policy:decision.policy});
   contextBars=contiguousCompletedPriceBars(contextBars,STEP_30,now);
   if(!Number.isSafeInteger(decision.contextAt)||!Array.isArray(contextBars)||
      contextBars.length<170||contextBars.at(-1)?.time!==decision.contextAt||
      !Number.isSafeInteger(contextBars.at(-1)?.time)||
      contextBars.at(-1).time+STEP_30>now||
      now>=contextBars.at(-1).time+2*STEP_30+2500)
    return this.#reject(state,coin,"MISSING_OR_STALE_30M_CONTEXT");
   const setupAt=decision.setupBarAt,setupCloseAt=decision.setupCloseAt;
   if(!Number.isSafeInteger(setupAt)||setupAt%STEP_1M!==0||
      setupCloseAt!==setupAt+STEP_1M||
      barAt<setupCloseAt||barAt>=setupCloseAt+STEP_1M||
      now<barAt+STEP_10||now>=setupCloseAt+STEP_1M)
    return this.#reject(state,coin,"STALE_OR_INVALID_1M_SETUP_WINDOW",{
     setupBarAt:setupAt,microBarAt:barAt});
   if(now-(barAt+STEP_10)>=STEP_10)
    return this.#reject(state,coin,"STALE_10S_TRIGGER",{
     microBarAt:barAt,triggerAgeMs:now-(barAt+STEP_10)});
   const atr30=atr(contextBars,14).at(-1),atr1=Number(decision.atr1m),
    atr10=Number(decision.atr10s);
   if(!positive(atr30)||!positive(atr1)||!positive(atr10))
    return this.#reject(state,coin,"INVALID_ATR_CONTEXT");
   if(!quoteMatchesCoin(quote,coin))
    return this.#reject(state,coin,"QUOTE_MARKET_MISMATCH");
   if(!currentQuote(quote,now))
    return this.#reject(state,coin,"STALE_OR_UNSAFE_BINANCE_SPOT_QUOTE",{
     quoteAgeMs:Number.isSafeInteger(quote?.receivedAt)?now-quote.receivedAt:null,
     spreadBps:quote?.spreadBps??null,quoteSource:quote?.source??null});
   if(quote.receivedAt<barAt+STEP_10)
    return this.#reject(state,coin,"QUOTE_NOT_AFTER_COMPLETED_10S_BAR");
   const side=decision.side,displayedDepth=side===1?quote.askQty:quote.bidQty;
   const rawEntry=side===1?quote.ask:quote.bid;
   const entry=rawEntry*(1+side*ENTRY_SLIP_BPS/10000);
   // Keep the entry trigger fast but give the trade room to clear Spot fees and stressed slippage.
   const stopDistance=Math.max(1.25*atr1,.40*atr30,4*atr10,entry*.0035);
   if(!(entry>stopDistance&&stopDistance>0))
    return this.#reject(state,coin,"INVALID_STOP_DISTANCE");
   const triggerClose=Number(decision.close10s);
   if(!positive(triggerClose))return this.#reject(state,coin,"MISSING_VERIFIED_TRIGGER_PRICE");
   const chaseR=side*(entry-triggerClose)/stopDistance;
   if(chaseR>MAX_CHASE_R)
    return this.#reject(state,coin,"ENTRY_TOO_FAR_FROM_CONFIRMED_TRIGGER",{
     triggerClose,proposedEntry:entry,chaseR:round(chaseR,4),maxChaseR:MAX_CHASE_R});
   const targetDistance=TARGET_R*stopDistance;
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
     stressedNetR:round(netR,4),
     riskBudgetUSDT:round(size.effectiveRiskBudgetUSDT,6)});
   const p={coin,venue:"BINANCE_SPOT_OBSERVED_QUOTE",
    side,sideName:sideName(side),policy:decision.policy,
    entry,entryQuotePrice:rawEntry,entryAt:now,entryQuoteAt:quote.receivedAt,
    entryRevision:ENTRY_REVISION,dataIntegrityRevision:V4_1M_DATA_INTEGRITY_REVISION,
    triggerAgeMs:now-(barAt+STEP_10),contextContiguousBars:contextBars.length,
    triggerClose,entryChaseR:chaseR,maxChaseR:MAX_CHASE_R,
    setupBarAt:setupAt,setupCloseAt,microBarAt:barAt,contextAt:decision.contextAt,
    qty:size.qty,notional:size.notional,stop,target,stopDistance,targetDistance,
    atr1m:atr1,atr10s:atr10,atr30m:atr30,
    entrySpreadBps:quote.spreadBps,entryQuoteSource:quote.source,
    entryDisplayedQty:displayedDepth,entryFeeUSDT:size.entryFee,
    plannedStressedStopLossUSDT:-stressedStop.net,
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
 // In-memory only while open: no extra ledger writes or quote requests.
 // After a restart, the first new sample starts a partial observation period.
 #sampleExcursion(p,q,net){
  if(!positive(p.plannedStressedStopLossUSDT)||!finite(net)||q.receivedAt<=p.entryAt)return;
  let e=this.excursions.get(p.coin);
  if(!e||e.key!==excursionKey(p)){e=newExcursion(p,false);this.excursions.set(p.coin,e);}
  if(e.lastQuoteAt!==null&&q.receivedAt<=e.lastQuoteAt)return;
  const netR=net/p.plannedStressedStopLossUSDT;
  if(!finite(netR))return;
  const previous=e.lastQuoteAt??(e.startedAtEntry?p.entryAt:null);
  if(previous!==null)e.maxObservationGapMs=Math.max(e.maxObservationGapMs??0,q.receivedAt-previous);
  if(e.firstQuoteAt===null)e.firstQuoteAt=q.receivedAt;
  e.lastQuoteAt=q.receivedAt;e.sampleCount++;
  e.maxNetR=e.maxNetR===null?netR:Math.max(e.maxNetR,netR);
  e.minNetR=e.minNetR===null?netR:Math.min(e.minNetR,netR);
  e.maxNetUSDT=e.maxNetUSDT===null?net:Math.max(e.maxNetUSDT,net);
  e.minNetUSDT=e.minNetUSDT===null?net:Math.min(e.minNetUSDT,net);
 }
 #excursionEvidence(p){
  const e=this.excursions.get(p.coin);
  return e?.key===excursionKey(p)&&e.sampleCount>0?structuredClone(e):null;
 }
 async observeQuotes(quotes,now=this.clock()){
  if(this.disabled||!this.state||!Number.isSafeInteger(now))
   return {changed:false,reason:"PAPER_LEDGER_DISABLED"};
  return this.#mutate(state=>{
   let changed=false;const closed=[];
   for(const [coin,p] of Object.entries(state.positions)){
    const q=quotes?.get?.(coin);
    // Risk-reducing exits must not wait for an entry-quality spread. A fresh
    // same-market executable quote with sufficient depth still prices the stop.
    if(!quoteMatchesCoin(q,coin)||!currentQuote(q,now,MAX_QUOTE_AGE_MS,Infinity)||q.receivedAt<=p.entryQuoteAt||q.receivedAt<=p.entryAt)continue;
    const rawExit=p.side===1?q.bid:q.ask;
    const stopHit=p.side===1?rawExit<=p.stop:rawExit>=p.stop;
    const targetHit=p.side===1?rawExit>=p.target:rawExit<=p.target;
    const timeHit=now-p.entryAt>=p.maxHoldingMs;
    const depth=p.side===1?q.bidQty:q.askQty;
    if(depth<p.qty)continue;
    const result=pnlAtExit(p.side,p.qty,p.entry,rawExit);
    this.#sampleExcursion(p,q,result.net);
    if(!stopHit&&!targetHit&&!timeHit)continue;
    const trade={...p,exitAt:now,exitQuoteAt:q.receivedAt,
     exitQuotePrice:rawExit,exitPrice:result.exit,exitQuoteSource:q.source,
     exitSpreadBps:q.spreadBps,exitDisplayedQty:depth,
     exitFeeUSDT:p.qty*result.exit*FEE_BPS/10000,
     totalEstimatedFeesUSDT:p.entryFeeUSDT+p.qty*result.exit*FEE_BPS/10000,
     netPnlUSDT:result.net,reason:stopHit?"STOP":targetHit?"TARGET":"TIME",
     excursionEvidence:this.#excursionEvidence(p),
     quoteObservedExit:true,paperOnly:true,realOrders:false,
     fillDisclosure:"Estimated paper exit from a later fresh Binance Spot quote; not an executed broker fill."};
    state.trades.push(trade);
    if(state.trades.length>1000)state.trades=state.trades.slice(-1000);
    delete state.positions[coin];state.exits++;state.equity+=result.net;
    state.lastDecisionByCoin[coin]={at:new Date(now).toISOString(),coin,
     reason:"PAPER_EXIT",exitReason:trade.reason,netPnlUSDT:round(result.net,6),
     paperOnly:true,realOrders:false};
    closed.push(trade);changed=true;
   }
   return changed?{changed:true,closed}:{changed:false,closed:[]};
  });
 }
 snapshot(now=this.clock(),quotes=null){
  const s=this.state??seed(now);
  const positions=Object.entries(s.positions).map(([coin,p])=>{
   const q=quotes?.get?.(coin);let unrealized=null;
   let markReason="NO_VERIFIED_QUOTE";
   if(quoteMatchesCoin(q,coin)&&currentQuote(q,now)&&q.receivedAt>p.entryQuoteAt&&q.receivedAt>p.entryAt){
    const depth=p.side===1?q.bidQty:q.askQty;
    if(depth>=p.qty){
     unrealized=pnlAtExit(p.side,p.qty,p.entry,p.side===1?q.bid:q.ask).net;
     markReason="OBSERVED_EXIT_SIDE_QUOTE";
    }else markReason="INSUFFICIENT_EXIT_SIDE_DEPTH";
   }
   return {...structuredClone(p),unrealizedNetUSDT:unrealized,markReason,excursionEvidence:this.#excursionEvidence(p)};
  });
  const wins=s.trades.filter(t=>t.netPnlUSDT>0),losses=s.trades.filter(t=>t.netPnlUSDT<0);
  const grossWin=wins.reduce((n,t)=>n+t.netPnlUSDT,0);
  const grossLoss=-losses.reduce((n,t)=>n+t.netPnlUSDT,0);
  const unrealized=positions.reduce((n,p)=>n+(p.unrealizedNetUSDT??0),0);
  const net=s.trades.reduce((n,t)=>n+t.netPnlUSDT,0);
  const breakdown=keyOf=>{
   const grouped=new Map();
   for(const t of s.trades){const key=String(keyOf(t)??"UNKNOWN");
    const list=grouped.get(key)??[];list.push(t);grouped.set(key,list);}
   return Object.fromEntries([...grouped.entries()].map(([key,list])=>{
    const w=list.filter(t=>t.netPnlUSDT>0),l=list.filter(t=>t.netPnlUSDT<0);
    const pos=w.reduce((n,t)=>n+t.netPnlUSDT,0),neg=-l.reduce((n,t)=>n+t.netPnlUSDT,0);
    return [key,{closed:list.length,wins:w.length,losses:l.length,
     netUSDT:round(list.reduce((n,t)=>n+t.netPnlUSDT,0),6),
     profitFactor:neg>0?round(pos/neg,4):null}];
   }));
  };
  return {mode:"V4_1M_PULLBACK_10S_CONFIRM_SEPARATE_PAPER",
   id:LEDGER_ID,asOf:new Date(now).toISOString(),
   startedAt:new Date(s.startedAt).toISOString(),enabled:!this.disabled&&!!this.state,
   entriesEnabled:!this.disabled&&!!this.state&&this.entriesEnabled,
   entryPaused:!this.entriesEnabled,entryPauseReason:this.entriesEnabled?null:ENTRY_PAUSE_REASON,
   paperOnly:true,realOrders:false,separateFromActiveV4:true,
   separateFromPaused10sLedger:true,activeV4LedgerModified:false,autoPromotion:false,
   initialCapital:s.initialCapital,equity:s.equity,
   realizedNetUSDT:s.equity-s.initialCapital,unrealizedNetUSDT:unrealized,
   markedEquity:s.equity+unrealized,
   markedOpen:positions.filter(p=>p.unrealizedNetUSDT!==null).length,
   unpricedOpen:positions.filter(p=>p.unrealizedNetUSDT===null).length,
   unrealizedIncludesAllOpen:positions.every(p=>p.unrealizedNetUSDT!==null),
   signals:s.signals,entries:s.entries,
   exits:s.exits,openCount:positions.length,openPositions:positions,
   closedTrades:s.trades.slice(-30).map(t=>structuredClone(t)),
   lastDecisionByCoin:structuredClone(s.lastDecisionByCoin),
   rejectionCounts:Object.fromEntries(Object.entries(s.rejectionCounts)
    .sort((a,b)=>b[1]-a[1])),
   stats:{closed:s.trades.length,wins:wins.length,losses:losses.length,
    winRatePct:s.trades.length?100*wins.length/s.trades.length:null,
    netUSDT:round(net,6),profitFactor:grossLoss>0?round(grossWin/grossLoss,4):null,
    bySide:breakdown(t=>t.sideName),byCoin:breakdown(t=>t.coin),
    byEntryRevision:breakdown(t=>t.entryRevision??"LEGACY_UNTAGGED"),
    byDataIntegrityRevision:breakdown(t=>t.dataIntegrityRevision??"LEGACY_UNTAGGED"),
    sampledExcursions:{revision:EXCURSION_REVISION,
     observedClosed:s.trades.filter(t=>t.excursionEvidence?.sampleCount>0).length,
     observedFromEntry:s.trades.filter(t=>t.excursionEvidence?.sampleCount>0&&t.excursionEvidence.startedAtEntry).length,
     missingOrLegacy:s.trades.filter(t=>!(t.excursionEvidence?.sampleCount>0)).length,
     disclosure:"Sampled net-R extrema after modeled costs, not continuous MFE/MAE or guaranteed fills; entries before restart are marked partial and missing history is not fabricated."},
    byExitReason:breakdown(t=>t.reason),sampleQualifiedForProfitClaims:false},
   risk:{riskPct:RISK_PCT,maxExposurePct:EXPOSURE_PCT,
    feeBpsPerSide:FEE_BPS,entrySlippageBps:ENTRY_SLIP_BPS,
    stressedExitSlippageBps:EXIT_STRESS_SLIP_BPS,
    stopDistance:"max(1.25 x ATR1m, 0.40 x ATR30m, 4 x ATR10s, 0.35% of entry)",
    targetR:TARGET_R,maxHoldingMinutes:MAX_HOLD_MS/60000,
    perCoinSinglePosition:true,globalPositionCap:null},
   note:"Independent low-risk forward paper challenger. New paper entries paused when negative forward evidence warrants it; scanner and existing exits remain active. Simulated Spot top-of-book observations are not broker fills. Main V4 long protections and the paused 10s ledger are unchanged; no live orders or automatic promotion."};
 }
}
