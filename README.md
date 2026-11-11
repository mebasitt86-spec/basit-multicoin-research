# Basit Multi-Coin Strategy Lab — private, paper-only platform

**Status:** Runnable research MVP. **Not profitable, verified, TradingView-parity-tested, deployed, or exchange-connected.** This server has **no real-order route, API-key field, broker access, or live-execution code**.

## What exists

- **30 independent profiles:** 28 crypto symbols configured against the public Binance **spot** candle feed; XAU/XAG profiles are present but disabled until a verified metal data source is added.
- **Per-coin settings:** enable, 15m/30m/1h/4h, strategy, normal/reverse signals, risk percentage, exposure, ATR stop/target, maximum holding bars, and notes.
- **Three research engines:** EMA trend pullback; 20-candle breakout; RSI mean reversion. All tested in both directions (six candidates on four timeframes, 24 tests per coin).
- **Selection discipline:** 50% training / 25% review / 25% later holdout. Pick strategy *and* timeframe using training performance only; report later results separately. Qualifying historical candidates need adequate later trade counts, positive net P&L, profit factor >= 1.2 and drawdown <= 5% in both later segments. Historical passing is still not forward validation.
- **Execution model:** signals on finished bars; next-bar-open fills; fee assumption 10 basis points each side; adverse slippage 5 basis points each side; notional capped; risk-sized positions; pessimistic stops when both stop and target are hit in one candle. Signals, rejects, trades, drawdown and expectancy are visible.
- **Manual paper scanning:** starts on the *latest completed candle* (no retroactive fake fills); future scans advance the isolated per-coin simulated ledger. Scanning the same candle repeatedly does not duplicate trades.
- **Per-coin Pine v6 export:** downloadable *research companion draft*, explicitly **not verified** against the Node.js fill engine. Use TradingView's actual List of Trades to compare; Pine and the server are different execution engines.
- **Persistence:** atomic `state.json` under `DATA_DIR`; Railway persistent volume required. No autoscheduler in this release. No exchange orders.
- **Private admin token:** Bearer authentication required in production; development listens on loopback only.

## Local development

Requires Node.js 22+ (Node.js 24 recommended). No npm dependencies or API keys are required for local app startup.

```bash
cd basit-multicoin-platform
npm test
npm start
```

Open **http://127.0.0.1:3000**. Choose a coin and press **Run 24 Tests**. Binance public historical candle fetching requires outbound HTTPS to `data-api.binance.vision`; your hosting provider's outbound connectivity/region must allow it. No test claims this external endpoint is reachable in every network.

For a local admin token (optional in development):

```bash
ADMIN_TOKEN='some-strong-local-dev-token' npm start
```

Enter that token in the dashboard's **Admin token** box and click **Connect**. Token is held in the browser *session* for API requests; it isn't committed to code.

## New GitHub repository (do not use existing `trading-bot`)

1. Create a **new private repository**, suggested name `basit-multicoin-research`.
2. From this project's directory, initialize git and push the new project only:

```bash
git init
git add .
git commit -m "Initial paper-only multi-coin research platform"
git branch -M main
git remote add origin https://github.com/Basit94/basit-multicoin-research.git
git push -u origin main
```

GitHub requires authenticating on the device performing the push. Do not publish `.env`, `data/state.json`, exchange credentials, or user trade exports. The git remote URL is a suggested repository path **until the new repository has actually been created**.

## Deploy a new Railway project

1. Create a **new Railway project** (not an existing trading bot service); choose **Deploy from GitHub repo** and select the **new private** repository.
2. Add a **persistent volume** mounted at `/data` to the web service. Without it, a redeploy could erase paper journal and profiles.
3. Set environment variables:

   | Key | Value |
   | --- | --- |
   | `NODE_ENV` | `production` |
   | `ADMIN_TOKEN` | **New random secret, at least 32 characters** |
   | `DATA_DIR` | `/data` |

   Railway supplies `PORT`; avoid hardcoding it.

4. Let Railway build the included `Dockerfile`. Health check is `/health`. Add a domain only after checking the deployment is healthy and that bearer authentication blocks unauthenticated API requests.
5. Verify profiles persist across a **non-destructive** restart. Verify the dashboard loads. Perform one BTC research test, then an isolated paper scan; real exchange orders are impossible with this code.

**Do not enable public deployment with a short/default admin token.** Running a research job fetches public spot candles; it may fail on delisted symbols, insufficient history, IP restrictions or missing candles. Errors are recorded by timeframe rather than silently replaced.

## How to judge whether any coin is actually good

1. **Don't select from net profit alone.** Inspect number of trades, average winner, average loser, expectancy, profit factor, slippage, fee assumptions, and max drawdown.
2. **Compare opposite signals properly.** Reverse strategies are independent candidates and incur their own costs and stop-out behavior. Reversing losing trades does **not** reverse costs or guarantee positive results. Spot short positions in this model are theoretical; real derivatives funding, basis and borrow are not included.
3. **Beware multiple testing.** Testing 24 variants for each of 30 coins is 720 candidate tests. Holding back later data reduces but does not eliminate selection bias. A model should only be promoted after forward paper performance across different regimes.
4. **Do not increase trade frequency just to increase trade count.** Use diagnostics to see whether trades are scarce because of a setup condition or because there is no market edge. Looser filters often increase losing trades.
5. **Never treat deterministic unit tests as historical trading validation.** `npm test` proves software mechanics only. Real OHLC data analysis in the UI and later forward paper history are still required.

## Remaining work for production-grade platform

- Independent TradingView Pine-vs-server reconciliation using exported trade lists and exchange-identical data.
- Exchange-specific futures candles, bid/ask spreads, slippage distributions, funding, commissions, delisting histories, and provider adapters for XAU/XAG.
- Walk-forward rolling validation with multiple unseen windows; cross-coin portfolio-level exposure and correlation controls.
- Better portfolio-level risk circuits, live operations monitoring, structured logs and job queues.
- Managed database migrations, user roles, automated scheduled paper scans and alerts after adequate operational testing.
- Security review before granting internet-wide access or connecting any private financial accounts.

**Safety statement:** This is research software. The developer of this system does not promise profitability or offer personalized financial advice. Keep any real brokerage/exchange credentials outside this project until a separate, carefully reviewed deployment is explicitly authorized.
