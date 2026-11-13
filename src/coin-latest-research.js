// Read-only 60-day 64-candidate research snapshot from the November 13, 2026 GitHub Action.
// TRAIN selects each row; review/holdout were NOT used to choose it.
// Every row failed complete historical qualification. Never auto-apply to a live paper ledger.
export const LATEST_64_AUDIT_DATE="2026-11-13T14:45:38.795Z";
export const LATEST_64_AUDIT_RUN="github-actions:43445694106";
export const LATEST_64_SELECTED=Object.freeze({
  BTC:["1h","channel_breakout","reverse","atr_trail",28,19,17,14.99,15.52,-65.22,0.68],
  ETH:["1h","rsi_reversion","reverse","atr_trail",10,6,7,71.68,0.97,36.28,1.4],
  SOL:["1h","regime_adaptive","reverse","atr_trail",10,8,7,80.58,-90.86,-203.7,0],
  BNB:["1h","regime_adaptive","reverse","atr_trail",9,7,8,21.01,-53.07,-40.1,0.56],
  XRP:["1h","regime_adaptive","reverse","fixed",9,4,7,70.47,18.7,-151.05,0.01],
  DOGE:["30m","regime_adaptive","reverse","atr_trail",28,10,17,174.12,-126.84,-48.3,0.76],
  ADA:["1h","regime_adaptive","reverse","atr_trail",12,6,4,202.68,-72.31,-46.43,0.29],
  LINK:["1h","regime_adaptive","reverse","atr_trail",10,6,11,287.32,32.3,-129.85,0.44],
  AVAX:["1h","regime_adaptive","reverse","atr_trail",10,8,4,398.35,-181.69,-48.88,0.55],
  SUI:["1h","rsi_reversion","reverse","atr_trail",14,7,6,308.79,136.72,-227.5,0],
  NEAR:["1h","rsi_reversion","reverse","atr_trail",11,4,7,429.85,-231.92,-202.56,0.32],
  UNI:["1h","rsi_reversion","reverse","atr_trail",8,6,8,473.39,-86.14,-274.36,0.23],
  AAVE:["30m","rsi_reversion","reverse","atr_trail",25,12,17,206.6,153.17,-71.6,0.79],
  PEPE:["1h","regime_adaptive","reverse","fixed",10,5,4,192.56,82.31,-93.12,0.42],
  TRX:["1h","rsi_reversion","normal","atr_trail",16,9,11,3.69,6.71,92.31,1.85],
  LTC:["1h","rsi_reversion","reverse","atr_trail",12,6,8,145.13,22.64,-183.57,0.02],
  BCH:["1h","rsi_reversion","reverse","atr_trail",13,5,6,484.08,-92.31,-97.83,0.29],
  XLM:["1h","channel_breakout","reverse","atr_trail",37,16,20,121.72,-159.61,17.87,1.06],
  HBAR:["1h","regime_adaptive","normal","atr_trail",12,3,6,140.2,8.58,123.12,3.95],
  ETC:["1h","channel_breakout","reverse","fixed",31,19,14,109.75,-101.27,-10.22,0.95],
  DOT:["1h","rsi_reversion","normal","fixed",15,7,4,169.83,-8.11,63.77,1.82],
  ATOM:["4h","trend_pullback","reverse","fixed",8,2,3,199.92,-149.06,-62.12,0.6],
  FIL:["4h","channel_breakout","reverse","fixed",8,4,3,349.2,220.27,-63.63,0.59],
  ICP:["1h","regime_adaptive","reverse","atr_trail",11,9,7,335.21,-222.18,-6.75,0.95],
  SHIB:["1h","regime_adaptive","reverse","fixed",12,5,5,145.06,42.05,-19.29,0.74],
  OP:["1h","rsi_reversion","reverse","atr_trail",11,6,6,360.81,143.5,-325.61,0],
  ARB:["1h","rsi_reversion","reverse","atr_trail",11,6,8,207.91,-56.73,-137.6,0.51],
});
