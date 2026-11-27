# BTC missed selloff — 2026-11-27

Research only. No broker orders, paper fills or changes to V4 trade admission.

## Confirmed diagnosis
Binance Spot 30m candle open 14:30 UTC, close 15:00 UTC:
open 61419.58, high 61437.67, low 59082.97, close 59217.01.
Current V4 source replay: range/ATR 5.619225831, maximum 2.65; ATR 0.707640405% of close; RSI 17.57987087; volume/previous 20-bar median 10.31776656. The range filter alone rejected the candle before evaluating any setup. The following 30m candle was also rejected, for no setup. These are Spot values, not futures.
Latest live V4 scan at 15:56 UTC showed 28/28 current markets, 16 blocked LONG signals (13 trend reclaim, 3 sweep reclaim), zero saved admitted signals, entries and exits in last 24h. BTC was not among blocked policies. No trade history was reset.

## Independent historical alternative study
Source: Binance Spot BTCUSDT 5m OHLCV. 11,999 contiguous completed bars from 2026-10-16T22:30Z through 2026-11-27T14:25Z exclusive, ending before the selloff. Split at 2026-11-15T02:25Z (70/30 chronological). All settings are exploratory choices, not a pre-registered strategy. No current crash used for tuning.
- Range breakout: close outside preceding 12-bar high/low; volume >= 1.5 times preceding 20-bar mean; signed body >= 0.5 times preceding 20-bar simple average true range.
- Trend variant: also close on the matching side of preceding 48-bar mean close.
- Retest variant: after qualifying breakout, within three bars, touch breakout level, close on breakout side with directionally matching body; invalidate if close crosses level.
- Next candle open entry proxy; one position at a time; stop 1.5 ATR, target 2R; risk distance between 0.45% and 2.5% of entry; max 12 bars. Stop first if both touch, gap stops at unfavorable open, targets at limit; no positions crossing split. No observed executable fills, funding or borrowing.
- 30 bps round-trip base costs; 10 bps optimistic sensitivity.

| Variant | Development N | Development PF (30bps) | Holdout N | Holdout PF (30bps) | Holdout mean bps | Holdout PF (10bps) |
|---|---:|---:|---:|---:|---:|---:|
| Breakout | 20 | .231 | 32 | .516 | -25.89 | .858 |
| Trend | 17 | .293 | 30 | .539 | -25.12 | .879 |
| Retest | 6 | 0 | 4 | 0 | -71.59 | .075 |

No qualifying strategy. Holdout short-only breakout PF 1.145 at optimistic 10bps, but only 17 trades and PF .688 at base costs; not robust. Do not promote. No claims of real profit.

## Observability patch
Add latestDecision to V4 raw signals and log new candle decisions in server. No trading rules changed. Independent exact-source JS comparison across 831 BTC 30m historical prefix windows: original outputs identical after excluding the new diagnostic field; 44 raw signals, 494 no setups, 293 volatility/volume rejections. Fourteen focused test callbacks passed in independent JS harness. Full GitHub Actions suite not verified: earlier workflows failed with empty steps and 404 BlobNotFound logs. Deployment requires full tests and runtime checks.
