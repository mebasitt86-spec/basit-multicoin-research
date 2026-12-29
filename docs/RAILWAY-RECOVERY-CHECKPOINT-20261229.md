# Railway recovery checkpoint — 2026-12-29

This branch is for disaster recovery only. Do not attach it to a running Railway service or merge it as a strategy update.

The deployed paper-dashboard revision was a94d09a814c3ffe13222f8f363b17466757571eb (PR #205). This branch preserves that revision.

## Components

| Service | Source | Volume |
| --- | --- | --- |
| paper-dashboard | This repository, Dockerfile, main; node src/server.js | /data, paper-state |
| basit-login-dashboard | Railway function-bun image, inline JS start command | None |
| basit-futures-research-lab | Railway function-bun image, inline JS start command | /data, metals-paper-ledger |
| basit-btc-futures-v3-canary | Railway function-bun image, inline JS start command | /data, btc-forward-shadow-ledger |

All four deployments were SUCCESS at the checkpoint. The three inline JS services use ghcr.io/railwayapp/function-bun:1.4.4. Their exact source and deployment configuration are preserved in a separate private recovery archive, not in this public branch.

## Restore checklist
1. Retrieve the private recovery archive and the separately retained research evidence checkpoint. Verify SHA-256 checksums.
2. Recreate the service/volume layout with the same source revision, image, start command and healthcheck. Do not activate a second ledger writer or Telegram consumer alongside an existing one.
3. Set environment variables via host secrets, not Git; use fresh token/password/session credentials where needed. Variable names are in the private configuration. Never reuse a manual paper-close request.
4. Restore the actual persistent /data files if separately exported. Do not synthesize trades from dashboard or research logs or overwrite existing state. A partial report is evidence, not a restorable ledger.
5. Run npm test and health checks; confirm paper-only, realOrders=false, preserved entry/exit IDs and data counts, current candles and fresh quotes, then verify one genuine Telegram entry/exit acknowledgement.
6. For encrypted state transport see scripts/portable-state.mjs and scripts/publish-state-backup.mjs. They require a separate private repository, a saved encryption key, and writers stopped before snapshot/restore. Never push state or secrets to this public repo.

Railway volume native backup was unavailable on the current plan. This checkpoint does not claim a full export of live volumes. No real-order capability is authorized.
