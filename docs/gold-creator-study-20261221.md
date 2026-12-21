# Gold one-minute creator research — 2026-12-21
**Research only. No orders, no changes to active V4, no automatic promotion.**

## Scope and provenance

Basit asked to learn deeply from Stock Learners (Gautam Jha) and The Trade Room (Mayank Raj) and apply useful ideas to the existing paper system. These are educational channels. Their public channel catalogs list 306 and 155 items respectively (461 distinct public video, live-stream and Short IDs cataloged); not all videos, shorts, or long gold livestreams have accessible captions. We reviewed available rule-level teaching and catalog metadata; this does not assert comprehensive viewing or verified profit records. The experimental algorithms are our explicit interpretations, not the creators' exact discretionary strategies.

| Creator / lesson | Public evidence | Objective research interpretation |
|---|---|---|
| Stock Learners, [beginner scalping](https://www.youtube.com/watch?v=wI9b968AvW8), 09:14–14:37 | [Timestamped Hindi transcript](https://summ.site/en-GB/summary/best-trading-strategy-for-beginners-scalping) | Previous complete daily high/low, reversed M1 candle beyond boundary, following break, candle stop; cap daily attempts; partial profit and runner. |
| Stock Learners, [Pin Point Entry](https://www.youtube.com/watch?v=oaCeTzsT_SY), 01:00–02:30 and 05:30–07:43 | Public Hindi captions reviewed | Combine nearby levels and prior candle sequence with repeated rejection and a directional break; one named candle alone is not sufficient. |
| Stock Learners, [Trap Trading Masterclass](https://www.youtube.com/watch?v=XHOxOGlaAKw), 06:38–09:31 and 13:37–14:23 | [Timestamped secondary summary](https://videohighlight.com/v/XHOxOGlaAKw) | Break/reclaim of prior structure, wait for confirmation; OHLC levels are liquidity proxies, not observed orders. |
| Stock Learners, [Ultimate Trade](https://youtu.be/CcTMfNEBbyg), 04:33–09:55 and 10:18–16:18 | Public Hindi captions reviewed | Higher-timeframe levels, impulse exhaustion, structure change before M1 entry, 4h target ladder/trailing, possible multi-asset context. No causal gold-leading claim or profit assertion is verified. |
| Stock Learners, [Pro Level Risk](https://youtu.be/OVs1Tj2y4Eg), 10:15–13:29 and 14:20–15:38 | Public Hindi captions reviewed | Per-trade and daily risk budgets, costs, no forced trade count, partial exits. Do not raise our existing risk to his example percentages. |
| Stock Learners, [Event Level Trading](https://www.youtube.com/watch?v=ZuRCCl7i2ZU), 04:32–05:55 | [Timestamped secondary summary](https://videohighlight.com/v/ZuRCCl7i2ZU) | Avoid repeated impulsive entries; compare fixed-risk partial-exit and runner variants. |
| Gautam Jha's separate personal channel, [candle psychology](https://www.youtube.com/watch?v=BBQixPfzoeQ), 00:20–00:34, 01:05–01:27, 04:50–04:58 and 07:06–07:43 | [Auto-caption transcript](https://yoututranscript.com/transcript/BBQixPfzoeQ) | Directional candle break and retracement, body/wick context, structural invalidation; avoid assuming candle shape guarantees a reversal. |
| The Trade Room, [9/15 EMA scalping](https://youtu.be/RMwUsnJB40c), 03:08–12:51 | [Transcript](https://pickscribe.com/fr/v/RMwUsnJB40c) | Directional EMA slope, avoid flat averages; pullback, reclaim and strong rejection candles, structural stop and 2R. Original lesson uses index options, not gold. |
| The Trade Room, [Candlestick Psychology EP3](https://youtu.be/iCbM5VL5zMg), 05:14–08:44 and 24:40–38:18 | Public Hindi captions reviewed | M15 location, M5 confirmation, M1 execution; distinct range-edge and trend-pullback setups; reject indecision alone; 15-minute scalp duration scenario tested. |
| The Trade Room, [Risk Management EP2](https://youtu.be/VmOVGTeIrdI), 08:17–10:19 and 13:12–14:24 | Public Hindi captions reviewed | Size from predefined monetary risk and structural stop, account for streaks, maintain tighter existing caps. |
| The Trade Room, [Beginner to Advance EP1](https://youtu.be/TU88i946Bgw), 39:52–59:02 | [Timestamped secondary summary](https://videohighlight.com/v/TU88i946Bgw) | Higher-timeframe bias, support/resistance touches, candle confirmation, limited daily trades and journaling. |
| The Trade Room, [15 December gold livestream](https://www.youtube.com/watch?v=7ZA2RdyOh28), 03:01–03:48, 11:45–12:35, 45:28–48:25, 69:00–71:00 and 95:00–106:00 | Public captions reviewed; visual trades and displayed balances not independently verified | Daily trend, approximately 60% retracement with rejection, wait for closed 5m breakdown, use zone context, trail only after favorable structural confirms, recognize failed breaks and avoid forced entries; unrealized gains may reverse. Do not copy leverage, position adds, or claimed balances. |
| The Trade Room, [Master Scalping](https://youtu.be/Vw1zn3GkCxs), 00:35–01:10 and 03:27–06:05 | [Partial Hindi transcript](https://sozai.app/transcript/master-scalping-accept-your-loss-mayank-raj-transcript/) | Failed higher-timeframe break; wait for closed 5m confirmation, then M1 retest. Exit invalid setups, avoid revenge trading. |

Both channels provide gold livestreams. One gold stream was caption-reviewed; complete source video and visual demonstrations were not verified for every stream. See the separate 461-item inventory CSV for individual coverage status. A published independent [two-line strategy test](https://realshyt.com/proof/gautam-jha-stock-learners-two-line-strategy-backtest) reported that the claimed large risk/reward hit rate did not reproduce under its stated methods. That test is not our Bitget evidence, and the creator's actual discretionary results are not established.

## Implementation and safeguards

Run `GOLD_AUDIT_END_UTC=2026-12-21 node scripts/gold-daily-liquidity-audit.mjs` (or omit the date for the latest 21 completed UTC days). This uses the [Bitget public market candle endpoint](https://www.bitget.com/docs/catalog/market/market-data) for the actual XAUUSDT USDT perpetual instrument, not broker XAUUSD. No credentials are used. Historical candles are not executable quotes.

- Eight hypotheses: two-line reversal; sweep/reclaim; directional EMA9/15 zone with closed 5m confirmation; failed 15m breakout / closed 5m confirmation / 1m retest; daily extreme + closed 5m structure break + 1m retest with the original sweep stop; two consecutive contextual rejection candles at a previous-day extreme with subsequent break; sideways 15m repeated range-edge touches with 5m rejection and M1 retest; completed daily trend and a 15m impulse followed by an approximately 55–65% pullback and closed confirmation.
- No future bars for strategy signals. One-minute trigger uses the next candle, conservative stop-first for ambiguous intrabar OHLC, no imaginary fill during missing history. Incomplete sessions excluded. No cross-market substitution.
- Risk normalized to R. Maximum three trades per session and two full-stop losses. 0.2% stop cap, 2R target and partial 4R runner (structural swing targets are discretionary and not replicated). Additional explicitly exploratory 4R/6R wider-stop version (0.35% cap). For EMA/failed-breakout versions, full exit at fixed target. These cutoffs are ours.
- Current paper model's 5 bps fee per side, plus modeled 3 bps normal or 7 bps stress execution cost per side. Compare frictionless, diagnostic without minimum net-R rejection, cost-gated normal and stress. The ungated diagnostic is never a proposal to remove the actual risk guard.
- Chronological 70/30 session split. No parameter selection on the holdout; the small samples do not qualify as an edge. No funding model or true tick/depth history. Stops can suffer gaps, included conservatively. Zero qualifying trades can be a legitimate output.

## First real data run

30,240 one-minute bars (21 complete UTC days), 2026-11-30 through 2026-12-20, fetched in 31 public API requests without errors. 20 evaluated sessions. All 2R variants with cost-adjusted minimum 1.3R and 0.2% maximum stop rejected every entry, which also follows from the unfavorable cost-to-stop arithmetic at these assumptions; it is not a win-rate estimate.

Holdout outcomes in units of modeled initial risk (R). The cost diagnostic removes only the research cost floor to measure outcomes, not a trading recommendation.

| Hypothesis | Normal cost diagnostic, n / net R | 4R wider-stop normal, n / net R | 4R wider-stop stress, n / net R |
|---|---:|---:|---:|
| Two-line | 12 / -9.36 | 6 / -6.00 | 7 / -7.00 |
| Reclaim | 6 / -4.80 | 4 / -4.00 | 4 / -4.00 |
| EMA zone | 13 / -8.37 | 12 / -7.43 | 12 / -7.90 |
| Failed breakout | 8 / -0.98 | 1 / +1.34 | 1 / +1.12 |
| Daily structure | 2 / -0.70 | 3 / -0.68 | 3 / -1.07 |
| Two-wick rejection sequence | 5 / -3.83 | 1 / -1.00 | 1 / -1.00 |
| Range edge | 3 / -1.62 | 3 / -1.57 | 3 / -1.93 |
| Daily impulse pullback | 6 / -4.82 | 4 / -4.00 | 4 / -4.00 |

The duration-matched 15-minute hold variants also failed: for failed-breakout the one previously positive holdout became -0.69R normal / -0.77R stress. All other duration tests were negative. The failed-breakout wider-stop candidate also had negative training outcomes (-2.06R normal and -7.15R stress). One winning holdout trade is not statistically adequate. The two-line and EMA setups did not withstand these costs in this sample. **None qualifies.** Keep active V4 and existing 1-minute, 5-minute and metals paper strategies separate. The valuable lessons are market context, confirmed closed-candle triggers, structural invalidation, and measured cost-aware testing, not chasing trade count or copying promotional return claims.

## Next review

Collect longer and new forward sample before promotion. Direct checks 35, 60 and 90 days back returned no XAUUSDT data from both Bitget endpoints; don't substitute another venue's candles and imply comparability. More history could be assessed via a verified official archive if available. Historical news window data were not verified, so the research does not model news exclusion; don't copy pre-release leveraged trading. Compare enough held-out and forward observations, net expectancy, profit factor, adverse fills, data availability, and drawdown. Do not loosen cost protections or activate real orders to achieve a trade count. The inventory coverage is exhaustive only at the metadata level, not full content. Continue public lesson review by actual transcript availability and label inaccessible streams and subjective chart interpretation. A source may teach useful ideas without independently proven profitability.

