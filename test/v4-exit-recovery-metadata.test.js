import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {applySpotPaperExit} from "../src/spot-paper-exit.js";
const now=Date.UTC(2026,10,24,11);
test("new OP V4 quote-driven exit retains exact saved stop and target without changing net PnL",()=>{
 const p={coin:"OP",timeframe:"30m",capital:1000,realizedEquity:1000,
  position:{side:-1,entry:.0703648,stop:.07152013872497867,
   target:.06825800585445066,qty:220,entryTime:now-60000,
   entryBarTime:now-60000,entryFee:.015,entryQuoteSource:"OBSERVED_SPOT_BOOK",
   signalPolicy:"V4_TREND_RECLAIM_SHORT",exitMode:"fixed"},
  trades:[],events:[],pendingSignal:0};
 const q={coin:"OP",symbol:"OPUSDT",bid:.07159,ask:.0716,bidQty:5000,askQty:5000,
  spreadBps:(.0716-.07159)/.071595*10000,receivedAt:now};
 const before=JSON.stringify(p);
 const x=applySpotPaperExit(p,q,{feeBps:10,slippageBps:5},now);
 assert.equal(x.changed,true);
 assert.equal(x.trade.savedStopAtExit,p.position.stop);
 assert.equal(x.trade.savedTargetAtExit,p.position.target);
 assert.equal(x.trade.reason,"STOP");
 assert.equal(x.trade.signalPolicy,"V4_TREND_RECLAIM_SHORT");
 assert.equal(x.trade.executionSource,"BINANCE_SPOT_BEST_BID_ASK");
 assert.ok(x.trade.netPnl<0);
 assert.equal(JSON.stringify(p),before,"Audit metadata must never mutate saved open book");
});
test("closed-bar fallback saves stop target when market depth feed is absent",async()=>{
 const src=await readFile(new URL("../src/paper.js",import.meta.url),"utf8");
 assert.match(src,/savedStopAtExit:Number\.isFinite\(p\.stop\)\?p\.stop:null/);
 assert.match(src,/savedTargetAtExit:Number\.isFinite\(p\.target\)\?p\.target:null/);
 assert.match(src,/quoteDriven\?reason\+"_BAR_CLOSE_FALLBACK"/);
});
test("Only new V4 active feed exits expose saved SL/TP to Telegram; missing old values are not guessed",async()=>{
 const src=await readFile(new URL("../src/active-regime-v4-paper.js",import.meta.url),"utf8");
 assert.match(src,/savedStopAtExit:t\.savedStopAtExit\?\?null/);
 assert.match(src,/savedTargetAtExit:t\.savedTargetAtExit\?\?null/);
 assert.match(src,/lastExits:/);
 assert.match(src,/oldDataVisible:false/);
});
