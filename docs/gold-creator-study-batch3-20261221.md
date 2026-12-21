# Gold creator research: batch 3 (2026-12-21)

Six more full native Hindi auto-caption reviews; total 26 of 461 cataloged channel items content-reviewed plus one separately listed Gautam lesson. The chart, live order fills and balances have not been independently visually verified. These lessons are educational, not audited strategies. No production deployment or real orders.

| Lesson | Independent paraphrase and evidence timestamps |
|---|---|
| [Stock Learners: Scalping Guide](https://www.youtube.com/watch?v=stVa6SOnxAM) | 03:52–04:26, 05:02–05:47, 07:24–10:25, 10:43–14:20: stable size during evaluation, limit trading window/attempts, one understood setup and journaling. Indian index opening hours are not applicable to crypto; use instrument-specific session/regime telemetry without assuming profitability. |
| [Stock Learners: Entry and Exit](https://www.youtube.com/watch?v=jqCY5RLWdNE) | 06:43–09:54, 11:23–14:50, 15:14–15:49: distinguishes intrabar reaction, completed candle, and following break of that candle. Confirmation costs reward space; fast departure can lead to missed entry, not proof of a good trade. Compare candle-close entry via next observable quote/open with next-bar break, capture latency/expiry and chase drift. No intrabar look-ahead. |
| [Stock Learners: Real Breakout](https://www.youtube.com/watch?v=cplP2y-nT_4) | 05:57–06:17, 08:07–09:24: framework of separated prior touches across higher timeframes, and avoid reusing a stale setup just because price returns to the old level. Keep signal IDs and invalidation distinct from a new setup. Discretionary proprietary target not available. |
| [Stock Learners: Seven Stoploss Types](https://www.youtube.com/watch?v=6uT-wHe1Ol0) | 01:15–03:39, 03:43–05:33, 05:35–08:08: structural or instrument-volatility-calibrated stop, time/no-progress exit as separate research variable, calculate size from genuine stop distance and budget; use actual protective stop. No mental or arbitrarily widened stops. |
| [The Trade Room: Trading Psychology](https://www.youtube.com/watch?v=UuIC8EiVfWI) | 04:34–06:23, 09:42–14:48, 15:08–18:58, 21:15–28:29: maintain fixed rules and predefined risk, avoid arbitrary early winners/late losses, review natural blocks of observations. Illustrative 40% wins at 2R gives +0.2R before costs, not proof of strategy edge; streaks can cluster. Freeze versions, log skips, use uncertainty intervals and resample correlated blocks. No trade quota. |
| [The Trade Room: Recover Big Loss](https://www.youtube.com/watch?v=aXxxaJlTO1A) | 00:50–05:47, 06:48–15:35, 20:19–23:39, 25:26–28:22, 31:31–40:41: scenario planning, failed setups/sideways, reported slippage and giveback, wait for fresh pullback rather than chasing, observe higher timeframe alignment. The creator's recovery sizing/continued trades near daily loss ceiling are cautionary, not a valid risk model. Option premium behavior is not comparable to gold perpetuals. |

## Two new offline tests

Using ONLY the original early 20,160 bars (Nov 30–Dec 13), four preexisting hypotheses, fixed 4R target, .35% max stop, standard 6bps Bitget taker fee, 3/7bps modeled execution, unchanged 1.3 minimum after-cost reward and original risk/position caps. Multiple experimental comparisons on already-seen earlier data do not validate an edge. No old holdout or new forward bars were used. No claim about actual fills/funding or profitability.

### Entry timing

Compare original strict next-minute break of a closed signal candle; same with adverse opening gap limited to 0.25 initial price-risk; and confirmed-candle entry on the next bar open, also capped at 0.25 risk from setup close. Reject if invalid structural stop or inadequate net R. Intrabar entry is not testable from OHLC alone without look-ahead. Do not assume every next open is executable.

| Hypothesis | Baseline normal / stress (R) | Next open normal / stress (R) |
|---|---:|---:|
| EMA zone | -9.551 / -13.090 | -5.550 / -11.666 |
| Failed breakout | -2.232 / -2.282 | -0.019 / -0.178 |
| Reclaim | -0.701 / -0.568 | -0.901 / -1.966 |
| Daily structure | -0.162 / -0.983 | -2.893 / -3.754 |

Strict break anti-chase arm identical in this sample (zero gap rejection); this doesn't prove a live execution cap is useless. Failed-breakout next-open arm had six closed trades each, slightly negative, insufficient. No strategy qualifies.

### Exit timing

Compare static protective stop, fee-adjusted breakeven after closed 1R positive move, and fee-adjusted breakeven after closed break of a frozen M5 swing between entry and target. Update only after a completed minute; the stop is effective next bar, never loosened. If no valid prior swing, maintain static stop. Existing stop-first ambiguity and conservative daily stop count retained. Actual market gaps and fees can lead to a loss at nominal breakeven.

| Hypothesis | Static normal/stress R | Immediate 1R normal/stress R | Confirmed swing normal/stress R |
|---|---:|---:|---:|
| EMA zone | -9.551 / -13.090 | -7.327 / -14.741 | -6.689 / -12.969 |
| Failed breakout | -2.232 / -2.282 | -3 / -4 | -3 / -4 |
| Reclaim | -0.701 / -0.568 | -6 / -6 | -1.569 / -4.429 |
| Daily structure | -0.162 / -0.983 | -1.142 / -2.042 | -1.142 / -3.392 |

No strategy qualifies. Conditional stop management is not automatically beneficial; preserve existing active stop mechanism. The batch2 opposing room EMA candidate remains forward-only research. Next studies should focus on predeclared no-chop criteria, regime segmentation and structural target, with sufficient frozen future samples and realistic costs. All 19 local research tests pass (eight original, four room, four structural exit, three entry timing). Code and results saved on the separate research branch. Main and all ledgers unchanged.
