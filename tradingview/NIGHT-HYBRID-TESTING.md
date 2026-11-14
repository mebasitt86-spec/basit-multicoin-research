# NIGHT standalone TradingView research companion (NOT verified Pine parity)

## Open and test
1. Open [BINANCE NIGHT/USDT on TradingView](https://www.tradingview.com/chart/?symbol=BINANCE%3ANIGHTUSDT).
2. Select the **4-hour timeframe (240 minutes)**.
3. Open Pine Editor, paste `night-us10y-dxy-hybrid-v6.pine`, then select **Add to chart**.
4. Read any compiler messages. A successful GitHub/Node test is **not** a TradingView Pine compiler test; compile and Strategy Tester performance are unverified until performed in TradingView.
5. Open **Strategy Tester → Overview / Performance / List of trades**. Inspect chronological windows, trade count, commissions, slippage, drawdown, and LONG vs SHORT. Change the *Strategy component* and *Slow macro filter* **only as predeclared exploratory comparisons**, not as a profitable-variant search.
6. Chart symbols are [TVC:US10Y](https://www.tradingview.com/symbols/TVC-US10Y/) and [TVC:DXY](https://www.tradingview.com/symbols/TVC-DXY/). Confirm symbols and data permissions in your TradingView account.

## What is shared with the Node audit
- 21/55 EMA trend and slope, 14 RSI, 14 ATR
- 20-candle channel breakouts, 21 EMA pullbacks, 10-bar wick sweeps
- Relative volume, ATR trailing stops, 0.15% planned risk and 8% max exposure
- Optional BTC 4-hour direction gate
- Never use current incomplete daily yields or dollar bars

## What differs (IMPORTANT)
- Node uses **official FRED DGS10 and DTWEXBGS (Federal Reserve broad dollar index)**, deliberately delayed **8 calendar days**. TradingView uses **TVC:US10Y and TVC:DXY**, delayed 8 **daily market bars**. **DXY is not DTWEXBGS.** No exact price/data parity can be claimed.
- Node OHLC backtests use **10 basis points fee and 5 basis points modeled slippage on each side**. Pine settings use 0.10% commission per side; TradingView slippage uses fixed ticks, not percentage. Do not claim the same net P&L or fills.
- TradingView's order execution model and the backend quote-driven forward paper engine are different. Pine historical marks are **broker-emulator simulations only**. Synthetic short sales are not executable Binance Spot shorts; futures margin, borrowing costs, funding, liquidation and market depth are unmodeled.
- Daily macro cannot test 5-second US10Y → NIGHT response, nor prove that yield changes cause crypto moves.
- Existing NIGHT independent 4-hour paper book is **UNQUALIFIED**. This Pine script is RESEARCH ONLY and is not auto-enabled in production.
- Results from historical data already viewed in this project are exploratory, not new untouched out-of-sample validation.

Official references: https://www.tradingview.com/pine-script-docs/concepts/strategies/ ; https://www.tradingview.com/pine-script-docs/faq/other-data-and-timeframes/ ; https://fred.stlouisfed.org/series/DGS10
