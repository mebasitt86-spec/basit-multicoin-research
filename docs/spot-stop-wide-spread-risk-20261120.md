# Paper STOP handling under wide quoted spread — 20 November 2026

## Problem found in the deployed code
`applySpotPaperExit` refuses any PAPER stop exit when observed bid/ask spread exceeds the standard gate (default 100 bps for Original; 25 bps for Challenger), **even when the stop was touched by a fresh executable-side quote and sufficient best bid/ask quantity is present**. This can leave a simulated losing position open while volatility/spreads expand.

## Change
- For fresh, symbol-matched, valid quote observations: honor touched **STOP** or armed trailing STOP even if quoted spread exceeds the usual entry/voluntary-target guard, provided the correct executable-side top-of-book quantity covers the full saved position.
- Use the actual observed bid for hypothetical LONG stop exits; observed ask for hypothetical SHORT stop exits, then apply the existing configured slippage and fee assumptions.
- Retain the spread guard for voluntary **TARGET** exits.
- Preserve stale quote block, symbol check, temporal check, and insufficient visible depth block. Never manufacture a quote or fill when those checks fail.
- Save explicit `wideSpreadStopEstimate` and `exitSpreadPolicy` metadata; this is a PAPER estimate, not proof an exchange stop order could have filled at that price.
- Open positions are managed forward only. No retroactive exits, trade deletions, changes to saved history, changes to new entries, or changes to Gold, Silver, SUI or NIGHT independent ledgers.
- A wider spread can produce a larger negative simulated P&L. This does **not** guarantee improved profitability; it prevents the exit simulation from systematically ignoring adverse but fresh executable-side quotes.

## Validation
Tests cover long and short stops, independently saved forward events, second-exit prevention, top-of-book depth, old/future quotes, wrong symbol, invalid spreads, voluntary target rejection and read-only stop-gate diagnostics. CI must pass before merge and Railway deployment.