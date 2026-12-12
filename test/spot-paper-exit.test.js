import test from "node:test";
import assert from "node:assert/strict";
import {applySpotPaperExit} from "../src/spot-paper-exit.js";
const when=Date.UTC(2026,10,13,8,30);
const make=(side=1,entry=100,stop=99,target=102,qty=1)=>({
 coin:"BTC",timeframe:"30m",realizedEquity:1000,pendingSignal:0,
 position:{side,entry,qty,stop,target,entryTime:when-60000,
  entryBarTime:when-60000,entryFee:0.10,exitMode:"fixed",trailActive:false},
 trades:[],events:[]
});
const quote=(bid,ask,bidQty=5,askQty=5)=>({
 bid,ask,bidQty,askQty,spreadBps:(ask-bid)/((ask+bid)/2)*10000,
 receivedAt:when,coin:"BTC",symbol:"BTCUSDT"
});
test("live Spot long stop executes against bid after slippage and fees",()=>{
 const a=make(),q=quote(98.9,99);
 const result=applySpotPaperExit(a,q,{feeBps:10,slippageBps:5,startingCapital:10000},when);
 assert.equal(result.changed,true);
 assert.equal(result.trade.reason,"STOP");
 assert.ok(result.trade.exitPrice<q.bid);
 assert.ok(result.book.realizedEquity<1000);
 assert.equal(result.book.trades.length,1);
 assert.equal(result.book.position,null);
 assert.equal(a.position.side,1,"caller ledger must stay unchanged");
 assert.equal(applySpotPaperExit(result.book,q,{},when).changed,false,"no double exit");
});
test("short stop uses ask; short target uses ask; trailing ignores target",()=>{
 const p=make(-1,100,101,98),q=quote(101,101.1);
 assert.equal(applySpotPaperExit(p,q,{},when).trade.reason,"STOP");
 const q2=quote(97.8,97.9);
 assert.equal(applySpotPaperExit(p,q2,{},when).trade.reason,"TARGET");
 p.position.exitMode="atr_trail";
 assert.equal(applySpotPaperExit(p,q2,{},when).changed,false);
});
test("stale quotes, missing depth and wide spreads on target never create a fill",()=>{
 const p=make(),q=quote(98.9,99);
 assert.equal(applySpotPaperExit(p,q,{},when+5000).changed,false);
 assert.equal(applySpotPaperExit(p,quote(98.9,99,0.1),{},when).reason,"INSUFFICIENT_TOP_OF_BOOK_DEPTH");
 assert.equal(applySpotPaperExit(p,quote(97,99),{},when).changed,true,
  "Observed stop is not left open only because spread widened");
 const target=make(1,100,98,101),wideTarget=quote(101.5,103.6);
 assert.equal(applySpotPaperExit(target,wideTarget,{},when).reason,"SPREAD_TOO_WIDE");
 assert.equal(applySpotPaperExit(p,{...q,coin:"ETH",symbol:"ETHUSDT"},{},when).reason,"QUOTE_SYMBOL_MISMATCH");
 const future=make();future.position.entryTime=when+100;
 assert.equal(applySpotPaperExit(future,q,{},when).reason,"ENTRY_AFTER_QUOTE");
 assert.equal(p.trades.length,0);
});
test("quote exit is timestamped when observed, not at the earlier candle open",()=>{
 const p=make(1,100,99,101),q=quote(101.5,101.6);
 const res=applySpotPaperExit(p,q,{},when);
 assert.equal(res.trade.exitTime,new Date(when).toISOString());
 assert.notEqual(res.trade.exitTime,res.trade.entryTime);
 assert.equal(res.trade.simulated,true);
 assert.equal(res.trade.executionSource,"BINANCE_SPOT_BEST_BID_ASK");
});

