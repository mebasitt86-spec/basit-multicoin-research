# Fast-engine feasibility audit: 22 December 2026, 15:14 Arabia Standard Time

**Research only.** No real orders, no strategy deployment, no historical ledger changes. Source: Railway paper-dashboard private `FAST_RESEARCH_HEALTH` at 12:14:05 UTC; `STRUCTURAL_RESEARCH_HEALTH`, `EXTENDED_RESEARCH_HEALTH` at 12:13:35 UTC, and `V4_1M_PULLBACK_PAPER_HEALTH` at 12:14:35 UTC. Values are retained forward research cohorts, not funded trading.

| Engine | Raw signals | Rejected matched cases | Other cases | Closed matched cases |
|---|---:|---:|---|---:|
| Binance 5m | 191 | 190 | 1 pending | 0 |
| Binance 15m | 88 | 85 | 3 busy | 0 |
| Bitget metals 15m | 32 | 31 | 1 pending | 0 |
| All fast | 311 | 306 | 3 busy, 2 pending | 0 |
| Structural (separate) | 19 | 11 | 1 pending | 7 |
| Extended swing (separate) | 2 | 2 | 0 | 0 |

All 12 fast, 9 structural and 11 extended profiles current. 190/190 evaluated 5m cases failed stressed modeled net reward below stop risk, even before the 1.3R floor. Structural 7 pairs: normal -0.772649 USDT, stress -1.078613 USDT. Extended no closed sample. None qualifies.

## Exact fixed-ATR cost floor

Current fast model `src/fast-market-research.js`: 1.7 ATR stop, 3.1 ATR target, fee 10bps/side, 8bps normal or 19bps stressed slippage applied at entry and exit; minimum net reference reward/risk 1.3. The observed entry price already includes entry slippage, so use ATR / that price as input, match `sizeObservedPaperPosition` and `evaluatePaperEntryQuality`. At normalized entry 1, side s, ATR fraction a, exit slip l, fee f:

stopExit = (1 - s × 1.7a)(1 - sl)
targetExit = (1 + s × 3.1a)(1 - sl)

net R = [s(targetExit - 1) - f(1 + targetExit)] / [s(1 - stopExit) + f(1 + stopExit)]

Position quantity cancels. Derived thresholds:

| Costs | Long minimum ATR/entry | Short minimum ATR/entry |
|---|---:|---:|
| Normal 8bps slip | 0.724693% | 0.722501% |
| Stress 19bps slip | 1.010302% | 1.005438% |

At ATR/entry 0.25%, normal net R ≈0.70 and stress ≈0.47; at 0.50%, normal ≈1.12 and stress ≈0.94. These are mathematical admission boundaries, **not** probability, achievable targets, or recommendations. The candidate script invokes the production cost functions to reproduce the computation. It deliberately does not reclassify prior cases or use a lower fee to force entries. The research model is hypothetical next-open, no executable fills/borrow/funding/depth; even a cost pass is not proof of profitability.

## Forward strategy work

Use this as the prespecified diagnostic for the next cohort: keep the existing fast comparator intact, and report separately each profile's number of raw opportunities, normal cost pass, stress cost pass, paired matched outcome and busy/pending censor. The existing short 1m remains isolated and unqualified; first newly observed complete excursion ETH short (774 executable-side samples, max sampled net R -0.2791, min -1.0277, stop -0.133303 USDT), total 33 closed, 5 wins, 28 losses, -2.551732 USDT. Do not tune stops around one trade or require trades to occur. Re-evaluate the frozen structural-room test on at least 20 new settled trades as previously specified. Gold 1m creator rules have the separate frozen forward experiment after 7 full new days; do not use old sample for additional tuning.

**Decision:** no fast or structural strategy promoted. Improve visibility of actual admission/economics before considering any other change. Compare new independent opportunities by timeframe and fixed structure, after conservative costs. No changing volume, spread, fee, risk, expiry or target solely to increase count.
