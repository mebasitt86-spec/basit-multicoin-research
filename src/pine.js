import {COINS,NON_BINANCE,TIMEFRAMES,validateCoinConfig} from "./config.js";

const TF_PINE={"15m":"15","30m":"30","1h":"60","4h":"240"};
export function pineResearchDraft(coin, profile) {
  if(!COINS.includes(coin)||NON_BINANCE.has(coin))throw new Error("Pine export requires a supported crypto symbol");
  const {coin:_c,symbol:_s,...settings}=profile;
  const p=validateCoinConfig(coin,settings);
  // Never misrepresent a 4th Node-only experiment as the 3rd RSI signal
  // in an unrelated Pine implementation.
  if(p.strategy==="regime_adaptive")
    throw new Error("Experimental regime-adaptive research has no validated Pine signal parity. Use the Node 60-day audit; TradingView export is deliberately blocked.");
  const mode=p.strategy==="trend_pullback"?1:p.strategy==="channel_breakout"?2:3;
  const inverted=p.direction==="reverse"?"true":"false";
  // This Pine draft intentionally makes no claim of fill-by-fill parity with server OHLC execution.
  return `//@version=6
// RESEARCH COMPANION ONLY; NOT validated against the Node.js engine or live execution.
// Asset: ${coin}; timeframe: ${p.timeframe}; strategy: ${p.strategy}; direction: ${p.direction}; exit: ${p.exitMode}.
// Binance SPOT source in Node.js differs from many TradingView futures feeds.
// Compare exact List of Trades exports before using any signal outside research.
// ATR trailing is recalculated only at closed bars; Pine bar emulator still differs.
strategy("Basit ${coin} ${p.timeframe} PAPER RESEARCH", overlay=true, initial_capital=10000, pyramiding=0, default_qty_type=strategy.fixed, commission_type=strategy.commission.percent, commission_value=0.10, slippage=1, process_orders_on_close=false, calc_on_every_tick=false)

float fast = ta.ema(close, 21)
float slow = ta.ema(close, 55)
float vol = ta.atr(14)
float osc = ta.rsi(close, 14)
float highestPrev = ta.highest(high, 20)[1]
float lowestPrev = ta.lowest(low, 20)[1]
bool correctSymbol = str.startswith(syminfo.ticker, "${coin}")
bool correctTimeframe = timeframe.period == "${TF_PINE[p.timeframe]}"
bool ready = barstate.isconfirmed and correctSymbol and correctTimeframe and bar_index >= 65 and vol / close * 100 >= 0.08
int mode = ${mode} // 1=pullback, 2=20-bar breakout, 3=RSI reversion
bool reverseSignal = ${inverted}

bool longRaw = mode == 1 ? (fast > slow and low[1] <= fast[1] and close > fast and close > close[1] and osc < 75) : mode == 2 ? (close > highestPrev and close > slow and osc < 80) : (osc[1] < 30 and osc >= 30 and close < slow)
bool shortRaw = mode == 1 ? (fast < slow and high[1] >= fast[1] and close < fast and close < close[1] and osc > 25) : mode == 2 ? (close < lowestPrev and close < slow and osc > 20) : (osc[1] > 70 and osc <= 70 and close > slow)
bool longSignal = ready and (reverseSignal ? shortRaw : longRaw)
bool shortSignal = ready and (reverseSignal ? longRaw : shortRaw)

float riskPct = ${p.riskPct}
float exposurePct = ${p.maxExposurePct}
float stopAtr = ${p.stopAtr}
float targetAtr = ${p.targetAtr}
bool enableTrail = ${p.exitMode==="atr_trail"?"true":"false"}
float trailAtr = ${p.trailAtr}
float trailR = ${p.trailActivateR}
int holdBars = ${p.maxHoldingBars}
float stopDistance = stopAtr * vol
float notional = math.min(strategy.equity * exposurePct / 100.0, strategy.equity * riskPct / 100.0 / math.max(stopDistance / close, 0.000001))
float orderQty = notional / close
var float lockedAtr = na
var int positionStart = na
var float trailingStop = na
var float favorableExtreme = na
var bool trailArmed = false

// Pine orders normally fill on the NEXT bar. No trade on incorrect chart/timeframe.
if (longSignal or shortSignal) and orderQty > 0
    if longSignal and strategy.position_size <= 0
        lockedAtr := vol
        strategy.entry("L", strategy.long, qty=orderQty)
    if shortSignal and strategy.position_size >= 0
        lockedAtr := vol
        strategy.entry("S", strategy.short, qty=orderQty)

if strategy.position_size != 0 and (strategy.position_size[1] == 0 or strategy.position_size * strategy.position_size[1] < 0)
    positionStart := bar_index
    float distanceAtEntry = stopAtr * nz(lockedAtr, vol)
    trailingStop := strategy.position_avg_price - math.sign(strategy.position_size) * distanceAtEntry
    favorableExtreme := na
    trailArmed := false
if strategy.position_size == 0
    positionStart := na
    trailingStop := na
    favorableExtreme := na
    trailArmed := false

float a = nz(lockedAtr,vol)
if strategy.position_size > 0
    if enableTrail and barstate.isconfirmed
        if close - strategy.position_avg_price >= trailR * stopAtr * a
            trailArmed := true
        if trailArmed
            favorableExtreme := na(favorableExtreme) ? high : math.max(favorableExtreme, high)
            trailingStop := math.max(trailingStop, math.min(favorableExtreme - trailAtr * vol, close * 0.9999))
    strategy.exit("XL", from_entry="L", stop=enableTrail ? trailingStop : strategy.position_avg_price - stopAtr * a, limit=enableTrail ? na : strategy.position_avg_price + targetAtr * a)
if strategy.position_size < 0
    if enableTrail and barstate.isconfirmed
        if strategy.position_avg_price - close >= trailR * stopAtr * a
            trailArmed := true
        if trailArmed
            favorableExtreme := na(favorableExtreme) ? low : math.min(favorableExtreme, low)
            trailingStop := math.min(trailingStop, math.max(favorableExtreme + trailAtr * vol, close * 1.0001))
    strategy.exit("XS", from_entry="S", stop=enableTrail ? trailingStop : strategy.position_avg_price + stopAtr * a, limit=enableTrail ? na : strategy.position_avg_price - targetAtr * a)
if not na(positionStart) and bar_index - positionStart >= holdBars
    strategy.close_all(comment="TIME_EXIT")

plot(fast, "EMA 21", color=color.aqua)
plot(slow, "EMA 55", color=color.orange)
bgcolor(not correctSymbol or not correctTimeframe ? color.new(color.red, 87) : na, title="Wrong chart or timeframe")
plotshape(longSignal, title="Research LONG", style=shape.triangleup, location=location.belowbar, color=color.lime, size=size.tiny)
plotshape(shortSignal, title="Research SHORT", style=shape.triangledown, location=location.abovebar, color=color.red, size=size.tiny)
`;
}