test("saved trade distinguishes observed entry+exit from legacy entry with observed exit",()=>{
 const q=quote(98.9,99);
 const old=applySpotPaperExit(make(),q,{feeBps:10,slippageBps:5},when);
 assert.equal(old.trade.entryExecutionSource,"LEGACY_OR_UNVERIFIED_ENTRY");
 assert.equal(old.trade.entryFee,0.1);
 assert.ok(old.trade.exitFee>0);
 const modern=make();modern.position.entryQuoteSource="OBSERVED_SPOT_BOOK";
 modern.position.entrySpreadBps=2.5;modern.position.entryQuoteAgeMs=250;
 const result=applySpotPaperExit(modern,q,{feeBps:10,slippageBps:5},when);
 assert.equal(result.trade.entryExecutionSource,"OBSERVED_SPOT_BOOK");
 assert.equal(result.trade.entrySpreadBps,2.5);
 assert.equal(result.trade.entryQuoteAgeMs,250);
 assert.equal(result.trade.exitQuoteAgeMs,0);
 assert.equal(result.trade.executionSource,"BINANCE_SPOT_BEST_BID_ASK");
 assert.equal(result.trade.netPnl,old.trade.netPnl,"metadata never alters simulated net");
});

test("wide spread STOP uses observed bid for LONG when sufficient depth is visible",()=>{
 const p=make(1,100,99,102,2),q=quote(96.8,99.1,5,5);
 const result=applySpotPaperExit(p,q,{feeBps:10,slippageBps:5},when,{maxSpreadBps:25});
 assert.equal(result.changed,true);
 assert.equal(result.trade.reason,"STOP");
 assert.equal(result.trade.wideSpreadStopEstimate,true);
 assert.equal(result.trade.exitSpreadPolicy,"OBSERVED_STOP_SIDE_QUOTE_SPREAD_OVERRIDE");
 assert.ok(result.trade.exitPrice<q.bid);
 assert.ok(result.trade.netPnl<0);
 assert.equal(result.book.trades.length,1);
 assert.equal(p.position.qty,2);
 const again=applySpotPaperExit(result.book,q,{},when,{maxSpreadBps:25});
 assert.equal(again.changed,false);
});
test("wide spread STOP uses observed ask for SHORT, but never waives depth/symbol/age",()=>{
 const p=make(-1,100,101,98,2),q=quote(98.3,102.3,5,5);
 const result=applySpotPaperExit(p,q,{feeBps:10,slippageBps:5},when,{maxSpreadBps:25});
 assert.equal(result.changed,true);
 assert.equal(result.trade.reason,"STOP");
 assert.equal(result.trade.wideSpreadStopEstimate,true);
 assert.ok(result.trade.exitPrice>q.ask);
 const thin=applySpotPaperExit(p,quote(98.3,102.3,5,0.5),{},when,{maxSpreadBps:25});
 assert.equal(thin.reason,"INSUFFICIENT_TOP_OF_BOOK_DEPTH");
 assert.equal(applySpotPaperExit(p,q,{},when+5000,{maxSpreadBps:25}).changed,false);
 assert.equal(applySpotPaperExit(p,{...q,symbol:"ETHUSDT"},{},when,{maxSpreadBps:25}).changed,false);
 const bad={...q,spreadBps:-3};
 assert.equal(applySpotPaperExit(p,bad,{},when).reason,"INVALID_SPREAD");
});


test("REST fallback entry transport is preserved through its later paper exit",()=>{
 const p=make(1,100,99,102);
 p.position.entryQuoteSource="OBSERVED_SPOT_BOOK";
 p.position.entryQuoteTransport="REST_FALLBACK";
 p.position.entryQuoteDataSource="BINANCE_SPOT_REST_BOOK_TICKER";
 p.position.entryQuoteSourceTimestampVerified=false;
 const result=applySpotPaperExit(p,quote(98.9,99),{feeBps:10,slippageBps:5},when);
 assert.equal(result.changed,true);
 assert.equal(result.trade.entryExecutionSource,"OBSERVED_SPOT_BOOK");
 assert.equal(result.trade.entryQuoteTransport,"REST_FALLBACK");
 assert.equal(result.trade.entryQuoteDataSource,"BINANCE_SPOT_REST_BOOK_TICKER");
 assert.equal(result.trade.entryQuoteSourceTimestampVerified,false);
});
