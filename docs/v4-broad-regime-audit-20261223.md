# 31-market V4 regime and retest robustness audit — 23 Dec 2026

**Research only; no change to production, paper positions, risk settings, real orders, or Telegram configuration.** The latest 11 saved primary trades were a small positive sample, so broaden the causal, frozen hypotheses (strong retest and BTC context) without optimizing them on observed outcomes.

## Data and signal parity

[Official Binance public spot candlestick endpoint](https://developers.binance.com/en/docs/products/spot/rest-api), all 31 active V4 markets, 1,974 contiguous valid 30m candles per coin from Nov10 00:00 through Dec21 03:00 UTC, total 61,194. Exact 500-completed-candle rolling input and existing V4 signal/retest source at base 342b355aa4958de4ef83b971e9dcf200ff488dff; 44,640 decisions (1,440 each). No missing warmup, gaps, invalid quotes, or incomplete six-bar cases among selected signals. All 217 contemporaneous logged decisions (Dec21 00:00–03:00 UTC close boundary, 7 ×31) matched exact reason, side and policy; logged ATR percentage and volume ratio deltas zero. Raw long admission remains blocked in production; results here are counterfactual only.

Retrospective Nov21–Dec5 UTC vs Dec6–20 UTC chronological halves. Not genuinely untouched out-of-sample (past strategy development may include these data). Applying current retest revision to pre-rollout bars is a research replay. Signal-known at bar close; next-open simulated, stop-first adverse gaps, fee 10 bps per side, normal 8bps and stressed 19bps per-side execution offset, 1.7/3.1 ATR, virtual $1000 independent reference size, .15% risk, 5% exposure and 10% reserve. No observed quote/anchor, 32-bar live strategy max holding time, portfolio simulation, funding, or real fills in 6-bar test. Multiple signals may overlap; aggregate USDT not portfolio PnL.

## Fixed six-bar hypothesis comparison
Strong = closeOffsetAtr <= −0.5; BTC direction = last completed 30m close-to-close return positive/nonpositive as of signal close; taker buy fraction on the retest candle >0.5 or not. Thresholds frozen *before* this replay on earlier small-sample observations, no tuning. Both halves separately.

| Cohort | Earlier n | Earlier normal / stress USDT | Later n | Later normal / stress USDT |
|---|---:|---:|---:|---:|
| All confirmed shorts | 139 | −15.5603 / −27.7500 | 129 | −13.1567 / −27.6717 |
| Stronger retest | 85 | −12.2700 / −20.0470 | 91 | −10.3669 / −19.5615 |
| Weaker retest | 54 | −3.2903 / −7.7030 | 38 | −2.7898 / −8.1102 |
| BTC positive | 41 | +0.7748 / −2.7140 | 38 | −7.7604 / −13.2684 |
| BTC nonpositive | 98 | −16.3351 / −25.0360 | 91 | −5.3963 / −14.4032 |
| Strong and BTC nonpositive | 65 | −16.4532 / −22.1502 | 66 | −6.5699 / −12.7189 |
| Retest taker buy >50% | 51 | −5.5792 / −9.8543 | 55 | −7.4214 / −13.4238 |
| Retest taker buy <=50% | 88 | −9.9811 / −17.8957 | 74 | −5.7353 / −14.2478 |
| Blocked raw long followed | 349 | −87.3620 / −122.9212 | 419 | −93.4307 / −137.1156 |
| Blocked raw long reversed | 349 | −30.1558 / −70.5075 | 419 | −66.4328 / −113.1197 |

268 confirmed short scenarios net −28.7170 normal/−55.4216 stress, 97 stressed wins. Strong mean stressed R −.24186 vs weak −.19541; stronger close criterion did not improve six-bar mean outcome. BTC nonpositive gate changed relative performance across halves; neither direction produced robust positive after-cost result. Taker flow veto likewise cannot establish edge. 768 blocked raw longs net −180.7927 normal/−260.0368 stress; reversing them net −96.5886/−183.6272. Do not unblock or reverse indiscriminately.

## Fixed horizon sensitivity (6 vs production-duration maximum 32 bars)

Match exact same scenarios with complete 32-bar paths wholly inside each half, exclude trailing incomplete as prespecified. Change only outcome maximum holding horizon, not entry/stop/target model. This is **not** production anchored entries or reconstructed observed fills; longer duration may have real costs not modeled. Compare only matched 253 shorts / 750 raw longs, not the different larger six-bar sample.

| Cohort | Matched n | 6-bar normal / stress | 32-bar normal / stress |
|---|---:|---:|---:|
| Earlier shorts | 125 | −12.9727 / −24.5895 | +19.3970 / +10.1450 |
| Later shorts | 128 | −13.5680 / −27.9740 | −4.2988 / −20.1658 |
| All shorts | 253 | −26.5407 / −52.5634 | +15.0981 / −10.0209 |
| Stronger short | 169 | −17.4164 / −34.1367 | +10.7532 / −5.1117 |
| Weaker short | 84 | −9.1243 / −18.4268 | +4.3449 / −4.9091 |
| BTC positive short | 76 | −2.9357 / −11.9324 | +20.6727 / +12.9483 |
| BTC nonpositive short | 177 | −23.6051 / −40.6311 | −5.5746 / −22.9691 |
| Follow blocked long | 750 | −173.6287 / −251.4028 | −246.2054 / −324.4493 |
| Reverse blocked long | 750 | see results32.json | +24.2746 / −80.4136 |

The 32-bar outcome dramatically changes the result, so a short 6-bar outcome must not be mistaken for the full live policy. But the 32-bar overall result is still negative under stress and the two halves disagree. BTC-positive short subgroup stressed +15.1713 earlier vs −2.2231 later (38 each), not stable or a reason to invert the previously frozen BTC test. No horizon, gate or trading rule promotion; retain prescribed fresh Dec24–30 holdout readout, compare matched horizons descriptively with no search. Study original anchored entries when sufficient genuine observed fills and causal quote evidence exist rather than forcing entries.

## Reproduce

From this branch, `cd scripts/v4-broad-regime-20261223`, run `python download.py`, verify data-manifest.json SHA-256 values (JSON compact rows; if provider later revises candles, report mismatch), `node audit.mjs`, then `node compare-horizon.mjs`. Uses exact existing repository indicators/retest model and risk sizing, copied standardized scenario formula from blocked-outcome-audit.js; 32-bar variant changes only HORIZON and reason label. `runtime-parity.json` is the reduced observed 217-decision evidence. `results.json` and `results32.json` contain sample, counts, profit factor, normal/stressed net, mean R and exit outcomes. Public OHLC data not committed; downloader and manifest available. No trades or ledgers touched.
