# XAUUSDT 17-Nov-2026 false-breakout research — paper-only

The ORIGINAL metals paper bot shorted XAU at approximately 3856.91 at 17:00 Riyadh time. The 30m signal candle (13:30 UTC) traded 3864.07 / 3842.81 / 3857.21 (open/low/close), with a long lower wick covering 67.73% of the full range. The next completed 30m candle closed at 3867.73. The saved fixed stop at 3874.46 was subsequently crossed, but the exact saved exit must be obtained from the independent metals ledger.

**Confirmed source logic:** the separately deployed Railway Function `basit-futures-research-lab` currently sets the gold SHORT direction when EMA20 < EMA50, the last 30m candle closes below the preceding 16-candle low, and the candle closes below its open. This ignores lower-wick rejection and trend separation. The observed EMA20-EMA50 difference was only about -0.105 price units (0.011 ATR).

**Read-only research on 2,817 Binance XAUUSDT 30m bars from 2026-09-20 to 2026-11-17:** original strategy was negative net under a conservative intrabar, fee/slippage simulation. A simple wick veto removed this example but remained negative on the final time block. The delayed-confirmation sweep/reclaim method could have profited on this one particular bounce, but lost money across historical examples, including the final evaluation segment. Therefore neither a reversed ORIGINAL strategy nor a liquidity-sweep auto-entry is approved.

This PR adds a **read-only, candle-based, per-trade diagnostic** to the Trading Terminal gold chart. It identifies rejection risk and weak EMA separation for a saved ORIGINAL gold trade. It never claims to see pending orders. It never changes the gold strategy, trade execution, persisted positions, existing ORIGINAL history, silver trading, or other coin settings.

Next steps: independently validate fees and fills against the separate metals paper ledger; correct the gold research backtest's entry-bar evaluation; collect additional out-of-sample and forward data with trade counts, net expectancy, profit factor, maximum drawdown, spread/slippage, and funding sensitivity. Only then consider controlled paper-only promotion of a new strategy.
