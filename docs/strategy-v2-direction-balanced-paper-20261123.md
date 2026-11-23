# Direction-balanced PAPER strategy admission v2 — 23 Nov 2026

## Why introduced
At 2026-11-23 11:17 UTC the saved paper audit showed 9 open crypto positions across independent ORIGINAL and Challenger engines, **8 LONG and 1 SHORT**, while ORIGINAL saved P&L was −143.255 USDT and Challenger net across 107 closed was −9.03 USDT (PF 0.926). The per-engine maximum of 5 positions did not control simultaneous same-side concentration. These are independent 1,000-USDT simulated ledgers, not one actual funded account. This does not prove concentration alone caused historical losses.

## Strategy admission change (NEW PAPER entries only)
- Keep **at most 5 open positions per engine**.
- NEW: at most **3 simultaneous LONGs**, or **3 simultaneous SHORTs**, within each independent crypto engine.
- A valid opposite-direction setup can still open if total and side capacity permits; never reverse a signal just to balance the book.
- No forced exits or changes to existing positions; risk exits still operate, even when older saved positions exceed the new cap.
- Ranking and preview show ENGINE_LONG_CONCENTRATION_LIMIT or ENGINE_SHORT_CONCENTRATION_LIMIT.
- Recheck inside serialized Original and Challenger saves to avoid parallel-entry races.
- Exclude retired SUI/NIGHT, and do not alter XAU/XAG separate ledgers.
- No changes to saved trade history, profiles, stops, TP, Telegram credentials, or real orders. Fresh quotes, observed executable-side price, depth, fees and slippage still required.

## Limitations
This is **risk concentration control**, not a guaranteed profitable model. It can also block some winners. Review new forward trade cohorts and skipped signals before recommending any further strategy promotion. Do not optimize on historical losses alone.