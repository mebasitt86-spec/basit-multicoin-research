import test from "node:test";
import assert from "node:assert/strict";
import {savedTradeHistory} from "../src/paper-trade-history.js";
import {buildCoinHistory} from "../src/coin-terminal-history.js";

const stamp="2026-11-14T12:00:00.000Z";
const trade=(coin,netPnl)=>({coin,side:"SHORT",
 entryTime:"2026-11-14T11:00:00.000Z",exitTime:stamp,
 entryPrice:100,exitPrice:99,qty:1,reason:"TARGET",
 netPnl,executionSource:"BINANCE_SPOT_BEST_BID_ASK"});
test("disabled scanner market keeps its original and challenger historical paper exits visible",()=>{
 const b={coins:{BTC:{enabled:true},DOGE:{enabled:false},SUI:{enabled:false}},
  paper:{BTC:{trades:[trade("BTC",1)]},DOGE:{trades:[trade("DOGE",2)],
    capital:1000,realizedEquity:1002},
   SUI:{trades:[trade("SUI",12)]}}};
 const c={coins:{DOGE:{book:{trades:[trade("DOGE",-3)],capital:1000,realizedEquity:997}},
  SUI:{book:{trades:[trade("SUI",15)]}}}};
 const snapshot=JSON.stringify({b,c});
 const data=savedTradeHistory(b,c);
 const doge=data.trades.filter(t=>t.coin==="DOGE");
 assert.equal(doge.length,2);
 assert.deepEqual(doge.map(t=>t.engine).sort(),["baseline","challenger"]);
 assert.equal(data.trades.some(t=>t.coin==="SUI"),false,
  "archived SUI engines remain isolated");
 const sums=buildCoinHistory("DOGE",data.trades,{
  initialCapitalByEngine:{baseline:1000,challenger:1000},
  realizedEquityByEngine:{baseline:1002,challenger:997}});
 assert.equal(sums.records,2);
 assert.equal(sums.engines.find(e=>e.engine==="baseline").realizedNetFromEquityUSDT,2);
 assert.equal(sums.engines.find(e=>e.engine==="challenger").realizedNetFromEquityUSDT,-3);
 assert.equal(JSON.stringify({b,c}),snapshot,"history access must not reactivate or mutate");
 assert.equal(b.coins.DOGE.enabled,false);
});
test("history never creates closed trades for a disabled coin without saved exits",()=>{
 const b={coins:{TON:{enabled:false},ETH:{enabled:false}},paper:{ETH:{trades:[]}}};
 const data=savedTradeHistory(b,{coins:{}});
 assert.equal(data.total,0);
 assert.equal(data.trades.length,0);
});
