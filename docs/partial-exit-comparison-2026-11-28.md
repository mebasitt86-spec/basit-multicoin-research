# Fixed versus scaled V4 SHORT exits — 2026-11-28

Research only; no production entry or exit changes. Four postselected symbols UNI FIL AAVE ICP, 3,000 consecutive completed 30m Binance Spot candles each, 2026-09-27 01:30 UTC to 2026-11-28 13:30 UTC exclusive. Chronological split 2026-11-06 16:30 UTC; 170-bar warmup. Exact V4 trend-reclaim SHORT signal, next-open estimated fill, same fee-aware sizing (1000 USDT independent seed, .15% risk, 5% exposure), fixed target net-R >=1.30 admission, 1.7 ATR stop, 3.1 ATR fixed TP, 32 bars maximum. Partial 30/30/40 at .5/1/1.823529R, remaining leg fee-adjusted break-even after TP2 effective next bar, stop-first, adverse gaps. 10bps fee each side, 5+3bps slip/half-spread baseline (36bps round trip); 10+9 stressed (58bps). Both policies must exit before next paired entry, so comparable entries but not independent trade-frequency or portfolio simulation. Higher costs also alter admission sample. No funding/borrow, depth, real fills or proven profit. Recent performance selected symbols; not untouched holdout.

| Period | Matched | Fixed net | Partial net | Fixed PF | Partial PF | Fixed wins | Partial wins | Fixed DD | Partial DD |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Earlier base | 69 | -1.499 | -10.023 | .957 | .639 | 30 | 33 | 12.250 | 11.036 |
| Later base | 54 | 15.003 | 7.248 | 1.603 | 1.396 | 31 | 37 | 5.079 | 3.761 |
| Earlier stress | 22 | -4.480 | -7.079 | .685 | .372 | 9 | 10 | 8.865 | 8.386 |
| Later stress | 33 | 3.232 | -1.176 | 1.156 | .927 | 16 | 19 | 5.001 | 6.339 |

Later base fixed/partial net: UNI 4.694/1.066; FIL 2.372/1.540; AAVE 6.091/3.878; ICP 1.846/.765. Later stressed fixed/partial: UNI .320/-.925; FIL -.224/-.862; AAVE .447/-.513; ICP 2.689/1.124. Conclusion: reject scaled exit as replacement, retain live fixed policy, no change to open UNI. Paired cumulative drawdown is on ordered signal rows, not mark-to-market portfolio drawdown. 
