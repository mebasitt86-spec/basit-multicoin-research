# Why XAU gold sweep challenger recorded no forward trades — 20 Nov 2026
- Current live Railway dashboard was online with fresh 20-level Binance XAUUSDT book data and aggressive taker-flow observations.
- Forward challenger ledger showed 0 closed trades and 0 active signals in last verified health logs. This is **not evidence of failure to fetch prices**.
- Independent Binance XAUUSDT 30m candle diagnostic from 17 Nov 17:30Z through 19 Nov 22:00Z (exclude the incomplete 22:30Z candle): 34+ prior-level sweeps, multiple long-wick rejections, but no qualified setup survived full confirmation + volume + trend filter. Two confirmed LONG candidates on 19 Nov were blocked by strongly bearish EMA trend.
- The historical candle funnel, exposed in the Trading Terminal, is **research only**, not saved fills or an indication of historical strategy profitability.
- New forward decision audit records the current stage for each **new closed 30m bar**, including rejection reasons: no sweep, weak rejection wick, no second-candle confirmation, ATR, volume, overextension, opposing strong trend, or qualified.
- A separate retrospective 160-completed-candle funnel is computed in memory from verified exchange candles. It does not write historical entries or affect saved PAPER trade counts.
- Regime labels are normalized EMA20−EMA50 / ATR observations: <=−1 strong bearish, >=1 strong bullish, otherwise mixed. These are descriptive and do NOT automatically enable a different paper strategy.
- Trading rules, fees, size, stop-loss, targets, trailing, ORIGINAL history, XAG, and other coins unchanged.
- Next research: evaluate independent trend-continuation and sweep models with after-cost out-of-sample results and separate forward shadow observations, rather than weakening filters merely to create more trade notifications.

## Decision rule
No live-money execution, no profit guarantees, and no auto-promotion. Only propose execution changes if a competing strategy improves *net expectancy, profit factor and drawdown* under realistically modeled bid/ask, fee and slippage assumptions, both across independent time windows and later forward paper trades.
