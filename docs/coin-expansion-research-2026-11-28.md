# Coin expansion research — 2026-11-28

Research only; no universe, configuration, live paper entries, existing exits, ledger or risk changes.

## Data and assumptions
- 12,000 completed contiguous Binance Spot 30m candles: TAO, FET, INJ, SEI, 3,000 each, 2026-09-27 05:30 UTC to 2026-11-28 17:30 UTC exclusive, split 2026-11-06 20:30 UTC.
- Additional 12,000 older 30m candles for INJ and FET, 6,000 each, 2026-05-25 05:30 UTC to 2026-09-27 05:30 UTC exclusive, three non-overlapping 2,000-bar periods.
- 12,000 completed contiguous 1h candles: same four coins, 3,000 each, 2026-07-26 17:00 UTC to 2026-11-28 17:00 UTC exclusive, split 2026-10-15 23:00 UTC. Different timeframe bars overlap economically, not independent samples.
- Exact V4 signal function, separately simulated trend SHORT and sweep SHORT. 170-bar warmup, next open, 1.7 ATR stop, 3.1 ATR target, maximum 32 bars, conservative stop first, adverse stop gaps; fee-aware sizing at fixed 1000 USDT, .15% risk, 5% cap, min net R 1.30. Independent policy/coin positions, no portfolio constraint. Full horizon required inside each segment.
- Exact V5 signal function, independently simulated both directions, 230-bar warmup, next open, 1.8 ATR stop, 3.4 ATR target, 48 bars, fixed 1000 USDT .12% risk, 6% cap and min net R 1.20; same conservative exits.
- Round trip modeled base cost 36bps (10 fee + 5 slip + 3 half-spread bps per side), stress 58bps (10 + 10 + 9). Cost scenarios can admit different samples. No borrow, funding, depth, exchange outages, WEEX prices, or live fills. No compounding. No untouched holdout after inspecting candidates. No proof of profitability.
- Spot 24h quote volume snapshot: TAO 8.397m, FET 5.671m, INJ 4.480m, SEI 3.414m, RENDER 2.919m, WIF 1.382m USDT. RENDER/WIF not replayed.

## V4 recent results
Net USDT per independent modeled 1000 wallet, trade count in parentheses, PF where available.
| Coin | Policy | Earlier base | Later base | Earlier stressed | Later stressed |
|---|---|---:|---:|---:|---:|
| TAO | Trend SHORT | -5.2232 (23) | -5.7921 (8) | -2.6261 (9) | -6.0733 (5) |
| TAO | Sweep SHORT | +5.1079 (6) | -2.1445 (5) | 0 (0) | 0 (0) |
| FET | Trend SHORT | -8.6729 (31) | +0.2691 (17) | -8.7790 (16) | +0.6835 (11) |
| FET | Sweep SHORT | +4.9662 (7) | +0.5604 (2) | +1.8341 (6) | +1.4790 (1) |
| INJ | Trend SHORT | -7.8503 (18) | +7.1300 (13) | -5.2369 (15) | +6.0961 (11) |
| INJ | Sweep SHORT | -3.5321 (8) | +1.3085 (5) | -6.1269 (6) | -0.0432 (4) |
| SEI | Trend SHORT | -2.6755 (24) | -0.3412 (9) | -0.8853 (12) | -3.3931 (3) |
| SEI | Sweep SHORT | +2.9687 (4) | +0.4389 (2) | +1.4168 (1) | 0 (0) |

## Older candidate recheck
| Period start UTC | INJ trend base / stress (n) | FET sweep base / stress (n) |
|---|---|---|
| May 25 | -7.9859 (30) / -14.2883 (22) | +0.0694 (5) / +1.5755 (3) |
| Jul 5 | -2.1180 (7) / -2.1133 (2) | 0 (0) / 0 (0) |
| Aug 16 | +3.6301 (9) / +1.0846 (6) | -0.3011 (5) / +0.4103 (4) |

INJ trend across both datasets 77 base exits, net -7.1941; 56 stressed exits, -14.4578. FET sweep 19 base exits +5.2949, 14 stressed exits +5.2989; stressed sample differs, only 1 recent stressed exit. FET sample insufficient, does not justify enabling new V4 entries.

## V5 both directions
| Coin | Earlier base | Later base | Earlier stressed | Later stressed |
|---|---:|---:|---:|---:|
| TAO | +2.0884 (19), PF1.161 | +5.7488 (10), PF2.233 | -2.0107 (19), PF0.860 | +4.9842 (10), PF2.054 |
| FET | -4.3061 (26), PF0.785 | +4.0906 (12), PF1.568 | -4.0831 (25), PF0.785 | +3.4672 (12), PF1.482 |
| INJ | -8.2030 (18), PF0.486 | -8.4559 (11), PF0.217 | -8.7024 (18), PF0.459 | -8.5899 (11), PF0.205 |
| SEI | -2.3519 (27), PF0.877 | +0.4720 (8), PF1.093 | -4.0890 (24), PF0.778 | -2.8792 (8), PF0.546 |

Later TAO/FET entries all SHORT, early mix includes LONG. Test a predeclared SHORT-only hypothesis on different historical periods before separate forward experiment. No blanket reversal or LONG re-enable. No coin meets robust multi-period qualification here.

## Decision
Retain active V4 and V5 universes. Prioritize FET sweep and TAO V5 as candidates for more research / non-executing signal observation; INJ trend inconsistent, SEI unqualified. More markets would not necessarily increase fills under portfolio concentration limits. Existing production deployment current-price feature succeeded, 28/28 V4 scans current, 3 saved winners, 1 V4 open, 2 V5 open; all hypothetical tests separate from those saved positions. Expired SHORT research currently 11 compared, base +0.727718, stress -0.313963; do not loosen portfolio or cost gates indiscriminately. No real orders.
