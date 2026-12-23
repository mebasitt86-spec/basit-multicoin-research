# Dec 23 overnight execution review (paper only)

Observation: 2026-12-22 18:00 UTC to 2026-12-23 06:00 UTC (21:00–09:00 Riyadh). Snapshot at 09:12 Riyadh. No order routing or strategy promotion.

## Primary V4
Railway ACTIVE_V4_CANDLE_DECISION: 744 unique coin/candle rows, 24 consecutive 30-minute bars × 31 markets; zero missing/duplicate rows.
- 449 no trend reclaim/sweep setup.
- 284 volume/volatility gate: 267 low-volume flags, 19 oversized-range flags (overlap permitted).
- 2 raw trend short setups (NIGHT and APT), 9 wait-level-retest observations. No confirmed effective signal in this period. Seven retest failures had a non-bearish candle, only one had a failed volume check; flags overlap.
- No saved entries since prior XRP, 8 retained exits (4 wins, 4 losses), +3.276358 USDT after modeled costs. Small sample; not profitability proof.
- 31/31 candles current; zero pending/open at snapshot. No scanner outage.

## Bitget XAU
30m: 25 distinct close decisions including 21:00 Riyadh boundary and 09:00 endpoint; 21 no setup, 4 cost rejections. Net/stress R respectively .6260/.3944, .6516/.4207, .6424/.4113, .6444/.4133.
H1: 13 distinct close decisions including both endpoints; 9 no setup, 4 cost rejections: 1.0121/.8085, .8901/.6734, .9000/.6843, .9074/.6923. Neither timeframe qualified under unchanged 1.3 ordinary / 1.0 stressed floor. No saved entry; quote and instrument fresh. Current retained signal counts 20/13. Shared entry study 36 completed opportunities, not actual fills; recent gold 5m structure sometimes confirmed, but price/flow/chase/cost veto remains. Historical book sample age at report time must not be confused with quote age at confirmation.

## Independent 1m
45 closed, 1 open BTC paper position, derived retained net -4.116983 USDT at snapshot, 13 full sampled excursion records. Recent accepted revised trigger ages 7.504s (BNB), 8.342s (DOGE), 3.206s (BTC), 5.669s (BTC), all within the new 10s requirement. Correct freshness is not proof of edge; do not promote.
Source snapshot marked positions with a valid *price* even if side-specific displayed quantity was insufficient; this disagreed with actual paper exit and excursion requirements. Fix makes such positions visibly unpriced, exposes marked/unpriced counts and integrity-specific performance cohorts, and preserves old entry revision and ledger records. No price, size, risk or signal rule changed. No inferred historical revision tags.

Other engines at 09:09: V11 8/8 current zero positions/trades; silver fresh zero trades; BTC futures one retained close +.988191, ready, flat; Spot5 intentionally paused after 3 losses; 31/31 Watch lab flat with risk pause. No missing metals recovery logs observed. No pooling independent virtual wallets. 
