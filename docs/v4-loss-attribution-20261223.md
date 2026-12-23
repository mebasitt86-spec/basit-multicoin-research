# V4 closed-trade loss attribution and blocked-long audit — Dec 23, 2026

Research only. Primary V4 30m saved paper ledger, separate from 1m challenger, shared entry study, gold and actual brokerage. As of 22:13 Saudi (19:13 UTC), 11 closes matched by coin+entryAt against production logs and reconciled to +3.194972014553059 USDT (floating precision). 5 targets, 6 stops, 45.45% win rate; five winners +5.5218025, six losses −2.3268305, profit factor 2.3731, net plus modeled fees +4.090096 (not frictionless), total fees .895124. Six losses net plus fees −1.875291. All stops quote-observed; no risk-budget breaches. Sample too small for profit claims.

## Trade-level evidence
Net R = net PnL / saved planned stop loss, not budget. Flow columns are taker-buy volume fractions on completed Binance Spot minute candles before entry (last 5 complete minutes) and the setup/retest half-hour. BTC move is contemporaneous during the hold; not available at entry. MFE/MAE is gross original-stop-distance R using only minutes strictly complete after entry and before exit; no intrabar quote-extrema claim. DOGE 32s loss has no full minute. Retest offset = (retest close − setup level)/setup ATR. Values rounded as reported; older OP/FET predate detailed newer retest logs.

| Coin | Entry UTC | Result | Net USDT | Net R | Hold min | Pre-entry 5m buy fraction | Retest buy fraction | BTC hold move % | Loss MFE/MAE | Retest offset ATR |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| FET | 2026-12-20T09:35Z | TARGET | 2.0236 | 1.5787 | 722.7065 | 0.5140 | 0.6090 | 0.1820 | — / — | — |
| OP | 2026-12-21T07:02Z | TARGET | 1.2634 | 1.5803 | 805.8442 | 0.9480 | 0.6470 | -2.5760 | — / — | — |
| DOGE | 2026-12-22T05:00Z | TARGET | 0.7477 | 1.4764 | 35.7997 | 0.3310 | 0.3700 | -1.2700 | — / — | -0.8880 |
| XLM | 2026-12-22T06:30Z | STOP | -0.5123 | -1.0949 | 122.1985 | 0.0090 | 0.3880 | 1.0570 | 0.5870 / 0.8650 | -0.2950 |
| DOGE | 2026-12-22T14:01Z | STOP | -0.3514 | -1.0060 | 0.5385 | 0.5860 | 0.5190 | — | — / — | -0.3410 |
| SUI | 2026-12-22T13:32Z | STOP | -0.3754 | -1.0070 | 58.0658 | 0.3990 | 0.4300 | 0.1390 | 0.7720 / 0.9380 | -0.2780 |
| NEAR | 2026-12-22T13:28Z | TARGET | 0.7730 | 1.3946 | 161.8028 | 0.3990 | 0.5250 | 0.3530 | — / — | -0.7360 |
| XRP | 2026-12-22T17:30Z | STOP | -0.2924 | -1.0046 | 77.8893 | 0.5840 | 0.5760 | 0.4740 | 0.1240 / 0.9610 | -0.9180 |
| NEAR | 2026-12-23T15:30Z | STOP | -0.4744 | -1.0596 | 64.7302 | 0.4930 | 0.3930 | 1.0370 | 0.0890 / 0.9470 | -0.6410 |
| ICP | 2026-12-23T14:00Z | STOP | -0.3210 | -1.0147 | 256.2753 | 0.7470 | 0.4740 | 0.0330 | 0.9200 / 0.8800 | -0.5270 |
| NIGHT | 2026-12-23T13:30Z | TARGET | 0.7140 | 1.6841 | 294.1171 | 0.8520 | 0.3570 | -0.7700 | — / — | -0.8940 |

