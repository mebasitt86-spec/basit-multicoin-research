import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

const code=await readFile(new URL("../public/trading-chart.js",import.meta.url),"utf8");
const begin=code.indexOf("function inferLiquidityZones(points,settings={}){");
const end=code.indexOf("function swingVolume(value){",begin);
assert.ok(begin>0&&end>begin,"source contains its own confirmed swing detector");
const calc=runInNewContext(code.slice(begin,end)+"\ninferLiquidityZones",
 {Number,Math,Array,Object,console});

function candles(step=60){
 const rows=Array.from({length:56},(_,i)=>({
  time:1700000000+i*step,open:100,high:101,low:99,close:100,volume:10,
  provisional:false
 }));
 rows[10].high=110;
 rows[25].open=100;rows[25].high=112;rows[25].close=111;
 rows[30].low=90;
 rows[55].high=1000000;rows[55].provisional=true;
 return rows;
}
test("each selected chart timeframe recomputes confirmed swing zones from its own candles",()=>{
 const short=calc(candles(900),{lookback:5,area:"wick",timeframe:"15m"});
 const long=calc(candles(14400),{lookback:5,area:"wick",timeframe:"4h"});
 assert.ok(short.length>=2&&long.length>=2);
 assert.ok(short.every(z=>z.timeframe==="15m"));
 assert.ok(long.every(z=>z.timeframe==="4h"));
 assert.ok(short.every(z=>z.confirmedTime>z.originTime));
 assert.ok(long.every(z=>z.confirmedTime>z.originTime));
 assert.ok(short.every(z=>z.price<1000000),"never infer pivots from provisional candle");
 assert.ok(long.some(z=>z.kind==="BSL"));
 assert.ok(long.some(z=>z.kind==="SSL"));
});
test("swing areas contain revisits and volume, show broken statuses and honor filters",()=>{
 const rows=candles();
 const all=calc(rows,{lookback:5,area:"wick",showBroken:true});
 const high=all.find(z=>z.kind==="BSL"&&z.price===110);
 assert.ok(high,"closed swing high detected after right-hand confirmation");
 assert.equal(high.bottom,100);
 assert.ok(high.broken,"higher confirmed candle close broke prior liquidity");
 assert.equal(high.breakTime,rows[25].time);
 assert.ok(high.touches>=1&&high.volume>=10);
 const full=calc(rows,{lookback:5,area:"full",showBroken:true})
  .find(z=>z.kind==="BSL"&&z.price===110);
 assert.equal(full.bottom,99,"full candle area differs from wick area");
 const active=calc(rows,{lookback:5,showBroken:false});
 assert.ok(!active.some(z=>z.kind==="BSL"&&z.price===110));
 const filtered=calc(rows,{lookback:5,filter:"count",threshold:99});
 assert.equal(filtered.length,0,"strong revisit filter does not invent zones");
 const volumeFilter=calc(rows,{lookback:5,filter:"volume",threshold:1e9});
 assert.equal(volumeFilter.length,0,"strong volume filter excludes unqualified zones");
});
