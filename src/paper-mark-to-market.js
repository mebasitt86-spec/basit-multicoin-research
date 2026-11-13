import {quoteIsFresh} from "./spot-quotes.js";
import {validCosts} from "./backtest.js";

// Pure read-only, executable-side indicative mark on fresh Binance SPOT bookTicker.
// This is NOT a futures price, broker fill, liquidation value or common funded account.
const round=(x,d=4)=>Number.isFinite(x)?Math.round(x*10**d)/10**d:null;
const initial=(engine)=>({engine,openCount:0,markedCount:0,unmarkedCount:0,
  liquidAtTopOfBookCount:0,limitedDepthCount:0,wideSpreadCount:0,
  netForMarkedOnlyUSDT:0,grossForMarkedOnlyUSDT:0,coveragePct:null});
export function paperMarkToMarket(baseline,challenger,quotes,costs={},now=Date.now()){
 const c=validCosts(costs),fee=c.feeBps/10000,slip=c.slippageBps/10000;
 const positions=[],byEngine={baseline:initial("baseline"),challenger:initial("challenger")};
 function add(engine,coin,book,profile){
  const p=book?.position;
  if(!p)return;
  const total=byEngine[engine];total.openCount++;
  const side=Number(p.side),qty=Number(p.qty),entry=Number(p.entry),entryFee=Number(p.entryFee);
  const hasSavedEntryFee=p.entryFee!==null&&p.entryFee!==undefined&&
    Number.isFinite(entryFee)&&entryFee>=0;
  const item={engine,coin,side:side===1?"LONG":side===-1?"SHORT":"INVALID",
   entry:Number.isFinite(entry)?entry:null,qty:Number.isFinite(qty)?qty:null,
   stop:Number.isFinite(Number(p.stop))?Number(p.stop):null,
   target:p.exitMode==="atr_trail"?null:Number.isFinite(Number(p.target))?Number(p.target):null,
   targetReference:p.exitMode==="atr_trail"?p.target??null:null,
   exitMode:p.exitMode??"fixed",trailArmed:!!p.trailActive,
   modeledRewardRiskAtReference:Number.isFinite(p.entryQuality?.referenceRewardRisk)?
      round(p.entryQuality.referenceRewardRisk,2):null,
   qualityReferenceKind:p.entryQuality?.referenceKind??null,
   trailLiveProgressPct:null,trailCurrentR:null,trailActivationR:null,
   strategy:profile?.strategy??null,timeframe:profile?.timeframe??book.timeframe??null,
   observedExitQuote:null,exitPriceAfterSlippage:null,
   grossUnrealizedUSDT:null,netUnrealizedUSDT:null,
   quoteAgeMs:null,spreadBps:null,topBookQty:null,
   topBookSufficient:false,markStatus:"UNKNOWN",
   riskBudgetUSDT:p.feeAwareRiskSizing===true&&Number.isFinite(Number(p.riskBudgetUSDT))?
      Number(p.riskBudgetUSDT):null};
  if(![-1,1].includes(side)||!(qty>0&&entry>0&&hasSavedEntryFee)){
   item.markStatus="INVALID_POSITION_OR_UNKNOWN_ENTRY_FEE";total.unmarkedCount++;positions.push(item);return;
  }
  const q=quotes?.get?.(coin);
  if(!q){item.markStatus="NO_QUOTE";total.unmarkedCount++;positions.push(item);return;}
  if(!quoteIsFresh(q,now,1500)){
   item.markStatus="STALE_OR_FUTURE_QUOTE";
   if(Number.isSafeInteger(q.receivedAt))item.quoteAgeMs=now-q.receivedAt;
   total.unmarkedCount++;positions.push(item);return;
  }
  item.quoteAgeMs=now-q.receivedAt;
  if(q.coin!==coin||q.symbol!==coin+"USDT"){
   item.markStatus="SYMBOL_MISMATCH";total.unmarkedCount++;positions.push(item);return;
  }
  const observedExitQuote=side===1?q.bid:q.ask;
  const depth=side===1?q.bidQty:q.askQty;
  if(!Number.isFinite(observedExitQuote)||observedExitQuote<=0){
   item.markStatus="INVALID_PRICE";total.unmarkedCount++;positions.push(item);return;
  }
  item.observedExitQuote=observedExitQuote;
  item.topBookQty=Number.isFinite(depth)?depth:null;
  item.topBookSufficient=Number.isFinite(depth)&&depth>=qty;
  item.spreadBps=Number.isFinite(q.spreadBps)?round(q.spreadBps,2):null;
  const maxSpread=engine==="challenger"?25:100;
  const executableExit=observedExitQuote*(1-side*slip);
  const exitFee=qty*executableExit*fee;
  const gross=side*qty*(executableExit-entry);
  const net=gross-entryFee-exitFee;
  if(!Number.isFinite(net)||!Number.isFinite(gross)||!(executableExit>0)){
   item.markStatus="INVALID_MARK";total.unmarkedCount++;positions.push(item);return;
  }
  item.exitPriceAfterSlippage=round(executableExit,8);
  item.grossUnrealizedUSDT=round(gross);
  item.netUnrealizedUSDT=round(net);
  item.stopDistanceBps=side===1?round((observedExitQuote-Number(p.stop))/observedExitQuote*10000,2):
    round((Number(p.stop)-observedExitQuote)/observedExitQuote*10000,2);
  if(p.exitMode!=="atr_trail")
   item.targetDistanceBps=side===1?round((Number(p.target)-observedExitQuote)/observedExitQuote*10000,2):
      round((observedExitQuote-Number(p.target))/observedExitQuote*10000,2);
  if(!item.topBookSufficient){
   item.markStatus="INDICATIVE_ONLY_INSUFFICIENT_DEPTH";total.limitedDepthCount++;
   total.unmarkedCount++;positions.push(item);return;
  }
  if(item.spreadBps===null||item.spreadBps>maxSpread){
   item.markStatus="INDICATIVE_ONLY_WIDE_SPREAD";total.wideSpreadCount++;
   total.unmarkedCount++;positions.push(item);return;
  }
  item.markStatus="FRESH_EXECUTABLE_SIDE_ESTIMATE";
  if(p.exitMode==="atr_trail"){
   const distance=Number(p.riskDistance);
   const trigger=Number(p.trailActivateR??profile?.trailActivateR??1.5);
   if(distance>0&&trigger>0&&Number.isFinite(distance)&&Number.isFinite(trigger)){
    item.trailActivationR=round(trigger,2);
    item.trailCurrentR=round(side*(observedExitQuote-entry)/distance,2);
    item.trailLiveProgressPct=p.trailActive?100:round(Math.max(0,Math.min(100,
      (side*(observedExitQuote-entry)/distance)/trigger*100)),1);
   }
  }
  total.markedCount++;total.liquidAtTopOfBookCount++;
  total.netForMarkedOnlyUSDT+=net;total.grossForMarkedOnlyUSDT+=gross;
  positions.push(item);
 }
 for(const [coin,profile] of Object.entries(baseline?.coins??{}))
  if(profile?.enabled===true)add("baseline",coin,baseline?.paper?.[coin],profile);
 for(const [coin,item] of Object.entries(challenger?.coins??{}))
  if(baseline?.coins?.[coin]?.enabled===true)
   add("challenger",coin,item?.book,item?.profile);
 for(const total of Object.values(byEngine)){
  total.coveragePct=total.openCount?round(100*total.markedCount/total.openCount,1):100;
  total.netForMarkedOnlyUSDT=total.markedCount?round(total.netForMarkedOnlyUSDT):null;
  total.grossForMarkedOnlyUSDT=total.markedCount?round(total.grossForMarkedOnlyUSDT):null;
 }
 return {mode:"READ_ONLY_FORWARD_SPOT_MARK_TO_MARKET",at:new Date(now).toISOString(),
  paperOnly:true,liveOrders:false,canModifyLedgers:false,
  source:"Binance Spot bookTicker LOCAL receipt time",
  method:"LONG marked at bid, SHORT at ask, less assumed exit slippage, saved entry fee and expected exit fee.",
  modeledFeeBpsPerSide:c.feeBps,modeledSlippageBpsPerSide:c.slippageBps,
  byEngine,positions,overallOpen:positions.length,
  status:"NET_TOTALS_ARE_PARTIAL_WHEN_ANY_QUOTE_OR_DEPTH_IS_INVALID",
  warnings:["Fresh executable-side indicative P&L is NOT a broker fill or guaranteed liquidation value.",
   "When quote, depth, spread or saved entry fee is invalid, the position is excluded from the marked aggregate. An excluded position is NOT at zero P&L.",
   "Independent 1,000-USDT-per-coin paper ledgers are NOT one capital-funded portfolio. Do not net baseline and challenger P&L.",
   "Shorts from Spot quotes are hypothetical derivatives; futures funding, borrow, margin, leverage, maker/taker impact and gaps are not included."]};
}
