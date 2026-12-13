// Separate, forward-only leveraged PAPER overlay for the existing V4 and V8 Spot books.
// It reads Binance Spot quotes and the existing Spot paper books only.
// It never changes source positions, stops, entries, exits, strategy rules or history.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";
import {quoteIsFresh} from "./spot-quotes.js";

export const SPOT_LEVERAGE_MIN=10;
export const SPOT_LEVERAGE_MAX=50;
export const SPOT_LEVERAGE_MARGIN_STOP_RISK_CAP_PCT=25;
const OVERLAY_STOP_BUFFER_MULTIPLE=1.10;
const OVERLAY_REWARD_RISK_MULTIPLE=2;
const OVERLAY_BREAK_EVEN_TRIGGER_R=1;
const MAX_QUOTE_AGE_MS=1500;
const MAX_SPREAD_BPS=18;
// Existing open V4/V8 source positions may be adopted at today's price for up to four hours.
// They are never backdated: current Spot price must remain between the saved source SL/TP
// and fresh same-direction 5m + 15m Spot flow is still required.
const MAX_SETUP_AGE_MS=4*60*60*1000;
const FLOW_FRESH_MS=30000;
const FLOW_EXIT_CONFIRM_MS=15000;
const COSTS=Object.freeze({
 V4:Object.freeze({feeBps:10,slippageBps:5}),
 V8:Object.freeze({feeBps:10,slippageBps:5})
});
const finite=n=>typeof n==="number"&&Number.isFinite(n);
const round=(n,d=8)=>finite(n)?Number(n.toFixed(d)):null;
const sourceTime=value=>{
 const n=typeof value==="number"?value:Date.parse(value);
 return Number.isSafeInteger(n)&&n>0?n:null;
};
const sourceKey=(engine,coin,entryTime)=>engine+"|"+coin+"|"+entryTime;
const seed=now=>({
 version:1,mode:"ACTIVE_SPOT_PRICE_LEVERAGE_OVERLAY",executionMode:"PAPER_ONLY",
 startedAt:new Date(now).toISOString(),paperOnly:true,realOrders:false,
 positions:{},closed:[],events:[]
});

/**
 * Chooses integer leverage from 10x to 50x from the current Spot entry-to-stop
 * distance, observed Spot spread, and the existing paper engine's fee/slippage
 * assumptions. The planned stop loss (including these modeled costs) is capped
 * at 25% of the overlay margin. This is a simulation guard, not a liquidation
 * guarantee; gaps and exchange maintenance margin are not modeled.
 */
export function chooseSpotLeverage({
 side,entryPrice,stopPrice,spreadBps=0,feeBps=10,slippageBps=5,
 maxMarginStopRiskPct=SPOT_LEVERAGE_MARGIN_STOP_RISK_CAP_PCT
}={}){
 if(![-1,1].includes(Number(side))||
   ![entryPrice,stopPrice,spreadBps,feeBps,slippageBps,maxMarginStopRiskPct].every(finite)||
   !(entryPrice>0&&stopPrice>0&&spreadBps>=0&&spreadBps<=MAX_SPREAD_BPS&&
     feeBps>=0&&feeBps<=100&&slippageBps>=0&&slippageBps<=100&&
     maxMarginStopRiskPct>0&&maxMarginStopRiskPct<=50))
  return {ok:false,reason:"INVALID_LEVERAGE_INPUT"};
 const direction=Number(side);
 if(direction*(entryPrice-stopPrice)<=0)
  return {ok:false,reason:"STOP_DIRECTION_INVALID"};
 const stopDistancePct=Math.abs(entryPrice-stopPrice)/entryPrice*100;
 // Fee and slippage are round-trip; the observed spread is added once.
 const modeledCostBps=2*feeBps+2*slippageBps+spreadBps;
 const modeledCostPct=modeledCostBps/100;
 const effectiveStopPct=stopDistancePct+modeledCostPct;
 if(!(effectiveStopPct>0&&Number.isFinite(effectiveStopPct)))
  return {ok:false,reason:"INVALID_EFFECTIVE_STOP_DISTANCE"};
 const rawLeverage=Math.floor(maxMarginStopRiskPct/effectiveStopPct);
 if(rawLeverage<SPOT_LEVERAGE_MIN)
  return {ok:false,reason:"STOP_TOO_WIDE_FOR_MIN_10X",stopDistancePct,
   modeledCostBps,effectiveStopPct,maximumSupportedLeverage:rawLeverage};
 const leverage=Math.min(SPOT_LEVERAGE_MAX,rawLeverage);
 const plannedStopRiskPctOfMargin=leverage*effectiveStopPct;
 return {ok:true,leverage,stopDistancePct,modeledCostBps,modeledCostPct,
  effectiveStopPct,plannedStopRiskPctOfMargin,
  marginStopRiskCapPct:maxMarginStopRiskPct,
  leverageSelection:"FLOOR_OF_MARGIN_STOP_RISK_CAP_DIVIDED_BY_SPOT_STOP_DISTANCE"};
}

function validSpotQuote(quote,coin,now){
 return !!(quote&&quote.coin===coin&&quote.symbol===coin+"USDT"&&
  quoteIsFresh(quote,now,MAX_QUOTE_AGE_MS)&&
  finite(quote.bid)&&finite(quote.ask)&&quote.bid>0&&quote.ask>=quote.bid&&
  finite(quote.spreadBps)&&quote.spreadBps>=0&&quote.spreadBps<=MAX_SPREAD_BPS);
}
function confirmedSpotFlow(flow,side,now){
 if(!flow||flow.source!=="BINANCE_SPOT_AGGTRADE"||flow.spotOnly!==true||
    flow.futuresDataUsed!==false||flow.status!=="FRESH")return null;
 const receivedAt=sourceTime(flow.lastReceivedAt);
 if(receivedAt===null||now<receivedAt||now-receivedAt>FLOW_FRESH_MS)return null;
 const direction=side===1?"LONG":"SHORT";
 const expected=side===1?"BUY_PRESSURE":"SELL_PRESSURE";
 const w5=flow.windows?.["5m"],w15=flow.windows?.["15m"];
 if(flow.assessment?.[direction]?.status!=="FLOW_CONFIRMED"||
    !w5||!w15||w5.complete!==true||w15.complete!==true||
    w5.signal!==expected||w15.signal!==expected||
    ![w5.deltaPct,w15.deltaPct,w5.priceChangePct,w15.priceChangePct].every(finite))
  return null;
 return {
  status:"FLOW_CONFIRMED",receivedAt:new Date(receivedAt).toISOString(),
  window5m:{signal:w5.signal,deltaPct:round(w5.deltaPct,2),
   priceChangePct:round(w5.priceChangePct,4),tradeCount:w5.tradeCount},
  window15m:{signal:w15.signal,deltaPct:round(w15.deltaPct,2),
   priceChangePct:round(w15.priceChangePct,4),tradeCount:w15.tradeCount}
 };
}

