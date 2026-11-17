# Gold XAUUSDT paper strategy — real order flow and net-cost risk upgrade
Date: 2026-11-17. Scope: XAUUSDT Binance USDⓈ-M Futures **experimental gold sweep challenger ONLY**.

## Actual verified shortcomings of the prior gold strategy
- 17 Nov 2026 short near 3856.91 had a long lower wick and barely separated EMAs; it did not qualify a reliable breakout.
- Past XAU 30-minute reversal/backtest variations in this project lost money after simulated fees and slippage. One successful 3857 rebound does not justify automatically reversing every short.
- Prior gold position sizing used the stop distance **before** both modeled trading fees and exit slippage, potentially breaching a nominal 0.25% risk budget.
- LuxAlgo's price-derived liquidity zones do not reveal hidden or all pending stop orders.
- The prior independent gold challenger observed mark and top-of-book prices but not **visible multi-level limit book** or **actual executed aggressive trades**.

## What is now actually changed in PAPER logic
- Cost-adjusted size: include entry fee and pessimistic stop exit fee/slippage in the denominator of a 0.25%-of-current-paper-equity sizing calculation.
- Require an estimated **net** reward/risk >=1.20 before any new independent gold paper entry. At gross 1.6R a trade may fail after costs; **do not raise TP just to force a pass**.
- Tighten quote spread limit from 0.12% (12bps) to 0.035% (3.5bps). Positions still exit using fresh executable-side bid/ask; stale data cannot simulate a fill.
- Lock NEW gold challenger paper entries if today's UTC realized loss <= -1% of initial paper capital, after 3 consecutive negative paper exits today, or after 5 closed trades today. Existing paper positions and ORIGINAL history are left unchanged.
- No changes to XAG or to the old ORIGINAL metals lab's gold entry logic.

## New independent real forward observations
- Binance XAUUSDT Futures **top 20 visible bid/ask levels**; collect positive quantities, reject crossed, stale, out-of-order snapshots.
- Binance XAUUSDT Futures **aggregate executed trades**, classified by maker-side flag to distinguish taker BUY vs SELL; keep 60-second and 5-minute summaries and deduplicate trade IDs.
- Attach orderflow snapshot to a new sweep signal, actual saved forward entry, and eventual exit to allow comparing outcomes. These are **not** algorithmic entry requirements until tested; visible depth can be cancelled or spoofed, and hidden stops cannot be seen.
- Save independent forward paper closed-trade results and analyze by LONG/SHORT and observed buyer/seller dominance. Track fees, realized net expectancy, profit factor, win rate and closed-trade drawdown; label incomplete history and insufficient cohorts. No AI claims, no automatic promotion.

## What has NOT been claimed or enabled
- No real Binance order routing, borrowed capital, leveraged liquidation/funding modeling or guaranteed profitability.
- No inference that the global gold market has the same order book as this single Binance XAUUSDT contract.
- No claim of intraday US10Y/DXY lead-lag without licensed, timestamp-synchronized data.
- No selecting a 'perfect' historical profile based on in-sample profit.
- No change to ORIGINAL or XAG paper ledgers. Existing saved closed trades remain untouched.

## Forward evaluation required before strategy promotion
Do not use a single rebound as proof. Accumulate at least ~40 independently saved fee-verified XAU challenger paper exits, review by market regime and side, then compare chronological first vs second half, average win and average loss, fees, spread, slippage, tail risk and maximum drawdown. Fewer trades mean more uncertainty. Even multiple positive paper segments would still need longer forward testing, actual execution-model validation, and explicit user approval before any rule becomes a live-money strategy.
