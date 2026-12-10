// Separate, forward-only leveraged PAPER overlay for the existing V4 and V8 Spot books.
// It reads Binance Spot quotes and the existing Spot paper books only.
// It never changes source positions, stops, entries, exits, strategy rules or history.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join,resolve} from "node:path";
import {randomUUID} from "node:crypto";
import {quoteIsFresh} from "./spot-quotes.js";

export const SPOT_LEVERAGE_MIN=10;
export const SPOT_LEVERAGE_MAX=50;
export const SPOT_LEVERAGE_MARGIN_STOP_RISK_CAP_PCT=35;
const MAX_QUOTE_AGE_MS=1500;
const MAX_SPREAD_BPS=18;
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
 version:1,mode:"ACTIVE_SPOT_PRICE_LEVERAGE_OVERLAY",
 startedAt:new Date(now).toISOString(),paperOnly:true,realOrders:false,
 positions:{},closed:[],events:[]
});

/**
 * Chooses integer leverage from 10x to 50x from the current Spot entry-to-stop
 * distance, observed Spot spread, and the existing paper engine's fee/slippage
 * assumptions. The planned stop loss (including these modeled costs) is capped
 * at 35% of the overlay margin. This is a simulation guard, not a liquidation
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
  if(s?.version!==1||s.mode!=="ACTIVE_SPOT_PRICE_LEVERAGE_OVERLAY"||
    s.paperOnly!==true||s.realOrders!==false||!s.positions||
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
 sync({engines={},quotes=new Map(),now=this.clock()}={}){
  const run=this.queue.then(()=>this.#sync({engines,quotes,now}));
  this.queue=run.catch(()=>{});
  return run;
 }
 async #sync({engines,quotes,now}){
  if(!Number.isSafeInteger(now)||now<=0)throw Error("INVALID_SPOT_LEVERAGE_SYNC_TIME");
  let changed=false;
  for(const engine of ["V4","V8"]){
   const books=engines?.[engine];
   if(!books||typeof books!=="object")continue;
   for(const [coin,book]of Object.entries(books)){
    const keyForEngine=engine+"|"+coin+"|";
    const savedEntry=Object.entries(this.state.positions).find(([key])=>key.startsWith(keyForEngine));
    const savedKey=savedEntry?.[0]??null,saved=savedEntry?.[1]??null;
    const sourcePosition=book?.position??null;
    if(saved){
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
       entryAt:saved.overlayEntryAt,sourceEntryAt:saved.sourceEntryAt,
       exitAt:closedSource.exitTime,
       netPnlUSDT:round(pnl,6),entryFeeUSDT:saved.entryFeeUSDT,
       exitFeeUSDT:round(exitFee,8),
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
    if(!sourcePosition)continue;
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
    const choice=chooseSpotLeverage({side,entryPrice,stopPrice:sourcePosition.stop,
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
     sourceEntryPrice:sourcePosition.entry,
     entryPrice,stopPrice:sourcePosition.stop,targetPrice:sourcePosition.target,
     overlayEntryAt:new Date(now).toISOString(),
     marginUSDT,notionalUSDT,qty,leverage:choice.leverage,
     stopDistancePct:choice.stopDistancePct,modeledCostBps:choice.modeledCostBps,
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
     marginUSDT,notionalUSDT,entryPrice,stopPrice:sourcePosition.stop,
     plannedStopRiskPctOfMargin:choice.plannedStopRiskPctOfMargin,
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
   return {id:p.id,engine:p.engine,coin:p.coin,side:p.side===1?"LONG":"SHORT",
    leverage:p.leverage,marginUSDT:round(p.marginUSDT,6),
    notionalUSDT:round(p.notionalUSDT,6),qty:round(p.qty,8),
    entryPrice:p.entryPrice,spotPrice:mark.spotPrice,
    stopPrice:p.stopPrice,targetPrice:p.targetPrice,
    plannedStopLossUSDT:round(p.plannedStopLossUSDT,6),
    plannedStopRiskPctOfMargin:round(p.plannedStopRiskPctOfMargin,3),
    entryAt:p.overlayEntryAt,sourceEntryAt:p.sourceEntryAt,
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
   note:"Per-trade leverage is selected from the existing Spot entry-to-stop distance and observed Spot spread. Existing source entries/stops/targets/signals/ledgers remain unchanged. Previously open source positions are adopted at a fresh current Spot quote, never backdated. P&L is indicative Spot top-of-book math, not a Futures fill or liquidation estimate. Large leveraged quantities may exceed visible top-level Spot depth."
  };
 }
}
