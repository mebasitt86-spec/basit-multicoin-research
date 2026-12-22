# V11 volume-only relaxation audit — 2026-12-22
Research only; no production signal, risk or ledger changes.

Runtime: 376 distinct V11 decisions between Dec21 21:00 UTC (Dec22 00:00 Saudi) and Dec22 20:00 UTC (23:00 Saudi), 47 boundaries × 8 markets. 189 volume, 166 no sweep, 11 wait structure break, 1 wait retest, 1 volatility, 8 missing BTC context (older HTTP500 incident). V11 currently 8/8 current and flat.

Replay: official Binance Spot public `https://data-api.binance.vision/api/v3/klines` (346 completed 30m bars per BTC, ETH, SOL, XRP, ADA, UNI, OP, DOGE, each validated contiguous). Rolling 300 bars, causal cutoff. Replayed exact deployed three source blobs (V11 structure, V8 market context, indicators) at commit 30123cae713f1ccd41c9e6d2b05cd73a48b225d7; 368/368 non-missing runtime decisions exactly matched by coin/boundary/reason. For the 8 previously failed context decisions, replay provides historical context, not proof of live execution. 376 reconstructed decisions: 195 volume, 168 no sweep, 11 structure wait, 1 retest wait, 1 volatility; **zero baseline confirmed setups**.

Counterfactual: bypass precisely the volume early return in isolated code, keep all context, volatility, sweep, break, retest and BTC gates. 195 volume-gated rows then resolve to 183 no prior trend sweep and 12 wait structure break; **zero additional confirmed setups**. No reason to loosen the volume threshold to increase frequency; this would not have generated any valid V11 entries in this exact 47-boundary sample. Not a claim about future efficacy or profitability. No simulated fills, no real orders.

Reproduction:
```
cd research/v11-volume-gate-20261222
python fetch.py
node audit.mjs candles.json
```
Input SHA256 4491a370db33dac3403d35089c0e28e99ebb466017fad4aa42a7c0d2c5331e96; fetched in Dec22 23:17 Saudi window. Only input script and audit stored, not third-party raw data. This is an exact retrospective diagnostic; no threshold optimization or production change. Preserve original V11 and repeat on fresh forward data only when meaningful.
