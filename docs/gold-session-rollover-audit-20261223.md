# Gold previous-day high/low session boundary check — Dec23 2026

One overlooked ambiguity in Stock Learners' [7 June two-line education lesson](https://www.youtube.com/watch?v=wI9b968AvW8): previous-day chart levels depend on how the venue defines its daily bar. Our prior Bitget research used UTC. We tested a separate fixed New York 17:00 winter rollover proxy (22:00 UTC) to check sensitivity; no claim that creator's broker or Bitget uses this rollover. A published independent [two-line study](https://realshyt.com/proof/gautam-jha-stock-learners-two-line-strategy-backtest) also labels XAUUSD by a 17:00 New York session, surfacing this ambiguity. We did not independently verify that study's results or adopt its claims.

Use the same previously explored Bitget XAUUSDT M1 sample: 13 complete session-date labels Dec1–13 in each arm, 18,720 contiguous minutes (12 eligible after previous-day warmup). Shift timestamp by two hours for the winter NY arm to map 22:00 UTC to midnight with identical M1 order, restore timestamps in reported trades. Windows differ by 2 hours at edges, so this is not an exact matched-trade comparison. Use original independent two-line and reclaim variants, unchanged 4R whole target, .35% stop cap, 1.3 after-cost gate, 6bps fee and normal/stress 3/7bps estimated execution. No actual fills/funding.

| Arm | UTC normal / stress R | NY rollover normal / stress R |
|---|---:|---:|
| two-line | -6.456021 / -7.529735 (12/13 closes) | -9.000000 / -10.000000 (9/10 closes, no wins) |
| reclaim | -1.560276 / -0.701697 (9/10 closes) | +0.059215 / -2.100977 (10/11 closes) |

Neither variant is profitable under stressed costs with either boundary. No reason to substitute a broker-style day for the existing Bitget system. This is reused exploratory data and a small sample; the ordinary +.059R reclaim is effectively flat and its later subperiod negative. Keep active paper strategy, risk and current forward cohorts unchanged. Reproduce using `node run.js /path/to/verified-XAUUSDT-1m-cache.json` in script directory. No production changes.