function freshMark(position,quote,now){
 if(!quoteIsFresh(quote,now,MAX_QUOTE_AGE_MS)||
   quote?.coin!==position.coin||quote?.symbol!==position.coin+"USDT")
  return {markStatus:"SPOT_QUOTE_STALE_OR_UNAVAILABLE",spotPrice:null,
   indicativeNetPnlUSDT:null,quoteAgeMs:finite(quote?.receivedAt)?now-quote.receivedAt:null};
 if(!finite(quote.spreadBps)||quote.spreadBps<0||quote.spreadBps>MAX_SPREAD_BPS)
  return {markStatus:"SPOT_SPREAD_TOO_WIDE",spotPrice:null,
   indicativeNetPnlUSDT:null,quoteAgeMs:now-quote.receivedAt};
 const side=position.side;
 const executable=side===1?quote.bid:quote.ask;
 const slip=position.slippageBps/10000;
 const exitPrice=executable*(1-side*slip);
 const exitFee=position.qty*exitPrice*position.feeBps/10000;
 const net=side*position.qty*(exitPrice-position.entryPrice)-
  position.entryFeeUSDT-exitFee;
 if(![exitPrice,exitFee,net].every(finite)||exitPrice<=0)
  return {markStatus:"INVALID_SPOT_MARK",spotPrice:null,indicativeNetPnlUSDT:null,
   quoteAgeMs:now-quote.receivedAt};
 const depth=side===1?quote.bidQty:quote.askQty;
 return {markStatus:"FRESH_SPOT_TOP_OF_BOOK_INDICATIVE",
  spotPrice:executable,modeledExitPrice:exitPrice,
  indicativeNetPnlUSDT:round(net,6),estimatedExitFeeUSDT:round(exitFee,8),
  quoteAgeMs:now-quote.receivedAt,spreadBps:round(quote.spreadBps,3),
  exitSideTopDepthQty:finite(depth)?depth:null,
  requiredQty:position.qty,
  topLevelDepthSufficient:finite(depth)&&depth>=position.qty,
  executableFillProven:false};
}

// One-time, FIL-only migration for the already-open V4 leverage overlay.
// Preserve its saved entry, quantity, margin and notional; only replace the
// old inherited source TP/SL with the independent overlay plan.
function upgradeLegacyFilPosition(saved,sourcePosition,quote,now){
 if(saved?.exitPlanVersion>=2||saved?.engine!=="V4"||saved?.coin!=="FIL"||
    ![-1,1].includes(saved?.side)||!finite(saved.entryPrice)||saved.entryPrice<=0)
  return null;
 const sourceEntryMs=sourceTime(saved.sourceEntryAt);
 if(!sourceEntryMs||new Date(sourceEntryMs).toISOString()!==saved.sourceEntryAt)return null;

 // Prefer the original structural reference persisted with this overlay. The
 // active V4 FIL book may have rotated to another trade since the overlay was
 // adopted; never migrate from a different source entry by matching coin alone.
 const storedSourceValid=[
  saved.sourceEntryPrice,saved.sourceStopPrice,saved.sourceTargetPrice
 ].every(finite)&&saved.sourceEntryPrice>0&&saved.sourceStopPrice>0&&
  saved.sourceTargetPrice>0&&
  saved.side*(saved.sourceEntryPrice-saved.sourceStopPrice)>0&&
  saved.side*(saved.sourceTargetPrice-saved.sourceEntryPrice)>0;
 const liveEntryMs=sourceTime(sourcePosition?.entryTime);
 const matchingLiveSource=sourcePosition&&liveEntryMs===sourceEntryMs&&
  sourcePosition.side===saved.side&&
  [sourcePosition.entry,sourcePosition.stop,sourcePosition.target].every(finite)&&
  sourcePosition.entry>0&&sourcePosition.stop>0&&sourcePosition.target>0&&
  saved.side*(sourcePosition.entry-sourcePosition.stop)>0&&
  saved.side*(sourcePosition.target-sourcePosition.entry)>0?
  sourcePosition:null;
 const source=storedSourceValid?{
  side:saved.side,entry:saved.sourceEntryPrice,
  stop:saved.sourceStopPrice,target:saved.sourceTargetPrice
 }:matchingLiveSource;
 if(!source||source.side!==saved.side)return null;

 const feeBps=finite(saved.feeBps)?saved.feeBps:COSTS.V4.feeBps;
 const slippageBps=finite(saved.slippageBps)?saved.slippageBps:COSTS.V4.slippageBps;
 const observedSpread=validSpotQuote(quote,"FIL",now)?quote.spreadBps:null;
 const spreadBps=observedSpread??(finite(saved.entrySpreadBps)&&
   saved.entrySpreadBps>=0&&saved.entrySpreadBps<=MAX_SPREAD_BPS?
   saved.entrySpreadBps:MAX_SPREAD_BPS);
 const sourceStopDistancePct=Math.abs(source.entry-source.stop)/source.entry*100;
 const minimumStopDistancePct=Math.max(0.25,
   (3*spreadBps+2*(feeBps+slippageBps))/100);
 const stopDistancePct=Math.max(sourceStopDistancePct*OVERLAY_STOP_BUFFER_MULTIPLE,
   minimumStopDistancePct);
 const targetDistancePct=stopDistancePct*OVERLAY_REWARD_RISK_MULTIPLE;
 const stopPrice=saved.entryPrice*(1-saved.side*stopDistancePct/100);
 const targetPrice=saved.entryPrice*(1+saved.side*targetDistancePct/100);
 if(![sourceStopDistancePct,stopDistancePct,targetDistancePct,stopPrice,targetPrice]
   .every(finite)||stopPrice<=0||targetPrice<=0)return null;

 const marginUSDT=saved.marginUSDT,notionalUSDT=saved.notionalUSDT;
 if(!finite(marginUSDT)||marginUSDT<=0||!finite(notionalUSDT)||notionalUSDT<=0||
    !finite(saved.leverage)||saved.leverage<SPOT_LEVERAGE_MIN||
    saved.leverage>SPOT_LEVERAGE_MAX)return null;
 const modeledCostBps=2*feeBps+2*slippageBps+spreadBps;
 const effectiveStopPct=stopDistancePct+modeledCostBps/100;
 const plannedStopLossUSDT=notionalUSDT*effectiveStopPct/100;
 // Calculate risk from actual saved margin and notional, not an assumed
 // leverage multiplier. Do not mark a legacy position "protected" if it
 // cannot meet the cap without resizing the user's existing exposure.
 const plannedStopRiskPctOfMargin=plannedStopLossUSDT/marginUSDT*100;
 if(![modeledCostBps,effectiveStopPct,plannedStopLossUSDT,
      plannedStopRiskPctOfMargin].every(finite)||
    plannedStopRiskPctOfMargin>SPOT_LEVERAGE_MARGIN_STOP_RISK_CAP_PCT+1e-6)
  return null;
 return {
  ...saved,
  stopPrice,targetPrice,initialStopPrice:stopPrice,
  sourceStopPrice:source.stop,sourceTargetPrice:source.target,
  exitPlanVersion:2,stopDistancePct,sourceStopDistancePct,targetDistancePct,
  riskRewardMultiple:OVERLAY_REWARD_RISK_MULTIPLE,
  breakEvenTriggerPrice:saved.entryPrice*(1+saved.side*stopDistancePct*OVERLAY_BREAK_EVEN_TRIGGER_R/100),
  breakEvenStopPrice:saved.entryPrice*(1+saved.side*modeledCostBps/10000),
  breakEvenArmed:false,breakEvenArmedAt:null,
  modeledCostBps,modeledCostPct:modeledCostBps/100,
  effectiveStopPct,
  plannedStopRiskPctOfMargin,
  plannedStopLossUSDT,
  feeBps,slippageBps,entrySpreadBps:spreadBps,
  marginStopRiskCapPct:SPOT_LEVERAGE_MARGIN_STOP_RISK_CAP_PCT,
  riskCapExceededAtUpgrade:false,
  legacyExitPlanMigratedAt:new Date(now).toISOString(),
  legacyExitPlanMigration:"V4_FIL_OPEN_OVERLAY_TO_INDEPENDENT_TP_SL_RISK_VERIFIED",
  overlayOnly:true,paperOnly:true,realOrders:false
 };
}

