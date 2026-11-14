import test from "node:test";
import assert from "node:assert/strict";
import {parseChartBars,validateChartQuery} from "../src/chart-market.js";
import {chartTradingData,chartIndependentSuiCanary} from "../src/trade-chart.js";

const time=Date.UTC(2026,10,13,10,0,0);
const mkBars=(tf="5m",count=120)=>{
 const gap={"1m":60000,"5m":300000,"15m":900000,"30m":1800000,"1h":3600000,"4h":14400000,"1d":86400000}[tf];
 return Array.from({length:count},(_,i)=>{
  const t=time+i*gap;
  return {time:t,open:100,high:102,low:98,close:101,volume:i*10+1,provisional:i===count-1};
 });
};
const savedOpen=(side=1)=>({side,entry:100,stop:side===1?98:102,target:side===1?105:95,
 qty:1,entryTime:time+119*300000+93000,exitMode:"fixed",trailActive:false});
const oldTrade={side:"LONG",entryPrice:100,exitPrice:101,netPnl:0.7,
 entryTime:new Date(time+5*300000+20000).toISOString(),
 exitTime:new Date(time+8*300000+30000).toISOString(),reason:"TARGET_TOUCH",
 executionSource:"BINANCE_SPOT_BEST_BID_ASK"};
test("shows exact saved paper entry/exit markers only on genuine Binance candle timestamps",()=>{
 const bars=mkBars(),book={position:savedOpen(),trades:[oldTrade],events:[]};
 const result=chartTradingData("BTC","5m",bars,book,null);
 assert.equal(result.mode,"PAPER_ONLY_INTERACTIVE_CANDLE_CHART");
 assert.equal(result.candles.length,120);
 assert.equal(result.markers.length,3);
 assert.deepEqual(result.markers.map(x=>x.kind),["ENTRY","EXIT","ENTRY"]);
 assert.equal(result.markers[0].time,(time+5*300000)/1000);
 assert.equal(result.markers[1].time,(time+8*300000)/1000);
 assert.equal(result.markers[2].time,(time+119*300000)/1000);
 assert.equal(result.markers[0].exactTime,oldTrade.entryTime);
 assert.equal(result.markers[1].detail.includes("TARGET_TOUCH"),true);
 assert.equal(result.positions.length,1);
 assert.equal(result.trades.length,1);
 assert.equal(result.trades[0].netPnl,0.7);
 assert.equal(result.unplacedMarkers,0);
});
test("opposing original/challenger saved positions stay separate and ATR target is reference only",()=>{
 const bars=mkBars(),b={position:savedOpen(1),trades:[],events:[]},
   s={position:{...savedOpen(-1),exitMode:"atr_trail",trailActive:true},trades:[],events:[]};
 const both=chartTradingData("BTC","5m",bars,b,s,"both");
 assert.equal(both.positions.length,2);
 assert.equal(both.positions[0].side,"LONG");
 assert.equal(both.positions[1].side,"SHORT");
 assert.equal(both.positions[1].targetActive,false);
 assert.equal(both.positions[1].trailArmed,true);
 const only=chartTradingData("BTC","5m",bars,b,s,"challenger");
 assert.equal(only.positions.length,1);assert.equal(only.positions[0].engine,"challenger");
 assert.equal(only.markers[0].shape,"arrowDown");
});
test("never draws a saved trade on imaginary OHLC outside provider history",()=>{
 const bars=mkBars(),old={...oldTrade,entryTime:new Date(time-86400000).toISOString()};
 const result=chartTradingData("BTC","5m",bars,{position:null,trades:[old],events:[]},null);
 assert.equal(result.markers.length,1);
 assert.equal(result.unplacedMarkers,1);
 assert.equal(result.unplacedRecent[0].reason,"OUTSIDE_VISIBLE_HISTORY");
 assert.equal(result.candles.every(x=>x.open===100),true);
});
test("validates real consecutive provider candles, detects empty/corrupt data and provisional candle",()=>{
 const data=mkBars("5m",120),rows=data.map(x=>[x.time,x.open,x.high,x.low,x.close,x.volume]);
 const parsed=parseChartBars(rows,"5m",time+119*300000+10000);
 assert.equal(parsed.at(-1).provisional,true);
 assert.equal(parsed.at(-2).provisional,false);
 assert.deepEqual(validateChartQuery("BTC","5m",120),{coin:"BTC",timeframe:"5m",bars:120});
 assert.throws(()=>validateChartQuery("BTC&api_key=X","5m",120));
 assert.throws(()=>validateChartQuery("BTC","3m",120));
 assert.throws(()=>parseChartBars(rows.slice().reverse(),"5m"));
 const missing=rows.slice();missing.splice(20,1);
 assert.throws(()=>parseChartBars(missing,"5m"),/gap/);
});
test("chart excludes invalid saved prices and does not report absent P&L as zero",()=>{
 const bars=mkBars();
 const unknown=chartTradingData("BTC","5m",bars,{trades:[{...oldTrade,netPnl:null}]},null);
 assert.equal(unknown.trades.length,1);
 assert.equal(unknown.trades[0].netPnl,null);
 assert.match(unknown.markers[1].detail,/unverified/);
 const missingEntry=chartTradingData("BTC","5m",bars,{trades:[{...oldTrade,entryPrice:null}]},null);
 assert.equal(missingEntry.trades.length,0);
 assert.equal(missingEntry.markers.length,0);
});
test("chart request filtering cannot apply future or unsupported, or invent invalid levels",()=>{
 const bars=mkBars();
 assert.throws(()=>chartTradingData("BTC","2m",bars,null,null));
 assert.throws(()=>chartTradingData("BTC","5m",bars,null,null,"live"));
 const bad=bars.map(x=>({...x}));bad[15].close=150;
 assert.throws(()=>chartTradingData("BTC","5m",bad,null,null),/OHLC/);
});


test("independent SUI 4h saved forward paper arrows never merge with incumbent PnL or invent candles",()=>{
 const bars=mkBars(),canary={coin:"SUI",timeframe:"4h",
  position:savedOpen(),trades:[oldTrade],events:[]};
 const existing=chartTradingData("SUI","5m",bars,null,null,"both");
 const separate=chartIndependentSuiCanary("SUI","5m",bars,canary);
 assert.equal(existing.trades.length,0);
 assert.equal(existing.positions.length,0);
 assert.equal(existing.markers.length,0);
 assert.equal(separate.trades.length,1);
 assert.equal(separate.positions.length,1);
 assert.equal(separate.markers.length,3);
 assert.equal(separate.markers[0].label,"S4 OPEN");
 assert.ok(separate.markers.every(x=>x.engine==="sui_canary"&&x.color==="#f6c56c"));
 assert.equal(separate.trades[0].netPnl,oldTrade.netPnl);
 assert.equal(separate.unplacedMarkers,0);
 assert.equal(separate.simulated,true);
 assert.equal(separate.separateFromBaseline,true);
 assert.throws(()=>chartIndependentSuiCanary("BTC","5m",bars,canary),/Invalid independent/);
 assert.throws(()=>chartIndependentSuiCanary("SUI","5m",bars,{...canary,coin:"BTC"}),/Invalid independent/);
 const outside=chartIndependentSuiCanary("SUI","5m",bars,{
  ...canary,position:null,trades:[{...oldTrade,
   entryTime:new Date(time-86400000).toISOString()}]});
 assert.equal(outside.markers.length,1);
 assert.equal(outside.unplacedMarkers,1);
 assert.equal(outside.unplacedRecent[0].engine,"sui_canary");
});