- All six stopped positions had valid confirmed short retests; none had a simultaneous raw V4 long during entry, and no own-coin raw long in the examined two hours before entry through exit. Five had explicit short alignment; SUI lacked alignment flags at its low raw volume (.6414) but passed retest .5 minimum. Three high-volume stop cases XRP (1.9856x), NEAR (2.6752x), ICP (3.558x) contradict a simple low-volume explanation.
- Cross-check independent 1m research: 186 raw V4_1M_PULLBACK_SIGNAL rows from Dec20–23, no same-coin long during 30 minutes before any of the 11 primary entries through respective exits. 50 unique 1m closed positions also show zero same-coin overlapping saved longs; absence of logged signals is not proof all markets had opposite-side data. Separate ledger, no mixing.
- Market reversal: BTC rose during all five loss holds with sufficiently complete minutes; three winners held during BTC decline, two winners during BTC rise. This is descriptive, not predictive at entry. Pre-entry five-minute buy fraction >.5 was 3/6 losses and 3/5 winners, and retest half-hour >.5 was 2/6 losses vs 3/5 winners; a blanket flow veto is unsupported. First five complete minutes after entry had buy fraction >.5 in three of five evaluable losers and two of five winners, not causal pre-entry evidence.
- Stop execution: stops −1.0311R on average vs target +1.5428R; modeled overshoot beyond saved stop 5.42–15.50bps (aggregate extra loss .08177 USDT above planned loss). No budget breach. Median holds 71.31 min losses vs 294.12 winners. XLM and NEAR Dec23 biggest stop deviations but six losses before fees mean direction/adverse movement matters more than fill costs.
- Existing separate shared execution shadow 21 opportunities, five market legs matured 1W/4L, −.09582 ordinary/−.205759 stressed USDT, confirmed zero. Four avoided losses but missed one winner; this is not the primary ledger or proof that adding full 1m/5m/order-book confirmation improves it. Final confirmation snapshots after actual entries may not be used as predictors; need causal pre-entry evidence.
- Illustrative early-break-even sensitivity: arm at +.5 planned-stop-loss R via completed minute after modeled net cost; next minute break-even (adverse gap, conservative +5bps exit slip); leave actual outcome if never triggered. ICP saved roughly .321 but NIGHT/NEAR/OP/FET eventual wins removed; hybrid total −1.285854 vs actual +3.194972. Not comparable execution guarantee and no fixed premature break-even justified.

## Weak confirmation hypothesis (exploratory)
Use closeOffsetAtr <= −.5 for stronger retest (no change to any other gate). Nine actual newer trades have exact retest diagnostics: weak 3/3 losses (XLM, DOGE afternoon, SUI); stronger 3W/3L. Older OP/FET excluded. Prior 48h audit's 15 mature confirmed retests matched exact logged OHLC: strong 11 −.684624 normal/−1.674209 stress, 2 stress wins; weak 4 −1.177581 normal/−1.509360 stress, 1 stress win ADA (+.074907). Strong still negative; sample overlaps selection and criterion chosen after observing this cohort. Do not promote. Treat as frozen hypothesis on completely new Dec24–30 UTC completed boundaries: for every confirmed V4 short with exact setup ATR and retest evidence, group strong/weak with identical six-bar after-cost and stressed model as existing research/v4-retest-frequency-20261223. Secondary predeclared descriptive split: BTC last available completed 30m close-to-close return positive vs nonpositive strictly as of retest close, with no optimization and no substitution of later BTC return; crossed strata counts if enough. Also record prior completed 5m taker buy fraction, not a new gate; missing context separately. Require matured subsequent bars, match full 31-market decision coverage, report sample size and after-cost outcome, no promotion from this sample alone.

## Six blocked trend-reclaim LONGs
All valid raw longs were policy denied (historical negative evidence), not missed retests; none overlapped a saved primary short of same asset in the window. SOL went from raw blocked long at 21:00 Saudi to raw sweep-short candidate at 22:00; not an actual short. At 22:13 Saudi all six censored (13–133 complete minutes of 180 horizon), no fixed 1.7ATR stop or 3.1ATR target touched for the long path, only two provisional modeled positives. Verified contiguous official Binance Spot 1m paths; mark only, not final 30m outcomes.

| Signal Saudi | Coin | Raw next-open→mark % | Normal provisional USDT | Stress provisional USDT |
|---|---|---:|---:|---:|
| 20:00 | OP | +1.746 | +.6909 | +.5794 |
| 21:00 | SOL | +.7448 | +.1916 | +.0811 |
| 21:00 | BCH | −.1093 | −.2344 | −.3439 |
| 21:00 | ATOM | −.8299 | −.5937 | −.7024 |
| 21:30 | BCH | −.3273 | −.3431 | −.4523 |
| 22:00 | BNB | +.0884 | −.1358 | −.2455 |
| Aggregate | 6 | | −.4245 | −1.0836 |

Reverse path would already stop OP and SOL. Existing V4_BLOCKED_OUTCOME_AUDIT 19:02 UTC: 45 recorded, 38 completed, 7 pending; following long −14.078997 ordinary/−18.114756 stress, 5/38 normal wins; reverse −1.160990/−5.991077 stress, 17/38 normal wins. Six latest mature Dec24 01:00 Saudi; scheduled 01:10 exact frozen production model readout (6 completed 30m bars, 1.7ATR/3.1ATR, 10bps fee each side, 8/19bps modeled execution, stop-first including adverse gap, 0.15% of 1000 paper wallet risk, max5% notional). No long/unconditional reversal promotion.

