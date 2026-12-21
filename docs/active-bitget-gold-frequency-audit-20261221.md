# Active Bitget gold frequency audit (2026-12-21)
 
## Runtime evidence (Saudi time)
XAUUSDT Bitget USDT perpetual existing **30m paper engine** enabled, instrument ready and fresh quote. No open/closed positions, four signals. All actual signals cost/risk rejected:
 
| Decision time | Policy | Normal net R | Stress R |
|---|---|---:|---:|
| 04:00 | liquidity sweep | .117 | -.097 |
| 08:00 | trend pullback | .586 | .352 |
| 15:30 | trend channel | .543 | .311 |
| 17:00 | trend channel | .622 | .390 |
 
Paper source `src/bitget-gold-paper.js` uses 10bps fee, 8bps slippage, 19bps stress, stop 1.7 ATR, gross target 3.1 ATR and after-cost minimum normal 1.3 / stress 1.0. Current contract standard taker rate 6bps is lower than conservative assumption; holding everything else, reversing exact entry model from logged normal R with unknown side gives approximate .35–.847 net R and .049–.552 stressed if using 6bps for both. All four still fail. Under existing assumptions each needs roughly 5.21–8.94 ATR target to qualify, not a reason to pick arbitrary wider targets. Size cap, quote depth, daily risk and actual fill eligibility unchanged. The old independent Binance gold sweep challenger is intentionally inactive under V4 cutover; do not conflate it with the ongoing Bitget source.
 
## Historical exploratory 30m test
Actual Bitget XAUUSDT USDT perpetual data: Nov30 00:00 UTC through Dec21 00:00 exclusive, 30,240 contiguous 1m candles aggregated into 1,008 complete 30m candles. 200 official 30m candle OHLC cross-checks all exactly match. Rolling 99-bar exact active gold signal, causal EMA/ATR and precedence; XAU signal does not require volume. Entries approximated by next open and same existing fee/risk cost model. Stop-first on ambiguous 30m bar, 8h horizon. Research candidates overlap independently; daily cap/spread/depth/funding not simulated in this first comparison. Not observed fills.
 
- Fixed 3.1 ATR: 136 signals (53 channel, 53 pullback, 30 sweep), zero qualified; max normal net R 1.295. Ungated counterfactual -51.609R, 27 targets (not a proposed trading rule).
- Nearest confirmed opposing H1/H4 two-left/two-right pivot, 7-day lookback, no fallback: 125 had a level, 10 pass existing cost gates, 0 targets, 7 time-outs, 3 stops, +5.289R normal/+3.788R stress. Mean target 5.113 ATR. This small result depends on time exits, not target hits; runtime only gets ~99×30m, not sufficient for equivalent seven-day context.
- Fresh untouched opposing level: 22 eligible, 0 targets, 13 stops/9 time, -2.753R/-4.617R, mean 6.845 ATR. No qualification for promotion.
 
## Higher timeframe research, no tuning
 
Official Bitget public v3 market candle endpoint, category USDT-FUTURES, intervals 1H and 4H, endTime E-1-100*TF*k, E Dec21 00:00Z. Requested 90 days; hourly only 1,400 contiguous observations (~58.3 days); 4h 540 contiguous bars (90 days). Direct 30m aggregates cross-check 50/50 H1 and 12/12 H4 OHLC. Rolling 99 completed bars, same goldBitgetSignal, next open adverse entry slip8, stop 1.7ATR / target 3.1ATR, base exit slip8/stress19, 10bps both fees, min net R 1.3/1.0, $1000 reference equity, .1% nominal risk, 10% reserve, 5% exposure ceiling and .01 lot floor. Timing: adverse stop-first incl gap, time exit last close, 8h except explicit 24h H4. Fixed chronological split Nov21 00:00 UTC; exclude ongoing outcomes across cutoff/incomplete observation. Independent overlapping candidates: no live quotes/depth/spread, funding or daily cap.
 
| Timeframe / hold | Earlier signals/pass | Earlier normal/stress R | Holdout signals/pass | Holdout normal/stress R |
|---|---:|---:|---:|---:|
| H1 / 8h | 102/3 | -.526/-.688 | 121/7 | +2.596/+1.953 |
| H4 / 8h | 49/14 | +2.713/+1.739 | 30/26 | -3.672/-4.925 |
| H4 / 24h | 47/12 | +5.472/+4.449 | 30/26 | -6.406/-7.464 |
 
H1 holdout 2 stops, 5 time, zero targets; earlier 1 stop, 2 time. At rounded lot, H1 holdout +$1.503/+1.221 and earlier -$0.27/-.389. H4 holdout normal/stress rounded dollars -2.394/-3.443 (8h), -3.807/-4.853 (24h). All eligible entries passed min lot in this proxy.
6bps normal/10bps stress sensitivity: H1 earlier 5 eligible +.602R/-.09R; holdout 30 eligible +2.04R/-1.978R. H4 8h holdout 30/30 -3.941/-6.551R; H4 24h 30/30 -7.171/-9.383R. No promotion; lower fees do not establish robustness.
 
Decision: 30m baseline not broken; poor gross target-to-cost geometry. Preserve main. 4h rejects due clear out-of-sample losses. H1 only warrants an isolated forward paper challenger (not actual primary signal/proven edge). Observe naturally occurring new hourly opportunities at the exact existing strict risk settings and compare out-of-sample after costs; no sizing increase, lower thresholds, trade quota, real orders, Telegram changes or historical entries.
