# Basit Multi-Coin Strategy Lab — private, paper-only platform

**Status (11 Nov 2026):** Deployed to Railway and reachable online. This is a research and paper-only MVP: **not proven profitable, not TradingView-parity-verified, and not exchange-connected.** This server has **no real-order route, API-key field, broker access, or live-execution code**.

## What exists

- **30 independent profiles:** 28 crypto symbols configured against the public Binance **spot** candle feed; XAU/XAG profiles are present but disabled until a verified metal data source is added.
- **Per-coin settings:** enable, 15m/30m/1h/4h, strategy, normal/reverse signals, risk percentage, exposure, ATR stop/target, maximum holding bars, and notes.
- **Three research engines:** EMA trend pullback; 20-candle breakout; RSI mean reversion. All tested in both directions (six candidates on four timeframes, 24 tests per coin).
- **Selection discipline:** 50% training / 25% review / 25% later holdout. Pick strategy *and* timeframe using training performance only; report later results separately. Qualifying historical candidates need adequate later trade counts, positive net P&L, profit factor >= 1.2 and drawdown <= 5% in both later segments. Historical passing is still not forward validation.
- **Fair timeframe windows:** All 15m/30m/1h/4h choices now use the **same UTC calendar dates** (52–60 days, 60 default), rather than misleadingly comparing equal candle counts spanning different calendar periods. The 4h training sample remains small; do not treat its underpowered estimates as robust.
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

### Reproduce the real-market audit

All 28 supported crypto profiles can be tested from real public Binance **spot OHLC candles** without any account credentials:

```bash
npm run audit -- --days=60 --concurrency=2 --out=reports/full-60d
npm run audit:summary -- reports/full-60d.json reports/coin-selection-summary.csv
```

The first command saves a full diagnostic JSON and a 112-row per-coin/timeframe CSV. The second saves one summary row per coin with train/review/holdout metrics and explicit disqualification reasons. All `reports/` data stays outside version control. The results use a one-time historical snapshot, are not TradingView backtest parity evidence, and do not establish future profitability. If a provider lacks the common date range (e.g., a newly listed or suspended symbol), that timeframe is rejected rather than substituted.

For a local admin token (optional in development):

```bash
ADMIN_TOKEN='some-strong-local-dev-token' npm start
```

Enter that token in the dashboard's **Admin token** box and click **Connect**. Token is held in the browser *session* for API requests; it isn't committed to code.

## Private GitHub repository (do not use existing `trading-bot`)

1. The separate **private repository** is now `mebasitt86-spec/basit-multicoin-research`.
2. To work on the GitHub version locally, clone it:

```bash
git clone https://github.com/mebasitt86-spec/basit-multicoin-research.git
cd basit-multicoin-research
npm test
git status
# After making and committing changes:
git push
```

GitHub requires authenticating on the device performing the push. Do not publish `.env`, `data/state.json`, exchange credentials, or user trade exports. The previous `Basit94/trading-bot` repository is unrelated and must not be modified.

## Live Railway deployment — 11 November 2026

- **Open dashboard:** https://paper-dashboard-production-9fa7ccda.up.railway.app/
- **Health endpoint:** https://paper-dashboard-production-9fa7ccda.up.railway.app/health (verified HTTP 200, `paperOnly: true`).
- **Railway project:** `basit-multicoin-research`; production service: `paper-dashboard`. The private GitHub repository `mebasitt86-spec/basit-multicoin-research` is connected to `main`; commits deploy automatically.
- **Latest verified deployment:** GitHub commit `132f918bd618e599fd9f6b1b2445abda7928e901`; Railway status `SUCCESS`.
- **Volume:** `paper-state` mounted at `/data` for persistent paper journal and profiles. The startup entrypoint fixes mounted-volume ownership and drops to the non-root `node` user.
- **Environment:** Railway variables `NODE_ENV=production`, `DATA_DIR=/data`, and a private random `ADMIN_TOKEN` are configured. Railway supplies the app `PORT` (`8080` at verification); domain routing targets port `8080`. Never commit or share the admin token.
- **How to log in:** Open Railway → this project → `paper-dashboard` → Variables. Privately reveal/copy `ADMIN_TOKEN`; enter it in the dashboard’s **Admin token** field and click **Connect**. Without a token the private `/api/status` endpoint correctly responds HTTP 401, and the dashboard shows OFFLINE.
- **Verification:** Public HTML, JS and CSS served HTTP 200; health HTTP 200; unauthenticated API HTTP 401; all 14 local software tests passed. These are operational tests, **not proof that a strategy is profitable** or that outbound Binance market-data requests work in every Railway region.
- **Research:** Once logged in, choose a supported coin and press **Run 24 Tests**. Compare real data quality and train/review/holdout metrics before any manual paper scan; no automatic scheduler or exchange order execution exists.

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
- Security hardening and rate limits for the already-public, token-protected dashboard; separate security review before connecting private financial accounts.

**Safety statement:** This is research software. The developer of this system does not promise profitability or offer personalized financial advice. Keep any real brokerage/exchange credentials outside this project until a separate, carefully reviewed deployment is explicitly authorized.
