# Portable paper trading deployment

GitHub is the canonical source for code, tests, configuration templates and encrypted recovery snapshots. Hosting is replaceable. Do not commit credentials or unencrypted runtime state.

## Migration contract
- Preserve all ledgers, open positions, pending entries, strategy revisions, candle checkpoints and Telegram deduplication state in DATA_DIR.
- Use a single writer per ledger and per Telegram bot. Stop the old writer before final export and start the new writer only after verified restore.
- Export a consistent snapshot, encrypt using an externally held recovery key, record checksum and schema version, and store in a private recovery repository or private release. Never commit the key. Verify restoration before deleting any original volume.
- Periodic snapshots are disaster recovery, not a transactional database. Use portable external durable storage for zero/low data-loss requirements; local disk is working state only.
- Configure credentials through host secrets. Preserve paper-only and no-real-orders invariants. Never restore a snapshot over a running writer.
- Verify ledger totals, open positions, pending entries, last processed candle and Telegram event IDs before enabling scanning. Test Telegram without creating a synthetic trade.

## Strategy acceptance
Keep V4 30m baseline unchanged. Independent V4 1m entries default off; keep exits and signal research active. Develop multi-timeframe challenger in a separate ledger, with chronological walk-forward evaluation, fees, spread, latency, contiguous candles, and no lookahead. Compare against baseline and log all rejected signals. Do not promote based on trade count alone.

## Implementation status
This document defines requirements, not a completed backup system. Existing DATA_DIR volumes remain authoritative until export and restore are implemented and verified. No volume deletion is authorized by this document.
