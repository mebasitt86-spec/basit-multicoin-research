# Clean Railway migration — NO prior trades or PnL

Verified source on 2026-11-26: private GitHub repository `mebasitt86-spec/basit-multicoin-research`. Last known GitHub main at the time of migration inventory: `9d2ccc17e0efabff02b92e903ebae7efbda3982a`. Railway production ran an older commit, `376c7ac358ebede013d33afa3c07031ae2fa413a`.

**Goal:** install the current source in a legitimately available Railway workspace without importing any old trades, positions, PnL, saved messages, Telegram state, or archived records. **Nothing here performs a live exchange trade.**

## What can be transferred

- **Code:** the main Node.js paper dashboard resides in the repository's `main` branch. Four separate deployed Bun Function source snapshots reside only in the private backup branch `backup/railway-full-source-20261126`, under `migration/railway-functions`. They are reference copies, not a one-click Railway template.
- **Do not export:** any of the four old `/data` volumes, original paper ledgers, old admin tokens, Telegram dedup state, old sessions or test users. Start new ledgers on a newly created *empty* volume.
- **Environment:** only variable *names* are inventoried in `migration/railway-migration-inventory-2026-11-26.json`. Secrets cannot be read through the OAuth connector and must be created afresh. Never commit or share token values.
- **Limit:** existing production uses five services and four volumes. A free Railway account may not support this full footprint or sustain a continuously running scanner. Verify Railway pricing and trial eligibility; do not create accounts to evade usage or billing limits.

## Phase 1 — start the core 28-coin V4 paper dashboard as ONE service

1. Sign in to the **destination** Railway workspace and connect GitHub with explicit read access to the **private** repository `mebasitt86-spec/basit-multicoin-research`.
2. New Project → Deploy from GitHub → choose that repository, branch `main`. Build with the root `Dockerfile` (Node 24), which **runs `npm test` during the image build and fails closed**. Do not override the Dockerfile with a build process that skips tests.
3. Create exactly one **new empty persistent volume**, mount at `/data`, and attach to the dashboard service. Even with no imported trade history, the app **requires** persistent `DATA_DIR` for new paper trades.
4. Set these *new* service variables (no existing values or secrets copied from old Railway):

   ```dotenv
   NODE_ENV=production
   DATA_DIR=/data
   ADMIN_TOKEN=<generate a new unique secret at least 32 characters long>
   AUTO_PAPER_SCAN=false
   AUTO_RESEARCH_ONCE=false
   GOLD_SWEEP_FORWARD_ENABLED=false
   CHALLENGER_FORWARD_PAPER=false
   SHORT_REGIME_FORWARD_CANARY=false
   AUTO_SCAN_INTERVAL_MINUTES=5
   PAPER_SPOT_QUOTE_OBSERVER=true
   PAPER_SPOT_INTRABAR_EXIT=true
   PAPER_SPOT_QUOTE_ENTRIES=true
   SUI_FACTOR_CANARY_ENABLED=false
   ```

   The `ADMIN_TOKEN` is a **new random 32+ character secret**; never use `admin123` and never commit it. A local token generator is `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Railway supplies `PORT` automatically. For the first validation run, `AUTO_PAPER_SCAN=false` together with `GOLD_SWEEP_FORWARD_ENABLED=false` prevents automatic V4 scanning and the separately enabled legacy gold-sweep forward worker. Those settings are for the smoke test, not a real trading signal proof. Keep optional legacy challengers off during the cutover.
5. Generate a public HTTPS domain for the dashboard. The deploy health check is `GET /health`; it must return JSON `ok:true`, `paperOnly:true`, zero broker execution paths, and the quote observer status.
6. Verify the terminal opens, signs in with the newly created admin token, displays **zero *newly initialized* history** (not the old system's totals), and fetches market candles. A signed-out page says **SIGN IN TO VIEW**, not zero.
7. **Cutover:** once you have explicitly confirmed that the new deployment passes its Docker test suite, browser checks, quote freshness and initial empty ledger validation, enable `AUTO_PAPER_SCAN=true`. This starts the independent V4 28-coin forward paper scanner; it does **not** backfill fabricated historical fills. The old instance may still run independently, so avoid conflicting URLs and dual Telegram senders.
8. Validate logs: `ACTIVE_V4_BOOT`, `ACTIVE_V4_PAPER_SCAN` with no errors, new V4 policy and third-sweep-SHORT pilot identifier, `SPOT_QUOTE_HEALTH`, position integrity, saved entry/exit source, no old books imported. If any check fails, turn `AUTO_PAPER_SCAN=false` on the new service before diagnosing. Keep the old project and volumes untouched until this is complete.

## Phase 2 — optional services are NOT included in the one-service free setup

The original project includes separately running deployed Bun Functions for:
- `basit-login-dashboard` — portal/login and protected Telegram snapshot bridge
- `paper-telegram-alerts` — Telegram message delivery and dedup; needs its **own** persistent state volume
- `basit-futures-research-lab` — metals/futures paper research; needs its **own** persistent ledger
- `basit-btc-futures-v3-canary` — isolated BTC shadow paper ledger; needs its **own** persistent ledger

Source copies are in this private backup branch, but adding them as Railway Functions requires sufficient service/volume limits and generating brand new secrets. **Do not deploy Function source by changing the main dashboard start command.** Do not pretend the one-service installation has Telegram or XAU/XAG futures features. To migrate **all** current functionality, either choose a destination plan with enough services/volumes or plan and test a proper consolidation, including portal, Telegram and metal feeds.

## Secrets and migration safety checklist

- New `ADMIN_TOKEN` and new login/session secrets; no `ADMIN_TOKEN` in GitHub or user-visible screenshots.
- New Telegram bot secret/bridge only if that Function is explicitly installed later; never run two notifier instances with the same bot/dedup state simultaneously.
- Fresh empty volumes; no copying old positions, stops, old strategy ledgers or Telegram dedup.
- Do not remove, reset, replace or delete old Railway resources or their persistent volumes.
- All trading remains **paper only**. Profitability is **not validated**; no broker API keys or exchange order routes are permitted.
- Use Railway account and included credits in compliance with its current plan and acceptable-use terms. A second free workspace is **not** an assured remedy for a limited first workspace.

## User-owned credentials / handoff needed

A signed-in **destination** Railway account with access to this private GitHub repo is required to create the project. Connecting/saving the session is the user's security action. The old Railway OAuth connection is attached to the previous workspace and cannot create resources in a different, unconnected account.
