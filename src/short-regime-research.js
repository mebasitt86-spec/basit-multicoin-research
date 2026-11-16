// Pre-registered LINK/NEAR short filter vs the same unfiltered SHORT-only
// Original-style entry rule. Historical OHLC is not the forward paper ledger.
import {backtest,metrics,segments,validCosts} from "./backtest.js";
import {signalSeries} from "./strategy.js";
import {validateCandles} from "./market.js";
import {independentShortProfile,stricterShortSignals,SHORT_REGIME_COINS} from "./short-regime-paper.js";
const round=n=>Number.isFinite(n)?Math.round(n*1000)/1000:null;
function evaluate(bars,profile,costs,periodStart){
 const generated=signalSeries(bars,profile);
 const shorts=generated.signals.map(x=>x===-1?-1:0);
 const strict=stricterShortSignals(bars,profile);
 const left=backtest(bars,profile.timeframe,profile,costs,{signals:shorts});
 const right=backtest(bars,profile.timeframe,profile,costs,{signals:strict.signals});
 const start=Number(periodStart),only=trades=>trades.filter(t=>t.entryTime>=start);
 const summarize=r=>{
  const list=only(r.trades),m=metrics(list,costs.startingCapital);
  return {trades:m.trades,netPnlUSDT:round(m.netPnl),
   wins:m.wins,losses:m.losers,profitFactor:round(m.profitFactor),
   winRatePct:round(m.winRatePct),expectancyUSDT:round(m.expectancy),
   maxClosedDrawdownPct:round(m.maxClosedDrawdownPct),
   targets:list.filter(x=>x.reason==="TARGET").length,
   stops:list.filter(x=>x.reason==="STOP").length,
   modelOpenAtSegmentEnd:!!r.openPosition};
 };
 return {unfiltered:summarize(left),strict:summarize(right),
  shortSignalsBeforeFilter:shorts.filter(x=>x===-1).length,
  shortSignalsAfterFilter:strict.accepted,
  blockedByFilter:strict.blocked};
}
export function compareShortRegimeHistory(coin,bars,original,costs={},now=Date.now()){
 if(!SHORT_REGIME_COINS.includes(coin))throw Error("Only LINK/NEAR can be evaluated");
 const profile=independentShortProfile(original,coin);
 validateCandles(bars,profile.timeframe);
 if(bars.length<900)throw Error("Require >=900 consecutive completed 30m candles");
 const last=bars.at(-1).time;
 if(last+1800000>now)throw Error("Cannot compare an unclosed candle");
 const c=validCosts({...costs,startingCapital:1000}),split=segments(bars);
 const periods={
  train:evaluate(split.train,profile,c,split.train[0].time),
  review:evaluate(split.review,profile,c,split.reviewStart),
  holdout:evaluate(split.holdout,profile,c,split.holdoutStart)};
 const bothPeriods=["review","holdout"].every(n=>
  periods[n].unfiltered.trades>=10&&periods[n].strict.trades>=10);
 const strictOutOfSampleProfitChecksPassed=bothPeriods&&
  ["review","holdout"].every(n=>{
   const m=periods[n].strict;
   return m.netPnlUSDT>0&&m.profitFactor!==null&&m.profitFactor>=1.2&&
    m.maxClosedDrawdownPct<=5;
  });
 return {mode:"READ_ONLY_SHORT_ENTRY_STRICT_FILTER_HISTORICAL_COMPARISON",
  coin,at:new Date(now).toISOString(),candles:bars.length,
  timeframe:profile.timeframe,strategy:profile.strategy,
  source:"COMPLETED_BINANCE_SPOT_OHLC_ONLY",
  period:{start:new Date(bars[0].time).toISOString(),
   end:new Date(last).toISOString(),
   reviewStart:new Date(split.reviewStart).toISOString(),
   holdoutStart:new Date(split.holdoutStart).toISOString()},
  riskPct:profile.riskPct,maxExposurePct:profile.maxExposurePct,
  fixedExitMode:profile.exitMode,
  modeledFeeBpsPerSide:c.feeBps,modeledSlippageBpsPerSide:c.slippageBps,
  sharedIndependentCapitalUSDT:c.startingCapital,
  signalRule:"Identical Original-style 30m trend_pullback SHORT signals; strict uses EMA55 DOWN over 4 closed bars, close below EMA55 by 0.2 ATR, and RSI14 28–49",
  trainingTuned:false,periods,
  strictOutOfSampleProfitChecksPassed,
  noAutoPromotion:true,originalUnchanged:true,liveOrders:false,paperOnly:true,
  decision:!bothPeriods?"INSUFFICIENT_REVIEW_AND_HOLDOUT_EXITS":
   !strictOutOfSampleProfitChecksPassed?"STRICT_SHORT_FAILED_OUT_OF_SAMPLE_PROFIT_CHECK":
   "HISTORICAL_OBSERVATION_ONLY_REQUIRES_INDEPENDENT_FORWARD_EXITS",
  warning:"Both simulated models trade only SHORT and use the same reduced per-coin paper risk. Not directly comparable to the existing Original ledger with both LONG and SHORT entries or 0.75% risk. History uses next-bar OHLC fills, modeled fees/slippage, no verified orderbook fills, borrow, funding or real derivatives costs. Multiple tested variants can overfit. Never auto-promote on this report."};
}
