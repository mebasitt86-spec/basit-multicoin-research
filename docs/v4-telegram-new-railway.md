# V4 Telegram on the NEW Railway account (paper only)

This installation runs the notifier **inside the existing `paper-dashboard` Node service** and uses its existing persistent `/data` volume. No separate Railway service, trial credits, or volume needed. It reads **saved V4 forward-paper positions and exits only**, never old Original/Challenger/V3 trades and never exchange orders.

## 1. Supply bot credentials securely in Railway

Go to Railway project **basit-v4-fresh-paper** → **paper-dashboard → Variables** on the **samsungidbasit@gmail.com** account. Add:

- `TELEGRAM_BOT_TOKEN` — a valid token from Telegram **@BotFather** for a bot you own. Set it **only in Railway Variables**, not a GitHub file, app URL, screenshot or ChatGPT message.
- `TELEGRAM_PAIR_CODE` — a unique randomly generated secret (at least 16 random characters) shown only to the owner in Railway Variables.
- Optional alternative: `TELEGRAM_CHAT_ID` — your known numeric Telegram chat ID, including a leading `-` for an authorized group; the notifier refuses a change to a previously paired recipient without explicit migration. Pair-code private-chat method is safer.

You need the token plus **either** a pair code or a previously verified chat ID. The Railway OAuth connector can see variable names, not the secret values of an old account; there is no safe way to migrate the old bot token automatically.

Do **not** reuse a bot if the notifier in the original Railway account is still polling its `getUpdates` endpoint. Two consumers of one bot can steal each other's updates. Prefer a dedicated new bot for the new account, or disable the old notifier before switching its token.

## 2. Pair and prove message delivery

1. Redeploy the dashboard after adding the variables.
2. In Telegram open **your bot** and send `/start YOUR_PAIR_CODE` as one **private message**. For security, do not post the pairing code in public or group chats.
3. You should receive **two real Telegram API-confirmed messages**: pairing acknowledgement and initial V4 paper-ledger baseline confirmation. The baseline does not invent new trades or replay old history.
4. Send **`/test`**. Confirm your Telegram app actually receives the test message, then send **`/status`** to see the paired state and delivery counts.
5. In the Trading Terminal, after local admin sign-in, the footer displays Telegram configured/paired state and counts of **actual V4 trade alerts** separately from bot test or status messages.

## 3. What alerts contain

- New saved **V4 PAPER TRADE OPENED**: coin, LONG/SHORT, policy, entry, quantity, SL, TP, risk budget and time in Riyadh.
- New saved **V4 PAPER TRADE CLOSED**: reason including STOP or TARGET, actual saved entry/exit, saved stop/target, modeled fees, net PnL, quote execution source and Riyadh time.
- If an entry and exit were both completed between checks, an **ENTRY RECOVERED AFTER CLOSE** message is labeled as already closed and followed by its actual saved exit.

Delivery records and keys are persisted atomically to `/data/v4-telegram-notifier-state.json` to suppress ordinary duplicates through restarts. After Telegram accepts a send but before persistence, a crash can exceptionally duplicate the message; it is **at-least-once**, not a false exactly-once guarantee. The V4 saved ledger holds at most 300 closed trades per coin, limiting recovery after very long outages.

No old trade history is imported, and **no broker orders are placed**. Sending a Telegram message neither changes the stop-loss nor manufactures an entry. If the Telegram API is unavailable, the saved V4 trade remains unchanged; the alert is retried from the ledger.

## 4. Verification and troubleshooting

- Public `GET /health`: `v4Telegram.configured`, `paired`, `ready`, `lastPollAt`, `lastError`, and `tradeAlertsSent`. There are **no bot tokens or chat IDs** in the public result.
- Protected `GET /api/paper/v4/overview`: same Telegram health, alongside current V4 positions and saved PnL.
- Railway deploy logs: `V4_TELEGRAM_START`, `V4_TELEGRAM_WARNING`. The most common blockers are missing `TELEGRAM_BOT_TOKEN`, wrong `TELEGRAM_PAIR_CODE`, Telegram API/egress restrictions under Limited Trial, or simultaneous polling of the same bot from the old account.
- Telegram `/test` demonstrates Telegram API acceptance; the user must confirm it appeared on their device. A test notification is **not a simulated new trade**.

Do not claim Telegram trade alerts are enabled and delivered until `ready:true` **and** a real test message has been observed on the destination Telegram account.
