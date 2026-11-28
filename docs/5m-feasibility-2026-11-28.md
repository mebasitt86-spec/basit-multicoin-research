# 5-minute strategy feasibility — 2026-11-28

Independent historical test only, no paper fills or strategy changes.

12,000 complete contiguous Binance Spot 5m candles, 3,000 each for UNI, FIL, AAVE and ICP, 2026-11-18 08:25 UTC to 2026-11-28 18:25 UTC exclusive. Split at 2026-11-25 02:55 UTC, 170-bar warmup. Exact V4 signal function, SHORT only (trend and sweep), synthetic next open, SL1.7 ATR, TP3.1 ATR, 12 bars max, stop first with adverse stop gaps, same fee-aware sizing as expansion observer: fixed 1000 USDT reference, .05% risk, 2% notional cap, minimum net reward/risk 1.30. Base 36bps round trip and stress 58bps, no funding, depth, borrow, execution latency or portfolio contention.

| Coin | Earlier base exits / net / rejected | Later base exits / net / rejected | Earlier stressed exits / rejected | Later stressed exits / rejected |
|---|---|---|---|---|
| UNI | 0 / 0 / 38 | 1 / -0.3335 / 31 | 0 / 38 | 0 / 32 |
| FIL | 1 / -0.3250 / 40 | 1 / -0.0289 / 20 | 0 / 41 | 0 / 23 |
| AAVE | 0 / 0 / 53 | 0 / 0 / 24 | 0 / 53 | 0 / 24 |
| ICP | 0 / 0 / 42 | 0 / 0 / 24 | 0 / 42 | 0 / 24 |

Only three base exits, all losses, total -0.6874 USDT. Higher costs admit zero. Do not activate this 5m adaptation or lower cost gates just to create trades. This does not rule out fundamentally different 5m approaches or other venues.

New read-only cross-engine risk context and metals observer do not change active trade rules. Metals hypotheses are newly defined, not proven profitable or backtested; Bitget candles and synthetic fixed 20 USDT reference notional, not WEEX fills or actual contract multipliers. Correlation uses only 48 same-window 30m log returns and is descriptive.
