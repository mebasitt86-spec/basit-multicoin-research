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

## No-trades follow-up at 16:26 UTC
V4 28/28 current, zero admitted signals, entries, exits, open positions; 16 policy blocks (13 trend LONG, 3 sweep LONG). V5 four markets, zero entries/pending/positions. Telegram polling warning "fetch failed" at 16:18 UTC; no evidence of a missed actual trade message. Other Railway account inaccessible (viewer/member role denied).
The live blocked-signal audit at 16:04 UTC had 8 matured of 16 recorded events. Follow -4.000052 USDT, reverse +2.251179, stressed reverse +1.487347. Small, overlapping sample; not portfolio PnL.

To check whether flipping the disabled LONG strategies actually helps, replayed exact current raw V4 signal function and six-bar counterfactual sizing/exit function using 1,000 continuous Binance Spot 30m bars each for SOL/NIGHT/NEAR/UNI/PEPE/LTC/DOT/ICP/OP (9,000 total), ending at 2026-11-27 10:30 UTC, before today's logged blocks. Chronological split Nov 20 00:00 UTC; six-bar outcome must stay within segment. Development n=38, later segment n=67. Selection of coins is based on today's blocks; later segment may overlap earlier research, so NOT pristine out-of-sample validation. Next-open modeled prices, cost-aware size, 1.7 ATR stop, 3.1 ATR target, stop-first, independent overlapping samples (not actual portfolio PnL). Base 36 bps and stress 58 bps approximately round trip (fee and slippage/spread).
| Variant | Development N | Development PF | Later N | Later PF | Later net USDT |
|---|---:|---:|---:|---:|---:|
| Follow all LONG |38|.329|67|.824|-4.698|
| Reverse all |38|1.124|67|.518|-14.861|
| Reverse all stressed |38|.849|67|.391|-21.533|
| Reverse only bearish 55/144 EMA alignment |2|no losses|5|.303|-2.658|
| Reverse trend LONG |31|.863|49|.609|-7.635|
| Reverse sweep LONG |7|3.202|18|.361|-7.226|

UNI reversal 7 later samples PF 2.076 (stress 1.498); OP 1 winner, no losses; too small and selected after observing results. Do not activate. Do not loosen both guards or blindly reverse. No trade logic/ledger changes.

## 15-minute aggressive-volume research (20:02 Riyadh)
Added independent `src/flow-imbalance-research.js` with strict continuity/volume validation, completed bars only, two fixed profiles, next-open entry, stop-first and fee stress. Uses Binance Spot kline quote volume and taker-buy quote volume, NOT order book depth or liquidation data. No runtime entry integration.
8,000 continuous 15m bars across BTC, ETH, SOL, UNI, NIGHT, NEAR, ICP, LTC; Nov 17 04:30 UTC to Nov 27 14:30 UTC exclusive; split Nov 24 11:30 UTC. Prior research overlaps this period; no pristine holdout claim. Fixed 30 bps and stressed 58 bps round-trip costs; one trade at a time per coin/profile; ATR stops, 2R targets, max 12 bars. Per-trade notional returns pooled for PF, not portfolio performance.
| Profile | Early trades / PF | Later trades / PF | Stressed later PF |
|---|---|---|---|
| Flow continuation |101 / 0.632|39 / 0.550|0.324|
| Failed-flow exhaustion |13 / 0.124|3 / 0.000|0.000|
UNI continuation 6 later trades PF 4.465 (stress 2.767) vs 15 earlier PF 0.439. NIGHT 4 later PF 1.915 (stress 1.338) vs 18 earlier PF 0.938. Neither qualifies; small selected sample, earlier negative. All four new focused test callbacks passed independently. Keep execution unchanged.
Railway currently uses repository Dockerfile, which already runs full npm test, node syntax checks and chart validation during build, BEFORE any data volume mount. This allows an independent build gate despite inaccessible GitHub Actions logs. Do not remove gate or replace the volume.
