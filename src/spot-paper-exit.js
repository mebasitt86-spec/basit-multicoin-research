import {quoteIsFresh,detectSpotQuoteTouch} from "./spot-quotes.js";
import {validCosts} from "./backtest.js";

/**
 * Forward-only paper exit using an observed Binance SPOT best bid or ask.
 * No broker interaction. No historical candle fills. Does not mutate the input.
 * Returns changed=false on stale quotes, insufficient top-of-book liquidity, or no hit.
 */
export function applySpotPaperExit(book,quote,costs={},now=Date.now(),limits={}){
 return applyObservedPaperExit(book,quote,costs,now,limits,false);
}
export function applyManualSpotPaperExit(book,quote,costs={},now=Date.now(),limits={},expectedEntryAt){
 if(!Number.isSafeInteger(expectedEntryAt)||book?.position?.entryTime!==expectedEntryAt)return {changed:false,book,reason:"MANUAL_POSITION_ID_MISMATCH"};
 return applyObservedPaperExit(book,quote,costs,now,limits,true);
}
function applyObservedPaperExit(book,quote,costs,now,limits,manual){
  if(!book?.position||!quoteIsFresh(quote,now,Number(limits.maxAgeMs??1500)))
    return {changed:false,book,reason:"NO_FRESH_TRIGGER"};
  const p=book.position,side=Number(p.side),quantity=Number(p.qty);
  if(![-1,1].includes(side)||!(quantity>0)||!(Number(p.entry)>0))
    return {changed:false,book,reason:"INVALID_POSITION"};
  if(quote.coin!==book.coin||quote.symbol!==book.coin+"USDT")
    return {changed:false,book,reason:"QUOTE_SYMBOL_MISMATCH"};
  if(p.entryTime!=null && quote.receivedAt<Number(p.entryTime))
    return {changed:false,book,reason:"ENTRY_AFTER_QUOTE"};
  const naturalDecision=detectSpotQuoteTouch(p,quote,now);
  const decision=naturalDecision??(manual?{reason:"MANUAL_PAPER_CLOSE"}:null);
  if(!decision)return {changed:false,book,reason:"LEVEL_NOT_TOUCHED"};
  const maxSpreadBps=Number(limits.maxSpreadBps??100);
  if(!Number.isFinite(quote.spreadBps)||quote.spreadBps<0)
    return {changed:false,book,reason:"INVALID_SPREAD"};
  // Unlike a voluntary target take-profit, a touched STOP should not be
  // left open solely because the executable-side spread widened. This is
  // still only an observed top-of-book PAPER estimate, never a broker fill.
  // Keep timestamp, position identity, executable-side and visible-depth
  // requirements unchanged; reject overly broad spreads for TARGETS.
  const wideSpreadStop=decision.reason==="STOP_TOUCH"&&
    quote.spreadBps>maxSpreadBps;
  if(quote.spreadBps>maxSpreadBps&&!wideSpreadStop)
    return {changed:false,book,reason:"SPREAD_TOO_WIDE"};
  const depth=side===1?quote.bidQty:quote.askQty;
  if(!Number.isFinite(depth)||depth<quantity)
    return {changed:false,book,reason:"INSUFFICIENT_TOP_OF_BOOK_DEPTH"};
  const safe=validCosts(costs),fee=safe.feeBps/10000,slip=safe.slippageBps/10000;
  const executable=side===1?quote.bid:quote.ask;
  const exitPrice=executable*(1-side*slip);
  const exitFee=quantity*exitPrice*fee;
  const entryFee=Number(p.entryFee)||0;
  const pnl=side*quantity*(exitPrice-p.entry)-entryFee-exitFee;
  if(!Number.isFinite(exitPrice)||exitPrice<=0||!Number.isFinite(pnl))
    return {changed:false,book,reason:"INVALID_FILL"};
  const eventTime=new Date(now).toISOString(),oldTrades=book.trades??[],oldEvents=book.events??[];
  const reason=decision.reason==="MANUAL_PAPER_CLOSE"?"MANUAL_PAPER_CLOSE":decision.reason==="STOP_TOUCH"?(p.trailActive?"TRAIL_STOP":"STOP"):"TARGET";
  const trade={coin:book.coin??quote.coin,timeframe:book.timeframe,
    side:side===1?"LONG":"SHORT",entryTime:new Date(p.entryTime).toISOString(),
    savedStopAtExit:Number.isFinite(p.stop)?p.stop:null,
    savedTargetAtExit:Number.isFinite(p.target)?p.target:null,
    exitTime:eventTime,entryPrice:p.entry,exitPrice,qty:quantity,
    netPnl:pnl,reason,exitMode:p.exitMode??"fixed",exitFee,
    ...(reason==="MANUAL_PAPER_CLOSE"?{manualPaperClose:true,operatorRequested:true}:{}),
    signalPolicy:p.signalPolicy??"ORIGINAL_CONFIGURED_SIGNAL",
      ...(Number.isSafeInteger(p.signalCandleStart)?{signalCandleStart:p.signalCandleStart}:{}),
      ...(p.entryPlan?{entryPlan:structuredClone(p.entryPlan),entryDelayMs:p.entryDelayMs??null}:{}),
      ...(p.entryAnchoredEvidence?{entryAnchoredEvidence:structuredClone(p.entryAnchoredEvidence)}:{}),
    experimentalPilot:p.experimentalPilot??null,
    frequencyChallenger:p.frequencyChallenger??null,
    ...(p.universeExpansion?{universeExpansion:structuredClone(p.universeExpansion)}:{}),
    ...(p.sweepShortQualityShadow?{sweepShortQualityShadow:structuredClone(p.sweepShortQualityShadow)}:{}),
    ...(p.policyRiskContainment?{policyRiskContainment:structuredClone(p.policyRiskContainment)}:{}),
    // Observed exit does not prove the saved entry was quote-driven.
    entryExecutionSource:p.entryQuoteSource==="OBSERVED_SPOT_BOOK"?
      "OBSERVED_SPOT_BOOK":"LEGACY_OR_UNVERIFIED_ENTRY",
    entryFee:p.entryFee!=null&&Number.isFinite(Number(p.entryFee))?Number(p.entryFee):null,
    entrySpreadBps:Number.isFinite(p.entrySpreadBps)?p.entrySpreadBps:null,
    entryQuoteAgeMs:Number.isFinite(p.entryQuoteAgeMs)?p.entryQuoteAgeMs:null,
    exitSpreadBps:quote.spreadBps,exitQuoteAgeMs:now-quote.receivedAt,
    wideSpreadStopEstimate:wideSpreadStop,
    exitSpreadPolicy:wideSpreadStop?"OBSERVED_STOP_SIDE_QUOTE_SPREAD_OVERRIDE":
      "NORMAL_SPREAD_QUOTE",
    feeAwareRiskSizing:p.feeAwareRiskSizing===true,
    riskBudgetUSDT:Number.isFinite(Number(p.riskBudgetUSDT))&&p.riskBudgetUSDT!=null?Number(p.riskBudgetUSDT):null,
    plannedStopLossAtEntryUSDT:Number.isFinite(Number(p.plannedStopLossAtEntryUSDT))&&p.plannedStopLossAtEntryUSDT!=null?Number(p.plannedStopLossAtEntryUSDT):null,
    riskBudgetBreachedAtExit:p.feeAwareRiskSizing===true&&p.riskBudgetUSDT!=null?
      (-pnl>Number(p.riskBudgetUSDT)+0.00000001):null,
    executionSource:"BINANCE_SPOT_BEST_BID_ASK",observedQuoteAt:eventTime,
    simulated:true,fundingIncluded:false,leverageModeled:false};
  const next={...book,position:null,pendingSignal:0,realizedEquity:book.realizedEquity+pnl,
    trades:[...oldTrades,trade].slice(-300),
    events:[...oldEvents,{time:eventTime,type:"PAPER_EXIT",side:trade.side,
      netPnl:pnl,reason,source:"FRESH_SPOT_BOOK_QUOTE",observedBid:quote.bid,
      observedAsk:quote.ask,wideSpreadStopEstimate:wideSpreadStop,
      note:wideSpreadStop?
        "Wide-spread stop at observed executable-side quote with visible top-book depth. Simulated, not a broker fill.":
        "Simulated executable-side exit; never a real order."}].slice(-800),
    lastQuoteExitAt:eventTime};
  return {changed:true,book:next,trade,reason};
}
