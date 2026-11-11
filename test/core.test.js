import test from "node:test";
import assert from "node:assert/strict";
import {COINS,TIMEFRAMES,defaultCoinConfig,validateCoinConfig} from "../src/config.js";
import {validateCandles,fetchCandles} from "../src/market.js";
import {signalSeries} from "../src/strategy.js";
import {backtest,compareOnBars,metrics} from "../src/backtest.js";
import {advancePaper} from "../src/paper.js";
import {pineResearchDraft} from "../src/pine.js";

const STEP=30*60000,BASE=Date.UTC(2025,0,1);
function candles(n=1200){
  let p=100;const out=[];
  for(let i=0;i<n;i++){
    // Deterministic trend + cyclical pullbacks / channel breakouts. Not real data.
    const open=p,delta=.13*Math.sin(i*.31)+.22*Math.sin(i*.071)+.025;
    p=Math.max(1,p+delta);
    out.push({time:BASE+i*STEP,open,high:Math.max(open,p)+.12,low:Math.min(open,p)-.12,close:p,volume:25+i%3});
  }return out;
}

test("30 coin profiles, four independent timeframes and unsupported metals protected",()=>{
  assert.equal(COINS.length,30);assert.equal(new Set(COINS).size,30);assert.equal(TIMEFRAMES.length,4);
  const btc=defaultCoinConfig("BTC"),eth=defaultCoinConfig("ETH");btc.stopAtr=4;assert.notEqual(eth.stopAtr,4);
  assert.equal(defaultCoinConfig("XAU").enabled,false);
  assert.throws(()=>validateCoinConfig("XAG",{enabled:true}),/no verified/);
  assert.throws(()=>validateCoinConfig("BTC",{riskPct:50}),/riskPct/);
  assert.throws(()=>validateCoinConfig("BTC",{surpriseSetting:"bad"}),/Unknown/);
});
test("candle integrity detects future-looking disorder, gaps and invalid OHLC",()=>{
  const b=candles(100);assert.equal(validateCandles(b,"30m").length,100);
  const gap=b.slice();gap.splice(41,1);assert.throws(()=>validateCandles(gap,"30m"),/Missing/);
  const bad=b.map(x=>({...x}));bad[5].high=bad[5].low-1;assert.throws(()=>validateCandles(bad,"30m"),/Invalid/);
});
test("signals cannot reference future data; all three engines and reverse work",()=>{
  const b=candles(500);
  for(const strategy of ["trend_pullback","channel_breakout","rsi_reversion"]){
    const p={...defaultCoinConfig("BTC"),strategy};
    const normal=signalSeries(b,p),reverse=signalSeries(b,{...p,direction:"reverse"});
    assert.equal(normal.signals.length,500);
    assert.deepEqual(reverse.signals,normal.signals.map(s=>s===0?0:-s));
    const prefix=signalSeries(b.slice(0,380),p).signals;
    assert.deepEqual(normal.signals.slice(0,380),prefix,"future candles must not alter already closed signals");
  }
});
test("backtests include costs; prevent signal-bar entries; no trades is not profit",()=>{
  const b=candles(1000),p={...defaultCoinConfig("BTC"),strategy:"channel_breakout"};
  const result=backtest(b,"30m",p,{feeBps:10,slippageBps:5});
  const free=backtest(b,"30m",p,{feeBps:0,slippageBps:0});
  assert.equal(result.candleCount,b.length);
  assert.ok(result.blockers.signals>=0);
  for(const trade of result.trades){
    assert.ok(trade.exitTime>=trade.entryTime);
    assert.ok(b.some(x=>x.time===trade.entryTime));
    assert.ok(trade.entryFee>0&&trade.exitFee>0);
  }
  assert.ok(result.metrics.netPnl<=free.metrics.netPnl+.000001,"fees/slippage should not systematically help with this deterministic fixture");
  assert.equal(metrics([],10000).profitFactor,null);
  assert.equal(metrics([],10000).trades,0);
});
test("coin/timeframe validation uses 50/25/25 segments and discloses evidence",()=>{
  const p=defaultCoinConfig("BTC"),r=compareOnBars("BTC","30m",candles(1200),p);
  assert.equal(r.candidates.length,6);
  assert.ok(r.period.reviewStart>r.period.start);
  assert.ok(r.period.holdoutStart>r.period.reviewStart);
  assert.ok(["RESEARCH_ONLY","HISTORICAL_PAPER_CANDIDATE"].includes(r.winner.qualification));
  for(const candidate of r.candidates){
    const blockers=candidate.diagnostics.train;
    assert.equal(typeof blockers.signals,"number");
    assert.equal(typeof blockers.lowVolatility,"number");
    assert.equal(typeof blockers.setupAbsent,"number");
    assert.ok(blockers.signals+blockers.setupAbsent+blockers.lowVolatility+blockers.warmup>0);
  }
  assert.ok(r.notices.some(x=>x.includes("selection bias")));
});
test("manual paper simulation starts on last closed candle and rescans idempotently",()=>{
  const bars=candles(260),p=defaultCoinConfig("BTC");
  const first=advancePaper(null,bars,p);
  assert.equal(first.newCandles,1);
  assert.equal(first.book.lastProcessedTime,bars.at(-1).time);
  assert.equal(first.book.capital,1000);
  const repeat=advancePaper(first.book,bars,p);
  assert.equal(repeat.newCandles,0);
  assert.deepEqual(repeat.book.events,first.book.events);
  assert.deepEqual(repeat.book.trades,first.book.trades);
  assert.throws(()=>advancePaper(first.book,candles(262).slice(261),p),/Not enough|enough/);
});
test("Binance data is retrieved in backward pages and current open candle excluded",async()=>{
  const all=candles(2250),now=all.at(-1).time+STEP;
  let calls=0;
  const fake=async url=>{
    calls++;const params=new URL(url).searchParams,limit=Number(params.get("limit")),end=Number(params.get("endTime"));
    const batch=all.filter(b=>b.time<=end).slice(-limit).map(b=>[b.time,b.open.toString(),b.high.toString(),b.low.toString(),b.close.toString(),String(b.volume)]);
    return {ok:true,json:async()=>batch};
  };
  const b=await fetchCandles("BTC","30m",1200,{noCache:true,now,fetcher:fake});
  assert.equal(calls,2);assert.equal(b.length,1200);assert.equal(b.at(-1).time,all.at(-1).time);
});
test("Pine research drafts are coin-locked, timeframe-locked and never claim validation",()=>{
  const pine=pineResearchDraft("BTC",defaultCoinConfig("BTC"));
  assert.match(pine,/\/\/\@version=6/);
  assert.match(pine,/str\.startswith\(syminfo\.ticker, "BTC"\)/);
  assert.match(pine,/timeframe\.period == "30"/);
  assert.match(pine,/NOT validated/);
  assert.throws(()=>pineResearchDraft("XAU",defaultCoinConfig("XAU")),/supported crypto/);
});
