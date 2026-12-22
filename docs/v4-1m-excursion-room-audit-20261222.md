# Independent V4 1-minute challenger: excursion and structural-room audit (Dec 22, 2026)

Paper research only. No production changes, new signals, fills, wallet resets, or risk-gate relaxation. This is not the primary V4 30-minute engine or the gold challenger.

## Data and approach

At 09:35 Riyadh the runtime health reported 30 entries, 27 closed (3 wins, 24 losses), 3 opens, -2.390306 USDT realized, profit factor 0.12. Actual observed-quote paper ledger, not broker fills. We retrieved 21 entry and 18 matching exit events from Railway (Dec 21 07:00 UTC through Dec 22 06:35 UTC); this is a subset of the retained ledger, not a lifetime sample. All 21 entries were SHORT, and the stop was exactly the existing 0.35% minimum for every one. The 3.2 gross-R target is consequently 1.12% price distance. Normalized stressed target/stop net reward/risk was 1.263277 on every observed entry. We do not infer that the ATR is itself zero or that this is an implementation bug.

The 18 closed entries have combined -1.622839 USDT: 11 stop exits, 7 time exits, 2 net winners and zero target exits. Total modeled fees were 0.719229 USDT; before fees but after modeled execution the net was still -0.903609. This establishes the losses are not solely fees. The median time to stop was 15.57 minutes. For each of these 18 trades, queried public [Binance Spot market data](https://developers.binance.com/en/docs/products/spot/rest-api) /api/v3/klines at 1m. Used only fully completed bars strictly after entry and before saved exit, excluding the partial first and last minutes. All 18 had complete, contiguous coverage. Excursions use traded OHLC, not executable quotes or counterfactual realized fills; omitting edge minutes means these are conservative sampled extrema, and intrabar path is unknown.

| Finding | Count or value |
|---|---:|
| Median sampled favorable move | 0.357 R |
| Median sampled adverse move | 0.801 R |
| Favorable move >= 0.5R | 8 / 18 |
| Favorable move >= 1R | 7 / 18 |
| Favorable move >= 2R | 1 / 18 |
| Favorable move >= 3.2R | 0 / 18 |
| Best completed-bar extreme positive after existing exit slippage and both modeled fees | 8 / 18 (optimistic, not achievable fills) |

## Opposing-level room hypothesis

The two educators' lesson about available price space was independently interpreted in the prior gold research. Before computing the result, froze the comparable research definition here: two calendar days of complete 15m candles, strict three-bar pivot confirmed by the right closed bar; remove previously touched levels; include complete 1m candles of the ongoing 15m interval; nearest known opposing level must lie beyond the current 3.2R target. Missing level is fail, not unlimited room. For safety the entry log timestamp was shifted back one second as a pre-entry cutoff; the unfinished minute, tick buffer, intrabar market path and exact quote history are not verified. This provides a causal *completed-bar* room proxy, not an executable test. No real money. All 21 entry time histories were contiguous with no missing completed bars.

- Fifteen entries had a known opposing level; median room 0.905 gross R, maximum 2.209 R.
- Six had no observable eligible level in the bounded window.
- **Zero of 21** had room beyond 3.2R. Gate would reject ALL sampled entries, not demonstrate a profitable strategy. The selected subset contains 18 actual closed and 3 still open; no simulated replacement trades were created.
- Given the 0.35% stop, 10bps fee each side, 10bps modeled exit slippage and existing minimum stressed net R 1.05, even the minimum cost-qualified SHORT target requires approximately 2.804 gross R (long 2.810). None of the 15 known levels supports that geometry. Using a smaller target alone is not a remedy. No evidence warrants loosening the fees, risk, quote checks, or widening the stop.
- This sample is small, heavily correlated and short-only. Do not optimize a new strategy using it or treat the absence of after-cost entry room as proof of future losses. Primary V4 is independent.

## Decision and next test

Do not promote the 1m engine. Preserve its paper-only ledger and risk caps and collect new data. Future challenger research should verify structural stop geometry, causal target room, and market regime jointly before a candidate is accepted, not merely shrink target or relax the gate to increase trades. Freeze the original room filter before any new observations; assess on new, non-overlapping observed entries after this audit cutoff, report matched outcomes after costs and sample size, and retain the zero-trade result if the filter remains too restrictive. No active rule change, deployment, or real orders from this audit.

## Reproduction

Files in `research/v4-1m-audit-20261222/`: `input.json` contains the 21 entry and 18 exit log records; `result.json` contains completed-minute excursion evidence; `room-result.json` contains completed-bar opposing-level evidence; `audit.py` / `room.py` reproduce the calculations via the public Binance REST data endpoint. Run from that folder with Python 3. Existing .35% stop floor was verified against each logged entry/stop before using it as R. The historical outputs are fixed for this audit, not new strategy parameters.
