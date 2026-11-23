import test from "node:test";
import assert from "node:assert/strict";
import {chartIndependentSelectiveV3,chartTradingData} from "../src/trade-chart.js";

const time=Date.UTC(2026,10,23,10);
const candles=Array.from({length:12},(_,i)=>({
 time:time+i*1800000,open:100+i,high:101+i,low:99+i,close:100+i,volume:25
}));
const v3Book={coin:"LINK",timeframe:"30m",trades:[{
 side:"SHORT",entryTime:new Date(candles[2].time+90000).toISOString(),
 exitTime:new Date(candles[4].time+450000).toISOString(),
 entryPrice:102,exitPrice:101,qty:1,netPnl:.6,
 executionSource:"BINANCE_SPOT_BEST_BID_ASK",
 signalPolicy:"V3_CONFIRMED_FAILED_LONG_TO_SHORT",reason:"TARGET"
}],position:{side:1,entryTime:candles[10].time+2000,entry:110,qty:1,
 stop:108,target:115,exitMode:"fixed"},events:[]};
test("V3 annotations are labeled V3 and never masquerade as Original",()=>{
 const before=JSON.stringify(v3Book);
 const d=chartIndependentSelectiveV3("LINK","30m",candles,v3Book);
 assert.equal(d.engine,"selective_v3_forward");
 assert.equal(d.trades.length,1);
 assert.equal(d.positions.length,1);
 assert.ok(d.markers.some(m=>m.label==="V3 OPEN"));
 assert.ok(d.markers.some(m=>m.label==="V3 CLOSE"));
 assert.ok(d.markers.every(m=>m.engine==="selective_v3_forward"));
 assert.equal(d.originalUntouched,true);assert.equal(d.liveOrders,false);
 assert.equal(JSON.stringify(v3Book),before);
});
test("V3 chart markers only appear on real provider candles",()=>{
 const shifted={...v3Book,
  trades:[{...v3Book.trades[0],entryTime:"2026-11-01T00:00:00Z",
   exitTime:"2026-11-01T01:00:00Z"}],
  position:null};
 const d=chartIndependentSelectiveV3("LINK","30m",candles,shifted);
 assert.equal(d.markers.length,0);
 assert.equal(d.unplacedMarkers,2);
});
test("V3 cannot consume an unrelated coin paper ledger",()=>{
 assert.throws(()=>chartIndependentSelectiveV3("DOGE","30m",candles,v3Book),/Invalid independent V3/);
});
test("Original-only candle chart remains unchanged when V3 exists separately",()=>{
 const base=chartTradingData("LINK","30m",candles,null,null,"baseline");
 assert.equal(base.markers.length,0);
 assert.equal(base.positions.length,0);
 assert.equal(base.trades.length,0);
});
