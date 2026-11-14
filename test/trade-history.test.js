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
test("missing, empty or disabled ledger records are never fabricated",()=>{
 const out=savedTradeHistory({coins:{BTC:{enabled:false}},paper:{BTC:{trades:[t("LONG","2026-11-13T10:00:00Z",1)]}}},
 {coins:{BTC:{book:{trades:[t("SHORT","2026-11-13T10:00:00Z",5)]}}}});
 assert.equal(out.total,0);
 assert.equal(out.trades.length,0);
});


test("SUI old original and losing challenger exits remain archived while new 4h trades stay separate",()=>{
 const original={coins:{SUI:{enabled:true}},paper:{SUI:{coin:"SUI",timeframe:"30m",
  trades:[t("LONG","2026-11-13T10:20:00.000Z",-2)]}}};
 const old={coins:{SUI:{book:{coin:"SUI",timeframe:"1h",
  trades:[t("SHORT","2026-11-13T10:30:00.000Z",-1)]}}}};
 const new4h={state:{book:{coin:"SUI",timeframe:"4h",
  trades:[t("LONG","2026-11-14T08:00:00.000Z",1.25)]}}};
 const prior=JSON.stringify({original,old,new4h});
 const out=savedTradeHistory(original,old,new4h);
 assert.equal(out.total,3);assert.deepEqual(out.counts,{baseline:1,challenger:1,sui_volume_4h:1});
 assert.equal(out.suiStrategyHistory.legacyOriginal,1);
 assert.equal(out.suiStrategyHistory.legacyChallenger,1);
 assert.equal(out.suiStrategyHistory.activeVolume4h,1);
 assert.equal(out.trades[0].engine,"sui_volume_4h");
 assert.equal(out.trades[0].strategyEra,"ACTIVE_SUI_4H_VOLUME_PAPER");
 assert.equal(out.trades[0].savedTimeframe,"4h");
 assert.ok(out.trades.slice(1).every(x=>x.strategyEra==="ARCHIVED_SUI_LEGACY"));
 assert.equal(out.trades[1].savedTimeframe,"1h");
 assert.equal(out.trades[2].netPnl,-2);
 assert.equal(JSON.stringify({original,old,new4h}),prior);
});
