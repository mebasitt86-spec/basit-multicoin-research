import {INTERVAL_MS} from "./config.js";
import {quoteIsFresh} from "./spot-quotes.js";
import {validCosts} from "./backtest.js";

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
  const safe=validCosts(costs),fee=safe.feeBps/10000,slip=safe.slippageBps/10000;
  const best=side===1?quote.ask:quote.bid;
  const entry=best*(1+side*slip),stopDist=Number(profile.stopAtr)*atr;
  if(!(entry>0&&stopDist>0&&stopDist<entry&&book.realizedEquity>0))
    return {changed:false,book,reason:"INVALID_RISK_OR_ATR"};
  const maxExposure=book.realizedEquity*Number(profile.maxExposurePct)/100;
  const riskNotional=book.realizedEquity*Number(profile.riskPct)/100/(stopDist/entry);
  const notional=Math.min(maxExposure,riskNotional);
  if(!Number.isFinite(notional)||notional<0.01)
    return {changed:false,book,reason:"BELOW_MINIMUM_NOTIONAL"};
  const qty=notional/entry;
  const topQty=side===1?quote.askQty:quote.bidQty;
  if(!Number.isFinite(topQty)||topQty<qty)
    return {changed:false,book,reason:"INSUFFICIENT_TOP_OF_BOOK_DEPTH"};
  const time=new Date(quote.receivedAt).toISOString();
  const position={side,qty,entry,entryFee:notional*fee,entryTime:quote.receivedAt,
    entryBarTime:Math.floor(quote.receivedAt/interval)*interval,
    entryIndex:null,stop:entry-side*stopDist,
    target:entry+side*Number(profile.targetAtr)*atr,
    riskDistance:stopDist,exitMode:profile.exitMode??"fixed",
    trailActive:false,trailAtr:profile.trailAtr??2.2,
    trailActivateR:profile.trailActivateR??1.5,
    maxHoldingBars:profile.maxHoldingBars,
    entryQuoteSource:"OBSERVED_SPOT_BOOK",signalCandleStart:signalTime,
    simulated:true,leverageModeled:false,fundingModeled:false};
  const next={...book,position,pendingSignal:0,pendingSignalTime:null,pendingSignalAtr:null,
    lastQuoteEntryAt:time,events:[...(book.events??[]),{time,type:"PAPER_ENTRY",
      side:side===1?"LONG":"SHORT",entryPrice:entry,notional,
      source:"OBSERVED_SPOT_BEST_BID_ASK",
      signalTime:new Date(signalTime).toISOString(),
      note:"Forward PAPER fill after candle close; never a broker order."}].slice(-800)};
  return {changed:true,book:next,position,reason:"PAPER_ENTRY",notional};
}
