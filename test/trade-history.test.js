import test from "node:test";
import assert from "node:assert/strict";
import {savedTradeHistory} from "../src/paper-trade-history.js";
const t=(s,dt,net)=>({side:s,entryTime:"2026-11-13T10:00:00.000Z",exitTime:dt,entryPrice:100,exitPrice:99,qty:1,netPnl:net,
 reason:"STOP_TOUCH",executionSource:"BINANCE_SPOT_BEST_BID_ASK"});
test("complete saved exits are ordered newest-first across independent paper engines",()=>{
 const main={coins:{BTC:{enabled:true},ETH:{enabled:true}},
 paper:{BTC:{trades:[t("LONG","2026-11-13T10:20:00.000Z",3)]},
 ETH:{trades:[t("SHORT","2026-11-13T10:30:00.000Z",-2)]}}};
 const challenger={coins:{BTC:{book:{trades:[t("LONG","2026-11-13T10:40:00.000Z",1)]}}}};
 const before=JSON.stringify({main,challenger});
 const out=savedTradeHistory(main,challenger);
 assert.equal(out.total,3);
 assert.deepEqual(out.counts,{baseline:2,challenger:1});
 assert.deepEqual(out.trades.map(t=>t.coin),["BTC","ETH","BTC"]);
 assert.deepEqual(out.trades.map(t=>t.engine),["challenger","baseline","baseline"]);
 assert.equal(out.trades[0].netPnl,1);
 assert.equal(out.trades[1].netPnl,-2);
 assert.equal(out.liveOrders,false);
 assert.equal(JSON.stringify({main,challenger}),before);
});
test("missing or blank numeric ledger fields stay unknown, not fabricated zero gains",()=>{
 const blank={...t("LONG","2026-11-13T11:00:00.000Z",null),
  entryPrice:null,exitPrice:"",qty:undefined};
 const out=savedTradeHistory({coins:{BTC:{enabled:true}},paper:{BTC:{trades:[blank]}}},{coins:{}});
 assert.equal(out.total,1);
 assert.equal(out.trades[0].netPnl,null);
 assert.equal(out.trades[0].entryPrice,null);
 assert.equal(out.trades[0].exitPrice,null);
 assert.equal(out.trades[0].quantity,null);
});
test("disabled scanners retain real saved exit history but never fabricate absent trades",()=>{
 const baseline={coins:{BTC:{enabled:false}},paper:{
  BTC:{trades:[t("LONG","2026-11-13T10:00:00Z",1)]}}};
 const challenger={coins:{BTC:{book:{
  trades:[t("SHORT","2026-11-13T10:00:00Z",5)]}}}};
 const before=JSON.stringify({baseline,challenger});
 const out=savedTradeHistory(baseline,challenger);
 assert.equal(out.total,2);
 assert.deepEqual(out.counts,{baseline:1,challenger:1});
 assert.deepEqual(out.trades.map(t=>t.netPnl),[1,5]);
 assert.equal(baseline.coins.BTC.enabled,false);
 assert.equal(JSON.stringify({baseline,challenger}),before);
 const empty=savedTradeHistory({coins:{BTC:{enabled:false}},paper:{BTC:{trades:[]}}},{coins:{}});
 assert.equal(empty.total,0);
 assert.equal(empty.trades.length,0);
});


test("old SUI original and challenger records never appear even when their stored books contain losses",()=>{
 const oldBase={coins:{SUI:{enabled:true}},paper:{SUI:{coin:"SUI",timeframe:"30m",
  trades:[t("LONG","2026-11-13T10:20:00.000Z",-2)]}}};
 const oldChallenger={coins:{SUI:{book:{coin:"SUI",timeframe:"1h",
  trades:[t("SHORT","2026-11-13T10:30:00.000Z",-1)]}}}};
 const active={state:{book:{coin:"SUI",timeframe:"4h",trades:[
  t("LONG","2026-11-14T08:00:00.000Z",1.25)]}}};
 const before=JSON.stringify({oldBase,oldChallenger,active});
 const result=savedTradeHistory(oldBase,oldChallenger,active);
 assert.equal(result.total,1);
 assert.equal(result.counts.baseline,0);
 assert.equal(result.counts.challenger,0);
 assert.equal(result.counts.sui_volume_4h,1);
 assert.ok(result.trades.every(row=>row.engine==="sui_volume_4h"));
 assert.equal(result.trades[0].netPnl,1.25);
 assert.equal(result.suiStrategyHistory.activeModelOnly,true);
 assert.equal(JSON.stringify({oldBase,oldChallenger,active}),before);
});
