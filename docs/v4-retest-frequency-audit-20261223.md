# V4 retest frequency audit — 23 December 2026
Research only; not an order instruction. Production baseline 342b355aa4958de4ef83b971e9dcf200ff488dff. Runtime decision period: 21 Dec 08:08 to 23 Dec 08:08 UTC (96 successive 30-min closes, 31 markets). 2,976 unique decisions; every boundary has all 31. Decisions: no setup 1,759; volume/volatility 1,004; initial short waiting retest 94; retest failed 88; confirmed retest 16; raw long 15. 83 failures and 15 confirmations had detailed diagnostics (earlier logs lack it); do not reconstruct the six missing records. There are 27 isolated single-check failures, of which 26 mature at the 08:00 UTC close. The 16 non-bearish near misses include one unmatured APT.

## One-variable gate audit
Download official Binance spot 30m OHLC from the same endpoint as production market.js. All 42 sampled diagnostic candles matched exact logged OHLC; 41 mature/one pending. Synthetic next-open, six complete candles, stop first, fixed 1.7 ATR stop/3.1 ATR target using logged retest-candle ATR percentage times close. This matches the standardized blocked-outcome model, not production anchored entries, 32-bar max hold, historical quotes, portfolio capacity or brokerage fills. $1,000 isolated reference book, 0.15% risk, 5% exposure cap, 10% reserve; 10bp fee each side; normal 8bp total modeled execution offset per side, stress 19bp. Overlapping observations are not independent. All outcomes after modeled fees/slip; USDT totals are not portfolio PnL.

| Group | Mature / total | Normal net | Stress net | Stress wins | Stress targets |
|---|---:|---:|---:|---:|---:|
| Confirmed retests (diagnostic cohort) | 15/15 | -1.862205 | -3.183569 | 3 | 2 |
| Candle bearish check only failed | 15/16 | -6.069818 | -7.524010 | 3 | 0 |
| Level not reached only | 7/7 | -0.283847 | -1.389621 | 3 | 0 |
| Close too far from level only | 3/3 | -0.668809 | -0.999986 | 0 | 0 |
| Retest volume only | 1/1 | +0.221831 | +0.126820 | 1 | 0 |
| All isolated misses | 26/27 | -6.800644 | -9.786797 | 7 | 0 |

Conclusion: removing the bearish requirement, reach requirement or price-distance requirement is not supported; single volume-only result is not evidence of edge. Even confirmed synthetic cases are negative here, which motivates studying better structural selectivity, not adding unqualified trades. Primary actual ledger remains separate: 8 saved closes +3.276358 net, sample inadequate; do not combine with this study. No rules, ledgers, deployment or orders changed.

Reproducible script, reduced diagnostic log evidence and outcome rows: scripts/v4-retest-frequency-20261223/. Pending APT must not be scored before six completed bars. Freeze single-check strata, exact six-bar model and costs; revisit on a nonoverlapping 7-full-UTC-day sample Dec24–30 inclusive (after Dec31 03:00 UTC for six-bar maturity), with coverage checks and no promotion/retuning. Earlier cases are exploratory only; one favorable or adverse group is not proof of predictive performance.
