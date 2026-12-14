// Independent V4 high-conviction leverage PAPER wallet.
// Reads only the active V4 source book and Binance Spot quote/footprint evidence.
// Own persistent file, sizing, margin and P&L. Never changes V4 or sends exchange orders.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";

export const HIGH_CONVICTION_RULES=Object.freeze({
 maxQuoteAgeMs:1500,maxSpreadBps:10,maxSetupAgeMs:5*60*1000,
 minScore:90,maxOpenPositions:2,maxMarginPctPerTrade:8,maxTotalMarginPct:20,
 riskPctPerTrade:0.5,minLeverage:3,maxLeverage:20,
 marginStopRiskCapPct:15,stopBufferMultiple:1.10,minStopDistancePct:0.25,
 rewardRiskMultiple:2,breakEvenTriggerR:1,feeBps:10,slippageBps:5,
 minTradeCountPerFlowWindow:10,minFlowDeltaPct:5,
 startingBalanceUSDT:1000
});
const FILE="v4-high-conviction-leverage-wallet.json";
const finite=n=>typeof n==="number"&&Number.isFinite(n);
const round=(n,d=8)=>finite(n)?Number(n.toFixed(d)):null;
const time=value=>{
 const n=typeof value==="number"?value:Date.parse(String(value??""));
 return Number.isSafeInteger(n)&&n>0?n:null;
};
const sideName=side=>side===1?"LONG":"SHORT";
const expectedFlow=side=>side===1?"BUY_PRESSURE":"SELL_PRESSURE";
const sourceKey=(coin,entryAt)=>coin+"|"+entryAt;
const seed=now=>({
 version:1,mode:"V4_HIGH_CONVICTION_LEVERAGE_WALLET",executionMode:"PAPER_ONLY",
 paperOnly:true,realOrders:false,liveExecutionEnabled:false,spotOnly:true,
 startedAt:new Date(now).toISOString(),initialBalanceUSDT:HIGH_CONVICTION_RULES.startingBalanceUSDT,
 positions:{},closed:[],events:[],denied:{},lastSourceAt:{}
});
function validQuote(q,coin,now){
 return !!(q&&q.coin===coin&&q.symbol===coin+"USDT"&&
  Number.isSafeInteger(q.receivedAt)&&q.receivedAt<=now&&now-q.receivedAt>=0&&
  now-q.receivedAt<=HIGH_CONVICTION_RULES.maxQuoteAgeMs&&
  finite(q.bid)&&finite(q.ask)&&q.bid>0&&q.ask>=q.bid&&
  finite(q.spreadBps)&&q.spreadBps>=0&&q.spreadBps<=HIGH_CONVICTION_RULES.maxSpreadBps&&
  finite(q.bidQty)&&finite(q.askQty)&&q.bidQty>=0&&q.askQty>=0);
}
function readFlowWindow(fp,name,side,now){
 const w=fp?.windows?.[name],signal=expectedFlow(side);
 if(!w||w.complete!==true||w.signal!==signal||
  !finite(w.deltaPct)||w.deltaPct*side<HIGH_CONVICTION_RULES.minFlowDeltaPct||
  !finite(w.priceChangePct)||w.priceChangePct*side<=0||
  !finite(w.tradeCount)||w.tradeCount<HIGH_CONVICTION_RULES.minTradeCountPerFlowWindow)
  return null;
 const received=time(fp?.lastReceivedAt);
 if(fp?.source!=="BINANCE_SPOT_AGGTRADE"||fp.spotOnly!==true||fp.futuresDataUsed!==false||
  fp.status!=="FRESH"||received===null||received>now||now-received>30000||
  fp.assessment?.[side===1?"LONG":"SHORT"]?.status!=="FLOW_CONFIRMED")return null;
 return {signal:w.signal,deltaPct:round(w.deltaPct,2),priceChangePct:round(w.priceChangePct,4),
  tradeCount:w.tradeCount,totalNotionalUSDT:finite(w.totalNotionalUSDT)?w.totalNotionalUSDT:null};
}
function scoreSetup({sourceAgeMs,quote,flow5,flow15,flow60,depthSufficient}){
 const parts=[
  {key:"V4_SOURCE_POSITION",points:40,passed:true,note:"New active V4 paper position"},
  {key:"SPOT_5M_FLOW",points:20,passed:!!flow5,note:"Complete aligned 5m taker flow"},
  {key:"SPOT_15M_FLOW",points:20,passed:!!flow15,note:"Complete aligned 15m taker flow"},
  {key:"SPOT_60M_FLOW",points:10,passed:!!flow60,note:flow60?"Complete aligned 60m flow":"60m not used"},
  {key:"QUOTE_SPREAD",points:5,passed:quote.spreadBps<=5,note:"Spot spread ≤ 5 bps"},
  {key:"TOP_BOOK_DEPTH",points:5,passed:depthSufficient,note:"Visible entry-side depth covers simulated quantity"}
 ];
 const total=parts.reduce((s,p)=>s+(p.passed?p.points:0),0);
 return {score:total,maximum:100,minimum:HIGH_CONVICTION_RULES.minScore,
  passed:total>=HIGH_CONVICTION_RULES.minScore,parts};
}
function quoteMark(p,q,now){
 if(!validQuote(q,p.coin,now))return {markStatus:"SPOT_QUOTE_STALE_OR_UNAVAILABLE",
  spotPrice:null,unrealizedNetPnlUSDT:null,quoteAgeMs:finite(q?.receivedAt)?now-q.receivedAt:null};
 const executable=p.side===1?q.bid:q.ask;
 const exitPrice=executable*(1-p.side*p.slippageBps/10000);
 const exitFee=p.qty*exitPrice*p.feeBps/10000;
 const pnl=p.side*p.qty*(exitPrice-p.entryPrice)-p.entryFeeUSDT-exitFee;
 if(![exitPrice,exitFee,pnl].every(finite)||exitPrice<=0)
  return {markStatus:"INVALID_SPOT_MARK",spotPrice:null,unrealizedNetPnlUSDT:null};
 return {markStatus:"FRESH_SPOT_TOP_OF_BOOK_INDICATIVE",spotPrice:executable,
  modeledExitPrice:exitPrice,unrealizedNetPnlUSDT:round(pnl,6),
  estimatedExitFeeUSDT:round(exitFee,8),quoteAgeMs:now-q.receivedAt,
  spreadBps:round(q.spreadBps,3),
  exitSideTopDepthQty:p.side===1?q.bidQty:q.askQty,
  topLevelDepthSufficient:(p.side===1?q.bidQty:q.askQty)>=p.qty,
  executableFillProven:false};
}
function closePosition(p,q,now,reason){
 const executable=p.side===1?q.bid:q.ask;
 const exitPrice=executable*(1-p.side*p.slippageBps/10000);
 const exitFee=p.qty*exitPrice*p.feeBps/10000;
 const net=p.side*p.qty*(exitPrice-p.entryPrice)-p.entryFeeUSDT-exitFee;
 if(![executable,exitPrice,exitFee,net].every(finite)||exitPrice<=0)return null;
 return {...p,side:sideName(p.side),exitPrice:round(exitPrice,10),
  exitAt:new Date(q.receivedAt).toISOString(),exitQuoteAgeMs:now-q.receivedAt,
  exitSpotBid:q.bid,exitSpotAsk:q.ask,exitExecutablePrice:executable,
  exitFeeUSDT:round(exitFee,8),netPnlUSDT:round(net,6),
  returnOnMarginPct:round(net/p.marginUSDT*100,4),
  exitReason:reason,markSource:"BINANCE_SPOT_BEST_BID_ASK",
  paperOnly:true,realOrders:false,executableFillProven:false};
}
export class V4HighConvictionLeverageWallet{
 constructor(dir,{clock=Date.now}={}){
  this.dir=resolve(dir);this.file=join(this.dir,FILE);this.clock=clock;
  this.state=null;this.queue=Promise.resolve();this.lastDecision={};
 }
 async init(){
  await mkdir(this.dir,{recursive:true});
  try{this.state=JSON.parse(await readFile(this.file,"utf8"));}
  catch(err){if(err.code!=="ENOENT")throw err;this.state=seed(this.clock());await this.#save();}
  const s=this.state;
  if(s?.version!==1||s.mode!=="V4_HIGH_CONVICTION_LEVERAGE_WALLET"||
   s.executionMode!=="PAPER_ONLY"||s.paperOnly!==true||s.realOrders!==false||
   s.liveExecutionEnabled===true||s.spotOnly!==true||
   !finite(s.initialBalanceUSDT)||s.initialBalanceUSDT<=0||
   !s.positions||!Array.isArray(s.closed)||!Array.isArray(s.events)||
   !s.denied||!s.lastSourceAt)
   throw Error("HIGH_CONVICTION_WALLET_STATE_INVALID_NO_RESET");
  for(const [key,p] of Object.entries(s.positions)){
   if(!p||key!==sourceKey(p.coin,p.sourceEntryAt)||p.sourceEngine!=="V4"||
    !/^[A-Z0-9]{2,16}$/.test(p.coin)||![-1,1].includes(p.side)||
    ![p.entryPrice,p.stopPrice,p.targetPrice,p.qty,p.marginUSDT,p.notionalUSDT,
     p.leverage,p.entryFeeUSDT,p.feeBps,p.slippageBps].every(finite)||
    !(p.entryPrice>0&&p.stopPrice>0&&p.targetPrice>0&&p.qty>0&&p.marginUSDT>0&&
      p.notionalUSDT>0&&p.leverage>=HIGH_CONVICTION_RULES.minLeverage&&
      p.leverage<=HIGH_CONVICTION_RULES.maxLeverage))
    throw Error("HIGH_CONVICTION_WALLET_POSITION_INVALID_NO_RESET");
  }
  return this;
 }
 async #save(){
  const tmp=this.file+"."+randomUUID()+".tmp";
  await writeFile(tmp,JSON.stringify(this.state),{mode:0o600});
  await rename(tmp,this.file);
 }
 sync({books={},quotes=new Map(),footprints=new Map(),now=this.clock()}={}){
  const run=this.queue.then(()=>this.#sync({books,quotes,footprints,now}));
  this.queue=run.catch(()=>{});return run;
 }
 async #sync({books,quotes,footprints,now}){
  if(!Number.isSafeInteger(now)||now<=0||!books||typeof books!=="object")
   throw Error("HIGH_CONVICTION_WALLET_INVALID_SYNC_INPUT");
  let changed=false;
  const sourceOpened=Object.entries(books).sort(([a],[b])=>a.localeCompare(b));
  // Manage every saved wallet position even when its V4 source has rolled to a
  // different trade or no longer has an open position for that coin.
  for(const [key,saved] of Object.entries({...this.state.positions})){
   const q=quotes?.get?.(saved.coin)??null,book=books?.[saved.coin]??null;
   const mark=quoteMark(saved,q,now);
   if(mark.markStatus!=="FRESH_SPOT_TOP_OF_BOOK_INDICATIVE")continue;
   const executable=saved.side===1?q.bid:q.ask;
   let updated=saved;
   const favorableR=saved.stopDistance>0?
    saved.side*(executable-saved.entryPrice)/saved.stopDistance:0;
   if(saved.breakEvenArmed!==true&&favorableR>=HIGH_CONVICTION_RULES.breakEvenTriggerR){
    updated={...updated,stopPrice:saved.breakEvenStopPrice,
     breakEvenArmed:true,breakEvenArmedAt:new Date(q.receivedAt).toISOString()};
    this.state.positions[key]=updated;changed=true;
    this.state.events.push({at:updated.breakEvenArmedAt,type:"BREAK_EVEN_ARMED",
     coin:saved.coin,sourceEntryAt:saved.sourceEntryAt,stopPrice:updated.stopPrice});
   }
   const stopHit=updated.side===1?executable<=updated.stopPrice:executable>=updated.stopPrice;
   const targetHit=updated.side===1?executable>=updated.targetPrice:executable<=updated.targetPrice;
   const depth=updated.side===1?q.bidQty:q.askQty;
   const sourceEntryMs=time(updated.sourceEntryAt);
   const sourceStillOpen=book?.position&&time(book.position.entryTime)===sourceEntryMs&&
    Number(book.position.side)===updated.side;
   const sourceClose=(book?.trades??[]).find(t=>
    time(t?.entryTime)===sourceEntryMs&&t?.side===sideName(updated.side)&&
    time(t?.exitTime)!==null&&time(t.exitTime)<=now&&finite(t?.exitPrice));
   let exitReason=null;
   if(stopHit)exitReason=updated.breakEvenArmed?"FEE_AWARE_BREAK_EVEN":"STOP_TOUCH";
   else if(targetHit)exitReason="TARGET_TOUCH";
   else if(!sourceStillOpen&&sourceClose)exitReason="SOURCE_V4_TRADE_CLOSED";
   if(exitReason&&depth>=updated.qty){
    const closed=closePosition(updated,q,now,exitReason);
    if(closed){
     this.state.closed.push(closed);delete this.state.positions[key];changed=true;
     this.state.events.push({at:closed.exitAt,type:"POSITION_CLOSED",id:closed.id,
      coin:saved.coin,reason:closed.exitReason,netPnlUSDT:closed.netPnlUSDT});
    }
   }
  }
  // Existing V4 positions at wallet creation are intentionally not adopted.
  // New source entries must happen after this wallet's persisted startedAt.
  const walletStartedAt=time(this.state.startedAt);
  for(const [coin,book] of sourceOpened){
   const source=book?.position;
   if(!source)continue;
   const entryMs=time(source.entryTime);
   if(entryMs===null||entryMs<walletStartedAt||entryMs>now)continue;
   const sourceAt=new Date(entryMs).toISOString(),key=sourceKey(coin,sourceAt);
   const q=quotes?.get?.(coin)??null,fp=footprints?.get?.(coin)??null;
   if(this.state.positions[key]||this.state.closed.some(t=>t.coin===coin&&t.sourceEntryAt===sourceAt))continue;
   const deniedAt=this.state.denied[key];
   if(deniedAt?.terminal===true)continue;
   const deny=(reason,details={})=>{
    const prior=this.state.denied[key];
    if(prior?.reason===reason&&JSON.stringify(prior.details??{})===JSON.stringify(details)&&
       now-(time(prior.at)??0)<30000){this.lastDecision[coin]=reason;return;}
    this.state.denied[key]={coin,sourceEntryAt:sourceAt,reason,details,
     at:new Date(now).toISOString(),terminal:false};this.lastDecision[coin]=reason;changed=true;
   };
   const sourceAge=now-entryMs;
   if(sourceAge>HIGH_CONVICTION_RULES.maxSetupAgeMs){
    this.state.denied[key]={coin,sourceEntryAt:sourceAt,reason:"V4_SETUP_TOO_OLD",
     details:{sourceAgeMs:sourceAge},at:new Date(now).toISOString(),terminal:true};
    this.lastDecision[coin]="V4_SETUP_TOO_OLD";changed=true;continue;
   }
   if(![-1,1].includes(Number(source.side))||
    source.entryQuoteSource!=="OBSERVED_SPOT_BOOK"||
    ![source.entry,source.qty,source.stop,source.target].every(finite)||
    !(source.entry>0&&source.qty>0&&source.stop>0&&source.target>0)||
    source.side*(source.entry-source.stop)<=0||source.side*(source.target-source.entry)<=0){
    deny("INVALID_V4_SOURCE_POSITION");continue;
   }
   if(!validQuote(q,coin,now)){deny("FRESH_SPOT_QUOTE_REQUIRED",{quoteAgeMs:finite(q?.receivedAt)?now-q.receivedAt:null});continue;}
   if(q.spreadBps>HIGH_CONVICTION_RULES.maxSpreadBps){deny("SPREAD_TOO_WIDE",{spreadBps:q.spreadBps,maximumSpreadBps:HIGH_CONVICTION_RULES.maxSpreadBps});continue;}
   const side=Number(source.side),observedExecutable=side===1?q.ask:q.bid;
   if(q.receivedAt<entryMs){deny("QUOTE_PREDATES_V4_SOURCE_ENTRY",{quoteAt:q.receivedAt,sourceEntryAt:entryMs});continue;}
   const executable=observedExecutable*(1+side*HIGH_CONVICTION_RULES.slippageBps/10000);
   const exitSide=side===1?q.bid:q.ask;
   if(side*(exitSide-source.stop)<=0||side*(source.target-exitSide)<=0){
    this.state.denied[key]={coin,sourceEntryAt:sourceAt,reason:"SOURCE_LEVEL_ALREADY_TOUCHED",
     details:{sourceStop:source.stop,sourceTarget:source.target,spot:exitSide},
     at:new Date(now).toISOString(),terminal:true};this.lastDecision[coin]="SOURCE_LEVEL_ALREADY_TOUCHED";changed=true;continue;
   }
   const flow5=readFlowWindow(fp,"5m",side,now),flow15=readFlowWindow(fp,"15m",side,now);
   if(!flow5||!flow15){deny("ALIGNED_5M_15M_SPOT_FLOW_REQUIRED",{
    fiveMinute:fp?.windows?.["5m"]?.signal??"NO_DATA",
    fifteenMinute:fp?.windows?.["15m"]?.signal??"NO_DATA",
    flowStatus:fp?.status??"NO_DATA"});continue;}
   let flow60=null;
   const w60=fp?.windows?.["60m"];
   if(w60?.complete===true){
    if(w60.signal!==expectedFlow(side)){
     this.state.denied[key]={coin,sourceEntryAt:sourceAt,reason:"60M_FLOW_CONFLICT",
      details:{signal:w60.signal},at:new Date(now).toISOString(),terminal:true};
     this.lastDecision[coin]="60M_FLOW_CONFLICT";changed=true;continue;
    }
    flow60=readFlowWindow(fp,"60m",side,now);
    if(!flow60){deny("60M_FLOW_QUALITY_INVALID");continue;}
   }
   const sourceStopPct=Math.abs(source.entry-source.stop)/source.entry*100;
   const stopDistancePct=Math.max(sourceStopPct*HIGH_CONVICTION_RULES.stopBufferMultiple,
    HIGH_CONVICTION_RULES.minStopDistancePct);
   const stopPrice=executable*(1-side*stopDistancePct/100);
   const targetPrice=executable*(1+side*stopDistancePct*HIGH_CONVICTION_RULES.rewardRiskMultiple/100);
   const modeledCostBps=2*HIGH_CONVICTION_RULES.feeBps+
    2*HIGH_CONVICTION_RULES.slippageBps+q.spreadBps;
   const effectiveStopPct=stopDistancePct+modeledCostBps/100;
   const leverage=Math.min(HIGH_CONVICTION_RULES.maxLeverage,
    Math.floor(HIGH_CONVICTION_RULES.marginStopRiskCapPct/effectiveStopPct));
   if(leverage<HIGH_CONVICTION_RULES.minLeverage){deny("STOP_TOO_WIDE_FOR_MIN_LEVERAGE",{effectiveStopPct,maximumLeverage:leverage});continue;}
   const realized=this.state.initialBalanceUSDT+this.state.closed.reduce((s,t)=>s+t.netPnlUSDT,0);
   const currentPositions=Object.values(this.state.positions);
   const currentMarks=currentPositions.map(p=>quoteMark(p,quotes?.get?.(p.coin)??null,now));
   if(currentMarks.some(m=>m.markStatus!=="FRESH_SPOT_TOP_OF_BOOK_INDICATIVE")){
    deny("OPEN_WALLET_MARKS_INCOMPLETE");continue;
   }
   const equity=realized+currentMarks.reduce((s,m)=>s+m.unrealizedNetPnlUSDT,0);
   const usedMargin=currentPositions.reduce((s,p)=>s+p.marginUSDT,0);
   if(currentPositions.length>=HIGH_CONVICTION_RULES.maxOpenPositions){deny("WALLET_OPEN_POSITION_LIMIT",{open:currentPositions.length});continue;}
   if(currentPositions.some(p=>p.coin===coin)){deny("COIN_ALREADY_OPEN");continue;}
   const maxPortfolioMargin=Math.max(0,equity*HIGH_CONVICTION_RULES.maxTotalMarginPct/100-usedMargin);
   const marginCap=Math.min(equity*HIGH_CONVICTION_RULES.maxMarginPctPerTrade/100,maxPortfolioMargin);
   if(!(marginCap>0)){deny("WALLET_MARGIN_LIMIT_REACHED");continue;}
   const riskBudget=Math.max(0,equity*HIGH_CONVICTION_RULES.riskPctPerTrade/100);
   const targetNotional=riskBudget/(effectiveStopPct/100);
   const notional=Math.min(targetNotional,marginCap*leverage);
   const margin=notional/leverage,qty=notional/executable;
   if(!(notional>0&&margin>0&&qty>0&&qty<= (side===1?q.askQty:q.bidQty))){
    deny("INSUFFICIENT_ENTRY_TOP_BOOK_DEPTH",{requiredQty:qty,availableQty:side===1?q.askQty:q.bidQty});continue;
   }
   const score=scoreSetup({sourceAgeMs:sourceAge,quote:q,flow5,flow15,flow60,depthSufficient:true});
   if(!score.passed){deny("SETUP_SCORE_BELOW_MINIMUM",{...score});continue;}
   const entryFee=notional*HIGH_CONVICTION_RULES.feeBps/10000;
   const pos={
    id:randomUUID(),sourceEngine:"V4",coin,side,sourceEntryAt:sourceAt,
    sourceEntryPrice:source.entry,sourceStopPrice:source.stop,sourceTargetPrice:source.target,
    sourcePolicy:source.signalPolicy??source.policy??null,
    sourceEntryAgeMs:sourceAge,entryAt:new Date(q.receivedAt).toISOString(),
    entryPrice:executable,entrySpotBid:q.bid,entrySpotAsk:q.ask,
    entryQuoteSource:q.source??"BINANCE_SPOT_BOOKTICKER_WS",entryQuoteAgeMs:now-q.receivedAt,
    entrySpreadBps:q.spreadBps,entryFootprintAt:fp.lastReceivedAt,
    flow5m:flow5,flow15m:flow15,flow60m:flow60,
    confluenceScore:score.score,scoreBreakdown:score.parts,
    stopDistancePct,targetDistancePct:stopDistancePct*HIGH_CONVICTION_RULES.rewardRiskMultiple,
    stopDistance:executable*stopDistancePct/100,
    initialStopPrice:stopPrice,stopPrice,targetPrice,
    breakEvenTriggerPrice:executable*(1+side*stopDistancePct/100),
    breakEvenStopPrice:executable*(1+side*modeledCostBps/10000),
    breakEvenArmed:false,modeledCostBps,
    leverage,marginUSDT:round(margin,8),notionalUSDT:round(notional,8),
    qty:round(qty,12),riskBudgetUSDT:round(riskBudget,8),
    plannedStopLossUSDT:round(notional*effectiveStopPct/100,8),
    plannedStopRiskPctOfMargin:round(notional*effectiveStopPct/100/margin*100,4),
    entryFeeUSDT:round(entryFee,8),feeBps:HIGH_CONVICTION_RULES.feeBps,
    slippageBps:HIGH_CONVICTION_RULES.slippageBps,
    paperOnly:true,realOrders:false,executableFillProven:false
   };
   this.state.positions[key]=pos;delete this.state.denied[key];
   this.state.events.push({at:pos.entryAt,type:"POSITION_OPENED",id:pos.id,coin,
    side:sideName(side),leverage,marginUSDT:pos.marginUSDT,confluenceScore:pos.confluenceScore});
   this.lastDecision[coin]="OPENED_HIGH_CONVICTION_PAPER";
   changed=true;
  }
  // Denials are evidence, not repeat notifications. Keep the latest per source setup.
  const deniedRows=Object.entries(this.state.denied);
  if(deniedRows.length>500)this.state.denied=Object.fromEntries(deniedRows.slice(-400));
  this.state.events=this.state.events.slice(-1200);
  if(changed)await this.#save();
  return {changed,open:Object.keys(this.state.positions).length,
   closed:this.state.closed.length,paperOnly:true,realOrders:false};
 }
 snapshot({quotes=new Map(),now=this.clock()}={}){
  const positions=Object.values(this.state.positions).map(p=>{
   const mark=quoteMark(p,quotes?.get?.(p.coin)??null,now);
   return {...p,side:sideName(p.side),stopRiskPctOfMargin:p.plannedStopRiskPctOfMargin,
    markStatus:mark.markStatus,spotPrice:mark.spotPrice,
    unrealizedNetPnlUSDT:mark.unrealizedNetPnlUSDT,
    quoteAgeMs:mark.quoteAgeMs,markSpreadBps:mark.spreadBps??null,
    exitSideTopDepthQty:mark.exitSideTopDepthQty??null,
    topLevelDepthSufficient:mark.topLevelDepthSufficient??false,
    executableFillProven:false,paperOnly:true,realOrders:false};
  });
  const closed=this.state.closed;
  const realizedNet=closed.reduce((s,t)=>s+t.netPnlUSDT,0);
  const validOpen=positions.filter(p=>p.markStatus==="FRESH_SPOT_TOP_OF_BOOK_INDICATIVE");
  const unrealized=validOpen.length===positions.length?
    validOpen.reduce((s,p)=>s+p.unrealizedNetPnlUSDT,0):null;
  const marginUsed=positions.reduce((s,p)=>s+p.marginUSDT,0);
  const balance=this.state.initialBalanceUSDT+realizedNet;
  const equity=unrealized===null?null:balance+unrealized;
  const grossWin=closed.filter(t=>t.netPnlUSDT>0).reduce((s,t)=>s+t.netPnlUSDT,0);
  const grossLoss=Math.abs(closed.filter(t=>t.netPnlUSDT<0).reduce((s,t)=>s+t.netPnlUSDT,0));
  const wins=closed.filter(t=>t.netPnlUSDT>0).length;
  let curve=this.state.initialBalanceUSDT,peak=curve,maxDrawdown=0;
  for(const t of closed){curve+=t.netPnlUSDT;peak=Math.max(peak,curve);maxDrawdown=Math.max(maxDrawdown,peak-curve);}
  const denied=Object.values(this.state.denied).sort((a,b)=>String(b.at).localeCompare(String(a.at)));
  return {
   mode:"V4_HIGH_CONVICTION_LEVERAGE_WALLET",asOf:new Date(now).toISOString(),
   executionMode:"PAPER_ONLY",paperOnly:true,realOrders:false,liveExecutionEnabled:false,
   spotOnly:true,sourceEngine:"V4",calibratedWinProbability:false,
   startedAt:this.state.startedAt,initialBalanceUSDT:this.state.initialBalanceUSDT,
   realizedNetPnlUSDT:round(realizedNet,6),cashBalanceUSDT:round(balance,6),
   unrealizedNetPnlUSDT:unrealized===null?null:round(unrealized,6),
   equityUSDT:equity===null?null:round(equity,6),
   marginUsedUSDT:round(marginUsed,6),freeMarginUSDT:equity===null?null:round(Math.max(0,equity-marginUsed),6),
   marginCoverageComplete:unrealized!==null,open:positions.length,positions,
   closedCount:closed.length,closed,winRatePct:closed.length?round(wins/closed.length*100,2):null,
   profitFactor:grossLoss>0?round(grossWin/grossLoss,4):grossWin>0?"INF":null,
   maxClosedDrawdownUSDT:round(maxDrawdown,6),
   averageClosedNetUSDT:closed.length?round(realizedNet/closed.length,6):null,
   deniedCount:denied.length,denied:denied.slice(0,80),
   rules:{...HIGH_CONVICTION_RULES},
   note:"The confluence score is a rule checklist, not a probability or calibrated win rate. A separate paper wallet only. Binance Spot book and aggregate-trade data price the simulation; no Futures feed, funding, maintenance margin, liquidation model, exchange account or real orders."
  };
 }
}
