import test from "node:test";
import assert from "node:assert/strict";
import {attributeBacktestCosts} from "../src/backtest-cost-attribution.js";
const make=(side,rawEntry,rawExit,qty,slipBps,feeBps,reason)=>{
 const sign=side==="LONG"?1:-1,slip=slipBps/10000,fee=feeBps/10000;
 const entryPrice=rawEntry*(1+sign*slip),exitPrice=rawExit*(1-sign*slip);
 const entryFee=qty*entryPrice*fee,exitFee=qty*exitPrice*fee;
 const grossPnl=sign*qty*(exitPrice-entryPrice);
 return {side,entryPrice,exitPrice,qty,entryFee,exitFee,grossPnl,
  pnl:grossPnl-entryFee-exitFee,reason};
};
test("NIGHT cost attribution exactly reconstructs long and short hypothetical fills",()=>{
 const trades=[make("LONG",100,102,2,5,10,"TARGET"),
  make("SHORT",100,99,3,5,10,"STOP")];
 const a=attributeBacktestCosts(trades,5);
 assert.equal(a.trades,2);
 assert.ok(a.grossBeforeModeledCosts>a.netAfterModeledCosts);
 assert.ok(a.modeledFees>0&&a.modeledSlippageCost>0);
 assert.equal(a.reconciliationError,0);
 assert.equal(a.grossProfitableTrades,2);
 assert.equal(a.netProfitableTrades,2);
 assert.equal(a.breakdownByExitReason.STOP.trades,1);
});
test("costs can turn gross winners into net losers, without inventing trades",()=>{
 const t=make("LONG",100,100.04,1,5,10,"TIME_EXIT");
 const a=attributeBacktestCosts([t],5);
 assert.equal(a.grossProfitableTrades,1);
 assert.equal(a.netProfitableTrades,0);
 assert.equal(a.costFlippedTrades,1);
 assert.equal(attributeBacktestCosts([],5).trades,0);
 assert.throws(()=>attributeBacktestCosts([{...t,pnl:null}],5),
  /Invalid backtest trade/);
 assert.throws(()=>attributeBacktestCosts([t],-1),/Invalid hypothetical/);
});
