/**
 * Basit: deterministic, PAPER-ONLY, mark-triggered intrabar order state machine.
 * No HTTP access, no real order integration, no Binance credentials.
 * This is an adapter-ready module, NOT a patch deployed into the existing GitHub engine.
 * Feed contract: Futures MARK price + same-timestamp executable bid/ask quote.
 */
const SIDE = new Set(['LONG', 'SHORT']);
const finite = x => typeof x === 'number' && Number.isFinite(x);
function requireFinite(name, v, greaterThan = -Infinity) {
  if (!finite(v) || v <= greaterThan) throw new Error(`${name} must be finite and > ${greaterThan}`);
}
const ROUND = x => Math.round(x * 1e10) / 1e10;

function createPaperBook({initialCapital = 1000, riskPerTradePct = 0.25,
  feeRate = 0.0005, slippageRate = 0.00025, maxNotionalMultiple = 1.5,
  entryWindowMs = 90_000, maxQuoteAgeMs = 4000, maxSpreadPct = 0.75, trailStartR = 1,
  trailOffsetATR = 1.5, moveToBreakEven = true} = {}) {
  for (const [k, v] of Object.entries({initialCapital, riskPerTradePct, maxNotionalMultiple,
    entryWindowMs, maxQuoteAgeMs, maxSpreadPct, trailStartR, trailOffsetATR})) requireFinite(k, v, 0);
  for (const [k, v] of Object.entries({feeRate, slippageRate})) {
    if (!finite(v) || v < 0 || v > 0.02) throw new Error(`Invalid ${k}`);
  }
  return {version: 1, mode: 'PAPER_ONLY', initialCapital, equity: initialCapital,
    realizedPnl: 0, config: {riskPerTradePct, feeRate, slippageRate,
      maxNotionalMultiple, entryWindowMs, maxQuoteAgeMs, maxSpreadPct, trailStartR, trailOffsetATR,
      moveToBreakEven}, pending: {}, positions: {}, lastQuoteAt: {},
    seenSignals: {}, trades: [], events: []};
}

function event(book, type, fields) {
  const e = {seq: book.events.length + 1, type, ...fields};
  book.events.push(e);
  return e;
}

/**
 * Confirm signal ONLY after the signal candle has finished.
 * An entry is NEVER backdated to the candle's opening or close price.
 */
function confirmClosedBarSignal(book, {
  signalId, coin, side, closeAt, receivedAt, atr, stopATR = 2,
  targetATR = 3, timeframeMs = 1800000
}) {
  if (book.mode !== 'PAPER_ONLY') throw new Error('PAPER_ONLY guard');
  if (!/^[A-Z0-9]{2,15}$/.test(coin || '') || !SIDE.has(side)) throw new Error('Invalid coin or side');
  if (typeof signalId !== 'string' || signalId.length < 1) throw new Error('signalId is required');
  for (const [k, v] of Object.entries({closeAt, receivedAt, atr, stopATR, targetATR, timeframeMs}))
    requireFinite(k, v, 0);
  if (receivedAt < closeAt) return {status: 'REJECT_NOT_CLOSED'};
  const scopedId = `${coin}|${signalId}`;
  if (book.seenSignals[scopedId]) return {status: 'DUPLICATE_SIGNAL'};
  book.seenSignals[scopedId] = true;
  if (book.positions[coin] || book.pending[coin]) return {status: 'SKIP_ALREADY_ACTIVE'};
  if (receivedAt > closeAt + book.config.entryWindowMs) {
    event(book, 'MISSED_ENTRY', {signalId, coin, side, at: receivedAt,
      eligibleAt: closeAt, reason: 'Signal received after eligible entry window'});
    return {status: 'MISSED_ENTRY'};
  }
  book.pending[coin] = {signalId, coin, side, eligibleAt: closeAt,
    expiresAt: closeAt + book.config.entryWindowMs, atr, stopATR, targetATR,
    timeframeMs};
  event(book, 'ENTRY_PENDING', {coin, side, signalId, at: receivedAt,
    eligibleAt: closeAt, expiresAt: book.pending[coin].expiresAt});
  return {status: 'PENDING_NEXT_AVAILABLE_QUOTE'};
}

function entryPrice(quote, side, slippageRate) {
  return (side === 'LONG' ? quote.ask : quote.bid) *
    (side === 'LONG' ? 1 + slippageRate : 1 - slippageRate);
}
function exitPrice(quote, side, slippageRate) {
  return (side === 'LONG' ? quote.bid : quote.ask) *
    (side === 'LONG' ? 1 - slippageRate : 1 + slippageRate);
}
function closePosition(book, pos, quote, reason) {
  const fill = exitPrice(quote, pos.side, book.config.slippageRate);
  const gross = (pos.side === 'LONG' ? 1 : -1) * pos.qty * (fill - pos.entry);
  const exitFee = fill * pos.qty * book.config.feeRate;
  const net = gross - pos.entryFee - exitFee;
  book.equity += gross - exitFee;
  book.realizedPnl += net;
  const trade = {coin: pos.coin, side: pos.side, entryAt: pos.entryAt,
    exitAt: quote.at, entry: pos.entry, exit: fill, qty: pos.qty,
    originalStop: pos.initialStop, finalStop: pos.stop, target: pos.target,
    gross: ROUND(gross), fees: ROUND(pos.entryFee + exitFee),
    netPnl: ROUND(net), reason, source: 'FUTURES_MARK_WITH_QUOTES_PAPER_ONLY'};
  book.trades.push(trade);
  delete book.positions[pos.coin];
  event(book, 'PAPER_EXIT', {...trade, at: quote.at});
  return trade;
}

/**
 * Expected quote: {coin, at, receivedAt, source:'FUTURES_MARK', mark, bid, ask}.
 * All values must be captured live. A historical candle is NOT a valid quote.
 * Stop/TP are evaluated BEFORE trailing updates. No repaint or hindsight.
 */
