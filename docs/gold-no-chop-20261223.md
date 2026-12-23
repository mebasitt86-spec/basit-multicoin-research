# Gold research prototype: Trade Room-inspired directional no-chop filter (Dec23)

Separate research strategy, not the creator's exact discretionary system and no production orders. The Trade Room's [9/15 EMA lesson](https://www.youtube.com/watch?v=RMwUsnJB40c) concerns index options; [Candlestick Psychology EP3](https://www.youtube.com/watch?v=iCbM5VL5zMg) describes contextual M15/M5/M1 execution; [Master Scalping EP2](https://www.youtube.com/watch?v=XurmC12Wp08), reviewed from native Hindi captions, discusses overlapping candles, waiting for space and confirmation. We use these only as educational hypotheses, not verified returns. Stock Learners' contextual reactions and closed-candle confirmation remain part of the existing baseline.

## Rule
Keep the existing EMA9/15 M1 touch/reclaim, closed M5 trend alignment, directional body/rejection criteria and next-minute break confirmation. Add a single causal no-chop filter: last eight completed M15 close prices, signed net displacement divided by sum of absolute close-to-close changes. Require side-aligned efficiency >= 0.50. Missing minute resets history; no incomplete M15 or future candles. Fixed threshold chosen before the run, not optimized. No source claims this is the creator's exact formula.

## Evidence
20,160 contiguous Bitget XAUUSDT 1m candles (Nov30-Dec13 UTC), original previously explored training sample only. Baseline exactly reproduces prior results. Same one trade at a time, max 3 per UTC day, stop after 2 full stops, 0.35% structural stop cap, fixed 4R exploratory gross target, 1.3 minimum after-cost reward/risk, 6bps modeled taker fee each side, 3/7bps ordinary/stress estimated execution each side. Next-minute break modeled at trigger or adverse opening gap, stop-first ambiguity, no funding or broker fill claims.

| Model | Ordinary closes / net R | Stressed closes / net R |
|---|---:|---:|
| Existing EMA baseline | 25 / -9.551455 | 23 / -13.090048 |
| M15 no-chop gate | 17 / -4.017682 | 17 / -7.110807 |

Gate: 6 ordinary and 5 stressed wins, both halves negative. Ordinary mean R -0.2363 vs baseline -0.3821; stressed mean R -0.4183 vs baseline -0.5691. Improvement is only descriptive, still loss-making; altered day-attempt counts mean candidate counts are not directly comparable. Four focused causal tests passed. Data source is existing verified Bitget sample, public [Bitget candle API](https://www.bitget.com/api-doc/contract/market/Get-History-Candle-Data). No verified creator profitability or real-fill claim.

Decision: do not deploy an unprofitable strategy. Freeze rule and examine one future untouched 7-day UTC sample separately alongside the existing room gate, with unchanged costs and no parameter hunt. A small later sample is descriptive only.

Reproduce: from scripts/gold-no-chop-20261223, run `node --test test.js` and `node run.js /path/to/verified-XAUUSDT-1m-cache.json`. Input is JSON object {rows:[{t,o,h,l,c}...]} with chronological opening timestamps in milliseconds. Original run requires exact contiguous 14-day sample; for later equal-baseline tests pass GOLD_START_UTC and GOLD_END_UTC, and only use a fully verified contiguous sample.
