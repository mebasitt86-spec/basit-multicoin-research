# XAUUSD 30-minute strategy comparison — 20 Nov 2026
Data: Binance Futures XAUUSDT, 4,413 chronological 30-minute candles, 2026-08-20 00:00 UTC–2026-11-19 22:00 UTC (last fully closed candle; excluded incomplete 22:30 candle). Research code evaluated four **predefined exploratory hypotheses**. None is approved for promotion.

## Comparison

| Candidate | Total trades | Net USDT | Profit factor | Holdout trades | Holdout net USDT | Holdout PF |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Symmetric EMA20 trend pullback | 136 | -164.06 | 0.24 | 23 | -17.35 | 0.46 |
| Symmetric 8-bar trend breakout | 87 | -73.47 | 0.42 | 24 | -13.41 | 0.54 |
| SHORT-only trend pullback | 87 | -89.12 | 0.30 | 15 | -2.89 | 0.81 |
| SHORT-only trend breakout | 61 | -39.96 | 0.53 | 18 | -6.81 | 0.67 |

Splits: chronological TRAIN through 2026-10-14 03:30 UTC; intermediate REVIEW through 2026-11-01 13:00 UTC; final untouched HOLDOUT since 2026-11-01 13:00 UTC. Each segment was negative for all four models.

### Simple simulation assumptions
One position per strategy at a time; next candle OPEN entry after closed-bar signal; pessimistic stop-before-target when a candle touches both, max 16 completed 30m bars holding time; ATR14 stop 1.7×ATR and gross target 2.7×ATR. Simulated entry and exit each cost 0.05% taker fee + 0.025% adverse slippage. Max notional 1,200 USDT and paper risk ceiling 2.50 USDT estimated at the stop. Excludes funding and exchange liquidity/market impact. It is not a replay of the saved PAPER ledger or confirmed order fills.

- Pullback: EMA20/50 separation >0.6 ATR; candle touches EMA20 and closes back in trend direction, volume >=0.6 prior 25-bar average.
- Breakout: separation >0.8 ATR; closes outside previous 8 candle extrema, directional body fraction >=0.52, volume >= prior 25-bar average.
- SHORT-only variants suppress LONGs but still fail the final holdout.
- Test data was analyzed **after** observing the 17 Nov gold reversal and is not independent of researcher attention. Even a positive holdout alone would require independent forward paper validation.

## Live analysis
Last verified independent forward challenger report: fresh quote, 320 history bars, actual observed depth/taker flow, 0 closed gold sweep challenger trades, 0 realized USDT P&L. There were numerous prior-level sweeps but almost no complete valid two-candle bullish reversal setups after 17 Nov. One confirmation was blocked for low volume, two for strong opposing bearish trend. Zero trades is NOT evidence of profitability nor automatically an operational failure. The new UI explicitly distinguishes retrospective candle signal analysis from actual saved forward paper trades.

## Next decision
Keep gold ORIGINAL history and its existing independent sweep challenger intact. **Do not auto-enable these four losing models.** Analyze raw saved forward evidence for market-regime and risk-model improvements; then only make a separate low-risk forward-paper candidate after the execution assumptions and later-period evidence justify it. Gold can remain flat; trading more often is not the objective if returns after costs are negative.