function onLiveQuote(book, quote) {
  if (book.mode !== 'PAPER_ONLY') throw new Error('Real execution disabled');
  if (!quote || !/^[A-Z0-9]{2,15}$/.test(quote.coin || '')) throw new Error('Invalid market');
  if (quote.source !== 'FUTURES_MARK') return {status: 'REJECT_UNVERIFIED_PRICE_SOURCE'};
  for (const key of ['at', 'receivedAt', 'mark', 'bid', 'ask']) requireFinite(key, quote[key], 0);
  if (quote.bid > quote.ask || quote.mark < quote.bid * 0.93 || quote.mark > quote.ask * 1.07)
    return {status: 'REJECT_BAD_QUOTE'};
  const spreadPct = 100 * (quote.ask - quote.bid) / quote.mark;
  if (spreadPct > book.config.maxSpreadPct) return {status: 'REJECT_EXCESS_SPREAD'};
  if (quote.receivedAt < quote.at || quote.receivedAt - quote.at > book.config.maxQuoteAgeMs)
    return {status: 'REJECT_STALE_QUOTE'};
  if (book.lastQuoteAt[quote.coin] >= quote.at) return {status: 'REJECT_DUPLICATE_OR_OUT_OF_ORDER'};
  book.lastQuoteAt[quote.coin] = quote.at;
  const pos = book.positions[quote.coin];
  if (pos) {
    const stop = pos.side === 'LONG' ? quote.mark <= pos.stop : quote.mark >= pos.stop;
    const target = pos.side === 'LONG' ? quote.mark >= pos.target : quote.mark <= pos.target;
    if (stop || target) {
      const trade = closePosition(book, pos, quote, stop ? 'STOP' : 'TARGET');
      return {status: 'PAPER_EXIT', reason: trade.reason, netPnl: trade.netPnl};
    }
    const move = (pos.side === 'LONG' ? 1 : -1) * (quote.mark - pos.entry);
    if (move >= book.config.trailStartR * pos.initialRisk) {
      let candidate = quote.mark + (pos.side === 'LONG' ? -1 : 1) *
        pos.atr * book.config.trailOffsetATR;
      if (book.config.moveToBreakEven) candidate = pos.side === 'LONG' ?
        Math.max(candidate, pos.entry) : Math.min(candidate, pos.entry);
      const better = pos.side === 'LONG' ? candidate > pos.stop : candidate < pos.stop;
      if (better) {
        pos.stop = candidate;
        event(book, 'TRAIL_UPDATED', {coin: quote.coin, at: quote.at, newStop: ROUND(candidate)});
        return {status: 'TRAIL_UPDATED', stop: candidate};
      }
    }
    return {status: 'POSITION_MONITORED'};
  }
  const pending = book.pending[quote.coin];
  if (!pending) return {status: 'FLAT'};
  if (quote.at < pending.eligibleAt) return {status: 'WAIT_CANDLE_CLOSE'};
  if (quote.at > pending.expiresAt) {
    delete book.pending[quote.coin];
    event(book, 'MISSED_ENTRY', {coin: quote.coin, side: pending.side, at: quote.at,
      signalId: pending.signalId, eligibleAt: pending.eligibleAt,
      reason: 'No fresh executable quote during next-candle entry window'});
    return {status: 'MISSED_ENTRY'};
  }
  const entry = entryPrice(quote, pending.side, book.config.slippageRate);
  const dist = pending.atr * pending.stopATR;
  const sideSign = pending.side === 'LONG' ? 1 : -1;
  const stop = entry - sideSign * dist;
  const target = entry + sideSign * pending.atr * pending.targetATR;
  if (stop <= 0 || target <= 0 || dist / entry >= 0.05) {
    delete book.pending[quote.coin];
    event(book, 'ENTRY_REJECTED', {coin: quote.coin, at: quote.at, reason:'INVALID_STOP_OR_TARGET'});
    return {status: 'SKIP_INVALID_STOP_OR_TARGET'};
  }
  const qty = Math.min(book.equity * book.config.riskPerTradePct / 100 / dist,
    book.equity * book.config.maxNotionalMultiple / entry);
  if (!(qty > 0)) { delete book.pending[quote.coin];
    event(book,'ENTRY_REJECTED',{coin:quote.coin,at:quote.at,reason:'ZERO_SIZE'});
    return {status: 'SKIP_ZERO_SIZE'}; }
  const fee = qty * entry * book.config.feeRate;
  if (fee >= book.equity) { delete book.pending[quote.coin];
    event(book,'ENTRY_REJECTED',{coin:quote.coin,at:quote.at,reason:'INSUFFICIENT_PAPER_CASH'});
    return {status: 'SKIP_INSUFFICIENT_PAPER_CASH'}; }
  book.equity -= fee;
  const newPos = {coin: pending.coin, side: pending.side, qty, entry,
    entryFee: fee, stop, initialStop: stop, target,
    initialRisk: dist, atr: pending.atr, entryAt: quote.at,
    signalId: pending.signalId};
  book.positions[quote.coin] = newPos;
  delete book.pending[quote.coin];
  event(book, 'PAPER_ENTRY', {coin: quote.coin, side: pending.side, at: quote.at,
    entry: ROUND(entry), stop: ROUND(stop), target: ROUND(target), qty: ROUND(qty),
    signalId: pending.signalId, source: 'LIVE_FUTURES_MARK_AND_QUOTES_PAPER_ONLY'});
  return {status: 'PAPER_ENTRY', position: {...newPos}};
}

/**
 * Explicit clock progression independent of quotes. Call on a scheduler AND on
 * service recovery, before accepting fresh signals. Never invents a fill.
 * All time values are Unix epoch milliseconds.
 */
function expirePendingEntries(book, now) {
  if (!book || book.mode !== 'PAPER_ONLY') throw new Error('PAPER_ONLY guard');
  requireFinite('now', now, 0);
  const expired = [];
  for (const [coin, pending] of Object.entries(book.pending)) {
    if (now > pending.expiresAt) {
      delete book.pending[coin];
      event(book, 'MISSED_ENTRY', {coin, side: pending.side, at: now,
        signalId: pending.signalId, eligibleAt: pending.eligibleAt,
        expiresAt: pending.expiresAt, reason: 'No fresh quote by entry deadline'});
      expired.push(coin);
    }
  }
  return {status:expired.length?'EXPIRED_PENDING':'NO_EXPIRED_PENDING', coins:expired};
}

/** Read-only historical-bar warning. It can NEVER be used as a live fill. */
function historicalBarTouch(position, {high, low}) {
  if (!position || !finite(high) || !finite(low) || low <= 0 || high < low)
    return {status: 'BAD_BAR'};
  const {stop, target, side} = position;
  if (!SIDE.has(side)) return {status: 'BAD_POSITION'};
  const touchedStop = side === 'LONG' ? low <= stop : high >= stop;
  const touchedTarget = side === 'LONG' ? high >= target : low <= target;
  return {status: touchedStop && touchedTarget ? 'AMBIGUOUS_BOTH_TOUCHED' :
    touchedStop ? 'STOP_TOUCHED' : touchedTarget ? 'TARGET_TOUCHED' : 'NONE',
    notAnExecutableFill: true};
}

function validateSnapshot(book) {
  if (!book || book.mode !== 'PAPER_ONLY' || book.version !== 1) throw new Error('Invalid paper snapshot');
  if (!(finite(book.equity)&&book.equity>=0) || !finite(book.realizedPnl))
    throw new Error('Invalid equity/pnl');
  if (!book.config || !(book.config.maxSpreadPct>0)) throw new Error('Invalid quote policy');
  for (const [coin, p] of Object.entries(book.positions)) {
    if (p.coin !== coin || !SIDE.has(p.side) || !(p.qty > 0) || !(p.entry > 0))
      throw new Error(`Invalid saved position for ${coin}`);
    if (!(p.side === 'LONG' ? p.stop < p.target : p.stop > p.target))
      throw new Error(`Invalid stop/target for ${coin}`);
  }
  return true;
}

