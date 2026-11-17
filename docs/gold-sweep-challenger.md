# XAU GOLD independent sweep-and-reclaim PAPER challenger

Version 1. Closed 30-minute XAUUSDT futures candles, not TradingView indicators or hidden pending orders. The 17 November 2026 false-breakout short at 3,856.91 demonstrates that price locations are not directional signals.

**Strategy under forward paper test only**:
- The previous completed candle crosses the prior sixteen-bar low/high, forms a rejection wick (>=38% of its range), and closes away from the extreme.
- A *second* completed 30m candle must close beyond the sweep candle's opposite extreme and in the proposed direction. Relative volume >=0.8 times the prior 25 closed bars. Reject overextended confirmations and strong opposing EMA20/50 trend.
- Enter only with **fresh verified bid/ask quotes** after the confirmation bar closes, using slippage. Size to 0.25% of the challenger paper account and stop just outside the rejected swing, maximum 3 ATR. The next paper target is 1.6 initial risk.
- No retroactive fills, no real orders, no leverage/liquidation modeling. Keep ORIGINAL and silver state untouched. Challenger ledger and P&L must be separately persisted and labeled experimental.

**Why not overwrite ORIGINAL:** Historical simulations on the available 2,817 gold 30m bars showed this delayed-confirmation hypothesis still lost money net of basic fees and slippage. An isolated *forward* paper ledger permits collecting fresh out-of-sample trade history without claiming the strategy is profitable or hiding the losing past. Never auto-promote from one good 17 Nov rebound.

Before promotion, inspect actual saved challenger forward trade histories, spreads, fees, expectancy, drawdown, profit factor and out-of-sample stability.