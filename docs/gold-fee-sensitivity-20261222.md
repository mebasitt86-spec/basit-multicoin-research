# XAU fee sensitivity — 2026-12-22 (research only)

## Question
Why do gold signals not become actual paper entries? Current source `src/bitget-gold-paper.js` uses 10 bps fee per side, 8 bps ordinary exit and 19 bps stressed exit. Bitget's [official metals FAQ](https://www.bitget.com/support/articles/12560603885062) lists 6 bps standard taker and 2 bps maker; actual account fees and funding are unverified. Test 6 bps taker as a hypothetical ordinary assumption while retaining 10 bps stressed fees, then 6/6 as optimistic sensitivity. Never assume maker fills or change production.

## Reproduction
`node research/gold-fee-sensitivity-20261222/fee-audit.mjs /path/to/cache.json`.
Prior verified 30,240 contiguous Bitget XAU 1m rows Nov30 00:00 UTC through Dec21 00:00 exclusive; SHA256 badbd3380ea97dd2302c08e7a7a1346a83b2137cd046ca428a253f984fab17d6. Cache format {rows:[{t,o,h,l,c},...]}. Existing signal function, rolling 99 closed bars, 30m/1h aggregation, unchanged 1.7 ATR stop, 3.1 ATR target and 1.3 ordinary/1.0 stressed net reference R gates. Next-minute open with common 8bps adverse entry, adverse exit 8/19bps, stop first including gaps, max eight hours. Signal outcomes independent and potentially overlap, not a wallet/equity backtest; omit book depth, contract rounding, actual funding, quotes and execution. 5bps adverse funding per 4h boundary is additional sensitivity, not actual funding. Earlier/later chronological split Dec14 00:00 UTC. Data previously used in other research: later split is descriptive, NOT pristine out-of-sample.

| Timeframe/segment | Signals | Current 10/10 admitted | 6/10 admitted | 6/6 admitted | 6/10 stressed cumulative R | 6/10 stress less 5bps per funding boundary |
|---|---:|---:|---:|---:|---:|---:|
|30m earlier|77|0|5|8|4.0373|3.7246|
|30m later|59|0|0|0|0|0|
|1h earlier|38|6|21|21|1.2452|-0.0015|
|1h later|31|0|0|0|0|0|

All admitted rows completed; earlier H1 current stressed R +2.9530; 6/10 variant +1.2452 despite 3.5x admissions, effectively flat under 5bps funding sensitivity. Earlier 30m 6/10 five favorable outcomes (2 target, 3 time), insufficient and not independent. No later candidate qualifies even with optimistic fee assumption, so no present justification for weakening admission or claiming profit.

## Current forward evidence
19:58 Saudi: 15 gold 30m source signals, 8 H1, zero actual entries; enabled/fresh. All five gold V2 forward shared cases expired, each had positive counts for cost and chase rejections. Four had five-minute structure confirmed; the 16:00 Saudi case achieved 4 confirmation-ready observations but remained too far from reference/cost. Latest 19:30 source signal net .90147R/stress .68587R. 20:00 30m closed candle processed 4.163s, NO_SIGNAL. Other engines: fast research 345 signals/341 cost rejects/3 busy/1 pending/0 settled; structural research 21 signals/14 rejects/7 paired closed, -.772649 normal / -1.078613 stress; extended 2 rejected. Paper profiles current. No trades forced.

## Decision
Keep primary gold and all existing risk/fees unchanged. Freeze this fee sensitivity for a fresh forward window, test causal structural room and full costs separately. No promotion, no strategy deploy, no real orders, no ledger edits.
