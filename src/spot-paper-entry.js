import {INTERVAL_MS} from "./config.js";
import {quoteIsFresh} from "./spot-quotes.js";
import {validCosts} from "./backtest.js";
import {sizeObservedPaperPosition} from "./forward-risk.js";
import {evaluatePaperEntryQuality} from "./entry-quality.js";
import {validateAnchoredPlan} from "./v4-anchored-entry.js";

/**
 * Open forward-only PAPER position on a fresh observed Spot best bid/ask.
 * Pending signal must originate in a closed candle, and expires after its NEXT bar.
 * Never touches an exchange account. Never mutates the input book.
 */
export function applySpotPaperEntry(book,quote,profile,costs={},now=Date.now(),limits={}){
  if(!book||book.position)return {changed:false,book,reason:"ALREADY_IN_POSITION"};
  const side=Number(book.pendingSignal),signalTime=Number(book.pendingSignalTime);
  const atr=Number(book.pendingSignalAtr),interval=INTERVAL_MS[profile?.timeframe];
  if(![-1,1].includes(side)||!(atr>0)||!Number.isSafeInteger(signalTime)||!interval)
    return {changed:false,book,reason:"NO_VERIFIED_CLOSED_SIGNAL"};
  const eligibleFrom=signalTime+interval,expiresAt=eligibleFrom+interval;
  if(now<eligibleFrom||quote?.receivedAt<eligibleFrom)
    return {changed:false,book,reason:"SIGNAL_CANDLE_STILL_OPEN"};
  if(now>=expiresAt||quote?.receivedAt>=expiresAt)
    return {changed:false,book,reason:"SIGNAL_EXPIRED"};
  if(!quoteIsFresh(quote,now,Number(limits.maxAgeMs??1500)))
    return {changed:false,book,reason:"NO_FRESH_SPOT_QUOTE"};
  if(book.coin!==quote.coin||quote.symbol!==profile.coin+"USDT")
    return {changed:false,book,reason:"QUOTE_SYMBOL_MISMATCH"};
  if(!Number.isFinite(quote.spreadBps)||quote.spreadBps>Number(limits.maxSpreadBps??100))
    return {changed:false,book,reason:"SPREAD_TOO_WIDE"};
  const safe=validCosts(costs),slip=safe.slippageBps/10000;
  const best=side===1?quote.ask:quote.bid;
  const entry=best*(1+side*slip);
  const plan=limits.anchoredEntryPlan??null;
  if(limits.requireAnchoredPlan&&!validateAnchoredPlan(plan,side,signalTime,interval))
    return {changed:false,book,reason:"ANCHOR_PLAN_UNAVAILABLE"};
  if(plan){
    if(!validateAnchoredPlan(plan,side,signalTime,interval)||plan.invalidatedAt!==null)
      return {changed:false,book,reason:"ANCHOR_PLAN_INVALID"};
    if(quote.receivedAt<plan.observedAt||now<plan.observedAt)
      return {changed:false,book,reason:"ANCHOR_QUOTE_BEFORE_OBSERVATION"};
    if(limits.maxAnchoredEntryDelayMs!==undefined){
      const maximumDelayMs=Number(limits.maxAnchoredEntryDelayMs);
      const planAgeMs=Math.max(now,quote.receivedAt)-plan.observedAt;
      if(!Number.isFinite(maximumDelayMs)||maximumDelayMs<0)
        return {changed:false,book,reason:"INVALID_ANCHORED_ENTRY_MAX_DELAY"};
      if(planAgeMs>maximumDelayMs)
        return {changed:false,book,reason:"ANCHOR_ENTRY_WINDOW_EXPIRED",
          entryDelayMs:quote.receivedAt-plan.observedAt,planAgeMs,maxEntryDelayMs:maximumDelayMs};
    }
    const executableExit=side===1?quote.bid:quote.ask;
    if(side*(executableExit-plan.stop)<=0||side*(plan.target-executableExit)<=0)
      return {changed:false,book,reason:"ANCHOR_STRUCTURE_INVALIDATED"};
    if(side*(entry-plan.referenceClose)>plan.maxChase)
      return {changed:false,book,reason:"ANCHOR_WAIT_PRICE"};
    if(side*(plan.target-entry)<=0)
      return {changed:false,book,reason:"ANCHOR_WAIT_PRICE"};
  }
  const stopDist=plan?side*(entry-plan.stop):Number(profile.stopAtr)*atr;
  if(!(entry>0&&stopDist>0&&stopDist<entry&&book.realizedEquity>0))
    return {changed:false,book,reason:"INVALID_RISK_OR_ATR"};
  const size=sizeObservedPaperPosition({
    side,entry,stopDistance:stopDist,equity:book.realizedEquity,
    riskPct:Number(profile.riskPct),maxExposurePct:Number(profile.maxExposurePct),
    feeBps:safe.feeBps,slippageBps:safe.slippageBps
  });
  if(!size)
    return {changed:false,book,reason:"BELOW_MINIMUM_NOTIONAL_OR_INVALID_COST_AWARE_RISK"};
  const {notional,qty}=size;
  // Volatility-adjusted per coin: an entry whose FAVORABLE reference still
  // loses after fees/slippage has no structural modeled reward.
  // A trailing setup uses its arming move as reference, never a fixed TP.
  const trailing=profile.exitMode==="atr_trail";
  const targetR=Number.isFinite(profile.targetR)&&profile.targetR>0?Number(profile.targetR):null;
  const referenceDistance=plan?side*(plan.target-entry):trailing?stopDist*Number(profile.trailActivateR):targetR!==null?stopDist*targetR:Number(profile.targetAtr)*atr;
  const quality=evaluatePaperEntryQuality({
    side,entry,qty,entryFee:size.entryFee,referenceDistance,
    plannedStopLossAtEntryUSDT:size.plannedStopLossAtEntryUSDT,
    feeBps:safe.feeBps,slippageBps:safe.slippageBps,
    referenceKind:trailing?"TRAIL_ARMING_REFERENCE":"FIXED_TARGET"});
  if(!quality.eligible)
    return {changed:false,book,reason:quality.reason,entryQuality:quality};
  // During verified portfolio-wide critical drawdown, new ORIGINAL paper
  // entries need greater modeled upside than their planned stop risk.
  // This is a defensive admission threshold, NOT predicted expectancy.
  const minimumNetR=limits.minNetReferenceR??1;
  if(typeof minimumNetR!=="number"||!Number.isFinite(minimumNetR)||
     minimumNetR<1||minimumNetR>4)
    return {changed:false,book,reason:"INVALID_NET_REFERENCE_R_FLOOR"};
  if(quality.referenceRewardRisk+1e-10<minimumNetR)
    return {changed:false,book,reason:"PORTFOLIO_DEFENSIVE_NET_R_FLOOR",
      entryQuality:{...quality,defensiveMinimumNetR:minimumNetR}};
  const topQty=side===1?quote.askQty:quote.bidQty;
  if(!Number.isFinite(topQty)||topQty<qty)
    return {changed:false,book,reason:"INSUFFICIENT_TOP_OF_BOOK_DEPTH"};
  const time=new Date(quote.receivedAt).toISOString();
  const quoteTransport=quote.paperExecutionFallback===true?"REST_FALLBACK":"WEBSOCKET";
  const quoteDataSource=quote.source??"BINANCE_SPOT_WEBSOCKET_BOOK_TICKER";
  const position={side,qty,entry,entryFee:size.entryFee,entryTime:quote.receivedAt,
    feeAwareRiskSizing:true,riskBudgetUSDT:size.riskBudgetUSDT,
    effectiveRiskBudgetUSDT:size.effectiveRiskBudgetUSDT,riskReservePct:size.riskReservePct,
    plannedStopLossAtEntryUSDT:size.plannedStopLossAtEntryUSDT,
    plannedStopLossPct:size.plannedStopLossPct,
    riskModelNote:size.riskModelNote,entryQuality:quality,
    entryCohort:profile.entryCohort??"V4_CORE",
    entryBarTime:Math.floor(quote.receivedAt/interval)*interval,
    entryIndex:null,stop:plan?plan.stop:entry-side*stopDist,
    target:plan?plan.target:targetR!==null?entry+side*stopDist*targetR:entry+side*Number(profile.targetAtr)*atr,
    ...(plan?{entryPlan:structuredClone(plan),entryDelayMs:quote.receivedAt-plan.observedAt}:{}),
    riskDistance:stopDist,exitMode:profile.exitMode??"fixed",
    trailActive:false,trailAtr:profile.trailAtr??2.2,
    trailActivateR:profile.trailActivateR??1.5,
    maxHoldingBars:profile.maxHoldingBars,
    defensiveMinimumNetReferenceR:minimumNetR,
    entryQuoteSource:"OBSERVED_SPOT_BOOK",
    entryQuoteTransport:quoteTransport,entryQuoteDataSource:quoteDataSource,
    entryQuoteSourceTimestampVerified:quote.sourceTimestampVerified===true,
    signalCandleStart:signalTime,
    entrySpreadBps:quote.spreadBps,entryQuoteAgeMs:now-quote.receivedAt,
    signalPolicy:book.pendingSignalPolicy??"ORIGINAL_CONFIGURED_SIGNAL",
    simulated:true,leverageModeled:false,fundingModeled:false};
  const next={...book,position,pendingSignal:0,pendingSignalTime:null,pendingSignalAtr:null,
    pendingSignalPolicy:null,
    ...(plan?{pendingEntryPlan:null}:{}),
    lastQuoteEntryAt:time,events:[...(book.events??[]),{time,type:"PAPER_ENTRY",
      side:side===1?"LONG":"SHORT",entryPrice:entry,notional,
      riskBudgetUSDT:size.riskBudgetUSDT,effectiveRiskBudgetUSDT:size.effectiveRiskBudgetUSDT,
      riskReservePct:size.riskReservePct,plannedStopLossAtEntryUSDT:size.plannedStopLossAtEntryUSDT,
      feeAwareRiskSizing:true,
      modeledRewardRiskAtReference:quality.referenceRewardRisk,
      modeledNetAtReferenceUSDT:quality.modeledNetRewardUSDT,
      referenceKind:quality.referenceKind,
      defensiveMinimumNetReferenceR:minimumNetR,
      signalPolicy:book.pendingSignalPolicy??"ORIGINAL_CONFIGURED_SIGNAL",
      source:"OBSERVED_SPOT_BEST_BID_ASK",
      entryQuoteTransport:quoteTransport,entryQuoteDataSource:quoteDataSource,
      entryQuoteSourceTimestampVerified:quote.sourceTimestampVerified===true,
      signalTime:new Date(signalTime).toISOString(),
      ...(plan?{entryPlan:structuredClone(plan),entryDelayMs:quote.receivedAt-plan.observedAt}:{}),
      note:"Forward PAPER fill after candle close; never a broker order."}].slice(-800)};
  return {changed:true,book:next,position,reason:"PAPER_ENTRY",notional,plannedStopLossAtEntryUSDT:size.plannedStopLossAtEntryUSDT,riskBudgetUSDT:size.riskBudgetUSDT,entryQuality:quality};
}
