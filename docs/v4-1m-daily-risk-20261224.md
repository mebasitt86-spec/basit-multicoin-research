# Independent V4 one-minute daily risk containment — 2026-12-24

Purpose: paper-only retrospective risk-control feasibility, prompted by Stock Learners' daily-risk and scalp-exit lesson (EogS4USN65g 03:35–06:35). This is NOT a trading edge, actual order instruction, or strategy reactivation. Current 1m forward engine's new entries are awaiting explicit pause in PR192; primary V4 and gold unaffected.

Data: production Railway paper logs Dec20 00:00 UTC–Dec24 07:42:30 UTC (only five calendar days; partial first/last days), 72 unique ENTRY and 67 EXIT records, all 67 matched by exact market, side, entry price and saved entry timestamp to entry log time within 2.918s; five open matched health exact entry times. Sum of saved realized net −5.802254400241637 USDT equals live health −5.80225440024094 to <1e-9. Observed model outcomes, no real broker fills. Normalized fixture contains only paper timings, risk budgets and net outcomes; never use open observations as realized. No ledger modified. Source exact main 342b355aa4958de4ef83b971e9dcf200ff488dff uses $1000 virtual capital and 0.025% nominal risk per trade; observed effective budgets ~0.224–0.225.

Pre-specified comparison for this replay (not optimized): (A) all actually saved entries; (B) stop admitting after three losses actually closed on the UTC day, inspired by already-existing gold daily loss gate; (C) refuse entry if realized **gross** losses today + risk reserved for all currently open admitted positions (including prior day) + prospective risk budget would exceed 3 × $0.25 nominal risk units = $0.75. Profits cannot replenish gross loss allowance; UTC day boundary resets realized losses only, not existing position reserves. Use recorded entry/exit order, exits before same-time entries; blocked candidates' later outcomes do not enter the counterfactual state. Admitted trades maintain recorded exit times and outcomes; no forced exit; actual data availability, occupancy-dependent new candidates, changing equity/size, or missed fills are NOT simulated.

| Mode | Admitted | Closed | Open | Wins | Net USDT | Peak reserved risk |
|---|---:|---:|---:|---:|---:|---:|
| Actual baseline | 72 | 67 | 5 | 8 | −5.802254 | 1.122399 |
| 3 closed losses per day | 20 | 20 | 0 | 3 | −1.267720 | 0.897966 |
| Gross loss + all open + new budget cap 0.75 | 31 | 30 | 1 | 4 | −2.251493 | 0.671598 |

Neither arm profitable. Reduced loss is primarily reduced exposure, not demonstrated edge; the retrospective set contains only actual admissions so it cannot establish the outcome of newly available signals or exact counterfactual position sizes. Three-closed-loss switch still permits more than three eventual losses from concurrent previously admitted positions. Prefer prospective combined budget guardrail for exposure containment, not based on ranking hindsight PnL. Actual loss can exceed planned budget due to quote gaps/slippage; do not force-close existing positions when gate blocks. No automatic trading resume, no tuning or deployment. Seven focused Node tests passed on exact replay source and fixture (malformed risk, no double spend, UTC rollover, no profit replenishment, natural exits, baseline parity and immutability). Paper-only, no orders.

Reproduce: node --test scripts/v4-1m-daily-risk-20261224/replay.test.mjs.
