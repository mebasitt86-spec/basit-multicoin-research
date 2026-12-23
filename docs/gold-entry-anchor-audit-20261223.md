# Gold paper entry improvement audit — 23 Dec 2026
Research only. Production source revision 342b355aa4958de4ef83b971e9dcf200ff488dff. No production changes.

## Live status at 12:19 Riyadh
Bitget gold 30m: enabled, 20 signals, zero open/closed. 12:00 close processed in 4.327s, NO_SIGNAL. H1: 13 signals, zero open/closed; 12:00 close processed in 6.038s, NO_SIGNAL. Stream fresh, 56,839 events, no invalid events/reconnects, contract ready. In the last 24h log queries verified ten distinct 30m cost rejects with netR 0.626–0.901 and stressR 0.394–0.686; nine distinct H1 rejects with netR 0.890–1.019 and stressR 0.673–0.817. Both require ordinary >=1.3R and stress >=1R. This is a cost/reward limitation, not an outage.

## A. Frozen-anchor delayed entry
Use exact active gold signal rolling 99 bars with 30,240 official Bitget perpetual 1m observations Nov30–Dec20 (previously verified contiguous). First after-close open is an adverse 8bp quote proxy; original stop 1.7ATR and target 3.1ATR are anchored to that proxy. If not eligible, permit up to 15 minutes to seek a better modeled entry without modifying original anchor. Cancel if any intervening completed bar touches stop/target or price gaps outside anchors; no future information when calculating entry. Price-only and directionally confirmed (previous completed minute same direction) arms; first qualifying next open only, no trade quota. Same 10bp fee each side, 8/19bp modeled exit execution, netR >=1.3/1.0, 0.1% reference paper risk, 10% reserve, 5% notional cap, 0.01 lot floor. Never widen stop or target. 8h horizon from entry, stop-first, adverse gap, complete maximum follow-up within each split, split Dec14 UTC. Independent overlapping proxy outcomes, not live fills, spread/depth/daily cap omitted; illustrative adverse funding 5bp per 4h boundary reported separately.

| timeframe | arm | earlier n / stress R | later n / stress R |
|---|---|---:|---:|
| 30m | fixed immediate | 0 / 0 | 0 / 0 |
| 30m | wait better price | 20 / -10.181 | 8 / -5.966 |
| 30m | wait + 1m confirmation | 13 / -6.494 | 6 / -3.881 |
| 1h | fixed immediate | 6 / +2.953 | 0 / 0 |
| 1h | wait better price | 26 / -2.365 | 8 / -4.705 |
| 1h | wait + 1m confirmation | 21 / +0.822 | 5 / -4.774 |

All 27 later delayed-entry candidates lost collectively; these are overlapping alternative arms, not portfolio trades; no promotion. APT and crypto data not included.

## B. Independent older sample: nearest structural target
From the official Bitget v3 kline history endpoint (https://www.bitget.com/docs/catalog/market/market-data), 2,000 30m rows initially had 19 one-bar pagination gaps. Direct recent candle endpoint returned 413 rows, 408 exact matches, repaired four gaps; overlapping historical queries recovered remaining 15 and verified surrounding matches. Result 2,020 contiguous official bars, 48 exact matches with cached Nov30 1m aggregation. Combined 2,980 contiguous 30m bars Oct19 22:00–Dec20 23:30 UTC. No invented missing values. Seven-day warmup, rolling 99-bar signal, H1/H4 strict two-left/two-right pivots known only after rightmost candle closes. Choose nearest opposing price within preceding 7d, including previously touched levels (no invented level or arbitrary wider ATR). Same 1.7ATR stop, first next-open proxy, current cost floors, lot/risk caps and eight-hour horizon, stop first; compare fixed target. Earlier separate historical interval Oct26 onward through Nov29, later Nov30–Dec20; exclude incomplete/cross-split outcomes. Not untouched forward evidence; alternative was specified before testing older sample.

| Split | Signals | Fixed target passes | Structural target passes | Structural stress R | Structural stress USDT | Target hits |
|---|---:|---:|---:|---:|---:|---:|
| Earlier | 274 | 0 | 13 | -8.204 | -2.901 | 0 |
| Later | 163 | 0 | 9 | +4.788 | +2.222 | 0 |

Earlier 13 structural: seven stops, six time exits; stressed wins one. Later nine: two stops, seven time exits. Results differ from earlier exploratory 30m audit because prior data provides full warmup/context and exact strict pivot/confirmation rules. Earlier losses and no target hits disqualify a production change, regardless of later modest positive outcome. 
Both studies preserve existing source strategies and actual ledgers. Existing independent prospective frozen creator M15 room study Dec22–28 remains untouched. No real orders, no leverage changes, no Telegram or repository main changes. Reproduction modules depend on baseline source, scripts folder contains public historical fetch/overlap verification code, experiment code and summary. Supply historical 1m source JSON (rows t/o/h/l/c) to anchor.mjs and structure.mjs. Set module env vars if running outside repo. Do not select different thresholds using these outcomes.
