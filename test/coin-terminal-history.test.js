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


test("same coin saved ledger equity is the cumulative paper total; rotated rows are only a partial audit",()=>{
 const rows=[trade("ETH","baseline",2,0),trade("ETH","baseline",3,2)];
 const r=buildCoinHistory("ETH",rows,{initialCapitalByEngine:{baseline:1000},
  realizedEquityByEngine:{baseline:1020}});
 const e=r.engines[0];
 assert.equal(e.closed,2);assert.equal(e.netPnl,5);
 assert.equal(e.retainedExitNetUSDT,5);
 assert.equal(e.realizedNetFromEquityUSDT,20);
 assert.equal(e.recordedRealizedEquityUSDT,1020);
 assert.equal(e.differenceAgainstRecordedEquityUSDT,15);
 assert.equal(e.equityReconciliation,"RETAINED_EXITS_DO_NOT_MATCH_LEDGER_EQUITY");
 assert.equal(e.realizedEquityFromTradesUSDT,1005);
});
test("duplicate-looking same-engine exits cannot inflate retained trade P&L; originals and challengers never merge",()=>{
 const t=trade("BTC","baseline",4,0);
 const rows=[t,{...t},trade("BTC","challenger",-2,2),trade("ETH","baseline",55,1)];
 const result=buildCoinHistory("BTC",rows,{initialCapitalByEngine:{baseline:1000,challenger:1000},
  realizedEquityByEngine:{baseline:1004,challenger:998}});
 const b=result.engines.find(e=>e.engine==="baseline");
 const c=result.engines.find(e=>e.engine==="challenger");
 assert.equal(result.records,3);
 assert.equal(b.closed,2);assert.equal(b.pricedClosed,1);
 assert.equal(b.duplicateCandidateExits,1);
 assert.equal(b.netPnl,4);
 assert.equal(b.realizedNetFromEquityUSDT,4);
 assert.equal(b.equityReconciliation,"INCOMPLETE_OR_DUPLICATE_SAVED_EXITS");
 assert.equal(c.closed,1);assert.equal(c.netPnl,-2);
 assert.equal(c.equityReconciliation,"MATCHED");
 assert.equal(result.trades.filter(t=>t.coin==="BTC").length,3,
  "read-only audit retains raw records for review, no deletes");
});
test("initialized but empty independent SUI ledger reports zero closed exits and verified unchanged equity",()=>{
 const r=buildCoinHistory("SUI",[],{
  initialCapitalByEngine:{sui_volume_4h:1000},
  realizedEquityByEngine:{sui_volume_4h:1000}});
 assert.equal(r.records,0);
 assert.equal(r.engines.length,1);
 const e=r.engines[0];
 assert.equal(e.closed,0);
 assert.equal(e.netPnl,null,"no closed-trade profit invented");
 assert.equal(e.realizedNetFromEquityUSDT,0,"saved equity minus saved capital is zero");
 assert.equal(e.equityReconciliation,"MATCHED");
});
test("unknown cumulative equity never becomes a fabricated zero PnL",()=>{
 const r=buildCoinHistory("XRP",[trade("XRP","challenger",-3,0)],{
  initialCapitalByEngine:{challenger:1000},
  realizedEquityByEngine:{challenger:null}});
 assert.equal(r.engines[0].netPnl,-3);
 assert.equal(r.engines[0].realizedNetFromEquityUSDT,null);
 assert.equal(r.engines[0].equityReconciliation,"NO_SAVED_EQUITY_OR_SEED");
});

test("unrelated SUI/NIGHT saved equity cannot appear under selected BTC, even if callers supply it",()=>{
 const r=buildCoinHistory("BTC",[trade("BTC","baseline",1,0)],{
  initialCapitalByEngine:{baseline:1000,sui_volume_4h:1000,night_volume_4h:1000},
  realizedEquityByEngine:{baseline:1001,sui_volume_4h:950,night_volume_4h:970}
 });
 assert.equal(r.engines.length,1);
 assert.equal(r.engines[0].engine,"baseline");
 assert.equal(r.engines[0].realizedNetFromEquityUSDT,1);
 assert.equal(r.engines.some(e=>e.engine==="sui_volume_4h"||e.engine==="night_volume_4h"),false);
});