// Independently manage new leverage overlays from fresh Binance Spot quotes.
// This never mutates or closes the source V4/V8 paper book.
function progressIndependentExit(position,quote,footprint,now){
 if(!quoteIsFresh(quote,now,MAX_QUOTE_AGE_MS)||
    quote?.coin!==position.coin||quote?.symbol!==position.coin+"USDT"||
    !finite(quote.bid)||!finite(quote.ask)||quote.bid<=0||quote.ask<quote.bid||
    !finite(quote.spreadBps)||quote.spreadBps<0||
    quote.receivedAt<sourceTime(position.overlayEntryAt))
  return {changed:false,position};
 const side=position.side;
 const executable=side===1?quote.bid:quote.ask;
 let next=position,armedNow=false,flowCandidateStarted=false,flowCandidateCleared=false;
 const reversalFlow=confirmedSpotFlow(footprint,-side,now);
 let candidateSince=sourceTime(position.flowExitCandidateSince);
 if(reversalFlow&&candidateSince===null){
  candidateSince=now;
  next={...next,flowExitCandidateSince:new Date(now).toISOString(),
   flowExitCandidateSide:-side};
  flowCandidateStarted=true;
 }else if(!reversalFlow&&candidateSince!==null){
  next={...next,flowExitCandidateSince:null,flowExitCandidateSide:null};
  candidateSince=null;
  flowCandidateCleared=true;
 }
 if(position.breakEvenArmed!==true&&finite(position.breakEvenTriggerPrice)&&
    finite(position.breakEvenStopPrice)&&
    side*(executable-position.breakEvenTriggerPrice)>=0){
  next={...next,stopPrice:position.breakEvenStopPrice,
   breakEvenArmed:true,breakEvenArmedAt:new Date(quote.receivedAt).toISOString()};
  armedNow=true;
 }
 const targetHit=side*(executable-position.targetPrice)>=0;
 const stopHit=side*(executable-next.stopPrice)<=0;
 let reason=null;
 // Price SL/TP retain priority. A flow reversal is an early paper exit only
 // after both complete Spot windows confirm the opposite side continuously.
 if(targetHit&&quote.spreadBps<=MAX_SPREAD_BPS)reason="OVERLAY_TARGET_TOUCH";
 else if(stopHit)reason=next.breakEvenArmed?"OVERLAY_BREAKEVEN_STOP":"OVERLAY_STOP_TOUCH";
 else if(reversalFlow&&candidateSince!==null&&
    now-candidateSince>=FLOW_EXIT_CONFIRM_MS&&quote.spreadBps<=MAX_SPREAD_BPS)
  reason="FLOW_REVERSAL_EXIT";
 if(!reason)return {
  changed:armedNow||flowCandidateStarted||flowCandidateCleared,
  position:next,armedNow,flowCandidateStarted,flowCandidateCleared
 };
 const depth=side===1?quote.bidQty:quote.askQty;
 if(!finite(depth)||depth<position.qty)
  return {changed:armedNow||flowCandidateStarted||flowCandidateCleared,
   position:next,armedNow,flowCandidateStarted,flowCandidateCleared,
   blocked:"INSUFFICIENT_TOP_OF_BOOK_DEPTH"};
 const exitPrice=executable*(1-side*position.slippageBps/10000);
 const exitFee=position.qty*exitPrice*position.feeBps/10000;
 const pnl=side*position.qty*(exitPrice-position.entryPrice)-position.entryFeeUSDT-exitFee;
 if(![exitPrice,exitFee,pnl].every(finite)||exitPrice<=0)
  return {changed:armedNow||flowCandidateStarted||flowCandidateCleared,
   position:next,armedNow,flowCandidateStarted,flowCandidateCleared,
   blocked:"INVALID_SPOT_EXIT_ESTIMATE"};
 return {changed:true,position:null,armedNow,flowCandidateStarted,flowCandidateCleared,closed:{
  reason,exitPrice:round(exitPrice,10),exitFeeUSDT:round(exitFee,8),
  exitSpotBid:quote.bid,exitSpotAsk:quote.ask,exitExecutablePrice:executable,
  netPnlUSDT:round(pnl,6),exitQuoteAt:new Date(quote.receivedAt).toISOString(),
  exitQuoteAgeMs:now-quote.receivedAt,exitSpreadBps:round(quote.spreadBps,3),
  exitSideTopDepthQty:depth,topLevelDepthSufficient:true,
  breakEvenArmed:next.breakEvenArmed===true,
  flowExitCandidateSince:reason==="FLOW_REVERSAL_EXIT"?next.flowExitCandidateSince??null:null,
  flowExitEvidence:reason==="FLOW_REVERSAL_EXIT"?reversalFlow:null,
  flowExitConfirmMs:reason==="FLOW_REVERSAL_EXIT"?FLOW_EXIT_CONFIRM_MS:null
 }};
}