const fs=require("node:fs"),PATH="/data/btc-v3-forward-canary.json",BARS_MS=1800000;
const SEED=[[1793934000000,76162.5,76247,75910.1,75938.3,1991.79],[1793935800000,75938.1,75960,75731,75880.7,2564.867],[1793937600000,75880.6,75886,75588.9,75630.8,2246.15],[1793939400000,75630.8,75826.4,75588,75742.1,1732.413],[1793941200000,75742.1,75787.7,75428.5,75478,2639.189],[1793943000000,75477.9,75742,75327.7,75669.5,2870.378],[1793944800000,75669.4,75669.4,75423.4,75636.7,2150.175],[1793946600000,75636.7,75764.6,75534,75670,1429.363],[1793948400000,75670.1,75679.1,75300.5,75325.7,2984.227],[1793950200000,75325.8,75800,75260.4,75572.8,5892.735],[1793952000000,75572.9,75785.4,75446,75616.9,2986.284],[1793953800000,75616.8,75727.3,75501.1,75640.2,1153.728],[1793955600000,75640.2,76253.6,75629.9,76122.8,5295.356],[1793957400000,76122.8,76242.4,76020,76148.8,2064.708],[1793959200000,76148.7,76206.9,76044.5,76139,1250.775],[1793961000000,76139,76272.5,76033.4,76033.4,1458.581],[1793962800000,76033.4,76101.5,75925,76084.2,1848.061],[1793964600000,76084.1,76227.2,76068,76117.3,1223.203],[1793966400000,76117.2,76350.9,76031.7,76300,2278.428],[1793968200000,76299.9,76313.4,75978,76005.5,2008.166],[1793970000000,76005.5,76077.3,75783.9,76011.4,4657.773],[1793971800000,76011.4,76085.6,75560.4,75863.6,7808.705],[1793973600000,75863.7,75913.2,75439,75602.5,5050.664],[1793975400000,75602.6,76123.3,75270.5,75517.2,13419.053],[1793977200000,75517.3,75822,74810.8,75614.9,20772.632],[1793979000000,75614.8,75858.8,75258,75832.8,5529.875],[1793980800000,75832.8,75848,75376,75753.6,4288.314],[1793982600000,75753.6,76045.9,75596,75978.4,4949.906],[1793984400000,75978.5,76126,75807.4,75854.9,3275.349],[1793986200000,75854.9,75919.6,75472.8,75750,3112.105],[1793988000000,75750.1,75832,75633,75828.4,1075.693],[1793989800000,75828.5,75972.5,75740,75764.8,1294.642],[1793991600000,75764.9,75811.8,75644,75674.8,1191.976],[1793993400000,75674.8,75866.1,75666.5,75863.8,782.868],[1793995200000,75863.8,75986.7,75720,75790.8,958.22],[1793997000000,75790.7,75900,75762.5,75860,2972.064],[1793998800000,75860,75886.7,75746,75764,1119.161],[1794000600000,75764,75900.8,75689,75889.8,627.23],[1794002400000,75889.8,76182.5,75889.8,76022.4,2024.389],[1794004200000,76022.3,76034,75863.3,75871.6,911.328],[1794006000000,75871.7,75921.9,75854,75898.7,661.167],[1794007800000,75898.7,75960,75777.8,75810.1,1310.177],[1794009600000,75810,75943.5,75805,75901.1,804.532],[1794011400000,75901,75916,75857,75867,391.843],[1794013200000,75867.1,75965.1,75819.9,75867,591.534],[1794015000000,75867.1,76000,75866,76000,526.569],[1794016800000,76000,76067.5,75999.9,76024.8,669.686],[1794018600000,76024.7,76064,75976,76008,601.027],[1794020400000,76008,76068.9,75962,75967,420.101],[1794022200000,75967,75986.6,75742.3,75864,2554.287],[1794024000000,75864,75865.8,75803.8,75820.9,563.718],[1794025800000,75820.9,75888,75811.4,75864.3,396.871],[1794027600000,75864.3,76014.1,75851,75985.4,759.375],[1794029400000,75985.4,76011,75960,75994.9,614.04],[1794031200000,75994.9,76030.8,75973.2,76026.4,711.329],[1794033000000,76026.3,76030,75994,76011.2,247.986],[1794034800000,76011.2,76038,75962,75980.3,398.827],[1794036600000,75980.3,76087.9,75968,76053.5,783.964],[1794038400000,76053.6,76107.2,76050.2,76080.3,768.338],[1794040200000,76080.3,76161.1,76079,76161,654.357],[1794042000000,76161.1,76210.4,76031.3,76037.6,1544.772],[1794043800000,76037.5,76094,75980.9,76015.5,711.392],[1794045600000,76015.4,76043.8,75913.8,75928.8,678.363],[1794047400000,75928.8,75965,75909,75961.9,516.614],[1794049200000,75962,76002.5,75890,75934.5,440.934],[1794051000000,75934.4,75993.4,75934.4,75945.2,433.528],[1794052800000,75945.2,75981.2,75940.2,75974,228.43],[1794054600000,75974,75974,75786.8,75860.8,2022.317],[1794056400000,75860.8,75878.8,75791.1,75863.8,678.551],[1794058200000,75863.8,75950.3,75863.7,75903.1,533.856],[1794060000000,75903,75919,75895,75900.1,361.624],[1794061800000,75900,75950.1,75900,75916.3,520.018],[1794063600000,75916.4,75916.4,75805.4,75825.7,555.55],[1794065400000,75825.6,75825.7,75562,75728,2450.77],[1794067200000,75728,75770.8,75660,75666.1,686.296],[1794069000000,75666.1,75756.4,75666.1,75712.2,450.359],[1794070800000,75712.2,75790,75712.2,75763.7,350.201],[1794072600000,75763.7,75845.5,75763.6,75809.4,428.539],[1794074400000,75809.3,75860.1,75771.7,75774,485.323],[1794076200000,75774,75805.4,75765.2,75765.3,372.662],[1794078000000,75765.3,75798.6,75742.1,75766.4,360.269],[1794079800000,75766.3,75772.5,75718.9,75772.5,397.532],[1794081600000,75772.5,75776,75722,75724.1,320.643],[1794083400000,75724.1,75724.2,75571.6,75657.7,1311.071],[1794085200000,75657.6,75677.3,75575.9,75603,705.294],[1794087000000,75602.9,75715.9,75526.9,75715.8,828.898],[1794088800000,75715.9,75779.2,75688.3,75691,674.104],[1794090600000,75691,75779.1,75688.3,75749.1,497.215],[1794092400000,75749.1,75798.6,75692,75753.8,699.952],[1794094200000,75753.7,75895.5,75753.7,75836,774.08],[1794096000000,75836,75836.1,75763.3,75763.4,383.477],[1794097800000,75763.3,75775.1,75697.9,75775.1,368.352],[1794099600000,75775.1,75797,75744.1,75752.8,445.01],[1794101400000,75752.9,75775.6,75713.3,75713.3,270.705],[1794103200000,75713.3,75727.1,75620.8,75700.8,727.649],[1794105000000,75700.7,75766.8,75640.1,75758,485.239],[1794106800000,75758,75899,75757.9,75841.7,733.841],[1794108600000,75841.5,75903.9,75822.9,75887.8,761.654],[1794110400000,75887.8,75942.3,75887.7,75914.5,462.935],[1794112200000,75914.5,75922.1,75807.3,75830.2,340.668],[1794114000000,75830.2,75877.3,75830.2,75847.9,224.977],[1794115800000,75847.9,75847.9,75771.6,75800,382.261],[1794117600000,75800,75824,75756.4,75819.4,367.105],[1794119400000,75819.4,75834,75742.1,75801.8,584.873],[1794121200000,75801.8,75841.8,75801.7,75820.2,390.438],[1794123000000,75820.2,75966,75812,75939,1118.48],[1794124800000,75938.9,75939,75839.8,75860,499.587],[1794126600000,75860.1,75920,75850,75900.4,459.861],[1794128400000,75900.4,75907.3,75842.6,75871,472.839],[1794130200000,75871,75934.5,75862.5,75899.5,271.315],[1794132000000,75899.6,75903.4,75840.4,75840.5,329.625],[1794133800000,75840.4,75882.7,75768.7,75861.4,462.384],[1794135600000,75861.3,75998.8,75861.3,75943.5,650.971],[1794137400000,75943.5,75963.8,75931,75944.3,364.762],[1794139200000,75944.2,75960.9,75913.6,75948,306.328],[1794141000000,75948.1,75967.4,75892.8,75944.9,418.49],[1794142800000,75945,76168.8,75944.9,76028.2,1974.52],[1794144600000,76028.3,76053.9,75858.5,75895.9,1103.409],[1794146400000,75895.9,75954.3,75851.4,75919.9,724.924],[1794148200000,75920,76027.9,75920,76007,677.471],[1794150000000,76007,76041.7,75961.7,76026.1,531.749],[1794151800000,76026,76067.8,76005.2,76038.9,429.833],[1794153600000,76038.9,76070,75979.6,76016.9,642.032],[1794155400000,76016.9,76016.9,75704.2,75745.4,2108.117],[1794157200000,75745.3,75825.4,75634,75663.2,1465.453],[1794159000000,75663.1,75773.6,75636,75716,978.593],[1794160800000,75716,75920.1,75700,75878.3,1306.117],[1794162600000,75878.4,75937.5,75878.4,75913.6,565.876],[1794164400000,75913.6,75913.6,75796.2,75851.4,399.764],[1794166200000,75851.4,75902.8,75840.3,75894.7,220.831],[1794168000000,75894.6,75913,75817.2,75863.2,373.654],[1794169800000,75863.2,75868,75715.8,75715.9,553.725],[1794171600000,75715.9,75756.6,75649.2,75673.9,903.527],[1794173400000,75674,75714.9,73333,74097.4,27122.222],[1794175200000,74097.4,74735.3,73988.5,74420.1,11453.318],[1794177000000,74420.1,74511.7,74147.8,74438.9,5704.04],[1794178800000,74438.8,75724.4,74407.2,75382.3,13820.209],[1794180600000,75382.4,75437.2,74570,74823.5,6794.678],[1794182400000,74823.4,75159.8,74453.7,75015,6822.137],[1794184200000,75014.9,75249.2,74791.6,75213.3,3069.598],[1794186000000,75213.4,75470,74720.5,74733.8,4248.102],[1794187800000,74733.7,75308.4,74662.2,75138.4,3311.615],[1794189600000,75138.3,75547.3,75088,75487.9,2472.748],[1794191400000,75488,75575,75208.1,75248.7,2478.514],[1794193200000,75248.7,75292.4,74824,75043.2,3322.12],[1794195000000,75043.3,75103.8,74808,74825.1,2228.824],[1794196800000,74825.1,75019.1,74772.2,74933.2,1600.981],[1794198600000,74933.2,75067.7,74717,74800,1548.03],[1794200400000,74799.9,74799.9,74483.4,74528.3,3487.423],[1794202200000,74528.3,74589,74288.6,74440.3,4052.442],[1794204000000,74440.4,74630.6,74250,74268.8,3004.729],[1794205800000,74268.9,74362.1,73925,74271.1,6020.991],[1794207600000,74271,74360.9,73751.2,73935.4,6181.096],[1794209400000,73935.3,74196.2,73728.5,73844.1,4198.062],[1794211200000,73844.1,74227,73715.1,74150,5271.33],[1794213000000,74150,74550,74133.4,74524.7,4617.829],[1794214800000,74524.7,74715.1,74056.3,74279.4,5574.022],[1794216600000,74279.4,74366.3,74166,74254.1,1901.214],[1794218400000,74254.1,74323,74087.4,74255.3,1966.497],[1794220200000,74255.3,74255.3,74023.9,74125.5,1610.381],[1794222000000,74125.4,74799.9,74030,74447.5,5451.48],[1794223800000,74447.5,74728,74338.4,74345.1,2475.696],[1794225600000,74345.1,74780,74333,74743.9,2431.1],[1794227400000,74743.9,75088.4,74711.1,74895.8,5331.333],[1794229200000,74895.8,74977.3,74566.2,74748.5,4368.843],[1794231000000,74748.4,74835.5,74572,74694.3,2136.107],[1794232800000,74694.2,74700,74460.2,74596.2,2018.464],[1794234600000,74596.2,75061.7,74329,74871.1,8273.705],[1794236400000,74871,75260,74615.5,75060,7391.128],[1794238200000,75059.9,75547.7,75057.2,75500,7033.169],[1794240000000,75500,75520,74742.5,74804.2,8897.195],[1794241800000,74804.1,75077.1,74785.4,75035.5,2256.616],[1794243600000,75035.5,75035.6,74689,74822.2,3342.23],[1794245400000,74822.2,74845.3,74505.3,74755.6,2192.891],[1794247200000,74755.6,74862,74403.9,74530.5,1779.959],[1794249000000,74530.4,74676.7,74530.4,74675,1100.516],[1794250800000,74674.9,74742.7,74550.5,74550.5,1076.378],[1794252600000,74550.5,75221,74550.5,74856.7,4604.816],[1794254400000,74856.6,75012.9,74761.5,74813.6,1967.891],[1794256200000,74813.6,74915.2,74653.3,74845.1,1417.519],[1794258000000,74845.2,75005.9,74774.2,74975.7,1158.321],[1794259800000,74975.7,75045,74806.3,75004,1614.03],[1794261600000,75004.1,75126.7,74903,75050.3,1603.67],[1794263400000,75050.3,75323.7,75050.2,75256.5,2614.879],[1794265200000,75256.5,75277.4,75064.3,75250.9,1563.168],[1794267000000,75250.9,75361.9,75150,75327,1305.569],[1794268800000,75327.1,75411,75084,75102.8,1814.073],[1794270600000,75102.8,75102.9,74941.9,75052,1583.437],[1794272400000,75052,75260.6,75047.2,75123.4,1506.125],[1794274200000,75123.4,75126.5,74889.2,75046.3,1550.808],[1794276000000,75046.3,75075,74806.9,74862.1,1171.88],[1794277800000,74862,74938,74755,74843.5,1212.758],[1794279600000,74843.5,74865,74605.9,74634.1,1609.141],[1794281400000,74634.2,74679.3,74343,74537.5,2980.658],[1794283200000,74537.4,74799.9,74513.2,74799.9,1618.261],[1794285000000,74799.9,74827.3,74609,74754.7,1038.962],[1794286800000,74754.8,74887.3,74710.8,74779.9,848.577],[1794288600000,74780,74977.3,74723,74787.8,973.042],[1794290400000,74787.8,74789.6,74541.7,74662.7,1578.789],[1794292200000,74662.7,74700,74577.2,74627,816.779],[1794294000000,74627.1,74807.3,74611,74776.4,1109.556],[1794295800000,74776.3,74966.7,74753.4,74805.4,2088.776],[1794297600000,74805.5,74858.4,74625.3,74641.9,1458.435],[1794299400000,74641.9,74700,74425,74699.9,3124.727],[1794301200000,74699.9,74699.9,74142.1,74432.7,6189.748],[1794303000000,74432.6,74517.3,74264.9,74481.9,1310.848],[1794304800000,74481.9,74527.6,74177,74300.2,1922.096],[1794306600000,74300.2,74308.9,74079.1,74200.3,2131.218],[1794308400000,74200.4,74393.6,74116,74294.6,1581.465],[1794310200000,74294.5,74432.9,74100,74389.7,1208.3],[1794312000000,74389.8,74394.7,74204.2,74232.5,805.42],[1794313800000,74232.4,74373,74109.3,74358.9,1413.454],[1794315600000,74358.8,74427.1,74191.9,74380.2,3180.955],[1794317400000,74380.2,74788.2,73368,73714.9,26092.852],[1794319200000,73714.9,73960,73640.1,73746.8,3963.434],[1794321000000,73746.9,74373.1,73573,74373,8709.964],[1794322800000,74373.1,74824.1,74022,74051.1,9481.81],[1794324600000,74051.1,74070.5,72808.3,73180,23029.802],[1794326400000,73180.1,73525.9,73150,73237,7284.24],[1794328200000,73237.1,73257.6,72691,72844.5,10852.625],[1794330000000,72844.4,73111,72809.2,73021.6,3177.852],[1794331800000,73021.6,73255.6,72737.9,73253.4,3470.368],[1794333600000,73253.5,73389,73073,73301.6,3403.977],[1794335400000,73301.7,73648,73289.2,73455.6,4250.597],[1794337200000,73455.6,73471.4,73303,73391.4,1229.867],[1794339000000,73391.3,73562.1,73295.8,73437.7,1662.044],[1794340800000,73437.6,73733.8,73278.6,73642.4,2416.18],[1794342600000,73642.4,73844,73528.8,73756.6,2514.688],[1794344400000,73756.7,73994.9,73756.6,73943.4,1974.995],[1794346200000,73943.3,74027.1,73787.1,73820,1278.625],[1794348000000,73819.9,73955.1,73633.6,73643.6,1368.093],[1794349800000,73643.5,73831.9,73594.3,73666.5,1168.381],[1794351600000,73666.5,73741.7,73522.4,73647.6,1387.987],[1794353400000,73647.7,73805,73637.4,73762.9,1036.502],[1794355200000,73762.9,73786,73475.7,73628.1,2201.125],[1794357000000,73628,73734.4,73482.1,73514.4,1440.279],[1794358800000,73514.4,73776.1,73328.4,73749.5,2160.364],[1794360600000,73749.6,74000,73573,73573.1,2948.503],[1794362400000,73573.1,73652,73218.8,73332.4,3067.783],[1794364200000,73332.5,73758.9,73184.3,73615.3,3085.923],[1794366000000,73615.3,73860,73570.1,73748.3,1728.312],[1794367800000,73748.4,73787.5,73678,73740.1,799.684],[1794369600000,73740.1,73865.1,73444.6,73650.9,1999.41],[1794371400000,73650.8,73824.1,73634.8,73703.2,1157.562],[1794373200000,73703.2,73884,73656,73736.9,1257.601],[1794375000000,73736.9,73938,73724.1,73895.6,1073.382],[1794376800000,73895.6,73913.8,73777.2,73785.1,1058.447],[1794378600000,73785.2,73848.4,73539.9,73586.4,2108.97],[1794380400000,73586.4,73965.5,73500,73892.3,2626.219],[1794382200000,73892.4,74087.6,73811.2,74064.7,3829.821],[1794384000000,74064.8,74156.6,73745.2,73759.8,3040.446],[1794385800000,73759.7,73810,73666.3,73699.7,1819.321],[1794387600000,73699.6,73843.2,73580,73730.8,1912.994],[1794389400000,73730.8,73765,73527.4,73761.1,1577.87],[1794391200000,73761,73975,73640,73975,1788.026],[1794393000000,73975,74123.3,73886.3,74017.9,3680.056],[1794394800000,74018,74089.8,73902.5,73976.8,1563.914],[1794396600000,73976.8,74039.9,73940.2,73963.2,956.563],[1794398400000,73963.3,74066.9,73804.8,73914.4,1687.274],[1794400200000,73914.4,74048,73820.1,73854.5,1356.717],[1794402000000,73854.5,73967.1,73706,73830.7,1864.699],[1794403800000,73830.7,73922.7,73641.6,73773.7,2005.365],[1794405600000,73773.6,73858.9,73457.5,73507.4,3760.63],[1794407400000,73507.5,73815.7,73357.9,73540.1,6347.4],[1794409200000,73540.1,73761.5,73360.6,73631.2,3685.141],[1794411000000,73631.3,74456,73590,73953.5,11064.976],[1794412800000,73953.4,74369.7,73888,74283.9,6773.504],[1794414600000,74283.9,74388,74144,74224.7,2731.118],[1794416400000,74224.8,74750,74110.6,74444.4,6279.055],[1794418200000,74444.3,74618.5,74355.9,74487.4,2018.837],[1794420000000,74487.4,74529.1,74361.9,74433.3,2054.954],[1794421800000,74433.4,74613.1,74370,74455.2,2119.256],[1794423600000,74455.2,74480.1,74150.4,74397.2,3369.728],[1794425400000,74397.3,74471.6,74280.9,74381.4,1163.996],[1794427200000,74381.5,74592.2,74315.4,74497,1676.955],[1794429000000,74497,74727,74440.1,74644.2,2046.859],[1794430800000,74644.2,74709.7,74550.8,74672.3,1296.314],[1794432600000,74672.4,74771.4,74346.3,74359.9,2027.611],[1794434400000,74360,74529.7,74266.2,74267.3,1235.482],[1794436200000,74267.3,74304.4,73853.4,73910.1,3247.993],[1794438000000,73910.1,74046.5,73444.5,73771.4,4985.983],[1794439800000,73771.3,74090.1,73746.9,73980,2259.069],[1794441600000,73979.9,74139.6,73810.2,74073.5,1603.349],[1794443400000,74073.5,74191.7,73960.9,74050,1823.295],[1794445200000,74050,74062.8,73580,73609.7,3989.921],[1794447000000,73609.8,73763.2,73600.8,73684.2,1602.724],[1794448800000,73684.2,74065.3,73560,73928.7,2542.922],[1794450600000,73928.7,74005.6,73758.1,73779.8,1296.636],[1794452400000,73779.9,73838.6,73682.6,73814.2,1318.238],[1794454200000,73814.1,73857.8,73692.7,73771.4,977.79],[1794456000000,73771.5,73836.4,73704,73704,514.429],[1794457800000,73704,73800,73605,73701.4,954.55],[1794459600000,73701.3,73703.1,73506.2,73597.5,2126.396],[1794461400000,73597.5,73649.3,73499,73554.5,1147.995],[1794463200000,73554.5,73708.5,73513.3,73653.1,1074.108],[1794465000000,73653.1,73653.1,73386.2,73493.6,1499.602],[1794466800000,73493.7,73623.4,73404.4,73578.9,1494.292],[1794468600000,73578.9,73627.5,73493.5,73619.1,993.999],[1794470400000,73619,73659.4,73475.5,73475.5,818.524],[1794472200000,73475.5,73585.5,73472.5,73561.3,846.788],[1794474000000,73561.3,73561.3,73221,73393.7,3209.983],[1794475800000,73393.7,73498.6,73361.4,73465.3,1159.036],[1794477600000,73465.2,73607.8,73332.4,73524.3,1281.589],[1794479400000,73524.3,73571.8,73403.4,73430.2,743.082],[1794481200000,73430.3,73450.9,73250,73268.6,1484.407],[1794483000000,73268.7,73274.6,72752.8,72930,7582.839],[1794484800000,72930,73131.5,72718,72800.1,6069.783],[1794486600000,72800,73007,72788.6,72886.4,2273.359],[1794488400000,72886.4,72949.7,72210.4,72565.1,13846.474]],HTML="<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>BTC Futures V3 Paper Canary</title><style>\n:root{color-scheme:dark;--bg:#071321;--panel:#102438;--line:#28455b;--txt:#eaf4ff;--muted:#9bb1c2;--ok:#49dfbc;--red:#f28f91;--warn:#ffd085}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--txt);font:14px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}main{max-width:1150px;margin:auto;padding:20px}header{display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap}h1{margin:0;font-size:25px}h2{margin:0 0 10px;font-size:17px}p{color:var(--muted)}a{color:#8dccfa}.banner{padding:12px;border:1px solid #99724e;background:#302920;border-radius:9px;color:#ffdfb3;margin:16px 0}.metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}.metric,.panel{background:var(--panel);border:1px solid var(--line);border-radius:11px;padding:15px}.metric small{display:block;color:var(--muted)}.metric strong{font-size:21px;display:block;margin-top:6px}.layout{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:14px}.full{grid-column:1/-1}.status{padding:9px;background:#152e41;border-radius:7px;margin-top:7px}.status span{color:var(--muted)}table{width:100%;border-collapse:collapse;font-size:12px;min-width:540px}td,th{text-align:left;padding:10px;border-bottom:1px solid var(--line)}th{color:var(--muted)}.scroll{overflow:auto}footer{font-size:12px;color:var(--muted);line-height:1.7;margin-top:18px}.good{color:var(--ok)}.bad{color:var(--red)}.warn{color:var(--warn)}@media(max-width:780px){.metrics{grid-template-columns:repeat(2,1fr)}.layout{grid-template-columns:1fr}.full{grid-column:auto}main{padding:12px}}</style></head><body><main><header><div><h1>BTC · Live Futures Paper Canary</h1><p>Separate forward-execution experiment · all times Saudi Arabia</p></div><a href=\"https://basit-login-dashboard-production.up.railway.app\">Back to main dashboard</a></header><div class=\"banner\"><strong>PAPER ONLY · NO REAL ORDERS · NO 20×–150× LEVERAGE.</strong> BTC has NOT passed out-of-sample profitability tests. This service has a separate $1,000 virtual ledger and is not connected to the old 27-coin wallet. Funding and liquidation are not modeled. Public read-only dashboard.</div>\n<div class=\"metrics\"><div class=\"metric\"><small>BTC Futures mark</small><strong id=\"mark\">—</strong><small id=\"markLag\">Feed loading</small></div><div class=\"metric\"><small>Futures bid/ask spread</small><strong id=\"spread\">—</strong><small id=\"bookLag\">Feed loading</small></div><div class=\"metric\"><small>Virtual equity</small><strong id=\"equity\">$1,000.00</strong></div><div class=\"metric\"><small>Recorded trades / P&L</small><strong id=\"closed\">0 / $0.00</strong></div></div>\n<div class=\"layout\"><div class=\"panel\"><h2>Feed and signal status</h2><div class=\"status\"><span>Mark feed:</span> <b id=\"markStatus\">Checking</b></div><div class=\"status\"><span>Quote feed:</span> <b id=\"bookStatus\">Checking</b></div><div class=\"status\"><span>Last Futures 30m close:</span> <b id=\"lastBar\">—</b></div><div class=\"status\"><span>Signal:</span> <b id=\"signal\">—</b></div><div class=\"status\"><span>Current state:</span> <b id=\"error\">—</b></div></div>\n<div class=\"panel\"><h2>Current paper position</h2><div id=\"position\">Waiting for a confirmed 30m Futures candle signal.</div><div id=\"pending\"></div><p id=\"refreshAt\"></p></div>\n<div class=\"panel full\"><h2>Forward paper trades (new ledger only)</h2><div class=\"scroll\"><table><thead><tr><th>Side</th><th>Entry (KSA)</th><th>Exit (KSA)</th><th>Entry</th><th>Exit</th><th>Reason</th><th>Net USDT</th></tr></thead><tbody id=\"trades\"><tr><td colspan=\"7\">No completed trades yet</td></tr></tbody></table></div></div>\n<div class=\"panel full\"><h2>Signal / entry / exit history</h2><div class=\"scroll\"><table><thead><tr><th>Time (KSA)</th><th>Event</th><th>Note</th></tr></thead><tbody id=\"events\"><tr><td colspan=\"3\">Waiting for Futures quotes</td></tr></tbody></table></div></div></div>\n<footer><strong>Execution:</strong> Signals use confirmed BTC Futures 30m candles and an experimental EMA/trend/volume filter. Positions enter only on fresh Futures bid/ask within 90 seconds of confirmation. Stops/targets are evaluated from live Futures mark updates, independent of 30m bars; modeled bid/ask, fees and slippage apply. Pending signals expire without quotes. State is atomically saved to a NEW volume. Not an actual exchange order; high-frequency moves, outages, funding, liquidation, brackets and real market impact may differ.</footer></main><script defer src=\"/ui.js\"></script></body></html>",CLIENT="\nconst el=id=>document.getElementById(id),num=(v,d=2)=>v==null?\"—\":Number(v).toLocaleString(\"en-US\",{minimumFractionDigits:d,maximumFractionDigits:d});\nconst ksa=v=>v?new Date(v).toLocaleString(\"en-GB\",{timeZone:\"Asia/Riyadh\",month:\"short\",day:\"2-digit\",hour:\"2-digit\",minute:\"2-digit\",hour12:true})+\" KSA\":\"—\";\nconst txt=(id,v)=>el(id).textContent=v;\nfunction refresh(){fetch(\"/api/state\",{cache:\"no-store\"}).then(r=>r.json()).then(s=>{\nconst f=s.feed||{},p=s.position,q=s.pending;\ntxt(\"mark\",num(f.mark,2));txt(\"markLag\",f.markAt?Math.max(0,Math.round((Date.now()-f.markAt)/1000))+\" seconds old\":\"Waiting\");\ntxt(\"spread\",f.spreadPct==null?\"—\":num(f.spreadPct,4)+\"%\");txt(\"bookLag\",f.bookAt?Math.max(0,Math.round((Date.now()-f.bookAt)/1000))+\" seconds old\":\"Waiting\");\ntxt(\"equity\",\"$\"+num(s.equity));txt(\"closed\",s.tradeCount+\" / $\"+num(s.realizedPnl));\ntxt(\"markStatus\",f.marketConnected?\"Connected\":\"Disconnected\");txt(\"bookStatus\",f.bookConnected?\"Connected\":\"Disconnected\");\ntxt(\"lastBar\",ksa(s.lastClosedAt));txt(\"signal\",s.lastSignal?(s.lastSignal.side+\" · \"+ksa(s.lastSignal.at)):\"No qualified new signal\");\ntxt(\"error\",s.fault||\"EXPERIMENTAL · WAIT FOR VALID SETUP\");\ntxt(\"position\",p?(p.side+\" · entry \"+num(p.entry)+\" · stop \"+num(p.stop)+\" · target \"+num(p.target)+\" · qty \"+num(p.qty,6)+\" BTC · unrealized $\"+num(s.unrealizedPnl)):\"FLAT — no forced entry\");\ntxt(\"pending\",q?(\"Pending \"+q.side+\" until \"+ksa(q.expiresAt)):\"No pending entry\");\ntxt(\"refreshAt\",\"Checked \"+ksa(s.asOf));\nconst row=(s.trades||[]).slice().reverse().slice(0,35).map(t=>\"<tr><td>\"+t.side+\"</td><td>\"+ksa(t.entryAt)+\"</td><td>\"+ksa(t.exitAt)+\"</td><td>\"+num(t.entry)+\"</td><td>\"+num(t.exit)+\"</td><td>\"+t.reason+\"</td><td>\"+num(t.netPnl)+\"</td></tr>\");\nel(\"trades\").innerHTML=row.join(\"\")||\"<tr><td colspan='7'>No completed forward trades yet</td></tr>\";\nel(\"events\").innerHTML=(s.events||[]).slice().reverse().slice(0,35).map(t=>\"<tr><td>\"+ksa(t.at)+\"</td><td>\"+t.type+\"</td><td>\"+String(t.note||t.reason||t.side||\"\").replaceAll(\"<\",\"&lt;\").slice(0,100)+\"</td></tr>\").join(\"\")||\"<tr><td colspan='3'>Waiting for events</td></tr>\";\n}).catch(e=>txt(\"error\",\"Connection error: \"+e.message));}\nrefresh();setInterval(()=>{if(document.visibilityState===\"visible\")refresh()},2500);\n";
let book,fault=null,expiryTimer=null,lastMarkProcessed=0;
const live={marketConnected:false,bookConnected:false,mark:null,markAt:0,bookAt:0,bid:null,ask:null,spreadPct:null,markEvents:0,bookEvents:0,errors:[]};
function persist(){
 validateSnapshot(book);
 const tmp=PATH+"."+process.pid+".tmp";
 let fd;
 try{fd=fs.openSync(tmp,"w",0o600);fs.writeFileSync(fd,JSON.stringify(book));fs.fsyncSync(fd);fs.closeSync(fd);fd=null;
 fs.renameSync(tmp,PATH);const d=fs.openSync("/data","r");try{fs.fsyncSync(d);}finally{fs.closeSync(d);}
 }catch(e){if(fd!==null&&fd!==undefined)fs.closeSync(fd);try{fs.unlinkSync(tmp);}catch{}
 fault="STORAGE_WRITE_FAILURE "+String(e.message).slice(0,70);throw e;}
}
function addEvent(type,note,at=Date.now()){
 book.events.push({seq:book.events.length+1,coin:"BTC",type,note,at});
}
if(!fs.existsSync("/data"))throw Error("Persistent Railway volume /data must be mounted before BTC canary starts");
if(fs.existsSync(PATH)){
 const stored=JSON.parse(fs.readFileSync(PATH,"utf8"));
 validateSnapshot(stored);
 if(!Array.isArray(stored.bars)||!Number.isFinite(stored.lastClosedAt))throw Error("Persisted candle history invalid; refuse unsafe reset");
 book=stored;book.restartCount=(book.restartCount||0)+1;persist();
}else{
 if(Date.now()-SEED.at(-1)[0]-BARS_MS>2*BARS_MS+120000)throw Error("Bootstrap Futures candles stale");
 book=createPaperBook({initialCapital:1000,riskPerTradePct:0.25,maxNotionalMultiple:1.5,
 feeRate:0.0005,slippageRate:0.00025,entryWindowMs:90000,maxQuoteAgeMs:4500,maxSpreadPct:.75});
 book.bars=SEED;book.lastClosedAt=SEED.at(-1)[0]+BARS_MS;book.lastSignal=null;
 book.qualification="NOT_PROFITABLY_VALIDATED";book.fundingMode="UNMODELED";book.restartCount=0;persist();
}
if(!Array.isArray(book.bars)||!Number.isFinite(book.lastClosedAt))throw Error("Canary snapshot candle history corrupted");
function expiry(){
 if(expiryTimer)clearTimeout(expiryTimer);expiryTimer=null;
 const pending=book.pending.BTC;if(!pending)return;
 const delay=Math.max(0,pending.expiresAt-Date.now()+5);
 expiryTimer=setTimeout(()=>{
  const before=book.events.length;expirePendingEntries(book,Date.now());
  if(book.events.length>before)persist();expiry();
 },Math.min(delay,2147480000));
}
expiry();
function signal(bar){
 const bars=book.bars;if(bars.length<220)return null;
 const close=bars.map(x=>x[4]),ema=n=>{
  let v=close[0];for(let i=1;i<close.length;i++)v+=(close[i]-v)*2/(n+1);return v;
 };
 const prior=bars.slice(-21,-1),high=Math.max(...prior.map(x=>x[2])),low=Math.min(...prior.map(x=>x[3]));
 const volAvg=prior.reduce((a,x)=>a+x[5],0)/20,rv=volAvg>0?bar[5]/volAvg:0;
 const e20=ema(20),e50=ema(50),e200=ema(200);
 const side=rv>=1.2&&e20>e50&&e50>e200&&bar[4]>high?"LONG":
    rv>=1.2&&e20<e50&&e50<e200&&bar[4]<low?"SHORT":null;
 if(!side)return null;
 let atr=0;for(let i=bars.length-14;i<bars.length;i++){
  const a=bars[i],p=bars[i-1];atr+=Math.max(a[2]-a[3],Math.abs(a[2]-p[4]),Math.abs(a[3]-p[4]))/14;
 }
 return {side,atr,rv};
}
function closedKline(k){
 if(!k||k.x!==true||fault)return;
 const at=Number(k.t),closeAt=at+BARS_MS,received=Date.now();
 if(!Number.isSafeInteger(at)||closeAt<=book.lastClosedAt||received-closeAt>120000)return;
 const bar=[at,Number(k.o),Number(k.h),Number(k.l),Number(k.c),Number(k.v)];
 if(!(bar[1]>0&&bar[3]>0&&bar[2]>=bar[3]&&bar[4]>0))return;
 if(at!==book.bars.at(-1)[0]+BARS_MS){
  fault="FUTURES_CANDLE_HISTORY_GAP";addEvent("CANDLE_GAP","Paused new signals; Futures bars missing",received);persist();return;
 }
 book.bars.push(bar);if(book.bars.length>420)book.bars.splice(0,book.bars.length-420);
 book.lastClosedAt=closeAt;
 const s=signal(bar);
 if(s){
  book.lastSignal={side:s.side,at:closeAt,rv:s.rv,atr:s.atr};
  const out=confirmClosedBarSignal(book,{signalId:"BTC_"+at+"_"+s.side,coin:"BTC",side:s.side,
    closeAt,receivedAt:received,atr:s.atr,stopATR:2.2,targetATR:3,timeframeMs:BARS_MS});
  if(out.status==="PENDING_NEXT_AVAILABLE_QUOTE")expiry();
 }
 persist();
}
function markTick(d){
 const at=Number(d.E),mark=Number(d.p),now=Date.now();
 if(d.e!=="markPriceUpdate"||d.s!=="BTCUSDT"||d.st!==1||!(mark>0)||!Number.isSafeInteger(at))return;
 live.mark=mark;live.markAt=at;live.markEvents++;
 if(fault||at<=lastMarkProcessed||now-at>4500||now-at< -1500)return;
 if(!live.bookConnected||!(live.bid>0&&live.ask>=live.bid)||now-live.bookAt>2200||Math.abs(at-live.bookAt)>2200)return;
 lastMarkProcessed=at;
 const quote={coin:"BTC",source:"FUTURES_MARK",mark,bid:live.bid,ask:live.ask,at,receivedAt:now};
 const before=book.events.length;
 const out=onLiveQuote(book,quote);
 live.spreadPct=100*(live.ask-live.bid)/mark;
 if(out.status==="PAPER_ENTRY"||out.status==="PAPER_EXIT"||out.status==="TRAIL_UPDATED"||out.status==="MISSED_ENTRY"||book.events.length!==before)persist();
 if(out.status==="PAPER_ENTRY"||out.status==="MISSED_ENTRY")expiry();
}
function startFeed(kind){
 const url=kind==="market"?"wss://fstream.binance.com/market/stream?streams=btcusdt@markPrice@1s/btcusdt@kline_30m":
  "wss://fstream.binance.com/public/stream?streams=btcusdt@bookTicker";
 let backoff=1000;
 const connect=()=>{
  let ws;try{
   ws=new WebSocket(url);
   ws.onopen=()=>{backoff=1000;if(kind==="market")live.marketConnected=true;else live.bookConnected=true;};
   ws.onmessage=e=>{
    try{const msg=JSON.parse(e.data),d=msg.data||msg;
      if(kind==="market"){
       if(d.e==="markPriceUpdate")markTick(d);
       if(d.e==="kline"&&d.s==="BTCUSDT")closedKline(d.k);
      }else if(d.e==="bookTicker"&&d.s==="BTCUSDT"&&d.st===1){
       const bid=Number(d.b),ask=Number(d.a),at=Number(d.E||d.T),now=Date.now();
       if(!(bid>0&&ask>=bid&&at>0&&Math.abs(now-at)<4500))return;
       live.bid=bid;live.ask=ask;live.bookAt=at;live.bookEvents++;
      }
    }catch(err){live.errors.push(String(err.message).slice(0,90));live.errors=live.errors.slice(-12);}
   };
   ws.onerror=()=>{live.errors.push(kind+" feed socket error");};
   ws.onclose=()=>{
    if(kind==="market")live.marketConnected=false;else live.bookConnected=false;
    setTimeout(connect,backoff);backoff=Math.min(backoff*2,30000);
   };
  }catch(err){live.errors.push(kind+": "+String(err.message).slice(0,100));setTimeout(connect,5000);}
 };
 connect();
}
function view(){
 const p=book.positions.BTC||null,q=book.pending.BTC||null,mark=live.mark;
 const unrealized=p&&mark?(p.side==="LONG"?1:-1)*p.qty*(mark-p.entry)-p.qty*mark*book.config.feeRate:0;
 return {asOf:new Date().toISOString(),mode:"PAPER_ONLY",realOrders:false,source:"FUTURES_MARK_AND_BIDASK",coin:"BTC",
 equity:book.equity,realizedPnl:book.realizedPnl,unrealizedPnl:unrealized,
 tradeCount:book.trades.length,trades:book.trades.slice(-100),events:book.events.slice(-100),
 position:p,pending:q,lastClosedAt:book.lastClosedAt,lastSignal:book.lastSignal,
 leverage:null,qualification:"NOT_PROFITABLY_VALIDATED",fundingMode:"UNMODELED",restarts:book.restartCount||0,fault,feed:live};
}
function diagnostics(){
 const now=Date.now(),pos=book.positions.BTC||null,pending=book.pending.BTC||null;
 const markLag=live.markAt?now-live.markAt:null,quoteLag=live.bookAt?now-live.bookAt:null;
 const markFresh=markLag!==null&&markLag>=-1500&&markLag<=4500;
 const quoteFresh=quoteLag!==null&&quoteLag>=-1500&&quoteLag<=2200;
 const synchronized=markFresh&&quoteFresh&&Math.abs(live.markAt-live.bookAt)<=2200;
 const flags=[];
 if(fault)flags.push("ENGINE_FAULT");
 if(!live.marketConnected||!markFresh)flags.push("FUTURES_MARK_UNAVAILABLE_OR_STALE");
 if(!live.bookConnected||!quoteFresh)flags.push("FUTURES_BID_ASK_UNAVAILABLE_OR_STALE");
 if(!synchronized)flags.push("MARK_QUOTE_NOT_SYNCHRONIZED");
 if(pending&&now>pending.expiresAt)flags.push("PENDING_ENTRY_EXPIRED");
 if(now-book.lastClosedAt>2*BARS_MS+120000)flags.push("CANDLE_FEED_DELAYED");
 if(pos&&pos.side!=="LONG"&&pos.side!=="SHORT")flags.push("INVALID_POSITION_SIDE");
 const stopRisk=pos?pos.qty*Math.abs(pos.entry-pos.stop):0;
 const notional=pos?pos.qty*pos.entry:0;
 const grossUnrealized=pos&&live.mark>0?(pos.side==="LONG"?1:-1)*pos.qty*(live.mark-pos.entry):null;
 const observedUnrealizedNetExitFee=grossUnrealized===null?null:grossUnrealized-pos.qty*live.mark*book.config.feeRate;
 return {asOf:new Date(now).toISOString(),mode:"PAPER_ONLY",realOrders:false,coin:"BTC",
   executionReady:flags.length===0,flags,fault,
   feeds:{markConnected:live.marketConnected,bookConnected:live.bookConnected,
    markAgeMs:markLag,bookAgeMs:quoteLag,markFresh,quoteFresh,synchronized,
    markEvents:live.markEvents,bookEvents:live.bookEvents},
   candles:{lastClosedAt:book.lastClosedAt,ageMs:now-book.lastClosedAt,intervalMs:BARS_MS},
   entry:{pending:!!pending,expiresAt:pending?.expiresAt??null,expired:!!pending&&now>pending.expiresAt},
   risk:{positionOpen:!!pos,side:pos?.side??null,notionalUSDT:notional,
    stopRiskUSDT:stopRisk,grossUnrealizedUSDT:grossUnrealized,
    unrealizedAfterEstimatedExitFeeUSDT:observedUnrealizedNetExitFee,
    actualLiquidationModeled:false,leverageModeled:false,fundingModeled:false},
   performance:{recordedCompletedTrades:book.trades.length,realizedNetPnlUSDT:book.realizedPnl,
    profitabilityQualified:false},notes:["Diagnostic only; no synthetic/backdated fills","Funding and liquidation are not modeled","Spot candles are not used for fills"]};
}
function json(x,status=200){return new Response(JSON.stringify(x),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});}
const tests=[
{t:"long mark hits stop",pass:historicalBarTouch({side:"LONG",stop:98,target:102},{low:97,high:100}).status==="STOP_TOUCHED"},
{t:"short mark hits target",pass:historicalBarTouch({side:"SHORT",stop:102,target:98},{low:97,high:100}).status==="TARGET_TOUCHED"},
{t:"both touched ambiguous",pass:historicalBarTouch({side:"LONG",stop:98,target:102},{low:97,high:103}).status==="AMBIGUOUS_BOTH_TOUCHED"},
{t:"new independent capital",pass:book.initialCapital===1000},
{t:"BTC-only ledger",pass:!book.positions.ETH&&!book.pending.ETH},
{t:"paper execution only",pass:book.mode==="PAPER_ONLY"},
{t:"leverage disabled",pass:view().leverage===null},
{t:"persistent snapshot valid",pass:validateSnapshot(book)===true}
];
if(tests.some(x=>!x.pass))throw Error("BTC canary startup tests failed");
Bun.serve({port:Number(Bun.env.PORT||8080),hostname:"0.0.0.0",fetch:r=>{
 const u=new URL(r.url);
 if(r.method!=="GET")return json({error:"Public read-only paper research canary"},405);
 if(u.pathname==="/health")return json({ok:!fault,mode:"PAPER_ONLY",testsPassed:tests.length,
   futuresMarkFresh:Date.now()-live.markAt<5000,futuresQuoteFresh:Date.now()-live.bookAt<5000,fault});
 if(u.pathname==="/api/state")return json(view());
  if(u.pathname==="/api/diagnostics")return json(diagnostics());
 if(u.pathname==="/api/tests")return json({passed:tests.filter(x=>x.pass).length,total:tests.length,tests});
 if(u.pathname==="/")return new Response(HTML,{headers:{"Content-Type":"text/html; charset=utf-8",
  "Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'"}});
 if(u.pathname==="/ui.js")return new Response(CLIENT,{headers:{"Content-Type":"application/javascript; charset=utf-8"}});
 return json({error:"Not found"},404);
}});
startFeed("market");startFeed("public");
console.log("BTC_V3_SHADOW_READY "+JSON.stringify({paper:true,volume:"/data/btc-v3-forward-canary.json",
 seedBars:SEED.length,tests:tests.length,forwardExecution:"REAL_FUTURES_MARK_AND_BIDASK_NO_ORDER",funding:false,leverage:false}));


