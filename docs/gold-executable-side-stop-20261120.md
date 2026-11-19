# Gold XAUUSDT paper stop/target exit trigger correction — 20 Nov 2026

The isolated gold sweep challenger observed Futures best bid, ask and mark. Previously its `tick()` method decided STOP and TARGET touches using mark price, even though LONG simulated exits were priced from BID and SHORT simulated exits from ASK. In a spread expansion, a saved stop could be executable-side touched without a mark touch, leaving the paper position open incorrectly.

The new rule applies the **same observed executable side to both trigger and modeled exit**:
- LONG stop/target: use the current fresh BID quote.
- SHORT stop/target: use the current fresh ASK quote.
- Trailing activation and ATR offset use the same realized-side observed quote; a favorable mark cannot independently arm a trail.
- Observed mark is retained as context, not used as an executable price.
- A triggered simulated exit records trigger side, quote and mark, while retaining existing 0.025% adverse fill slippage and 0.05% modeled exit fee. Wide spreads do not suppress existing stops; they still prevent new entries and trail tightening.
- Missing/old/bad data still blocks simulated exits; funding, liquidation and broker fills remain unmodeled.
- This change does not recalculate or delete historical trades, does not change the Gold ORIGINAL ledger or silver ledger, and does not enable real orders.

Unit tests assert bid/ask-triggered LONG/SHORT stops with mark diverging, target-side correctness, and no trailing on an isolated favorable mark. The effects on *profitability are unverified* and can increase recorded paper losses by closing risk sooner.