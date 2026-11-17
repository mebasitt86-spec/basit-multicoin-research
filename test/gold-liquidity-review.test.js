import test from "node:test";
import assert from "node:assert/strict";
import {explainGoldPaperEntry} from "../src/gold-liquidity-review.js";
import {metalChartPayload} from "../src/metals-terminal-feed.js";

const MS=1800000;
const at=Date.parse("2026-11-17T13:30:00Z");
const candles=()=>{
 const bars=Array.from({length:80},(_,i)=>({
  time:at-(79-i)*MS,open:3868,high:3871,low:3859,close:3867,volume:500,provisional:false
 }));
 bars[79]={time:at,open:3864.07,high:3864.07,low:3842.81,close:3857.21,volume:28711.643,provisional:false};
 return bars;
};
const saved={side:"SHORT",entryTime:"2026-11-17T14:00:01.000Z",entry:3856.9055325,
 stop:3874.4645325,target:3830.5670325,qty:.143};

test("explains actual 17 Nov XAU short as a lower-wick rejection, without predicting a reversal",()=>{
 const review=explainGoldPaperEntry(candles(),saved);
 assert.equal(review.side,"SHORT");
 assert.equal(review.signalCandleTime,"2026-11-17T13:30:00.000Z");
 assert.equal(review.signalLow,3842.81);
 assert.equal(review.signalClose,3857.21);
 assert.equal(review.previous16Low,3859);
 assert.equal(review.lowerWickPct,67.73);
 assert.equal(review.originalBreakout,true);
 assert.equal(review.lowerSweep,true);
 assert.ok(review.riskFlags.includes("LOWER_SWEEP_REJECTION_AGAINST_SHORT"));
 assert.equal(review.orderBookObserved,false);
 assert.equal(review.canExecute,false);
});
test("does not use future candles, real orders, or fabricated unmatched entries",()=>{
 const b=candles(),x=explainGoldPaperEntry(b,saved);
 b.push({time:at+MS,open:4000,high:4100,low:3900,close:4050,volume:999999});
 assert.deepEqual(explainGoldPaperEntry(b,saved),x);
 assert.equal(explainGoldPaperEntry(b,{...saved,entryTime:"2026-11-17T14:14:00.000Z"}),null);
 assert.equal(explainGoldPaperEntry(b,{...saved,side:"BUY"}),null);
});
test("read-only metal chart carries the latest saved ORIGINAL quality warning, never invents challenger positions",()=>{
 const rows=candles().concat(Array.from({length:5},(_,i)=>({
  time:at+(i+1)*MS,open:3868,high:3873,low:3862,close:3870,volume:600,provisional:false
 })));
 const c={coin:"XAU",tf:"30m",paperOnly:true,realOrders:false,
  source:"Binance USD-M TradFi Futures OHLC",
  bars:rows.map(x=>({time:x.time/1000,open:x.open,high:x.high,low:x.low,close:x.close,volume:x.volume}))};
 const status={mode:"PAPER_ONLY",realOrders:false,profiles:{XAU:{timeframe:"30m",strategy:"gold_trend_breakout"},XAG:{timeframe:"15m"}},
  assets:{XAU:{position:null,trades:[{...saved,exitTime:"2026-11-17T14:30:00Z",exitPrice:3875,netPnl:-3.1,reason:"STOP"}],tradeCount:1,marketPriceFresh:false,
    initialCapitalUSDT:1000,realizedEquityUSDT:996},
   XAG:{position:null,trades:[],tradeCount:0,marketPriceFresh:false,
    initialCapitalUSDT:1000,realizedEquityUSDT:1000}}};
 const out=metalChartPayload("XAU","30m","both",c,status);
 assert.ok(out.goldEntryReview.riskFlags.includes("LOWER_SWEEP_REJECTION_AGAINST_SHORT"));
 assert.ok(out.warnings.some(x=>x.includes("Gold ORIGINAL entry-quality")));
 const noPositions=metalChartPayload("XAU","30m","challenger",c,status);
 assert.equal(noPositions.goldEntryReview,null);
 assert.equal(noPositions.positions.length,0);
});