setTimeout(async()=>{
try{
const base="http://127.0.0.1:"+String(Bun.env.PORT||8080);
const [h,t,s,post]=await Promise.all([
fetch(base+"/health"),fetch(base+"/api/tests"),fetch(base+"/api/state"),
fetch(base+"/api/state",{method:"POST"})]);
const hh=await h.json(),tt=await t.json(),ss=await s.json();
const dr=await fetch(base+"/api/diagnostics"),dd=await dr.json();
console.log("QA_BTC_V3_DIAGNOSTICS "+JSON.stringify({http:dr.status,paperOnly:dd.mode==="PAPER_ONLY"&&dd.realOrders===false,flags:dd.flags,positionOpen:dd.risk?.positionOpen,fundingModeled:dd.risk?.fundingModeled,leverageModeled:dd.risk?.leverageModeled,recordedTrades:dd.performance?.recordedCompletedTrades}));
console.log("QA_BTC_V3_CANARY_LIVE "+JSON.stringify({
health:h.status,tests:tt.passed+"/"+tt.total,
readOnly:post.status===405,paperOnly:ss.mode==="PAPER_ONLY"&&ss.realOrders===false,
volumeMounted:true,equity:ss.equity,tradeCount:ss.tradeCount,
markFeedConnected:ss.feed?.marketConnected,markFresh:hh.futuresMarkFresh,
bookFeedConnected:ss.feed?.bookConnected,bookFresh:hh.futuresQuoteFresh,
markEvents:ss.feed?.markEvents,bookEvents:ss.feed?.bookEvents,
lastClosedAt:ss.lastClosedAt,pending:!!ss.pending,position:!!ss.position,
funding:ss.fundingMode,leverage:ss.leverage,
fault:ss.fault}));
}catch(e){console.log("QA_BTC_V3_CANARY_ERROR "+String(e.message).slice(0,170));}
},4800);


