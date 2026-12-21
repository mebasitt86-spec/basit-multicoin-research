# Gold creator research: batch 2 (2026-12-21)

Research only; no production deployment or orders. The eight additional videos below were reviewed using their native Hindi auto-captions, not as verified visual fill records. Coverage becomes 20 of 461 public catalog items, plus a previously reviewed separate Gautam lesson. The research is our explicit interpretation, not the creators' exact discretionary strategies.

| Lesson | Independently paraphrased takeaways and caption time ranges |
|---|---|
| [Stock Learners: Find Reversals](https://www.youtube.com/watch?v=b6u590ohHfo) | 06:24–08:35, 09:18–10:40: compare unusually deep pullbacks against earlier corrections, then observe failed continuation, expansion and a later opposing close. Avoid premature reversal calls. |
| [Stock Learners: Draw Levels](https://www.youtube.com/watch?v=fUKhwqOIggo) | 07:55–10:36, 10:53–13:11, 14:24–15:42, 18:12–19:46: prioritize untraversed and recent reaction levels; cluster nearby levels and distinguish major/minor levels; target the next opposing structural area, not invented levels. A level is not an entry without a reaction. |
| [Stock Learners: Breakout Trading](https://www.youtube.com/watch?v=08mQdMmAMT4) | 04:19–05:56, 10:11–12:55, 15:45–18:26: fast breakthroughs may slip or miss fills; distinguish ranges from established trends, then wait for a pullback/continuation rather than chasing the first break. |
| [Stock Learners: Stoploss](https://www.youtube.com/watch?v=JamQt4SpX6A) | 02:53–07:48, 08:02–12:19: stop placement belongs to market structure and instrument volatility; journal stop-outs that later reverse, compare delayed structural trailing versus premature breakeven; manage partial exits with an initial protective stop. |
| [The Trade Room: Capture Big Moves](https://www.youtube.com/watch?v=CeHFDebhZwA) | 04:55–07:30, 13:00–18:40, 19:00–24:30: refuse insufficient room, skip the chase after three directional candles; wait for retest; separate countertrend from aligned moves; acknowledge slippage. |
| [The Trade Room: Small Stop Loss](https://www.youtube.com/watch?v=DsZ0mYyQXec) | 00:15–01:25, 02:20–07:30, 08:00–09:40: M15 buyer/seller context, M1 trigger and structural stop; move stop nearer break-even only after prior high/low is broken, not immediately. |
| [The Trade Room: Risk/Reward](https://www.youtube.com/watch?v=zpFH6GhsBR8) | 01:30–12:00, 12:30–17:45, 19:00–25:50: exit invalidated trades, don't add to losses, watch for opposite close and impulse exhaustion; wait for renewed pullback. |
| [The Trade Room: Master Scalping EP2](https://www.youtube.com/watch?v=XurmC12Wp08) | 01:00–02:40, 06:00–10:30, 11:00–14:45: reject stacked overlapping candles and crowded levels; wait for open space and confirmation; weak instrument response and profit giveback are diagnostics, not guaranteed signals. |

## New cost evidence

The [official contract endpoint](https://api.bitget.com/api/v2/mix/market/contracts?productType=USDT-FUTURES&symbol=XAUUSDT) returned maker .02%, taker .06%, 4h funding interval and two price decimals. Public rates are not a verified user-specific account price. Prior 5bps fee was slightly optimistic for two marketable fills. At the original 0.2% stop cap and nominal 2R, the existing exact cost model with 6bps fee and 3bps estimated exit execution yields approximately 0.71 net reward/risk; at 7bps execution, about 0.54. Reaching the existing net 1.3 floor would require a structural stop about 0.49% normal / 0.62% stress at fixed 2R, not a recommendation to widen stops. Keep venue/account fees, funding and actual executable spread distinct.

## First new candidate: available room to opposing level

Both educators described trade room to the nearest opposing level. We independently defined a closed 15-minute three-bar pivot confirmed only when the right bar closes. Levels are invalidated after price touches them or missing data interrupt the observed path; expire after two days. Use only levels known at the setup close. Require nearest opposing untraversed level to exceed modeled first target by a one-tick buffer; absent level is a reject, not infinite room. The entry/stop model and 1.3 cost-adjusted reward floor remain unchanged. 4R exploratory fixed first target, 0.35% stop cap, actual standard 6bps taker fee, 3/7bps estimated execution; no funding or fill guarantees. Both arms use the same settings other than room gate.

This experiment uses only 20,160 original early/training bars Nov 30–Dec 13. All eight hypotheses were tested (multiple comparisons). Neither later original holdout nor new forward data have been used to choose this candidate. Results below are exploratory, not a validation.

| EMA9/15 research arm | Normal closed / net R | Stress closed / net R |
|---|---:|---:|
| Without opposing level gate | 25 / -9.551 | 23 / -13.090 |
| With opposing level gate | 3 / +5.560 | 3 / +2.482 |

Three trades are not statistically credible. The reclaim arm also had superficially positive results (2 normal / +0.872R and 1 stress / +1.571R), too small for promotion. No strategy qualifies. The new independent code passes four causal level tests and eight existing research tests. Preserve main unchanged. A credible next test must freeze specifications, use unseen forward observations, retain transaction costs and assess enough trades, then compare candidate vs matched baseline. Do not optimize using the seen sample.

Second historical archive check (before batch 2): November exact Bitget contract, 40,730 disjoint bars Nov 1–29, 1,030 absent bars; 960 Nov 30 overlap prices matched exactly, zero duplicates in archive. Frozen previous 60 scenarios still failed after costs, so total tested original bars = 70,970. File of full results is separate. Do not add overlapping training bars to total.

Next evidence to investigate: candle overlap/efficiency versus trend, extreme pullback relative to prior corrective moves, delayed favorable structural trail vs static stop, MAE/MFE and post-stop outcome logging. Do not copy high leverage, adds to positions or self-reported profit claims.
