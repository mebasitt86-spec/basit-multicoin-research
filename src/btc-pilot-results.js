// Immutable research snapshot from completed GitHub Actions BTC pilot.
// NOT live equity, not trading advice, and NEVER an input to automatic paper entries.
// Reusing a previously inspected holdout cannot establish a fresh profitable edge.
export const BTC_PILOT_RESULTS=Object.freeze({
 coin:"BTC",asOf:"2026-11-13T21:40:25.927Z",
 source:"BINANCE_SPOT_HISTORICAL_CLOSED_CANDLES",
 evidenceUrl:"https://github.com/mebasitt86-spec/basit-multicoin-research/actions/runs/43512738137",
 model:"1H EMA21/55 pullback + LAST CLOSED 4H EMA20/50 trend + ATR trailing",
 sourceTimeframes:["1h","4h"],
 selectedBy:"TRAIN_ONLY",
 status:"UNQUALIFIED_FAILED_REVIEW",
 eligibleForAutomaticTrading:false,eligibleForPaperPromotion:false,
 newPaperPositionsCreated:0,existingLedgersChanged:0,
 backtestCurrency:"USDT (hypothetical separate 10000 USDT simulation)",
 feeBpsPerSide:10,slippageBpsPerSide:5,stressSlippageBpsPerSide:15,
 train:Object.freeze({trades:11,net:18.942,profitFactor:1.207}),
 review:Object.freeze({trades:8,net:-50.827,profitFactor:.352}),
 holdout:Object.freeze({trades:11,net:56.239,profitFactor:1.667}),
 stressedHoldout:Object.freeze({trades:11,net:5.849,profitFactor:1.048}),
 report:"Reviewed 6 BTC 1h/4h regime-exit variants and 24 EMA timeframe combinations; NONE approved for forward promotion.",
 warning:"Train and holdout favorable, but middle review losing. After inspecting holdout, further historical tuning is exploratory. Real quote-to-quote prospective testing is required; no funding/borrow, depth or broker fills modeled."
});
