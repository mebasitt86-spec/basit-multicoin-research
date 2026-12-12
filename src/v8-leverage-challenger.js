// Independent V8 structure-confirmed leverage challenger.
// Reads only the V8 Spot paper source book, Binance Spot bookTicker and Spot aggTrade footprint.
// Persists to a separate file; never mutates source books or the existing V4/V8 leverage overlay.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";

const FILE="spot-v8-leverage-challenger.json";
export const V8_LEVERAGE_CHALLENGER_RULES=Object.freeze({
 sourceMaxAgeMs:180000,
 setupMaxAgeMs:600000,
 quoteMaxAgeMs:1500,
 flowMaxAgeMs:30000,
 maxSpreadBps:10,
 minPullbackPct:0.12,
 reclaimBufferPct:0.02,
 maxChasePct:0.35,
 stopBufferFloorPct:0.08,
 flowExitConfirmMs:60000,
 flowExitAdverseR:0.25,
 minLeverage:10,
 maxLeverage:20,
 marginStopRiskCapPct:15,
 rewardRiskMultiple:2,
 breakEvenTriggerR:1,
 feeBps:10,
 slippageBps:5
});
const finite=Number.isFinite;
const round=(n,d=8)=>finite(n)?Number(n.toFixed(d)):null;
const time=value=>{
 const n=typeof value==="number"?value:Date.parse(String(value??""));
 return Number.isSafeInteger(n)&&n>0?n:null;
};
const iso=value=>new Date(value).toISOString();
function validSourcePosition(p,coin,now){
 const entered=time(p?.entryTime),side=Number(p?.side);
 return !!(p&&p.coin===coin&&[-1,1].includes(side)&&entered!==null&&entered<=now&&
  p.entryQuoteSource==="OBSERVED_SPOT_BOOK"&&
  [p.entry,p.qty,p.stop,p.target].every(finite)&&p.entry>0&&p.qty>0&&
  p.stop>0&&p.target>0&&side*(p.entry-p.stop)>0&&side*(p.target-p.entry)>0);
}
function validQuote(quote,coin,now,{exit=false}={}){
 return !!(quote&&quote.coin===coin&&quote.symbol===coin+"USDT"&&
  Number.isSafeInteger(quote.receivedAt)&&quote.receivedAt<=now&&
  now-quote.receivedAt<=V8_LEVERAGE_CHALLENGER_RULES.quoteMaxAgeMs&&
  finite(quote.bid)&&finite(quote.ask)&&quote.bid>0&&quote.ask>=quote.bid&&
  finite(quote.spreadBps)&&quote.spreadBps>=0&&
  quote.spreadBps<=(exit?18:V8_LEVERAGE_CHALLENGER_RULES.maxSpreadBps));
}
function alignedFlow(footprint,side,now){
 const expected=side===1?"BUY_PRESSURE":"SELL_PRESSURE";
 if(footprint?.source!=="BINANCE_SPOT_AGGTRADE"||footprint.spotOnly!==true||
    footprint.futuresDataUsed!==false||footprint.status!=="FRESH")return null;
 const received=time(footprint.lastReceivedAt);
 if(received===null||received>now||now-received>V8_LEVERAGE_CHALLENGER_RULES.flowMaxAgeMs)return null;
 const windows={};
 for(const name of ["5m","15m","60m"]){
  const w=footprint.windows?.[name];
  if(!w||w.complete!==true||w.signal!==expected||
     ![w.deltaPct,w.priceChangePct].every(finite))return null;
  windows[name]={signal:w.signal,deltaPct:round(w.deltaPct,2),
   priceChangePct:round(w.priceChangePct,4),tradeCount:w.tradeCount??0};
 }
 return {source:"BINANCE_SPOT_AGGTRADE",spotOnly:true,futuresDataUsed:false,
  receivedAt:iso(received),windows};
}
function adverseFlow(footprint,side,now){
 return alignedFlow(footprint,-side,now);
}
function executable(quote,side,entry=false){
 return entry?(side===1?quote.ask:quote.bid):(side===1?quote.bid:quote.ask);
}
function markPosition(position,quote,now){
 if(!validQuote(quote,position.coin,now,{exit:true}))
  return {markStatus:"SPOT_QUOTE_STALE_OR_UNAVAILABLE",spotPrice:null,indicativeNetPnlUSDT:null};
 const raw=executable(quote,position.side,false);
 const exitPrice=raw*(1-position.side*position.slippageBps/10000);
 const exitFee=position.qty*exitPrice*position.feeBps/10000;
 const net=position.side*position.qty*(exitPrice-position.entryPrice)-
  position.entryFeeUSDT-exitFee;
 if(![exitPrice,exitFee,net].every(finite)||exitPrice<=0)
  return {markStatus:"INVALID_SPOT_MARK",spotPrice:null,indicativeNetPnlUSDT:null};
 return {markStatus:"FRESH_SPOT_TOP_OF_BOOK_INDICATIVE",spotPrice:raw,
  modeledExitPrice:exitPrice,indicativeNetPnlUSDT:round(net,6),
  quoteAgeMs:now-quote.receivedAt,spreadBps:round(quote.spreadBps,3),
  topLevelDepthSufficient:(position.side===1?quote.bidQty:quote.askQty)>=position.qty,
  executableFillProven:false};
}
function closePosition(position,price,at,reason,evidence=null){
 const exitPrice=price*(1-position.side*position.slippageBps/10000);
 const exitFee=position.qty*exitPrice*position.feeBps/10000;
 const net=position.side*position.qty*(exitPrice-position.entryPrice)-
  position.entryFeeUSDT-exitFee;
 if(![exitPrice,exitFee,net].every(finite)||exitPrice<=0)return null;
 return {...position,side:position.side===1?"LONG":"SHORT",
  entryAt:position.overlayEntryAt,exitPrice:round(exitPrice,10),exitAt:iso(at),
  exitFeeUSDT:round(exitFee,8),netPnlUSDT:round(net,6),
  sourceExitReason:reason,flowExitEvidence:evidence,
  stopPriceAtExit:position.stopPrice,overlayOnly:true,paperOnly:true,realOrders:false,
  executionSource:"BINANCE_SPOT_BEST_BID_ASK_OR_SAVED_SOURCE_SPOT_EXIT"};
}
export class V8SpotStructureLeverageChallenger{
 constructor(dir,{clock=Date.now}={}){
  this.dir=resolve(dir);this.file=join(this.dir,FILE);
  this.clock=clock;this.state=null;this.queue=Promise.resolve();
 }
 async init(){
  await mkdir(this.dir,{recursive:true});
  try{this.state=JSON.parse(await readFile(this.file,"utf8"));}
  catch(err){if(err.code!=="ENOENT")throw err;this.state={
   version:1,mode:"V8_SPOT_STRUCTURE_LEVERAGE_CHALLENGER",
   startedAt:iso(this.clock()),paperOnly:true,realOrders:false,futuresDataUsed:false,
   positions:{},pending:{},closed:[],events:[],denied:{},lastDecision:{}};}
  const s=this.state;
  if(s?.version!==1||s.mode!=="V8_SPOT_STRUCTURE_LEVERAGE_CHALLENGER"||
     s.paperOnly!==true||s.realOrders!==false||s.futuresDataUsed!==false||
     !s.positions||!s.pending||!Array.isArray(s.closed)||!Array.isArray(s.events))
   throw Error("V8_LEVERAGE_CHALLENGER_STATE_INCOMPATIBLE_NO_RESET");
  await this.save();
  return this;
 }
 async save(state=this.state){
  const temp=join(this.dir,"."+FILE+"."+randomUUID()+".tmp");
  await writeFile(temp,JSON.stringify(state),{mode:0o600});
  await rename(temp,this.file);
 }
 sync(args={}){
  const job=this.queue.then(()=>this.syncNow(args));
  this.queue=job.catch(()=>{});
  return job;
 }
 async syncNow({books={},quotes=new Map(),footprints=new Map(),now=this.clock()}={}){
  if(!Number.isSafeInteger(now)||!books||typeof books!=="object")
   throw Error("V8_LEVERAGE_CHALLENGER_INVALID_SYNC_INPUT");
  const draft=structuredClone(this.state);
  let changed=false;
  const sourceCoins=Object.keys(books).sort();
  const sourceByCoin=new Map(sourceCoins.map(coin=>[coin,books[coin]]));
  const closeAndSave=(position,price,at,reason,evidence=null)=>{
   const closed=closePosition(position,price,at,reason,evidence);
   if(!closed)return false;
   draft.closed.push(closed);
   draft.events.push({at:closed.exitAt,type:"V8_LEVERAGE_CHALLENGER_EXIT",
    id:closed.id,coin:closed.coin,side:closed.side,reason,netPnlUSDT:closed.netPnlUSDT});
   delete draft.positions[position.coin];
   return true;
  };

  // Manage existing challenger positions first. Source V8 remains read-only.
  for(const [coin,position] of Object.entries(draft.positions)){
   const book=sourceByCoin.get(coin),source=book?.position;
   const sourceEntry=time(position.sourceEntryAt);
   const currentSource=source&&time(source.entryTime)===sourceEntry&&
    Number(source.side)===position.side?source:null;
   if(currentSource){
    const quote=quotes.get(coin),fp=footprints.get(coin);
    if(!validQuote(quote,coin,now,{exit:true}))continue;
    const raw=executable(quote,position.side,false);
    let next=position,changedPosition=false;
    if(next.breakEvenArmed!==true&&
       position.side*(raw-position.breakEvenTriggerPrice)>=0){
     next={...next,stopPrice:position.breakEvenStopPrice,breakEvenArmed:true,
      breakEvenArmedAt:iso(quote.receivedAt)};
     draft.positions[coin]=next;changedPosition=true;
    }
    const targetHit=position.side*(raw-next.targetPrice)>=0;
    const stopHit=position.side*(raw-next.stopPrice)<=0;
    const flow=adverseFlow(fp,position.side,now);
    let candidateSince=time(next.flowExitCandidateSince),candidateChanged=false;
    if(flow&&candidateSince===null){
     next={...next,flowExitCandidateSince:iso(now),flowExitCandidatePrice:raw};
     candidateSince=now;candidateChanged=true;
    }else if(!flow&&candidateSince!==null){
     next={...next,flowExitCandidateSince:null,flowExitCandidatePrice:null};
     candidateSince=null;candidateChanged=true;
    }
    const adverseMove=position.side*(raw-next.entryPrice);
    const adverseThreshold=next.entryPrice*(next.initialStopDistancePct/100)*
      V8_LEVERAGE_CHALLENGER_RULES.flowExitAdverseR;
    const adverseStructureConfirmed=adverseMove<=-adverseThreshold;
    const flowExit=!!(flow&&candidateSince!==null&&
      now-candidateSince>=V8_LEVERAGE_CHALLENGER_RULES.flowExitConfirmMs&&
      adverseStructureConfirmed);
    if(targetHit||stopHit||flowExit){
     const reason=targetHit?"OVERLAY_TARGET_TOUCH":stopHit?
      (next.breakEvenArmed?"OVERLAY_BREAKEVEN_STOP":"OVERLAY_STOP_TOUCH"):
      "CONFIRMED_FLOW_AND_PRICE_STRUCTURE_EXIT";
     const closed=closeAndSave(next,raw,quote.receivedAt,reason,flowExit?flow:null);
     if(closed)changed=true;
    }else if(changedPosition||candidateChanged){
     draft.positions[coin]=next;changed=true;
    }
    continue;
   }
   const savedExit=(book?.trades??[]).find(t=>time(t?.entryTime)===sourceEntry&&
    t?.side===(position.side===1?"LONG":"SHORT")&&
    time(t?.exitTime)!==null&&time(t.exitTime)<=now&&finite(t.exitPrice)&&t.exitPrice>0);
   if(savedExit){
    const closed=closeAndSave(position,savedExit.exitPrice,time(savedExit.exitTime),
      "SOURCE_V8_CLOSED_"+String(savedExit.reason??"UNKNOWN"));
    if(closed)changed=true;
    continue;
   }
   // If the source disappeared without a retained close, do not invent an exit.
   if(position.sourceStatus!=="NOT_FOUND"){
    draft.positions[coin]={...position,sourceStatus:"NOT_FOUND"};
    changed=true;
   }
  }

  // A pending setup is never an old-position adoption: it must have been
  // registered within three minutes of the new V8 Spot entry.
  for(const coin of Object.keys(draft.pending)){
   const pending=draft.pending[coin],book=sourceByCoin.get(coin),source=book?.position;
   if(!source||time(source.entryTime)!==time(pending.sourceEntryAt)||
      Number(source.side)!==pending.side){
    delete draft.pending[coin];
    draft.denied[coin]={reason:"SOURCE_POSITION_ENDED_OR_ROTATED",at:iso(now)};
    changed=true;continue;
   }
   const quote=quotes.get(coin),fp=footprints.get(coin);
   const sourceAge=now-time(pending.sourceEntryAt);
   if(sourceAge>V8_LEVERAGE_CHALLENGER_RULES.setupMaxAgeMs){
    delete draft.pending[coin];
    draft.denied[coin]={reason:"FRESH_RETEST_WINDOW_EXPIRED",at:iso(now),sourceAgeMs:sourceAge};
    changed=true;continue;
   }
   if(!validQuote(quote,coin,now)){
    draft.lastDecision[coin]={reason:"FRESH_SPOT_QUOTE_REQUIRED",at:iso(now)};
    continue;
   }
   if(quote.spreadBps>V8_LEVERAGE_CHALLENGER_RULES.maxSpreadBps){
    draft.lastDecision[coin]={reason:"SPREAD_TOO_WIDE_FOR_CHALLENGER",at:iso(now),
     spreadBps:round(quote.spreadBps,3)};
    continue;
   }
   const side=pending.side,entryReference=pending.sourceEntryPrice;
   const currentExit=executable(quote,side,false);
   if(side*(currentExit-source.stop)<=0||side*(source.target-currentExit)<=0){
    delete draft.pending[coin];
    draft.denied[coin]={reason:"SOURCE_LEVEL_INVALIDATED_BEFORE_RETEST",at:iso(now)};
    changed=true;continue;
   }
   let extreme=pending.pullbackExtremePrice;
   const observation=side===1?quote.bid:quote.ask;
   if(side===1?observation<extreme:observation>extreme)extreme=observation;
   const pullbackPct=side===1?(entryReference-extreme)/entryReference*100:
    (extreme-entryReference)/entryReference*100;
   const previousPhase=pending.phase,previousExtreme=pending.pullbackExtremePrice;
   const previousMax=pending.maxPullbackPct??0;
   let next={...pending,pullbackExtremePrice:extreme,
    maxPullbackPct:Math.max(previousMax,pullbackPct)};
   if(next.phase==="WAIT_PULLBACK"&&pullbackPct>=V8_LEVERAGE_CHALLENGER_RULES.minPullbackPct)
    next={...next,phase:"WAIT_RECLAIM",pullbackConfirmedAt:iso(quote.receivedAt)};
   draft.pending[coin]=next;
   const pendingChanged=next.phase!==previousPhase||
    extreme!==previousExtreme||next.maxPullbackPct!==previousMax;

   const reclaim=side===1?
    quote.bid>=entryReference*(1+V8_LEVERAGE_CHALLENGER_RULES.reclaimBufferPct/100):
    quote.ask<=entryReference*(1-V8_LEVERAGE_CHALLENGER_RULES.reclaimBufferPct/100);
   const entryRaw=executable(quote,side,true);
   const chasePct=side*(entryRaw-entryReference)/entryReference*100;
   if(next.phase!=="WAIT_RECLAIM"){
    draft.lastDecision[coin]={reason:"WAITING_FOR_COUNTERTREND_PULLBACK",at:iso(now),
     pullbackPct:round(pullbackPct,4),requiredPct:V8_LEVERAGE_CHALLENGER_RULES.minPullbackPct};
    if(pendingChanged)changed=true;
    continue;
   }
   if(!reclaim){
    draft.lastDecision[coin]={reason:"WAITING_FOR_SOURCE_LEVEL_RECLAIM",at:iso(now),
     pullbackPct:round(pullbackPct,4)};
    if(pendingChanged)changed=true;
    continue;
   }
   if(chasePct>V8_LEVERAGE_CHALLENGER_RULES.maxChasePct){
    delete draft.pending[coin];
    draft.denied[coin]={reason:"RECLAIM_TOO_FAR_FROM_SOURCE_ENTRY",at:iso(now),chasePct:round(chasePct,4)};
    changed=true;continue;
   }
   const flow=alignedFlow(fp,side,now);
   if(!flow){
    draft.lastDecision[coin]={reason:"THREE_WINDOW_SPOT_FLOW_REQUIRED",at:iso(now),
     flow5:fp?.windows?.["5m"]?.signal??"NO_DATA",
     flow15:fp?.windows?.["15m"]?.signal??"NO_DATA",
     flow60:fp?.windows?.["60m"]?.signal??"NO_DATA"};
    if(pendingChanged)changed=true;
    continue;
   }
   const entryPrice=entryRaw*(1+side*V8_LEVERAGE_CHALLENGER_RULES.slippageBps/10000);
   const stopBufferPct=Math.max(V8_LEVERAGE_CHALLENGER_RULES.stopBufferFloorPct,
     quote.spreadBps*2/100);
   const stopPrice=side===1?extreme*(1-stopBufferPct/100):
    extreme*(1+stopBufferPct/100);
   const stopDistancePct=Math.abs(entryPrice-stopPrice)/entryPrice*100;
   const targetDistancePct=stopDistancePct*V8_LEVERAGE_CHALLENGER_RULES.rewardRiskMultiple;
   const targetPrice=entryPrice*(1+side*targetDistancePct/100);
   const modeledCostBps=2*V8_LEVERAGE_CHALLENGER_RULES.feeBps+
    2*V8_LEVERAGE_CHALLENGER_RULES.slippageBps+quote.spreadBps;
   const effectiveStopPct=stopDistancePct+modeledCostBps/100;
   const maximumLeverage=Math.floor(V8_LEVERAGE_CHALLENGER_RULES.marginStopRiskCapPct/effectiveStopPct);
   if(![entryPrice,stopPrice,targetPrice,stopDistancePct,effectiveStopPct].every(finite)||
      entryPrice<=0||stopPrice<=0||targetPrice<=0||side*(entryPrice-stopPrice)<=0||
      maximumLeverage<V8_LEVERAGE_CHALLENGER_RULES.minLeverage){
    delete draft.pending[coin];
    draft.denied[coin]={reason:"STRUCTURE_STOP_TOO_WIDE_FOR_RISK_CAP",at:iso(now),
     stopDistancePct:round(stopDistancePct,4),effectiveStopPct:round(effectiveStopPct,4),
     maximumSupportedLeverage:maximumLeverage};
    changed=true;continue;
   }
   const leverage=Math.min(V8_LEVERAGE_CHALLENGER_RULES.maxLeverage,maximumLeverage);
   const plannedStopRiskPctOfMargin=leverage*effectiveStopPct;
   const marginUSDT=source.qty*source.entry;
   const notionalUSDT=marginUSDT*leverage,qty=notionalUSDT/entryPrice;
   if(![marginUSDT,notionalUSDT,qty].every(finite)||marginUSDT<1||qty<=0){
    delete draft.pending[coin];
    draft.denied[coin]={reason:"INVALID_SOURCE_MARGIN_BASIS",at:iso(now)};
    changed=true;continue;
   }
   const costs={feeBps:V8_LEVERAGE_CHALLENGER_RULES.feeBps,
    slippageBps:V8_LEVERAGE_CHALLENGER_RULES.slippageBps};
   const entryFeeUSDT=notionalUSDT*costs.feeBps/10000;
   const position={
    id:randomUUID(),engine:"V8",coin,side,sourceEntryAt:pending.sourceEntryAt,
    sourceEntryPrice:entryReference,entryPrice,stopPrice,initialStopPrice:stopPrice,
    targetPrice,initialStopDistancePct:stopDistancePct,stopDistancePct,
    targetDistancePct,riskRewardMultiple:V8_LEVERAGE_CHALLENGER_RULES.rewardRiskMultiple,
    pullbackExtremePrice:extreme,pullbackPct:round(pullbackPct,4),
    pullbackConfirmedAt:next.pullbackConfirmedAt,
    entryFootprintAt:flow.receivedAt,
    entryFootprint5mDeltaPct:flow.windows["5m"].deltaPct,
    entryFootprint15mDeltaPct:flow.windows["15m"].deltaPct,
    entryFootprint60mDeltaPct:flow.windows["60m"].deltaPct,
    entryFootprint5mPriceChangePct:flow.windows["5m"].priceChangePct,
    entryFootprint15mPriceChangePct:flow.windows["15m"].priceChangePct,
    entryFootprint60mPriceChangePct:flow.windows["60m"].priceChangePct,
    entryQuoteAt:iso(quote.receivedAt),entrySpotBid:quote.bid,entrySpotAsk:quote.ask,
    entrySpreadBps:quote.spreadBps,
    overlayEntryAt:iso(now),entryAt:iso(now),marginUSDT,notionalUSDT,qty,leverage,
    modeledCostBps,effectiveStopPct,plannedStopLossUSDT:notionalUSDT*effectiveStopPct/100,
    plannedStopRiskPctOfMargin,marginStopRiskCapPct:V8_LEVERAGE_CHALLENGER_RULES.marginStopRiskCapPct,
    feeBps:costs.feeBps,slippageBps:costs.slippageBps,entryFeeUSDT,
    breakEvenTriggerPrice:entryPrice*(1+side*stopDistancePct/100),
    breakEvenStopPrice:entryPrice*(1+side*modeledCostBps/10000),
    breakEvenArmed:false,flowExitCandidateSince:null,flowExitCandidatePrice:null,
    sourceEngine:"V8",sourceExecutionSource:"OBSERVED_SPOT_BOOK",
    overlayOnly:true,paperOnly:true,realOrders:false,
    adoptedAtActivation:false,lateAdoption:false
   };
   draft.positions[coin]=position;
   delete draft.pending[coin];delete draft.denied[coin];
   draft.events.push({at:position.overlayEntryAt,type:"V8_LEVERAGE_CHALLENGER_ENTRY",
    id:position.id,coin,side:side===1?"LONG":"SHORT",leverage,
    entryPrice,stopPrice,targetPrice,plannedStopRiskPctOfMargin,
    sourceEntryAt:position.sourceEntryAt});
   draft.lastDecision[coin]={reason:"V8_LEVERAGE_CHALLENGER_ENTRY_CONFIRMED",
    at:position.overlayEntryAt,phase:"FRESH_PULLBACK_RECLAIM_AND_5M_15M_60M_FLOW"};
   changed=true;
  }

  // Register only brand-new source positions, never adopt an older V8 trade.
  for(const coin of sourceCoins){
   if(draft.positions[coin]||draft.pending[coin])continue;
   const source=books[coin]?.position;
   if(!source)continue;
   if(!validSourcePosition(source,coin,now)){
    draft.denied[coin]={reason:"INVALID_OR_NON_SPOT_V8_SOURCE_POSITION",at:iso(now)};
    continue;
   }
   const entryMs=time(source.entryTime),age=now-entryMs;
   if(age>V8_LEVERAGE_CHALLENGER_RULES.sourceMaxAgeMs){
    draft.denied[coin]={reason:"SOURCE_SETUP_TOO_OLD_NO_LATE_ADOPTION",at:iso(now),sourceAgeMs:age};
    draft.lastDecision[coin]={reason:"SOURCE_SETUP_TOO_OLD_NO_LATE_ADOPTION",at:iso(now)};
    continue;
   }
   if(age<0)continue;
   const existingClose=draft.closed.some(t=>t.coin===coin&&t.sourceEntryAt===iso(entryMs));
   if(existingClose)continue;
   const quote=quotes.get(coin);
   if(!validQuote(quote,coin,now)){
    draft.lastDecision[coin]={reason:"FRESH_SPOT_QUOTE_REQUIRED",at:iso(now)};
    continue;
   }
   const side=Number(source.side),observation=side===1?quote.bid:quote.ask;
   draft.pending[coin]={
    id:randomUUID(),coin,side,sourceEntryAt:iso(entryMs),sourceEntryPrice:source.entry,
    createdAt:iso(now),phase:"WAIT_PULLBACK",pullbackExtremePrice:observation,
    maxPullbackPct:0,lastQuoteAt:iso(quote.receivedAt),paperOnly:true,realOrders:false
   };
   delete draft.denied[coin];
   draft.lastDecision[coin]={reason:"WAITING_FOR_COUNTERTREND_PULLBACK",at:iso(now)};
   changed=true;
  }

  if(changed){
   draft.closed=draft.closed.slice(-300);
   draft.events=draft.events.slice(-600);
   await this.save(draft);
   this.state=draft;
  }else{
   // Persist visible gate diagnostics without writing on every quote heartbeat.
   this.state.lastDecision=draft.lastDecision;
   this.state.denied=draft.denied;
  }
  return {changed,open:Object.keys(this.state.positions).length,
   pending:Object.keys(this.state.pending).length,closed:this.state.closed.length,
   paperOnly:true,realOrders:false};
 }
 snapshot({quotes=new Map(),now=this.clock()}={}){
  const positions=Object.values(this.state?.positions??{}).map(p=>{
   const mark=markPosition(p,quotes?.get?.(p.coin)??null,now);
   return {...p,entryAt:p.overlayEntryAt,side:p.side===1?"LONG":"SHORT",
    spotPrice:mark.spotPrice,markStatus:mark.markStatus,
    indicativeNetPnlUSDT:mark.indicativeNetPnlUSDT,
    quoteAgeMs:mark.quoteAgeMs??null,topLevelDepthSufficient:mark.topLevelDepthSufficient??false};
  }).sort((a,b)=>a.coin.localeCompare(b.coin));
  const closed=this.state?.closed??[];
  const net=closed.reduce((s,t)=>s+(Number(t.netPnlUSDT)||0),0);
  const winners=closed.filter(t=>t.netPnlUSDT>0),losers=closed.filter(t=>t.netPnlUSDT<0);
  const grossWin=winners.reduce((s,t)=>s+t.netPnlUSDT,0);
  const grossLoss=-losers.reduce((s,t)=>s+t.netPnlUSDT,0);
  return {mode:"V8_SPOT_STRUCTURE_LEVERAGE_CHALLENGER",
   id:"V8_LEVERAGE_RETEST_60M_FLOW_20261212",
   enabled:true,active:true,asOf:iso(now),startedAt:this.state.startedAt,
   sourceEngine:"V8",separateFromV4:true,separateFromExistingLeverageOverlay:true,
   historyImported:false,autoPromoted:false,provenProfitable:false,
   executionMode:"PAPER_ONLY",paperOnly:true,realOrders:false,
   spotDataOnly:true,futuresDataUsed:false,liveExecutionEnabled:false,
   entryPolicy:"NEW_V8_SETUP_ONLY_THEN_COUNTERTREND_PULLBACK_AND_RECLAIM",
   exitPolicy:"PRICE_SL_TP_FIRST_THEN_60S_THREE_WINDOW_FLOW_PLUS_0.25R_ADVERSE_PRICE",
   rules:V8_LEVERAGE_CHALLENGER_RULES,
   open:positions.length,positions,
   pending:Object.values(this.state?.pending??{}),
   denied:Object.entries(this.state?.denied??{}).map(([coin,row])=>({coin,...row})),
   lastDecision:this.state?.lastDecision??{},
   closedCount:closed.length,closed,
   stats:{count:closed.length,wins:winners.length,losses:losers.length,
    winRatePct:closed.length?round(winners.length/closed.length*100,2):null,
    netUSDT:round(net,6),profitFactor:grossLoss?round(grossWin/grossLoss,4):null,
    avgNetUSDT:closed.length?round(net/closed.length,6):null},
   note:"Experimental V8-only leverage paper challenger. Source setup must be seen within 3 minutes; waits for a countertrend pullback and reclaim; requires aligned complete Spot 5m, 15m and 60m aggTrade windows. Stop is anchored to the observed pullback extreme, not a re-applied old percentage. No Futures inputs, no live orders, no automatic promotion, and no source V8 or existing leverage ledger mutation."
  };
 }
}
