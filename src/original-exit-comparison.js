import {backtest,metrics,segments,validCosts} from "./backtest.js";
import {validateCandles} from "./market.js";
import {INTERVAL_MS} from "./config.js";

// A strictly READ-ONLY matched-model comparison. Both exits use the SAME
// closed-bar signal rule, direction, timeframe, ATR stop and cost assumptions.
// The time a trade closes can differ, so actual entry counts need not match.
// Historical next-bar OHLC fills are NOT observed quote-driven paper fills.
const round=x=>Number.isFinite(x)?Math.round(x*10000)/10000:null;
const summarize=(bars,tf,profile,costs,cutoff)=>{
 const bt=backtest(bars,tf,profile,costs);
 const eligible=bt.trades.filter(t=>t.entryTime>=cutoff);
 const m=metrics(eligible,validCosts(costs).startingCapital);
 return {trades:m.trades,wins:m.wins,losses:m.losers,
  winRatePct:round(m.winRatePct),netPnlUSDT:round(m.netPnl),
  expectancyUSDT:round(m.expectancy),profitFactor:round(m.profitFactor),
  maxClosedDrawdownPct:round(m.maxClosedDrawdownPct),
  trailActivations:bt.blockers.trailActivations,
  trailStopExits:eligible.filter(t=>t.reason==="TRAIL_STOP").length,
  fixedTargetExits:eligible.filter(t=>t.reason==="TARGET").length,
  stops:eligible.filter(t=>t.reason==="STOP").length,
  periodOpenAtEnd:!!bt.openPosition,
  note:"Only fully closed eligible historical exits; open equity excluded"};
};
export function compareOriginalExitModes(bars,profile,costs={},now=Date.now()){
 if(!profile||typeof profile!=="object"||!profile.enabled||
  !["fixed","atr_trail"].includes(profile.exitMode)||!INTERVAL_MS[profile.timeframe])
  throw Error("Requires an enabled verified Original paper profile");
 validateCandles(bars,profile.timeframe);
 if(bars.length<600)throw Error("Need at least 600 consecutive completed candles");
 const last=bars.at(-1).time,interval=INTERVAL_MS[profile.timeframe];
 if(!Number.isSafeInteger(now)||now<=last||last+interval>now)
  throw Error("Historical exit comparison requires only closed candles");
 const split=segments(bars),assumptions=validCosts(costs);
 const runs={fixed:{},atr_trail:{}};
 for(const mode of ["fixed","atr_trail"]){
  const candidate={...profile,exitMode:mode};
  runs[mode].train=summarize(split.train,profile.timeframe,candidate,assumptions,split.train[0].time);
  runs[mode].review=summarize(split.review,profile.timeframe,candidate,assumptions,split.reviewStart);
  runs[mode].holdout=summarize(split.holdout,profile.timeframe,candidate,assumptions,split.holdoutStart);
 }
 const differences={};
 for(const period of ["train","review","holdout"]){
  const fixed=runs.fixed[period],trail=runs.atr_trail[period];
  differences[period]={atrTrailMinusFixedUSDT:round(trail.netPnlUSDT-fixed.netPnlUSDT),
   fixedClosed:fixed.trades,atrTrailClosed:trail.trades,
   sufficientPairedEvidence:fixed.trades>=10&&trail.trades>=10};
 }
 const reviewOK=differences.review.sufficientPairedEvidence,
  holdoutOK=differences.holdout.sufficientPairedEvidence;
 const noAutoChange=true;
 return {mode:"READ_ONLY_ORIGINAL_FIXED_VS_ATR_TRAIL_HISTORY",
  at:new Date(now).toISOString(),coin:profile.coin,timeframe:profile.timeframe,
  strategy:profile.strategy,direction:profile.direction,
  currentSavedExitMode:profile.exitMode,
  configChanged:false,autoApply:false,liveOrders:false,paperOnly:true,
  candles:bars.length,period:{firstCandle:new Date(bars[0].time).toISOString(),
   lastClosedCandle:new Date(last).toISOString(),
   reviewStart:new Date(split.reviewStart).toISOString(),
   holdoutStart:new Date(split.holdoutStart).toISOString()},
  assumptions:{feeBpsPerSide:assumptions.feeBps,
   slippageBpsPerSide:assumptions.slippageBps,
   initialCapitalPerIndependentRunUSDT:assumptions.startingCapital,
   stopAtr:profile.stopAtr,targetAtr:profile.targetAtr,
   trailAtr:profile.trailAtr,trailActivateR:profile.trailActivateR,
   maxHoldingBars:profile.maxHoldingBars},
  runs,differences,
  decision:!reviewOK||!holdoutOK?"INSUFFICIENT_OUT_OF_SAMPLE_EXITS":
   "HISTORICAL_ONLY_FORWARD_PAPER_REQUIRED",
  warning:"This is NOT an A/B test using saved Original forward fills. Both historical runs reuse the same strategy signals but can have DIFFERENT trade entries due to changed exit duration. Next-bar OHLC execution, fees and assumed slippage are modeled; no observed bid/ask entry/depth, funding, borrow, liquidation, broker fills or real-order costs. A trailing advantage on train/review/holdout does not prove future profit. Existing open and closed Original trades, live profiles and risk settings are NEVER modified.",
  recommendation:noAutoChange?"DO_NOT_AUTO_APPLY":"UNREACHABLE"};
}