setTimeout(()=>{
try{
const p=live;
if(!(p.mark>0&&p.bid>0&&p.ask>=p.bid&&Date.now()-p.markAt<5000))throw Error("LIVE_MARK_BOOK_NOT_READY");
const temp=createPaperBook({maxQuoteAgeMs:4500});
const at=p.markAt,eligibleAt=at-5000;
const s=confirmClosedBarSignal(temp,{signalId:"SYNTHETIC_BTC_QA",coin:"BTC",side:"LONG",closeAt:eligibleAt,
receivedAt:eligibleAt+100,atr:Math.max(.0001,p.mark*.003),stopATR:2,targetATR:3,timeframeMs:1800000});
const start=onLiveQuote(temp,{coin:"BTC",source:"FUTURES_MARK",at,receivedAt:at+50,mark:p.mark,bid:p.bid,ask:p.ask});
const position=temp.positions.BTC;
if(!position)throw Error("SYNTHETIC_ENTRY_REJECTED "+start.status);
const stopMark=position.stop-position.atr*.1;
const closed=onLiveQuote(temp,{coin:"BTC",source:"FUTURES_MARK",at:at+1000,receivedAt:at+1050,
mark:stopMark,bid:stopMark-.1,ask:stopMark+.1});
const ok=s.status==="PENDING_NEXT_AVAILABLE_QUOTE"&&start.status==="PAPER_ENTRY"&&
closed.status==="PAPER_EXIT"&&closed.reason==="STOP"&&temp.trades.length===1&&
temp.trades[0].fees>0&&temp.positions.BTC===undefined;
console.log("QA_BTC_V3_ADAPTER "+JSON.stringify({passed:ok,signal:s.status,entry:start.status,
exit:closed.status,reason:closed.reason,fees:temp.trades[0]?.fees,
usesFreshObservedFuturesStart:true,secondPrice:"SYNTHETIC_STOP_REPLAY",persistedCanaryLedgerChanged:false}));
}catch(e){console.log("QA_BTC_V3_ADAPTER_ERROR "+String(e?.message||e).slice(0,140));}
},6500);
