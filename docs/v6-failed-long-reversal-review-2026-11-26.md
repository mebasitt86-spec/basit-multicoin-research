# V6 failed LONG reversal — reproducible historical audit (26 Nov 2026)

**Verdict: not qualified. Do not activate, auto-reverse, or import historical exits into the active paper ledger.**

**Evidence:** [GitHub Actions run #45771624244](https://github.com/mebasitt86-spec/basit-multicoin-research/actions/runs/45771624244), from [V6 research pull request #63](https://github.com/mebasitt86-spec/basit-multicoin-research/pull/63).

## Study design

- 28 Binance Spot USDT markets, each with 3,000 contiguous, completed **30m** candles. Missing: **0**.
- The previously blocked V4 LONG-pattern signal is the source event. A naïve control shorts at the next bar's OPEN. A selective candidate requires one independently completed bearish failure-confirmation bar and then enters at the following bar's OPEN.
- Same fixed predeclared risk and stop/target rules for both: 0.12% risk, 5% max exposure per independent 1,000 USDT hypothetical coin wallet; stop at least 1.5 ATR plus structural stop buffer; 2R target, max 24 bars held, conservative stop-first on ambiguous candles.
- Base costs per side: 10 bps fee, 5 bps slippage. Stress: 15 bps fee, 12 bps slippage. Real spread, market depth, borrow/funding and cross-coin portfolio contention are not modeled.
- Train 50%, review 25%, holdout 25%, chronological within each coin. These data have already been studied in prior V4 development, so this is **not** an untouched holdout.

## 28-market aggregate (USDT sum across 28 separate hypothetical wallets)

| Period | Confirmed failure SHORT | Blind flip SHORT |
|---|---:|---:|
| Train, simulated exits | 36 | 254 |
| Train net | -6.552 | -0.882 |
| Review, simulated exits | 17 | 117 |
| Review net | -0.732 | -14.470 |
| Holdout, simulated exits | 11 | 103 |
| Holdout net | 3.205 | 31.043 |
| Stressed holdout net | 2.647 | 10.820 |
| Historically qualified coins | 0 | 0 |

## Per-coin historical exits and net result

All values in USDT and **hypothetical**. The trade count shown is from each holdout cohort, not a live trade count.

| Coin | Confirmed train | Confirmed review | Confirmed holdout (trades / net) | Confirmed stress | Blind train | Blind review | Blind holdout (trades / net) | Blind stress |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| BTC | 0.816 | 0.000 | 0 / 0.000 | 0.000 | 0.000 | 0.000 | 2 / -0.135 | 0.361 |
| ETH | -0.541 | -0.513 | 0 / 0.000 | 0.000 | 0.304 | 0.872 | 4 / 0.270 | 0.148 |
| SOL | 0.860 | 0.000 | 2 / -1.445 | -0.885 | 0.370 | -0.400 | 5 / 2.220 | 1.122 |
| BNB | 0.000 | 0.000 | 0 / 0.000 | 0.000 | 0.000 | 0.677 | 3 / 1.905 | 0.000 |
| XRP | 0.000 | 0.000 | 1 / 1.042 | 0.000 | 0.984 | -1.794 | 8 / 2.422 | 1.480 |
| DOGE | 0.000 | 0.809 | 0 / 0.000 | 0.000 | 2.507 | 1.400 | 4 / 3.693 | 2.405 |
| ADA | 0.606 | -0.723 | 0 / 0.000 | 0.000 | -1.717 | 2.050 | 3 / 3.932 | 3.685 |
| LINK | 0.000 | 0.000 | 0 / 0.000 | 0.000 | -1.899 | -0.505 | 4 / 4.689 | 2.443 |
| AVAX | 1.122 | 0.469 | 1 / 1.183 | 1.170 | 2.204 | -0.777 | 3 / -0.361 | -0.616 |
| SUI | -1.588 | -0.738 | 1 / 1.477 | 1.397 | 2.234 | 2.078 | 2 / 2.739 | 2.564 |
| NIGHT | -2.399 | 0.000 | 1 / 2.025 | 1.815 | -0.064 | -1.921 | 13 / -3.631 | -6.698 |
| NEAR | -2.159 | 0.000 | 0 / 0.000 | 0.000 | -3.020 | -0.785 | 5 / 0.279 | -0.212 |
| UNI | 0.366 | 2.010 | 1 / 0.030 | -0.090 | -0.566 | -4.205 | 2 / 1.331 | 1.095 |
| AAVE | -2.535 | -1.729 | 0 / 0.000 | 0.000 | 0.571 | 0.851 | 5 / -1.202 | -1.697 |
| PEPE | 0.000 | 0.000 | 0 / 0.000 | 0.000 | -2.162 | -4.487 | 5 / 0.520 | 0.136 |
| TRX | 0.000 | 0.000 | 0 / 0.000 | 0.000 | 0.000 | 0.577 | 0 / 0.000 | 0.000 |
| LTC | -0.609 | 0.000 | 0 / 0.000 | 0.000 | -3.304 | 0.080 | 3 / -0.404 | -0.659 |
| BCH | -1.179 | 0.000 | 0 / 0.000 | 0.000 | -1.648 | -5.532 | 4 / 0.181 | -2.752 |
| XLM | 0.000 | 0.000 | 1 / -0.903 | -0.989 | 1.084 | 0.573 | 2 / 0.519 | 1.142 |
| HBAR | 0.843 | 0.000 | 0 / 0.000 | 0.000 | 3.634 | 0.656 | 0 / 0.000 | 0.000 |
| ETC | -0.373 | 0.000 | 1 / -0.801 | -0.887 | 2.376 | -1.249 | 3 / 0.981 | 1.525 |
| DOT | -1.330 | 0.000 | 0 / 0.000 | 0.000 | -2.213 | 1.291 | 3 / 2.330 | 2.082 |
| ATOM | -0.131 | 0.000 | 1 / -0.603 | 0.000 | 1.130 | -0.614 | 8 / 2.493 | -0.889 |
| FIL | 2.727 | -0.873 | 1 / 1.201 | 1.116 | -0.059 | 1.998 | 3 / 1.880 | 1.624 |
| ICP | 1.211 | -0.718 | 0 / 0.000 | 0.000 | 6.894 | -2.011 | 6 / 1.974 | 0.402 |
| SHIB | 0.000 | 1.204 | 0 / 0.000 | 0.000 | 0.531 | -0.441 | 2 / 2.567 | 2.398 |
| OP | -1.059 | 0.070 | 0 / 0.000 | 0.000 | -4.725 | -0.875 | 1 / -0.149 | -0.268 |
| ARB | -1.200 | 0.000 | 0 / 0.000 | 0.000 | -4.328 | -1.976 | 0 / 0.000 | 0.000 |

## Decision

Neither version shows consistent positive results across train, review and holdout. The confirmed candidate produced only 11 holdout exits over all 28 assets; some apparent winning coins had a *single* holdout trade. The blind-flip control has more observations but had a negative review period; its positive holdout is not independent evidence of profitability. Nothing qualifies for promotion.

Keep the current V4 new-entry defense and collect future observed-quote information. If evaluating a new version later, predeclare a fresh untouched time period, verify quote-to-quote exits, fee/spread/slippage sensitivity, coin-level concentration and a common funded portfolio with drawdown before any broader paper rollout.

**Integrity:** The V6 module is imported only by its independent research script/tests, not by the active engine, server or notifier. It created zero saved paper positions, zero real orders, and did not relabel or delete old trades.
