import test from "node:test";
import assert from "node:assert/strict";
import {defaultState} from "../src/config.js";
import {perCoinStrategyHealth} from "../src/coin-strategy-health.js";
import {makeForwardChallenger} from "../src/coin-challengers.js";
const trade=(pnl,index)=>({entryTime:new Date(Date.UTC(2026,10,12,0,index)).toISOString(),
 exitTime:new Date(Date.UTC(2026,10,12,1,index)).toISOString(),
 entryPrice:100,exitPrice:100+pnl,netPnl:pnl,reason:pnl<0?"STOP":"TARGET"});
test("coin-by-coin research keeps all 30 separate and never promotes failed holdouts",()=>{
 const base=defaultState(),before=JSON.stringify(base);
 const shadow={coins:{BTC:{...makeForwardChallenger("BTC"),
  book:{coin:"BTC",timeframe:"1h",capital:1000,realizedEquity:998,
   trades:[trade(-2,0)],events:[],position:null}}}};
 const result=perCoinStrategyHealth(base,shadow,Date.UTC(2026,10,13));
 assert.equal(result.coins.length,30);
 assert.equal(result.autoStrategyPromotion,false);
 const btc=result.coins.find(x=>x.coin==="BTC");
 assert.equal(btc.historical.holdoutNet,-52.8);
 assert.equal(btc.challengerPaper.trades,1);
 assert.equal(btc.forwardStatus,"INSUFFICIENT_FORWARD_SAMPLE");
 assert.equal(btc.challenger.strategy,"channel_breakout");
 assert.equal(btc.latestResearch.strategy,"channel_breakout");
 assert.equal(btc.latestResearch.holdoutNet,-65.22);
 assert.equal(btc.latestResearch.automaticallyApplied,false);
 assert.equal(result.coins.find(x=>x.coin==="SOL").latestResearch.strategy,"regime_adaptive");
 assert.equal(result.coins.find(x=>x.coin==="HBAR").latestResearch.reviewTrades,3);
 assert.ok(btc.reasons.some(x=>x.includes("holdout")));
 const xau=result.coins.find(x=>x.coin==="XAU");
 const ton=result.coins.find(x=>x.coin==="TON");
 assert.equal(xau.forwardStatus,"SEPARATE_METALS_RESEARCH");
 assert.equal(ton.forwardStatus,"NO_COMPLETE_SPOT_HISTORY");
 assert.equal(JSON.stringify(base),before,"read-only check must never rewrite ledger state");
});
test("forward score remains watch-only, never an authorization to trade",()=>{
 const base=defaultState(),asset=makeForwardChallenger("AAVE");
 const profitable=Array.from({length:30},(_,i)=>trade(i%5===0?-0.5:0.8,i));
 const shadow={coins:{AAVE:{...asset,book:{coin:"AAVE",timeframe:"1h",capital:1000,
  realizedEquity:1020,trades:profitable,position:null}}}};
 const a=perCoinStrategyHealth(base,shadow).coins.find(x=>x.coin==="AAVE");
 assert.equal(a.forwardStatus,"FORWARD_WATCH_ONLY");
 assert.equal(a.autoStrategyPromotion,false);
 const losing={...shadow,coins:{AAVE:{...asset,book:{...shadow.coins.AAVE.book,
  trades:Array.from({length:30},(_,i)=>trade(-1,i))}}}};
 const b=perCoinStrategyHealth(base,losing).coins.find(x=>x.coin==="AAVE");
 assert.equal(b.forwardStatus,"FORWARD_NEGATIVE_OR_UNCERTAIN");
});