export class SpotLeverageOverlay{
 constructor(dir,{clock=Date.now}={}){
  this.dir=resolve(dir);
  this.file=join(this.dir,"spot-leverage-v4-v8.json");
  this.clock=clock;this.state=null;this.queue=Promise.resolve();
  this.lastDenied={V4:{},V8:{}};
 }
 async init(){
  await mkdir(this.dir,{recursive:true});
  try{this.state=JSON.parse(await readFile(this.file,"utf8"));}
  catch(err){if(err.code!=="ENOENT")throw err;this.state=seed(this.clock());}
  const s=this.state;
  if(s?.executionMode===undefined&&s?.paperOnly===true&&s?.realOrders===false)
   s.executionMode="PAPER_ONLY";
  if(s?.version!==1||s.mode!=="ACTIVE_SPOT_PRICE_LEVERAGE_OVERLAY"||
    s.executionMode!=="PAPER_ONLY"||s.paperOnly!==true||s.realOrders!==false||
    s.liveExecutionEnabled===true||!s.positions||
    !Array.isArray(s.closed)||!Array.isArray(s.events))
   throw Error("SPOT_LEVERAGE_OVERLAY_STATE_INCOMPATIBLE_NO_RESET");
  // Validate retained open records before trusting any saved exposure.
  for(const [key,p]of Object.entries(s.positions)){
   if(!p||key!==sourceKey(p.engine,p.coin,p.sourceEntryAt)||
      !["V4","V8"].includes(p.engine)||![-1,1].includes(p.side)||
      ![p.entryPrice,p.stopPrice,p.targetPrice,p.qty,p.marginUSDT,p.notionalUSDT,
       p.leverage,p.entryFeeUSDT,p.feeBps,p.slippageBps].every(finite)||
      !(p.entryPrice>0&&p.stopPrice>0&&p.targetPrice>0&&p.qty>0&&
        p.marginUSDT>0&&p.notionalUSDT>0&&p.leverage>=SPOT_LEVERAGE_MIN&&
        p.leverage<=SPOT_LEVERAGE_MAX))
    throw Error("SPOT_LEVERAGE_OVERLAY_SAVED_POSITION_INVALID_NO_RESET");
  }
  return this;
 }
 async #save(){
  const tmp=this.file+"."+randomUUID()+".tmp";
  await writeFile(tmp,JSON.stringify(this.state),{mode:0o600});
  await rename(tmp,this.file);
 }
 sync({engines={},quotes=new Map(),footprints=new Map(),now=this.clock()}={}){
  const run=this.queue.then(()=>this.#sync({engines,quotes,footprints,now}));
  this.queue=run.catch(()=>{});
  return run;
 }
 async #sync({engines,quotes,footprints,now}){
  if(!Number.isSafeInteger(now)||now<=0)throw Error("INVALID_SPOT_LEVERAGE_SYNC_TIME");
  let changed=false;
  for(const engine of ["V4","V8"]){
   const books=engines?.[engine];
   if(!books||typeof books!=="object")continue;
   for(const [coin,book]of Object.entries(books)){
    const keyForEngine=engine+"|"+coin+"|";
    const savedEntry=Object.entries(this.state.positions).find(([key])=>key.startsWith(keyForEngine));
    const savedKey=savedEntry?.[0]??null;
    let saved=savedEntry?.[1]??null;
    const sourcePosition=book?.position??null;
    const footprint=footprints?.get?.(coin)??null;
    if(saved){
     // Migrate only the user's named, already-open V4 FIL leverage overlay.
     // Existing entry price, quantity, margin, notional and source V4 ledger stay intact.
     if(engine==="V4"&&coin==="FIL"&&Number(saved.exitPlanVersion??1)<2){
      const upgraded=upgradeLegacyFilPosition(saved,sourcePosition,
       quotes?.get?.(coin)??null,now);
      if(upgraded){
       saved=upgraded;
       this.state.positions[savedKey]=saved;
       this.state.events.push({at:saved.legacyExitPlanMigratedAt,
        type:"SPOT_LEVERAGE_LEGACY_FIL_EXIT_PLAN_UPGRADED",engine,coin,
        sourceEntryAt:saved.sourceEntryAt,entryPrice:saved.entryPrice,
        previousStopPrice:saved.sourceStopPrice,previousTargetPrice:saved.sourceTargetPrice,
        stopPrice:saved.stopPrice,targetPrice:saved.targetPrice,
        leverage:saved.leverage,plannedStopRiskPctOfMargin:saved.plannedStopRiskPctOfMargin,
        riskCapExceeded:saved.riskCapExceededAtUpgrade,
        note:"Migrated the existing FIL leverage overlay from its saved source structural levels to independent 1.10x stop, 2R target and +1R fee-aware break-even. Saved entry, quantity, margin and notional are preserved; modeled stop loss was checked against actual margin and notional before migration."});
       changed=true;
      }
     }
     // Version-2 overlays own their exits. Legacy positions for every other
     // coin retain their saved source-linked exit behavior and are not repriced.
     if(saved.exitPlanVersion>=2){
      const progress=progressIndependentExit(saved,quotes?.get?.(coin)??null,footprint,now);
      if(progress.changed){
       if(progress.position){
        this.state.positions[savedKey]=progress.position;
        if(progress.flowCandidateStarted)this.state.events.push({
         at:progress.position.flowExitCandidateSince,type:"SPOT_LEVERAGE_FLOW_EXIT_CANDIDATE",
         engine,coin,sourceEntryAt:saved.sourceEntryAt,
         side:progress.position.flowExitCandidateSide===1?"LONG":"SHORT",
         note:"Opposite 5m and 15m Spot taker flow confirmed; paper exit waits for 15 seconds of persistence."
        });
        if(progress.flowCandidateCleared)this.state.events.push({
         at:new Date(now).toISOString(),type:"SPOT_LEVERAGE_FLOW_EXIT_CANDIDATE_CLEARED",
         engine,coin,sourceEntryAt:saved.sourceEntryAt
        });
        if(progress.armedNow)this.state.events.push({
         at:progress.position.breakEvenArmedAt,type:"SPOT_LEVERAGE_BREAK_EVEN_ARMED",
         engine,coin,sourceEntryAt:saved.sourceEntryAt,
         stopPrice:progress.position.stopPrice,
         note:"After +1R, the overlay stop moved to estimated fee-aware break-even."
        });
       }else{
        const result=progress.closed;
        const closed={id:saved.id,engine,coin,
         side:saved.side===1?"LONG":"SHORT",leverage:saved.leverage,
         marginUSDT:saved.marginUSDT,notionalUSDT:saved.notionalUSDT,qty:saved.qty,
         entryPrice:saved.entryPrice,exitPrice:result.exitPrice,
         sourceEntryPrice:saved.sourceEntryPrice??null,
         stopPriceAtExit:saved.stopPrice??null,
         initialStopPrice:saved.initialStopPrice??saved.stopPrice??null,
         targetPrice:saved.targetPrice??null,
         stopDistancePct:saved.stopDistancePct??null,
         sourceStopDistancePct:saved.sourceStopDistancePct??null,
         targetDistancePct:saved.targetDistancePct??null,
         riskRewardMultiple:saved.riskRewardMultiple??null,
         breakEvenTriggerPrice:saved.breakEvenTriggerPrice??null,
         breakEvenStopPrice:saved.breakEvenStopPrice??null,
         entryFootprintAt:saved.entryFootprintAt??null,
         entryFootprint5mDeltaPct:saved.entryFootprint5mDeltaPct??null,
         entryFootprint15mDeltaPct:saved.entryFootprint15mDeltaPct??null,
         entryFootprint5mPriceChangePct:saved.entryFootprint5mPriceChangePct??null,
         entryFootprint15mPriceChangePct:saved.entryFootprint15mPriceChangePct??null,
         entrySpotBid:saved.entrySpotBid??null,entrySpotAsk:saved.entrySpotAsk??null,
         entryQuoteAt:saved.entryQuoteAt??null,
         entryAt:saved.overlayEntryAt,sourceEntryAt:saved.sourceEntryAt,
         exitAt:result.exitQuoteAt,netPnlUSDT:result.netPnlUSDT,
         entryFeeUSDT:saved.entryFeeUSDT,exitFeeUSDT:result.exitFeeUSDT,
         feeBps:saved.feeBps,slippageBps:saved.slippageBps,
         plannedStopLossUSDT:saved.plannedStopLossUSDT??null,
         plannedStopRiskPctOfMargin:saved.plannedStopRiskPctOfMargin??null,
         sourceStopPrice:saved.sourceStopPrice??null,
         sourceTargetPrice:saved.sourceTargetPrice??null,
         entrySpreadBps:saved.entrySpreadBps??null,
         exitSpotBid:result.exitSpotBid??null,exitSpotAsk:result.exitSpotAsk??null,
         exitExecutablePrice:result.exitExecutablePrice??null,
         executionSource:"BINANCE_SPOT_BEST_BID_ASK",
         sourceExitReason:result.reason,exitQuoteAgeMs:result.exitQuoteAgeMs,
         exitSpreadBps:result.exitSpreadBps,
         exitSideTopDepthQty:result.exitSideTopDepthQty,
         topLevelDepthSufficient:result.topLevelDepthSufficient,
         breakEvenArmed:result.breakEvenArmed,
         flowExitCandidateSince:result.flowExitCandidateSince??null,
         flowExitEvidence:result.flowExitEvidence??null,
         flowExitConfirmMs:result.flowExitConfirmMs??null,
         exitPlanVersion:saved.exitPlanVersion,
         overlayOnly:true,paperOnly:true,realOrders:false,
         note:"Independent leverage overlay exit from a fresh Spot executable-side quote with sufficient visible top-level depth. Simulated, not a broker fill. The source V4/V8 paper position is unchanged."};
        this.state.closed.push(closed);
        this.state.events.push({at:result.exitQuoteAt,type:"SPOT_LEVERAGE_PAPER_EXIT",
         engine,coin,sourceEntryAt:saved.sourceEntryAt,
         reason:result.reason,netPnlUSDT:result.netPnlUSDT,
         executionSource:"BINANCE_SPOT_BEST_BID_ASK"});
        delete this.state.positions[savedKey];
       }
       changed=true;
      }
      // Do not recreate this overlay while its source trade remains open.
      continue;
     }
     if(sourcePosition&&sourceTime(sourcePosition.entryTime)&&
        new Date(sourceTime(sourcePosition.entryTime)).toISOString()===saved.sourceEntryAt){
      delete this.lastDenied[engine][coin];
      continue;
     }
     const savedEntryMs=sourceTime(saved.sourceEntryAt);
     const closedSource=(book?.trades??[]).find(t=>{
      const tradeEntryMs=sourceTime(t?.entryTime),exitMs=sourceTime(t?.exitTime);
      return tradeEntryMs===savedEntryMs&&exitMs!==null&&exitMs>=tradeEntryMs&&
       exitMs<=now&&t?.coin===coin&&t?.side===(saved.side===1?"LONG":"SHORT")&&
       finite(t?.exitPrice);
     });
     if(closedSource){
      const exitPrice=Number(closedSource.exitPrice);
      const exitFee=saved.qty*exitPrice*saved.feeBps/10000;
      const pnl=saved.side*saved.qty*(exitPrice-saved.entryPrice)-
       saved.entryFeeUSDT-exitFee;
      const closed={
       id:saved.id,engine,coin,side:saved.side===1?"LONG":"SHORT",
       leverage:saved.leverage,marginUSDT:saved.marginUSDT,
       notionalUSDT:saved.notionalUSDT,qty:saved.qty,
       entryPrice:saved.entryPrice,exitPrice,
       sourceEntryPrice:saved.sourceEntryPrice??null,
       stopPriceAtExit:saved.stopPrice??null,
       initialStopPrice:saved.initialStopPrice??saved.stopPrice??null,
       targetPrice:saved.targetPrice??null,
       stopDistancePct:saved.stopDistancePct??null,
       sourceStopDistancePct:saved.sourceStopDistancePct??null,
       targetDistancePct:saved.targetDistancePct??null,
       riskRewardMultiple:saved.riskRewardMultiple??null,
       breakEvenTriggerPrice:saved.breakEvenTriggerPrice??null,
       breakEvenStopPrice:saved.breakEvenStopPrice??null,
       entryFootprintAt:saved.entryFootprintAt??null,
       entryFootprint5mDeltaPct:saved.entryFootprint5mDeltaPct??null,
       entryFootprint15mDeltaPct:saved.entryFootprint15mDeltaPct??null,
       entryFootprint5mPriceChangePct:saved.entryFootprint5mPriceChangePct??null,
       entryFootprint15mPriceChangePct:saved.entryFootprint15mPriceChangePct??null,
       entrySpotBid:saved.entrySpotBid??null,entrySpotAsk:saved.entrySpotAsk??null,
       entryQuoteAt:saved.entryQuoteAt??null,
       entryAt:saved.overlayEntryAt,sourceEntryAt:saved.sourceEntryAt,
       exitAt:closedSource.exitTime,
       netPnlUSDT:round(pnl,6),entryFeeUSDT:saved.entryFeeUSDT,
       exitFeeUSDT:round(exitFee,8),
       plannedStopLossUSDT:saved.plannedStopLossUSDT??null,
       plannedStopRiskPctOfMargin:saved.plannedStopRiskPctOfMargin??null,
       sourceStopPrice:saved.sourceStopPrice??null,
       sourceTargetPrice:saved.sourceTargetPrice??null,
       entrySpreadBps:saved.entrySpreadBps??null,
       exitSpotBid:closedSource.exitSpotBid??null,exitSpotAsk:closedSource.exitSpotAsk??null,
       exitExecutablePrice:closedSource.exitExecutablePrice??null,
       executionSource:closedSource.executionSource??"SOURCE_SPOT_PAPER_EXIT",
       sourceExitReason:closedSource.reason??null,
       adoptedAtActivation:saved.adoptedAtActivation===true,
       overlayOnly:true,paperOnly:true,realOrders:false,
       note:"Closed from the matching saved Spot paper trade; its exit price already includes the source engine's modeled slippage. This is not an exchange fill."
      };
      this.state.closed.push(closed);
      this.state.events.push({at:new Date(now).toISOString(),type:"SPOT_LEVERAGE_PAPER_EXIT",
       engine,coin,sourceEntryAt:saved.sourceEntryAt,netPnlUSDT:closed.netPnlUSDT});
      delete this.state.positions[savedKey];
      delete this.lastDenied[engine][coin];
      changed=true;
     }
     // If the source engine no longer retains the matching close, keep the
     // overlay open and visibly unverified. Never invent an exit price.
     continue;
    }
    if(!sourcePosition){
     // No live source setup means there is no current admission denial to show.
     delete this.lastDenied[engine][coin];
     continue;
    }
    // A completed overlay is terminal for this exact source entry. Check this
    // before quote validation so a later stale quote cannot resurrect an old
    // FRESH_SPOT_QUOTE_REQUIRED denial for a trade that must not reopen.
    const currentSourceEntryMs=sourceTime(sourcePosition.entryTime);
    const currentSourceEntryAt=currentSourceEntryMs!==null?
     new Date(currentSourceEntryMs).toISOString():null;
    if(currentSourceEntryAt&&this.state.closed.some(row=>
       row.engine===engine&&row.coin===coin&&
       row.sourceEntryAt===currentSourceEntryAt)){
     delete this.lastDenied[engine][coin];
     continue;
    }
    const quote=quotes?.get?.(coin)??null;
    const quoteOkay=validSpotQuote(quote,coin,now);
    if(!quoteOkay){
     this.lastDenied[engine][coin]={reason:"FRESH_SPOT_QUOTE_REQUIRED",at:new Date(now).toISOString()};
     continue;
    }
    const side=Number(sourcePosition.side);
    const sourceEntryMs=sourceTime(sourcePosition.entryTime);
    const sourceEntryAt=sourceEntryMs?new Date(sourceEntryMs).toISOString():null;
    if(sourceEntryMs!==null&&sourceEntryMs>now){
     this.lastDenied[engine][coin]={reason:"SOURCE_ENTRY_TIMESTAMP_IN_FUTURE",at:new Date(now).toISOString()};
     continue;
    }
    if(![-1,1].includes(side)||!sourceEntryAt||
       sourcePosition.entryQuoteSource!=="OBSERVED_SPOT_BOOK"||
       ![sourcePosition.entry,sourcePosition.qty,sourcePosition.stop,sourcePosition.target].every(finite)||
       !(sourcePosition.entry>0&&sourcePosition.qty>0&&sourcePosition.stop>0&&sourcePosition.target>0)||
       side*(sourcePosition.entry-sourcePosition.stop)<=0||
       side*(sourcePosition.target-sourcePosition.entry)<=0){
     this.lastDenied[engine][coin]={reason:"SOURCE_SPOT_POSITION_INVALID",at:new Date(now).toISOString()};
     continue;
    }
    // A completed overlay must not reopen merely because the source paper
    // trade remains open after its independent TP/SL was reached.
    if(this.state.closed.some(row=>row.engine===engine&&row.coin===coin&&
       row.sourceEntryAt===sourceEntryAt)){
     delete this.lastDenied[engine][coin];
     continue;
    }
    const setupAgeMs=now-sourceEntryMs;
    if(setupAgeMs>MAX_SETUP_AGE_MS){
     this.lastDenied[engine][coin]={reason:"SOURCE_SETUP_EXPIRED",
      setupAgeMs,maximumSetupAgeMs:MAX_SETUP_AGE_MS,at:new Date(now).toISOString()};
     continue;
    }
    const entryFlow=confirmedSpotFlow(footprint,side,now);
    if(!entryFlow){
     this.lastDenied[engine][coin]={
      reason:"FOOTPRINT_CONFIRMATION_REQUIRED",
      footprintStatus:footprint?.status??"NO_FOOTPRINT_DATA",
      directionStatus:footprint?.assessment?.[side===1?"LONG":"SHORT"]?.status??"NO_DIRECTIONAL_ASSESSMENT",
      window5mSignal:footprint?.windows?.["5m"]?.signal??"WARMING",
      window15mSignal:footprint?.windows?.["15m"]?.signal??"WARMING",
      window5mComplete:footprint?.windows?.["5m"]?.complete===true,
      window15mComplete:footprint?.windows?.["15m"]?.complete===true,
      at:new Date(now).toISOString()
     };
     continue;
    }
    const originalEntryFresh=now>=sourceEntryMs&&now-sourceEntryMs<=MAX_QUOTE_AGE_MS&&
      quote.receivedAt>=sourceEntryMs;
    const adoptedAtActivation=!originalEntryFresh;
    let entryPrice,spreadBps;
    if(originalEntryFresh){
     // Source price is already the verified Spot-side paper entry including its
     // modeled entry slippage. Preserve it exactly; don't apply slippage twice.
     entryPrice=sourcePosition.entry;
     spreadBps=finite(sourcePosition.entrySpreadBps)?sourcePosition.entrySpreadBps:quote.spreadBps;
    }else{
     // Existing open trade: open a NEW overlay at today's fresh Spot quote.
     // Never backdate leveraged exposure to the original source entry.
     const executable=side===1?quote.ask:quote.bid;
     entryPrice=executable*(1+side*COSTS[engine].slippageBps/10000);
     spreadBps=quote.spreadBps;
     const currentExit=side===1?quote.bid:quote.ask;
     if(side*(currentExit-sourcePosition.stop)<=0||
        side*(sourcePosition.target-currentExit)<=0){
      this.lastDenied[engine][coin]={reason:"SPOT_ALREADY_OUTSIDE_SOURCE_LEVELS",at:new Date(now).toISOString()};
      continue;
     }
    }
    const marginUSDT=sourcePosition.qty*sourcePosition.entry;
    if(!finite(marginUSDT)||marginUSDT<0.01){
     this.lastDenied[engine][coin]={reason:"INVALID_SOURCE_MARGIN_BASIS",at:new Date(now).toISOString()};
     continue;
    }
    const costs=COSTS[engine];
    // Keep the source ATR/structure stop distance as the per-trade volatility
    // anchor, but give the leverage overlay its own buffered stop and 2R target.
    // The minimum floor prevents extremely tight source stops being dominated
    // by Spot spread, fees and slippage.
    const sourceStopDistancePct=Math.abs(sourcePosition.entry-sourcePosition.stop)/
      sourcePosition.entry*100;
    const minimumStopDistancePct=Math.max(0.25,
      (3*spreadBps+2*(costs.feeBps+costs.slippageBps))/100);
    const stopDistancePct=Math.max(sourceStopDistancePct*OVERLAY_STOP_BUFFER_MULTIPLE,
      minimumStopDistancePct);
    const stopPrice=entryPrice*(1-side*stopDistancePct/100);
    const targetDistancePct=stopDistancePct*OVERLAY_REWARD_RISK_MULTIPLE;
    const targetPrice=entryPrice*(1+side*targetDistancePct/100);
    if(!(finite(stopPrice)&&stopPrice>0&&finite(targetPrice)&&targetPrice>0)){
     this.lastDenied[engine][coin]={reason:"OVERLAY_EXIT_LEVELS_INVALID",at:new Date(now).toISOString()};
     continue;
    }
    const choice=chooseSpotLeverage({side,entryPrice,stopPrice,
      spreadBps,feeBps:costs.feeBps,slippageBps:costs.slippageBps});
    if(!choice.ok){
     this.lastDenied[engine][coin]={...choice,at:new Date(now).toISOString()};
     continue;
    }
    const notionalUSDT=marginUSDT*choice.leverage;
    const qty=notionalUSDT/entryPrice;
    const entryFeeUSDT=notionalUSDT*costs.feeBps/10000;
    const position={
     id:randomUUID(),engine,coin,side,sourceEntryAt,
     entryFootprintAt:entryFlow.receivedAt,
     entryFootprint5mDeltaPct:entryFlow.window5m.deltaPct,
     entryFootprint15mDeltaPct:entryFlow.window15m.deltaPct,
     entryFootprint5mPriceChangePct:entryFlow.window5m.priceChangePct,
     entryFootprint15mPriceChangePct:entryFlow.window15m.priceChangePct,
     flowExitCandidateSince:null,flowExitCandidateSide:null,
     sourceEntryPrice:sourcePosition.entry,
     entryPrice,stopPrice,targetPrice,
     initialStopPrice:stopPrice,
     sourceStopPrice:sourcePosition.stop,sourceTargetPrice:sourcePosition.target,
     exitPlanVersion:2,
     stopDistancePct:choice.stopDistancePct,
     sourceStopDistancePct,
     targetDistancePct,
     riskRewardMultiple:OVERLAY_REWARD_RISK_MULTIPLE,
     breakEvenTriggerPrice:entryPrice*(1+side*stopDistancePct*OVERLAY_BREAK_EVEN_TRIGGER_R/100),
     breakEvenStopPrice:entryPrice*(1+side*choice.modeledCostBps/10000),
     breakEvenArmed:false,
     overlayEntryAt:new Date(now).toISOString(),
     marginUSDT,notionalUSDT,qty,leverage:choice.leverage,
     modeledCostBps:choice.modeledCostBps,
     effectiveStopPct:choice.effectiveStopPct,
     plannedStopRiskPctOfMargin:choice.plannedStopRiskPctOfMargin,
     plannedStopLossUSDT:notionalUSDT*choice.effectiveStopPct/100,
     entryFeeUSDT,feeBps:costs.feeBps,slippageBps:costs.slippageBps,
     entrySpreadBps:spreadBps,
     entrySpotBid:quote.bid,entrySpotAsk:quote.ask,
     entryQuoteAt:new Date(quote.receivedAt).toISOString(),
     adoptedAtActivation,originalSpotEntryReused:!adoptedAtActivation,
     sourceEngine:engine,sourceExecutionSource:"OBSERVED_SPOT_BOOK",
     overlayOnly:true,paperOnly:true,realOrders:false,
     fundingModeled:false,leverageModeled:true,
     depthAtEntryQty:side===1?quote.askQty:quote.bidQty,
     depthAtEntrySufficient:(side===1?quote.askQty:quote.bidQty)>=qty
    };
    this.state.positions[sourceKey(engine,coin,sourceEntryAt)]=position;
    this.state.events.push({at:new Date(now).toISOString(),type:"SPOT_LEVERAGE_PAPER_ENTRY",
     engine,coin,side:side===1?"LONG":"SHORT",leverage:choice.leverage,
     marginUSDT,notionalUSDT,entryPrice,stopPrice,targetPrice,
     stopDistancePct,targetDistancePct,riskRewardMultiple:OVERLAY_REWARD_RISK_MULTIPLE,
     plannedStopRiskPctOfMargin:choice.plannedStopRiskPctOfMargin,
     entryFootprint5mDeltaPct:entryFlow.window5m.deltaPct,
     entryFootprint15mDeltaPct:entryFlow.window15m.deltaPct,
     entryFootprint5mPriceChangePct:entryFlow.window5m.priceChangePct,
     entryFootprint15mPriceChangePct:entryFlow.window15m.priceChangePct,
     entrySpreadBps:spreadBps,entryQuoteAt:position.entryQuoteAt,
     sourceStopDistancePct,stopDistancePct,targetDistancePct,
     plannedStopLossUSDT:position.plannedStopLossUSDT,
     adoptedAtActivation,sourceEntryAt});
    delete this.lastDenied[engine][coin];
    changed=true;
   }
  }
  if(changed){
   this.state.closed=this.state.closed.slice(-500);
   this.state.events=this.state.events.slice(-1000);
   await this.#save();
  }
  return {changed,open:Object.keys(this.state.positions).length,
   closed:this.state.closed.length,paperOnly:true,realOrders:false};
 }
 snapshot({quotes=new Map(),now=this.clock()}={}){
  const positions=Object.values(this.state?.positions??{}).map(p=>{
   const mark=freshMark(p,quotes?.get?.(p.coin)??null,now);
   const calculatedStopRiskPct=finite(p.marginUSDT)&&p.marginUSDT>0&&
    finite(p.plannedStopLossUSDT)?
    p.plannedStopLossUSDT/p.marginUSDT*100:
    (finite(p.plannedStopRiskPctOfMargin)?p.plannedStopRiskPctOfMargin:null);
   const riskCapExceeded=p.riskCapExceededAtUpgrade===true||
    (finite(calculatedStopRiskPct)&&
     calculatedStopRiskPct>SPOT_LEVERAGE_MARGIN_STOP_RISK_CAP_PCT+1e-6);
   return {id:p.id,engine:p.engine,coin:p.coin,side:p.side===1?"LONG":"SHORT",
    leverage:p.leverage,marginUSDT:round(p.marginUSDT,6),
    notionalUSDT:round(p.notionalUSDT,6),qty:round(p.qty,8),
    entryPrice:p.entryPrice,spotPrice:mark.spotPrice,
    stopPrice:p.stopPrice,targetPrice:p.targetPrice,
    initialStopPrice:p.initialStopPrice??p.stopPrice,
    sourceStopPrice:p.sourceStopPrice??null,
    sourceTargetPrice:p.sourceTargetPrice??null,
    exitPlanVersion:p.exitPlanVersion??1,
    stopDistancePct:round(p.stopDistancePct,6),
    sourceStopDistancePct:round(p.sourceStopDistancePct,6),
    targetDistancePct:round(p.targetDistancePct,6),
    riskRewardMultiple:round(p.riskRewardMultiple,4),
    riskCapExceededAtUpgrade:p.riskCapExceededAtUpgrade===true,
    legacyExitPlanMigratedAt:p.legacyExitPlanMigratedAt??null,
    breakEvenTriggerPrice:round(p.breakEvenTriggerPrice,10),
    breakEvenStopPrice:round(p.breakEvenStopPrice,10),
    breakEvenArmed:p.breakEvenArmed===true,
    breakEvenArmedAt:p.breakEvenArmedAt??null,
    plannedStopLossUSDT:round(p.plannedStopLossUSDT,6),
    plannedStopRiskPctOfMargin:round(calculatedStopRiskPct,3),
    riskCapExceeded,
    entryAt:p.overlayEntryAt,sourceEntryAt:p.sourceEntryAt,
    entryFeeUSDT:round(p.entryFeeUSDT,8),
    estimatedExitFeeUSDT:mark.estimatedExitFeeUSDT??null,
    indicativeGrossPnlUSDT:finite(mark.modeledExitPrice)?
     round(p.side*p.qty*(mark.modeledExitPrice-p.entryPrice),6):null,
    plannedStopLossUSDT:round(p.plannedStopLossUSDT,6),
    entryFootprintAt:p.entryFootprintAt??null,
    entryFootprint5mDeltaPct:p.entryFootprint5mDeltaPct??null,
    entryFootprint15mDeltaPct:p.entryFootprint15mDeltaPct??null,
    flowExitCandidateSince:p.flowExitCandidateSince??null,
    flowExitCandidateSide:p.flowExitCandidateSide===1?"LONG":p.flowExitCandidateSide===-1?"SHORT":null,
    flowExitState:p.flowExitCandidateSince?"REVERSAL_CONFIRMING":"MONITORING",
    adoptedAtActivation:p.adoptedAtActivation,
    originalSpotEntryReused:p.originalSpotEntryReused,
    markStatus:mark.markStatus,indicativeNetPnlUSDT:mark.indicativeNetPnlUSDT,
    quoteAgeMs:mark.quoteAgeMs,spreadBps:mark.spreadBps??null,
    exitSideTopDepthQty:mark.exitSideTopDepthQty??null,
    topLevelDepthSufficient:mark.topLevelDepthSufficient??false,
    depthAtEntrySufficient:p.depthAtEntrySufficient,
    executableFillProven:false,sourceEngine:p.engine,
    paperOnly:true,realOrders:false};
  }).sort((a,b)=>a.engine.localeCompare(b.engine)||a.coin.localeCompare(b.coin));
  const denied=[];
  for(const engine of ["V4","V8"])for(const [coin,row]of Object.entries(this.lastDenied[engine]))
   denied.push({engine,coin,...row});
  return {mode:"ACTIVE_SPOT_PRICE_LEVERAGE_OVERLAY",
   asOf:new Date(now).toISOString(),active:true,enabled:true,
   executionMode:"PAPER_ONLY",liveExecutionEnabled:false,
   paperOnly:true,realOrders:false,futuresDataUsed:false,
   spotDataOnly:true,spotQuoteSource:"BINANCE_SPOT_BOOK_TICKER",
   engines:["V4","V8"],minimumLeverage:SPOT_LEVERAGE_MIN,
   maximumLeverage:SPOT_LEVERAGE_MAX,
   marginStopRiskCapPct:SPOT_LEVERAGE_MARGIN_STOP_RISK_CAP_PCT,
   maximumQuoteAgeMs:MAX_QUOTE_AGE_MS,maximumSpreadBps:MAX_SPREAD_BPS,
   fundingModeled:false,liquidationEstimateAvailable:false,
   open:positions.length,positions,denied,
   closed:this.state?.closed??[],
   closedCount:this.state?.closed?.length??0,
   totalMarginUSDT:round(positions.reduce((sum,p)=>sum+p.marginUSDT,0),6),
   aggregationWarning:"V4 and V8 are independent hypothetical overlays. Total margin is a display sum only, not one funded portfolio or shared wallet.",
   exitPlan:{version:2,stopBufferMultiple:OVERLAY_STOP_BUFFER_MULTIPLE,
    rewardRiskMultiple:OVERLAY_REWARD_RISK_MULTIPLE,breakEvenTriggerR:OVERLAY_BREAK_EVEN_TRIGGER_R,
    marginStopRiskCapPct:SPOT_LEVERAGE_MARGIN_STOP_RISK_CAP_PCT},
   note:"PAPER ONLY: no exchange orders or account connection. New leveraged overlays require fresh Binance Spot aggregate-trade flow with complete, aligned 5m and 15m directional pressure; entries are priced from the current Spot quote and existing source setups older than 4 hours are rejected. A later adoption always opens at the current Spot quote, only while price remains between the saved source SL/TP and fresh same-direction 5m/15m Spot flow is confirmed. Open overlays retain independent price SL/TP and +1R break-even; confirmed opposite 5m/15m flow may close an overlay after 15 seconds of persistence. The previously open V4 FIL leverage overlay keeps its saved entry and size. Source V4/V8 books remain unchanged. Spot top-of-book prices are paper estimates, not exchange fills; visible depth may be insufficient and no liquidation model is available."
  };
 }
}
