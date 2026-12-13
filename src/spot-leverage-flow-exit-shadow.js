// Forward-only counterfactual shadow for Spot leverage FLOW_REVERSAL_EXIT closes.
// It observes only quotes received AFTER the real paper overlay exited.
// It never reopens a trade, changes a position, updates a trading ledger or sends orders.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";

const HORIZON_MS=60*60*1000;
const MAX_QUOTE_AGE_MS=1500;
const MAX_SPREAD_BPS=18;
const finite=n=>typeof n==="number"&&Number.isFinite(n);
const epoch=value=>{
 const n=typeof value==="number"?value:Date.parse(String(value??""));
 return Number.isSafeInteger(n)&&n>0?n:null;
};
const seed=now=>({
 version:1,mode:"SPOT_LEVERAGE_POST_FLOW_EXIT_HOLD_SHADOW",
 startedAt:new Date(now).toISOString(),
 paperOnly:true,realOrders:false,modifiesTradingLedgers:false,
 observesOnlyPostExitQuotes:true,horizonMs:HORIZON_MS,
 seenFlowExitIds:[],active:{},completed:[],excluded:0
});
function validQuote(q,coin,now,afterAt,lastAt){
 return !!(q&&q.coin===coin&&q.symbol===coin+"USDT"&&
  Number.isSafeInteger(q.receivedAt)&&q.receivedAt>afterAt&&
  (lastAt===null||q.receivedAt>lastAt)&&q.receivedAt<=now&&
  now-q.receivedAt<=MAX_QUOTE_AGE_MS&&
  finite(q.bid)&&finite(q.ask)&&q.bid>0&&q.ask>=q.bid&&
  finite(q.spreadBps)&&q.spreadBps>=0&&q.spreadBps<=MAX_SPREAD_BPS);
}
function makeTrack(row){
 const side=row.side==="LONG"||row.side===1?1:row.side==="SHORT"||row.side===-1?-1:0;
 const entryAt=epoch(row.entryAt),exitAt=epoch(row.exitAt);
 const qty=Number(row.qty),entryPrice=Number(row.entryPrice);
 const stopPrice=Number(row.stopPriceAtExit??row.initialStopPrice);
 const targetPrice=Number(row.targetPrice);
 const entryFeeUSDT=Number(row.entryFeeUSDT);
 const feeBps=finite(row.feeBps)?row.feeBps:
  (finite(entryFeeUSDT)&&finite(qty)&&finite(entryPrice)&&qty>0&&entryPrice>0?
   entryFeeUSDT/(qty*entryPrice)*10000:10);
 const slippageBps=finite(row.slippageBps)?row.slippageBps:5;
 if(!row.id||!side||entryAt===null||exitAt===null||exitAt<entryAt||
    ![qty,entryPrice,stopPrice,targetPrice,entryFeeUSDT,feeBps,slippageBps,
      row.netPnlUSDT].every(finite)||
    !(qty>0&&entryPrice>0&&stopPrice>0&&targetPrice>0&&entryFeeUSDT>=0&&
      feeBps>=0&&feeBps<=100&&slippageBps>=0&&slippageBps<=100)||
    side*(entryPrice-stopPrice)<=0||side*(targetPrice-entryPrice)<=0)
  return null;
 return {
  id:String(row.id),engine:row.engine,coin:row.coin,side,
  entryAt:new Date(entryAt).toISOString(),flowExitAt:new Date(exitAt).toISOString(),
  startedAt:exitAt,lastQuoteReceivedAt:exitAt,
  entryPrice,qty,stopPrice,targetPrice,entryFeeUSDT,feeBps,slippageBps,
  actualFlowExitPnlUSDT:row.netPnlUSDT,
  actualExitReason:row.sourceExitReason,
  flowExitEvidence:row.flowExitEvidence??null,
  status:"OBSERVING_POST_EXIT",paperOnly:true,realOrders:false
 };
}
function mark(track,quote,now,reason,realized){
 const side=track.side,raw=side===1?quote.bid:quote.ask;
 const exitPrice=raw*(1-side*track.slippageBps/10000);
 const exitFeeUSDT=track.qty*exitPrice*track.feeBps/10000;
 const netPnlUSDT=side*track.qty*(exitPrice-track.entryPrice)-
  track.entryFeeUSDT-exitFeeUSDT;
 if(![exitPrice,exitFeeUSDT,netPnlUSDT].every(finite)||exitPrice<=0)return null;
 return {
  outcome:reason,realized,observedAt:new Date(quote.receivedAt).toISOString(),
  resolvedAt:new Date(now).toISOString(),observedAfterExitMs:quote.receivedAt-track.startedAt,
  observedBid:quote.bid,observedAsk:quote.ask,executableSidePrice:raw,
  modeledExitPrice:exitPrice,exitFeeUSDT,netPnlUSDT,
  actualFlowExitPnlUSDT:track.actualFlowExitPnlUSDT,
  deltaVsActualFlowExitUSDT:netPnlUSDT-track.actualFlowExitPnlUSDT,
  exitSpreadBps:quote.spreadBps,quoteAgeMs:now-quote.receivedAt,
  note:realized?
   "Counterfactual hold-to-original-or-break-even-SL/TP outcome from fresh post-exit Spot quote; simulated, not a fill.":
   "One-hour post-exit mark only. This is censored indicative PnL, not a realized fill."
 };
}

