import test from "node:test";
import assert from "node:assert/strict";
import {COINS,TIMEFRAMES,defaultCoinConfig,validateCoinConfig} from "../src/config.js";
import {validateCandles,fetchCandles} from "../src/market.js";
import {signalSeries} from "../src/strategy.js";
import {backtest,compareOnBars,metrics} from "../src/backtest.js";
import {advancePaper} from "../src/paper.js";
import {pineResearchDraft} from "../src/pine.js";
import {exitDecision,updateTrailAfterClose} from "../src/exits.js";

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
  assert.equal(validateCoinConfig("BTC",{exitMode:"atr_trail",trailAtr:2.7}).trailAtr,2.7);
  assert.throws(()=>validateCoinConfig("BTC",{exitMode:"future_magic"}),/exitMode/);
});
test("candle integrity detects future-looking disorder, gaps and invalid OHLC",()=>{
  const b=candles(100);assert.equal(validateCandles(b,"30m").length,100);
  const gap=b.slice();gap.splice(41,1);assert.throws(()=>validateCandles(gap,"30m"),/Missing/);
  const bad=b.map(x=>({...x}));bad[5].high=bad[5].low-1;assert.throws(()=>validateCandles(bad,"30m"),/Invalid/);
});
test("signals cannot reference future data; all three engines and reverse work",()=>{
  const b=candles(500);
  for(const strategy of ["trend_pullback","channel_breakout","rsi_reversion","regime_adaptive"]){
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
  assert.equal(r.candidates.length,16);
  assert.equal(r.candidates.filter(c=>c.exitMode==="atr_trail").length,8);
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
test("ATR trailing arms at a closed bar, never fills on that same bar",()=>{
  const profile={trailAtr:2.2,trailActivateR:1.5};
  const position={side:1,entry:100,stop:98,target:104,exitMode:"atr_trail",riskDistance:2,trailActive:false};
  const bar={open:100,high:105,low:99,close:104};
  assert.equal(exitDecision(position,bar),null,"initial stop is not touched");
  assert.equal(updateTrailAfterClose(position,bar,1,profile),true);
  assert.ok(position.trailActive);
  assert.ok(position.stop>102&&position.stop<104);
  const next={open:104,high:104.5,low:102,close:102.5};
  assert.equal(exitDecision(position,next).reason,"TRAIL_STOP");
  const short={side:-1,entry:100,stop:102,target:96,exitMode:"atr_trail",riskDistance:2,trailActive:false};
  const shortBar={open:100,high:101,low:95,close:96};
  assert.equal(exitDecision(short,shortBar),null);
  updateTrailAfterClose(short,shortBar,1,profile);
  assert.ok(short.stop<98&&short.stop>96);
  assert.equal(exitDecision(short,{open:96,high:98,low:95,close:97}).reason,"TRAIL_STOP");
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
test("paper time exit uses original entry time even when candle window indexes shift",()=>{
  const bars=candles(270),p=defaultCoinConfig("BTC");
  const previous=advancePaper(null,bars.slice(0,260),p).book;
  previous.lastProcessedTime=bars[259].time;
  previous.position={side:1,qty:1,entry:100,entryFee:.1,entryTime:bars[258].time,
    entryBarTime:bars[258].time,entryIndex:99999,stop:1,target:100000,
    exitMode:"fixed",maxHoldingBars:2};
  const result=advancePaper(previous,bars,p);
  assert.equal(result.book.position,null);
  assert.equal(result.book.trades.length,1);
  assert.equal(result.book.trades[0].reason,"TIME_EXIT");
  assert.equal(result.book.trades[0].exitTime,new Date(bars[260].time).toISOString());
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
  assert.throws(()=>pineResearchDraft("BTC",{...defaultCoinConfig("BTC"),strategy:"regime_adaptive"}),/no validated Pine signal parity/);
});

test("quote-driven closed signal is recorded as unfilled only after its forward entry window, never backfilled",()=>{
 const b=candles(260),p=defaultCoinConfig("BTC");
 const start=advancePaper(null,b.slice(0,259),p,{}, {quoteDrivenEntries:true}).book;
 start.pendingSignal=1;start.pendingSignalAtr=1;
 start.pendingSignalTime=b[258].time;
 const before=JSON.stringify(start),r=advancePaper(start,b,p,{}, {quoteDrivenEntries:true});
 assert.equal(r.newCandles,1);
 const unfilled=r.book.events.filter(x=>x.type==="CLOSED_SIGNAL_UNFILLED");
 assert.equal(unfilled.length,1);
 assert.equal(unfilled[0].reason,"NO_SAVED_FORWARD_SPOT_PAPER_ENTRY");
 assert.equal(unfilled[0].side,"LONG");
 assert.equal(unfilled[0].signalCandleAt,new Date(b[258].time).toISOString());
 assert.equal(r.book.position,null);
 assert.equal(r.book.trades.length,0,"no retroactive trade or fabricated fill");
 assert.equal(JSON.stringify(start),before,"source ledger is never mutated");
 const repeat=advancePaper(r.book,b,p,{}, {quoteDrivenEntries:true});
 assert.equal(repeat.book.events.filter(x=>x.type==="CLOSED_SIGNAL_UNFILLED").length,1,
  "repeating a scan must not double-count the expired signal");
});
test("a saved observed entry clears the pending signal and never becomes an unfilled event",()=>{
 const b=candles(260),p=defaultCoinConfig("BTC");
 const start=advancePaper(null,b.slice(0,259),p,{}, {quoteDrivenEntries:true}).book;
 start.pendingSignal=0;start.pendingSignalTime=null;start.pendingSignalAtr=null;
 const r=advancePaper(start,b,p,{}, {quoteDrivenEntries:true});
 assert.equal(r.book.events.filter(x=>x.type==="CLOSED_SIGNAL_UNFILLED").length,0);
});