## Reproducibility
Source: Railway paper-dashboard ACTIVE_V4_PAPER_SCAN savedV4ClosedPerformance.recentExits joined with earlier snapshot; ACTIVE_V4_FORWARD_PAPER_EXIT count 11, V4_1M_PULLBACK_SIGNAL and V4_1M_PULLBACK_PAPER_EXIT events, ACTIVE_V4_CANDLE_DECISION retest reasons and raw sides, SHARED_ENTRY_EXECUTION_HEALTH and V4_BLOCKED_OUTCOME_AUDIT. Public Binance Spot 1m candles matched exact UTC windows; confirmed-retetst baseline matches previous frozen research audit. No source code, ledger, risk changes, order placement or deployment.
```csv
coin,entryAt,exitAt,reason,entryPrice,exitPrice,stop,target,qty,entryFee,exitFee,netUSDT,plannedLossUSDT,riskBudget,entrySpreadBps,exitSpreadBps,riskBreached
FET,2026-12-20T09:35:10.452Z,2026-12-20T21:37:52.840Z,TARGET,0.08515740000000001,0.08154075,0.08712682396325594,0.0815660974787686,586.5614726383138,0.04995004995004995,0.047828662400032584,2.023608837667283,1.281821679960997,1.5,11.730205278592711,12.277470841007105,false
OP,2026-12-21T07:02:07.648Z,2026-12-21T20:27:58.297Z,TARGET,0.0601699,0.05852925,0.06098129179123054,0.0585199696479022,830.1501240661853,0.04995004995004996,0.04858806414900077,1.2634476869501363,0.7994877983391452,1.5,16.59751037344446,17.10863986313137,false
DOGE,2026-12-22T05:00:08.271Z,2026-12-22T05:35:56.251Z,TARGET,0.047926025000000004,0.047113545,0.04829157241303603,0.047090836797255474,1042.232272550247,0.04995004995004996,0.04910325707324833,0.7477395697783309,0.5064570793726679,1.5,2.0852882911068837,2.123818625889999,false
XLM,2026-12-22T06:30:09.804Z,2026-12-22T08:32:21.713Z,STOP,0.11044475000000001,0.11135564999999999,0.11120195663797167,0.10839289614858562,452.2627825229352,0.04995004995004995,0.050362016118650085,-0.5122782346688319,0.4678703367337395,1.5,9.04568068747199,8.988764044944078,false
DOGE,2026-12-22T14:01:14.780Z,2026-12-22T14:01:47.092Z,STOP,0.047246365000000005,0.04748373,0.0474580231081746,0.04669,1058.0157770636959,0.04998739957891001,0.05023853549383273,-0.35136184999546305,0.34926712883473715,1.5011216093546673,2.1152829190910762,2.1072595090091797,false
SUI,2026-12-22T13:32:42.073Z,2026-12-22T14:30:46.024Z,STOP,0.5546225499999999,0.5576787,0.5573711110437942,0.5476,90.0613398248051,0.04995004995004995,0.050225290913755535,-0.37541630456938674,0.3728106224993155,1.5,1.8019641409153977,1.7942047187582129,false
NEAR,2026-12-22T13:28:17.752Z,2026-12-22T16:10:05.922Z,TARGET,2.1139425000000003,2.077038,2.132086866055767,2.078,23.628859323302287,0.04995004995004995,0.049078038711153134,0.7729831502356143,0.5542740833172022,1.5,4.727014890096384,4.81811611659788,false
XRP,2026-12-22T17:30:05.724Z,2026-12-22T18:47:59.082Z,STOP,0.7363316500000001,0.74347155,0.7430603666764527,0.7226524220199755,33.91817393021878,0.024975024975024983,0.025217197345069345,-0.29236459236445883,0.291018285295859,0.75,1.3573125212078585,1.3458044546125965,false
NEAR,2026-12-23T15:30:07.196Z,2026-12-23T16:34:51.009Z,STOP,2.1309340000000003,2.167083,2.163728909013155,2.0539358803948042,11.729284083180138,0.02499433024850739,0.02541833213883026,-0.4744145527102111,0.44773631062057184,0.7505797373626767,4.689331770222226,4.617871161394089,false
ICP,2026-12-23T14:00:15.198Z,2026-12-23T18:16:31.715Z,STOP,1.423288,1.4387189999999999,1.4377361700274907,1.386119152765192,17.547414841567537,0.02497502497502498,0.025245799133445202,-0.32099498252869446,0.31635850193770454,0.75,7.020007020007805,6.956521739129669,false
NIGHT,2026-12-23T13:30:06.906Z,2026-12-23T18:24:13.935Z,TARGET,0.037091445,0.03595797,0.037627559594190174,0.035940435053403046,673.3365328588567,0.024975024975024976,0.024211814848442783,0.714023286758726,0.42397725082296545,0.75,10.772959870725913,8.350730688935908,false
```
