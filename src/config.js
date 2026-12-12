export const COINS = ["BTC","ETH","SOL","BNB","XRP","DOGE","ADA","LINK","AVAX","ZEC","HYPE","ENA","TAO","SUI","NIGHT","NEAR","UNI","AAVE","PEPE","TRX","LTC","BCH","XLM","HBAR","ETC","DOT","ATOM","FIL","ICP","SHIB","OP","ARB","TON","XAU","XAG"];
export const TIMEFRAMES = ["15m", "30m", "1h", "4h"];
export const INTERVAL_MS = {"5m":300000,"15m":900000,"30m":1800000,"1h":3600000,"4h":14400000};
export const STRATEGIES = ["trend_pullback","channel_breakout","rsi_reversion","regime_adaptive"];
export const DIRECTIONS = ["normal","reverse"];
export const EXIT_MODES = ["fixed","atr_trail"];
export const NON_BINANCE = new Set(["XAU","XAG"]);
export const V4_EXPANSION_ONLY_COINS = Object.freeze(["ZEC","HYPE","ENA","TAO"]);
const V4_EXPANSION_ONLY = new Set(V4_EXPANSION_ONLY_COINS);
const DEFAULT_BY_GROUP = {
  trend: ["BTC","ETH","BNB","SOL","LINK","AVAX","ZEC","HYPE","ENA","TAO","SUI","NEAR","LTC","BCH","DOT","ICP","TON"],
  volatile: ["DOGE","PEPE","SHIB","ARB","OP","FIL","ADA","XRP","AAVE","UNI","ATOM","ETC","HBAR","TRX","XLM"]
};

export function defaultCoinConfig(coin) {
  if (!COINS.includes(coin)) throw new Error("Unsupported coin");
  return {
    coin, enabled: !NON_BINANCE.has(coin)&&coin!=="NIGHT"&&!V4_EXPANSION_ONLY.has(coin), symbol: NON_BINANCE.has(coin) ? null : `${coin}USDT`,
    timeframe: "30m", strategy: DEFAULT_BY_GROUP.trend.includes(coin) ? "trend_pullback" : "channel_breakout",
    direction: "normal", riskPct: 0.75, maxExposurePct: 15,
    stopAtr: 1.8, targetAtr: 2.8, maxHoldingBars: 32,
    exitMode: "fixed", trailAtr: 2.2, trailActivateR: 1.5,
    comment: NON_BINANCE.has(coin) ? "No verified Binance spot feed; add a licensed metal data adapter before testing." : "Research default, not verified profitable."
  };
}

export function defaultState() {
  return {
    version: 1,
    coins: Object.fromEntries(COINS.map(c=>[c,defaultCoinConfig(c)])),
    paper: {},
    journal: [],
    research: {},
    createdAt: new Date().toISOString()
  };
}

export function validateCoinConfig(coin, body) {
  if (!COINS.includes(coin) || !body || typeof body!=="object" || Array.isArray(body)) throw new Error("Invalid coin/profile");
  const cfg={...defaultCoinConfig(coin)};
  const allowed = new Set(["enabled","timeframe","strategy","direction","riskPct","maxExposurePct","stopAtr","targetAtr","maxHoldingBars","exitMode","trailAtr","trailActivateR","comment"]);
  for (const key of Object.keys(body)) if (!allowed.has(key)) throw new Error(`Unknown setting: ${key}`);
  Object.assign(cfg, body);
  if (typeof cfg.enabled!=="boolean") throw new Error("enabled must be boolean");
  if (!TIMEFRAMES.includes(cfg.timeframe)) throw new Error("Unsupported timeframe");
  if (!STRATEGIES.includes(cfg.strategy)) throw new Error("Unsupported strategy");
  if (!DIRECTIONS.includes(cfg.direction)) throw new Error("Unsupported direction");
  if (!EXIT_MODES.includes(cfg.exitMode)) throw new Error("Unsupported exitMode");
  for(const [key,lo,hi] of [["riskPct",0.1,2],["maxExposurePct",1,25],["stopAtr",0.5,5],["targetAtr",0.5,10],["maxHoldingBars",2,300],["trailAtr",0.5,5],["trailActivateR",0.5,4]]) {
    if(typeof cfg[key]!=="number"||!Number.isFinite(cfg[key])||cfg[key]<lo||cfg[key]>hi)throw new Error(`${key} must be between ${lo} and ${hi}`);
  }
  if (!Number.isInteger(cfg.maxHoldingBars)) throw new Error("maxHoldingBars must be an integer");
  if (typeof cfg.comment!=="string"||cfg.comment.length>250)throw new Error("Invalid comment");
  if (NON_BINANCE.has(coin) && cfg.enabled)throw new Error(`${coin} has no verified Binance spot feed; cannot enable`);
  return cfg;
}

export function timeframeToMinutes(tf) { return INTERVAL_MS[tf] / 60000; }
