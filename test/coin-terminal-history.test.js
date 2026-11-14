import test from "node:test";
import assert from "node:assert/strict";
import {buildCoinHistory} from "../src/coin-terminal-history.js";
import {fetchMetalsPaperTradeHistory} from "../src/metals-terminal-feed.js";
const at=Date.UTC(2026,10,14,12),entry=i=>new Date(at+i*60000).toISOString();
const trade=(coin,engine,pnl,i)=>({coin,engine,side:"LONG",entryAt:entry(i),
 exitAt:entry(i+1),entryPrice:100,exitPrice:99,quantity:1,netPnl:pnl,
 executionSource:"BINANCE_SPOT_BEST_BID_ASK",reason:pnl>0?"TARGET":"STOP"});
test("selected coin history excludes unrelated coins, separates original and challenger P&L and ranks drawdown",()=>{
 const rows=[trade("BTC","baseline",3,0),trade("ETH","baseline",200,1),
  trade("BTC","challenger",-4,2),trade("BTC","baseline",-1,4),
  trade("BTC","challenger",2,5)];
 const saved=JSON.stringify(rows),r=buildCoinHistory("BTC",rows,{initialCapitalByEngine:{baseline:1000,challenger:1000}});
 assert.equal(r.mode,"READ_ONLY_COIN_PAPER_HISTORY");assert.equal(r.liveOrders,false);
 assert.equal(r.records,4);assert.equal(r.trades.some(t=>t.coin==="ETH"),false);
 const b=r.engines.find(e=>e.engine==="baseline"),c=r.engines.find(e=>e.engine==="challenger");
 assert.equal(b.netPnl,2);assert.equal(b.wins,1);assert.equal(b.losses,1);
 assert.equal(b.maxClosedDrawdownUSDT,1);assert.equal(b.realizedEquityFromTradesUSDT,1002);
 assert.equal(c.netPnl,-2);assert.equal(c.profitFactor,0.5);
 assert.equal(c.maxClosedDrawdownUSDT,4);
 assert.equal(JSON.stringify(rows),saved,"read-only, never mutates ledger rows");
});
test("blank, null, invalid saved PnL are unknown, not flat results or made-up profit",()=>{
 const rows=[trade("SOL","challenger",-1,0),trade("SOL","challenger",null,2),
  trade("SOL","challenger","",4),trade("SOL","challenger",NaN,6)];
 const result=buildCoinHistory("SOL",rows);
 const c=result.engines[0];
 assert.equal(c.closed,4);assert.equal(c.pricedClosed,1);
 assert.equal(c.unpricedClosed,3);assert.equal(c.netPnl,-1);
 assert.equal(c.realizedEquityFromTradesUSDT,null);
 assert.equal(c.flat,0);assert.equal(c.winRatePct,0);
 assert.equal(result.trades.filter(t=>t.netPnl===null).length,3);
});
test("coins with no closed exits have NO verified net PnL, not fabricated zero",()=>{
 const r=buildCoinHistory("SUI",[]);
 assert.equal(r.records,0);assert.deepEqual(r.engines,[]);
 assert.equal(r.coin,"SUI");
 assert.throws(()=>buildCoinHistory("BTC",null),/Invalid/);
 assert.throws(()=>buildCoinHistory("BTC&ETH",[]),/Invalid/);
});
const metalsRaw={
 mode:"PAPER_ONLY",realOrders:false,
 assets:{XAU:{initialCapitalUSDT:1000,realizedEquityUSDT:995,tradeCount:2,
  trades:[{side:"LONG",entryTime:entry(0),exitTime:entry(1),
   entryPrice:100,exitPrice:102,qty:1,netPnl:2,reason:"TARGET"},
   {side:"SHORT",entryTime:entry(2),exitTime:entry(3),
   entryPrice:101,exitPrice:107,qty:1,netPnl:-7,reason:"STOP"}]
 }}};
test("separate metal Futures recorded exits are validated, never merged into Spot PnL",async()=>{
 const fake=async()=>({ok:true,json:async()=>metalsRaw});
 const data=await fetchMetalsPaperTradeHistory("XAU",fake);
 assert.equal(data.trades.length,2);assert.equal(data.historyComplete,true);
 assert.equal(data.providerClosedCount,2);
 assert.equal(data.realizedEquityUSDT,995);
 const r=buildCoinHistory("XAU",data.trades,{source:data.source,
  providerClosedCount:data.providerClosedCount,historyComplete:data.historyComplete,
  initialCapitalByEngine:{metals_futures_paper:data.initialCapitalUSDT}});
 assert.equal(r.engines.length,1);assert.equal(r.engines[0].netPnl,-5);
 assert.equal(r.engines[0].realizedEquityFromTradesUSDT,995);
 assert.equal(r.trades.every(t=>t.engine==="metals_futures_paper"),true);
});
test("partial metals retention and unavailable provider cannot claim complete trade history",async()=>{
 const fake=async()=>({ok:true,json:async()=>({
  ...metalsRaw,assets:{XAU:{...metalsRaw.assets.XAU,tradeCount:8}}})});
 const r=await fetchMetalsPaperTradeHistory("XAU",fake);
 assert.equal(r.providerClosedCount,8);assert.equal(r.historyComplete,false);
 await assert.rejects(fetchMetalsPaperTradeHistory("TON",fake),/Unsupported/);
 await assert.rejects(fetchMetalsPaperTradeHistory("XAU",async()=>({
  ok:true,json:async()=>({...metalsRaw,realOrders:true})
 })),/Invalid independent/);
});