export class SpotLeverageFlowExitShadow{
 constructor(dir,{clock=Date.now}={}){
  this.dir=resolve(dir);
  this.file=join(this.dir,"spot-leverage-flow-exit-shadow.json");
  this.clock=clock;this.state=null;this.queue=Promise.resolve();
 }
 async init(overlayState={closed:[]}){
  await mkdir(this.dir,{recursive:true});
  try{
   this.state=JSON.parse(await readFile(this.file,"utf8"));
  }catch(err){
   if(err.code!=="ENOENT")throw err;
   this.state=seed(this.clock());
   // Establish a forward-only baseline. Never replay old FLOW_REVERSAL_EXIT rows.
   this.state.seenFlowExitIds=(overlayState?.closed??[])
    .filter(row=>row?.sourceExitReason==="FLOW_REVERSAL_EXIT"&&row.id)
    .map(row=>String(row.id));
   this.state.baselineExistingFlowExits=this.state.seenFlowExitIds.length;
   await this.#save();
  }
  const s=this.state;
  if(s?.version!==1||s.mode!=="SPOT_LEVERAGE_POST_FLOW_EXIT_HOLD_SHADOW"||
     s.paperOnly!==true||s.realOrders!==false||s.modifiesTradingLedgers!==false||
     s.observesOnlyPostExitQuotes!==true||!Array.isArray(s.seenFlowExitIds)||
     !s.active||typeof s.active!=="object"||!Array.isArray(s.completed))
   throw Error("SPOT_LEVERAGE_FLOW_EXIT_SHADOW_STATE_INVALID_NO_RESET");
  return this;
 }
 async #save(){
  const temp=this.file+"."+randomUUID()+".tmp";
  await writeFile(temp,JSON.stringify(this.state),{mode:0o600});
  await rename(temp,this.file);
 }
 sync({overlayState,quotes=new Map(),now=this.clock()}={}){
  const job=this.queue.then(()=>this.#sync({overlayState,quotes,now}));
  this.queue=job.catch(()=>{});
  return job;
 }
 async #sync({overlayState,quotes,now}){
  if(!this.state)throw Error("SPOT_LEVERAGE_FLOW_EXIT_SHADOW_NOT_INITIALIZED");
  if(!Number.isSafeInteger(now)||now<=0)throw Error("INVALID_FLOW_EXIT_SHADOW_TIME");
  let changed=false;const started=[],resolved=[];
  const seen=new Set(this.state.seenFlowExitIds);
  for(const row of overlayState?.closed??[]){
   if(row?.sourceExitReason!=="FLOW_REVERSAL_EXIT"||!row.id||seen.has(String(row.id)))continue;
   seen.add(String(row.id));this.state.seenFlowExitIds.push(String(row.id));changed=true;
   const track=makeTrack(row);
   if(!track||epoch(track.flowExitAt)>now){this.state.excluded++;continue;}
   this.state.active[track.id]=track;
   started.push({id:track.id,engine:track.engine,coin:track.coin,
    flowExitAt:track.flowExitAt,actualFlowExitPnlUSDT:track.actualFlowExitPnlUSDT,
    horizonMinutes:HORIZON_MS/60000,paperOnly:true,realOrders:false});
  }
  for(const [id,track] of Object.entries(this.state.active)){
   const q=quotes?.get?.(track.coin)??null;
   if(!validQuote(q,track.coin,now,track.startedAt,track.lastQuoteReceivedAt??null))continue;
   const side=track.side;
   const executable=side===1?q.bid:q.ask;
   const targetHit=side*(executable-track.targetPrice)>=0;
   const stopHit=side*(executable-track.stopPrice)<=0;
   const depth=side===1?q.bidQty:q.askQty;
   if(!finite(depth)||depth<track.qty){
    track.lastQuoteReceivedAt=q.receivedAt;changed=true;continue;
   }
   let outcome=null;
   if(targetHit)outcome=mark(track,q,now,"HOLD_SHADOW_TARGET_TOUCH",true);
   else if(stopHit)outcome=mark(track,q,now,"HOLD_SHADOW_STOP_TOUCH",true);
   else if(q.receivedAt-track.startedAt>=HORIZON_MS)
    outcome=mark(track,q,now,"HOLD_SHADOW_ONE_HOUR_MARK",false);
   track.lastQuoteReceivedAt=q.receivedAt;changed=true;
   if(outcome){
    const completed={...track,status:"COMPLETED",outcome};
    this.state.completed.push(completed);delete this.state.active[id];
    resolved.push({id,engine:track.engine,coin:track.coin,...outcome,
     paperOnly:true,realOrders:false});
   }
  }
  this.state.completed=this.state.completed.slice(-500);
  this.state.seenFlowExitIds=this.state.seenFlowExitIds.slice(-1000);
  if(changed)await this.#save();
  return {started,resolved,snapshot:this.snapshot(),paperOnly:true,realOrders:false};
 }
 snapshot(){
  const completed=this.state?.completed??[];
  const realized=completed.filter(row=>row.outcome?.realized===true);
  const sum=(rows,fn)=>Number(rows.reduce((total,row)=>total+Number(fn(row)||0),0).toFixed(6));
  const byEngine=["V4","V8"].map(engine=>{
   const rows=completed.filter(row=>row.engine===engine);
   const realizedRows=rows.filter(row=>row.outcome?.realized===true);
   return {engine,active:Object.values(this.state?.active??{}).filter(row=>row.engine===engine).length,
    completed:rows.length,realized:realizedRows.length,
    timeoutMarks:rows.filter(row=>row.outcome?.realized===false).length,
    actualFlowExitNetUSDT:sum(realizedRows,row=>row.actualFlowExitPnlUSDT),
    counterfactualHoldNetUSDT:sum(realizedRows,row=>row.outcome.netPnlUSDT),
    deltaVsFlowExitUSDT:sum(realizedRows,row=>row.outcome.deltaVsActualFlowExitUSDT)};
  });
  return {
   mode:"SPOT_LEVERAGE_POST_FLOW_EXIT_HOLD_SHADOW",
   asOf:new Date(this.clock()).toISOString(),
   active:Object.keys(this.state?.active??{}).length,
   completed:completed.length,
   realized:realized.length,
   timeoutMarks:completed.filter(row=>row.outcome?.realized===false).length,
   excluded:this.state?.excluded??0,
   baselineExistingFlowExits:this.state?.baselineExistingFlowExits??0,
   horizonMinutes:HORIZON_MS/60000,
   byEngine,
   paperOnly:true,realOrders:false,modifiesTradingLedgers:false,
   observesOnlyPostExitQuotes:true,historyReplay:false,autoPromotion:false,
   note:"Tests what happened after an actual flow-reversal paper exit if its leverage overlay had instead continued to its saved stop/target. Only later fresh Spot quotes are observed; timeout outcomes are marks, not fills."
  };
 }
}
