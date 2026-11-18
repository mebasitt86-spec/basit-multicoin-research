# ORIGINAL critical drawdown entry defense (paper only) — 18 November 2026

## Source and observed failure

Independent saved quote-to-quote ORIGINAL paper exits currently show a 72-hour sample of **96** across **26** active crypto assets, with **86 losses**, **89.6%** loss rate and **-197.20 USDT**. The active existing defensive profile caps newly opened ORIGINAL paper trades at 0.25% initial risk and 7.5% per-coin exposure, but the loss rate has not recovered. Both LONG and SHORT post-15-Nov cohorts lose; neither side should be automatically reversed, removed, or promoted on these descriptive statistics alone.

I separately retrieved **Binance Spot 30-minute candles** from 2026-10-13 through 2026-11-18, approximately 1,749 candles each, for BTC, LINK, NEAR, ADA, SOL, and ICP. I compared the existing approximate 30m trend_pullback (or channel_breakout for ADA) to an adverse wick filter, EMA55 slope filter and both together. Simulation used next-bar open, 1.8 ATR stop, 2.8 ATR fixed target, 32-bar maximum hold, fee 10bps/side, slippage 5bps/side, 1000-USDT seed and 15% notional cap; entry book depth, Binance short borrow, funding and order latency were not modeled. This is a **simplified research simulation**, not a precise reproduction of the persistent forward paper ledger.

**All six assets and all four configurations returned negative full-sample net P&L** under those assumptions. The later November segment was also negative for every tested variant. This does not prove all strategies will lose; it does reject automatic promotion of these particular wick/slope ideas without further testing.

## Applied defensive change to the actual ORIGINAL paper entry system

Keep the original loss-tier safeguard at 25 verified recent round trips across >=5 coins, loss rate >=62%, and net <=-20 USDT over 72h. When *more severe* and independently verified conditions hold simultaneously:

- >=50 quote-verified recent round trips over >=8 enabled crypto coins
- >=82% are net losing paper exits
- total verified 72-hour paper exit net <= -75 USDT

Activate a **critical** tier:

- NEW ORIGINAL paper entries limited to **0.10%** equity risk per trade and **3%** per-coin notional exposure
- Require estimated **net reward at the reference** >= 1.35 times modelled planned stop loss, including fees and slippage
- Every filter applies when observing a possible entry, ranking opportunities and **inside the serialized saved-ledger entry recheck**
- No intervention in any existing position, stop, stored profile, closed trade or independent Challenger/SUI/NIGHT/metal paper ledgers
- Critical tier is calculated from a rolling history and relaxes when criteria cease; no permanent disable or cooldown.
- Original per-coin 3-loss safeguard continues, with the *stricter* limit always prevailing.
- Positions store the minimum modeled reference R used at entry; logs identify the protective tier.

The net-reference test does not predict win rate. An ATR-trailing strategy's reference represents only its **arming threshold**, not a guaranteed profit. If the critical floor blocks nearly all new entries, the system logs that as an intentional gate rather than inventing trades.

## Explicit limitations

This is an **exposure and entry-quality protection**, not proof of positive expectancy, nor a claim that reducing exposure raises profit factor. Broad portfolio losses might reflect a market-regime change, execution costs, signal problems, or a combination. Crypto Spot prices do not establish borrow/funding, slippage during gaps, or actual short fills. Do not infer the 177 vs 173 checkpoint mismatch was a software fault. Future improvements should be tested on a new independent paper strategy and compared against saved forward quotes across enough distinct days.

All real-money execution remains disabled.
