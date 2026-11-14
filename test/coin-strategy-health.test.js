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
 assert.equal(a.forwardStatus,"INSUFFICIENT_FORWARD_DAYS",
  "Thirty winners from one UTC day cannot justify an apparent forward edge");
 assert.equal(a.forwardReview.earlier.days,1);
 assert.equal(a.forwardReview.autoPromotion,false);
 assert.equal(a.autoStrategyPromotion,false);
 const losing={...shadow,coins:{AAVE:{...asset,book:{...shadow.coins.AAVE.book,
  trades:Array.from({length:30},(_,i)=>trade(-1,i))}}}};
 const b=perCoinStrategyHealth(base,losing).coins.find(x=>x.coin==="AAVE");
 assert.equal(b.forwardStatus,"FORWARD_NEGATIVE_OR_UNCERTAIN");
});

test("only saved spread-out chronological forward exits can receive descriptive watch status",()=>{
 const base=defaultState(),profile=makeForwardChallenger("AAVE");
 const sample=Array.from({length:40},(_,i)=>({
  ...trade(i%4===0?-0.5:0.8,i*1440),
  entryExecutionSource:"OBSERVED_SPOT_BOOK",
  executionSource:"BINANCE_SPOT_BEST_BID_ASK"}));
 const shadow={coins:{AAVE:{...profile,book:{coin:"AAVE",timeframe:"1h",
  capital:1000,realizedEquity:1019,trades:sample,position:null}}}};
 const a=perCoinStrategyHealth(base,shadow).coins.find(x=>x.coin==="AAVE");
 assert.equal(a.forwardReview.earlier.days,20);assert.equal(a.forwardReview.later.days,20);
 assert.equal(a.forwardReview.status,"BOTH_HALVES_POSITIVE_DESCRIPTIVE_ONLY");
 assert.equal(a.forwardStatus,"FORWARD_WATCH_ONLY");
 assert.equal(a.forwardReview.forwardProof,false);
 const rejected=sample.map((t,i)=>({...t,netPnl:i>=20?-0.2:i%4===0?-0.5:0.8}));
 const b=perCoinStrategyHealth(base,{coins:{AAVE:{...profile,book:{
  ...shadow.coins.AAVE.book,trades:rejected}}}}).coins.find(x=>x.coin==="AAVE");
 assert.equal(b.forwardReview.status,"LATEST_SAVED_FORWARD_HALF_UNFAVORABLE");
 assert.equal(b.forwardStatus,"FORWARD_LATEST_HALF_UNFAVORABLE");
});

test("unverified ENTRY on otherwise positive quote-exit paper trades never qualifies",()=>{
 const profile=makeForwardChallenger("AAVE");
 const trades=Array.from({length:40},(_,i)=>({
  ...trade(i%4===0?-0.5:0.8,i*1440),executionSource:"BINANCE_SPOT_BEST_BID_ASK"}));
 const result=perCoinStrategyHealth(defaultState(),{coins:{AAVE:{
  ...profile,book:{coin:"AAVE",timeframe:"1h",capital:1000,realizedEquity:1019,trades}}}});
 const x=result.coins.find(row=>row.coin==="AAVE");
 assert.equal(x.forwardReview.status,"BOTH_HALVES_POSITIVE_DESCRIPTIVE_ONLY");
 assert.equal(x.forwardReview.verifiedEntryAndExitQuotes,0);
 assert.equal(x.forwardStatus,"ENTRY_EXIT_QUOTE_EVIDENCE_INCOMPLETE");
 assert.equal(x.autoStrategyPromotion,false);
});


test("active SUI 4h strategy is shown as primary without rewriting archived original/challenger",()=>{
 const base=defaultState();
 const old={coins:{SUI:{...makeForwardChallenger("SUI"),
  book:{coin:"SUI",timeframe:"1h",capital:1000,realizedEquity:998,
   trades:[trade(-2,0)],events:[],position:null}}}};
 const prior=JSON.stringify({base,old});
 const active={coin:"SUI",timeframe:"4h",strategy:"channel_breakout",direction:"normal",
  exitMode:"atr_trail",riskPct:.15};
 const result=perCoinStrategyHealth(base,old,Date.UTC(2026,10,14),{suiPrimaryProfile:active});
 const sui=result.coins.find(r=>r.coin==="SUI"),btc=result.coins.find(r=>r.coin==="BTC");
 assert.equal(sui.current.timeframe,"4h");
 assert.equal(sui.current.strategy,"channel_breakout");
 assert.equal(sui.activePaperStrategy,"SUI_4H_VOLUME_CHANNEL_ATR_FORWARD_PAPER");
 assert.equal(sui.legacyOriginalProfile.timeframe,"30m");
 assert.equal(sui.challenger.strategy,"rsi_reversion");
 assert.equal(sui.challengerPaper.trades,1);
 assert.equal(sui.legacySuiHistoryOnly,true);
 assert.equal(btc.current.timeframe,"30m");
 assert.equal(JSON.stringify({base,old}),prior);
});
