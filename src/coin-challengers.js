import {defaultCoinConfig,validateCoinConfig} from "./config.js";

// 60 calendar-day Binance Spot audit generated on 2026-11-12 UTC.
// The HISTORICAL model was selected using TRAIN ONLY; review and holdout did NOT select it.
// Not one of these 27 candidates qualified for automatic strategy promotion.
// Tuple: timeframe, strategy, direction, exit, trainCount, reviewCount, holdCount,
// trainNet, reviewNet, holdNet (each simulated USDT from a separately initialized test).
export const AUDIT_DATE="2026-11-12T22:49:22.046Z";
export const AUDIT_SOURCE="github-actions:28-Coin Historical Audit (Read Only):43323336145";
export const TRAIN_SELECTED=Object.freeze({
  BTC:["1h","channel_breakout","reverse","atr_trail",28,18,18,15.00,-6.87,-52.80],
  ETH:["1h","rsi_reversion","reverse","atr_trail",10,6,6,71.68,0.97,-11.76],
  SOL:["1h","rsi_reversion","normal","fixed",16,9,12,29.79,-45.78,-125.24],
  BNB:["1h","channel_breakout","normal","atr_trail",21,15,13,14.86,-123.92,-107.57],
  XRP:["1h","trend_pullback","reverse","fixed",22,10,13,64.12,-121.23,-241.34],
  DOGE:["1h","trend_pullback","reverse","fixed",30,10,15,257.49,-121.01,-156.81],
  ADA:["30m","rsi_reversion","reverse","fixed",34,13,14,224.34,12.86,-161.19],
  LINK:["30m","rsi_reversion","reverse","atr_trail",23,13,16,241.13,-56.37,-270.47],
  AVAX:["1h","channel_breakout","normal","atr_trail",21,10,12,457.80,-39.54,-101.49],
  SUI:["1h","rsi_reversion","reverse","atr_trail",14,7,6,308.79,136.73,-227.51],
  NEAR:["1h","rsi_reversion","reverse","atr_trail",11,4,7,360.41,-231.91,-202.21],
  UNI:["1h","rsi_reversion","reverse","atr_trail",8,6,7,389.99,-86.14,-355.61],
  AAVE:["1h","channel_breakout","normal","atr_trail",22,11,13,304.90,16.41,35.82],
  PEPE:["1h","channel_breakout","normal","atr_trail",18,12,14,411.04,178.82,-449.49],
  TRX:["1h","rsi_reversion","normal","fixed",15,10,11,-15.15,-3.81,10.80],
  LTC:["1h","rsi_reversion","reverse","atr_trail",12,5,7,145.12,52.81,-147.37],
  BCH:["1h","rsi_reversion","reverse","atr_trail",13,5,6,484.09,-92.30,-100.78],
  XLM:["30m","rsi_reversion","normal","atr_trail",30,18,20,-9.47,-151.16,-26.36],
  HBAR:["1h","trend_pullback","normal","atr_trail",21,7,11,179.04,-45.80,106.08],
  ETC:["1h","channel_breakout","reverse","fixed",31,18,13,103.75,-125.32,-27.66],
  DOT:["1h","rsi_reversion","normal","fixed",15,7,4,162.41,-8.11,63.77],
  ATOM:["4h","trend_pullback","reverse","fixed",8,2,3,198.58,-149.06,-62.13],
  FIL:["4h","channel_breakout","reverse","fixed",8,4,4,349.21,220.28,-142.09],
  ICP:["1h","rsi_reversion","normal","atr_trail",18,7,7,362.24,-101.01,-47.28],
  SHIB:["1h","trend_pullback","reverse","atr_trail",23,12,16,93.60,-12.17,-40.17],
  OP:["1h","rsi_reversion","reverse","atr_trail",10,7,5,435.11,72.39,-285.77],
  ARB:["1h","rsi_reversion","reverse","fixed",12,7,11,248.43,12.02,-160.96]
});

export function makeForwardChallenger(coin){
 const values=TRAIN_SELECTED[coin];
 if(!values)return null; // TON: 0 valid candles; XAU/XAG: separate futures feed, not Spot.
 const [timeframe,strategy,direction,exitMode,trainTrades,reviewTrades,holdoutTrades,
   trainNet,reviewNet,holdoutNet]=values;
 // Conservative forward research budget depends ONLY on TRAIN trade evidence.
 // Review and holdout cannot be used to optimize parameters or claim suitability.
 const riskPct=trainNet<=0?0.15:trainTrades<12?0.20:trainTrades<20?0.25:0.30;
 const maxExposurePct=8;
 const profile=validateCoinConfig(coin,{...defaultCoinConfig(coin),timeframe,strategy,direction,
   exitMode,riskPct,maxExposurePct,enabled:true,
   comment:"UNQUALIFIED 60-day training-selected challenger. Forward PAPER only; independent capital and trade history."});
 return {coin,profile,sourceAuditAt:AUDIT_DATE,source:AUDIT_SOURCE,
   status:"UNQUALIFIED_FORWARD_RESEARCH_ONLY",
   train:{trades:trainTrades,netPnl:trainNet},
   review:{trades:reviewTrades,netPnl:reviewNet},
   holdout:{trades:holdoutTrades,netPnl:holdoutNet},
   risks:{maxExposurePct,riskPct,selection:"TRAIN_ONLY_NO_HOLDOUT_OPTIMIZATION",
     spread:"PERCENT_OF_STOP_ATR_DYNAMIC_MAX_25_BPS",entry:"FRESH_OBSERVED_SPOT_QUOTE"}};
}
