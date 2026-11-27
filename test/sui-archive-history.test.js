import test from "node:test";
import assert from "node:assert/strict";
import {archivedSuiTradeHistory} from "../src/paper-trade-history.js";
import {chartArchivedSuiPaper} from "../src/trade-chart.js";
import {fetchChartCandles} from "../src/chart-market.js";

const origin=Date.UTC(2026,10,1,0,0),step=4*3600000;
const bars=Array.from({length:120},(_,i)=>({
 time:origin+i*step,open:1,high:1.1,low:.9,close:1.04,volume:100,
 provisional:i===119
}));
const trade=(entryN,exitN,pnl)=>({
 side:"LONG",entryTime:new Date(origin+entryN*step+2000).toISOString(),
 exitTime:new Date(origin+exitN*step+3000).toISOString(),
 entryPrice:1.01,exitPrice:1.04,netPnl:pnl,reason:"TRAIL_STOP",
 qty:10,executionSource:"BINANCE_SPOT_BEST_BID_ASK"
});
test("SUI original and challenger archived exits are separate from active 4h paper and never change state",()=>{
 const old={coin:"SUI",timeframe:"30m",trades:[trade(3,5,-.3)],
  position:{side:1,entry:1.2,stop:1.1,qty:15},events:[{type:"TRAIL_ARMED"}]};
 const alternate={coin:"SUI",timeframe:"1h",trades:[trade(7,10,.4)],position:null};
 const before=JSON.stringify([old,alternate]);
 const record=archivedSuiTradeHistory(old,alternate);
 assert.equal(record.total,2);assert.equal(record.original,1);assert.equal(record.challenger,1);
 assert.ok(record.trades.every(t=>t.archiveOnly===true&&t.strategyEra==="ARCHIVED_SUI_PAPER_READ_ONLY"));
 assert.equal(record.trades[0].engine,"sui_legacy_challenger");
 const chart=chartArchivedSuiPaper("SUI","4h",bars,old,alternate);
 assert.equal(chart.trades.length,2);assert.equal(chart.positions.length,0);
 assert.equal(chart.markers.length,4);
 assert.equal(chart.unplacedMarkers,0);
 assert.equal(chart.active,false);
 assert.ok(chart.markers.every(m=>m.label.startsWith("OLD ")&&
  m.detail.includes("ARCHIVED")&&m.engine.startsWith("sui_legacy_")));
 assert.equal(JSON.stringify([old,alternate]),before,"old engine state remains unchanged");
});
test("an older archived trade beyond real Binance candles remains in records, not fabricated chart arrows",()=>{
 const older={coin:"SUI",timeframe:"15m",trades:[{
  ...trade(3,5,-.3),
  entryTime:new Date(origin-100*step).toISOString(),
  exitTime:new Date(origin-95*step).toISOString()
 }]};
 const out=chartArchivedSuiPaper("SUI","4h",bars,older,null);
 assert.equal(out.trades.length,1);assert.equal(out.positions.length,0);
 assert.equal(out.markers.length,0);assert.equal(out.unplacedMarkers,2);
 assert.throws(()=>chartArchivedSuiPaper("BTC","4h",bars,older,null),/SUI-only/);
});
test("bounded historical chart requests include the requested endTime and do not poison current-candle cache",async()=>{
 const end=origin+40*step+1800000;
 const seen=[];
 const fakeFetch=async url=>{
  seen.push(url.toString());
  // Binance returns UTC-aligned candle opens, even for an intra-bar endTime.
  const requested=Number(new URL(url).searchParams.get("endTime")??(origin+120*step));
  const last=Math.floor(requested/step)*step;
  const rows=Array.from({length:100},(_,i)=>[
   last-100*step+i*step,1,1.1,.9,1.04,100
  ]);
  return {ok:true,json:async()=>rows};
 };
 const old=await fetchChartCandles("SUI","4h",100,{fetcher:fakeFetch,now:Date.UTC(2026,11,1),endTime:end,noCache:true});
 const current=await fetchChartCandles("SUI","4h",100,{fetcher:fakeFetch,now:Date.UTC(2026,11,1),noCache:true});
 assert.equal(old.length,100);assert.equal(current.length,100);
 assert.ok(seen[0].includes("endTime="));assert.equal(new URL(seen[1]).searchParams.has("endTime"),false);
 await assert.rejects(fetchChartCandles("SUI","4h",100,{endTime:Date.UTC(2018,1,1)}),/Invalid bounded/);
});
