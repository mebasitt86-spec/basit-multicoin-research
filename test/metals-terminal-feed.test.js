import test from "node:test";
import assert from "node:assert/strict";
import {metalMarketStatus,metalChartPayload,METAL_TF} from "../src/metals-terminal-feed.js";
const now=Date.now(),base=Math.floor((now-300*1800000)/1800000)*1800000;
const candles=(coin="XAU",tf="30m")=>({coin,tf,paperOnly:true,realOrders:false,
 source:"Binance USD-M TradFi Futures OHLC",bars:Array.from({length:100},(_,i)=>({
 time:(base+i*1800000)/1000,open:100,high:102,low:99,close:101,volume:30
 }))});
const data=(pos=null)=>({mode:"PAPER_ONLY",realOrders:false,
 profiles:{XAU:{timeframe:"30m",strategy:"gold_trend_breakout"},XAG:{timeframe:"15m",strategy:"silver_trend_pullback"}},
 assets:{XAU:{position:pos,trades:[],tradeCount:0,marketPriceFresh:true,
 quote:{mark:4000,bid:3999,ask:4001,markAt:now},
 initialCapitalUSDT:1000,realizedEquityUSDT:995,markToMarketEquityUSDT:995,
 unrealizedNetExitEstimateUSDT:0},XAG:{position:null,trades:[],
 marketPriceFresh:false,initialCapitalUSDT:1000,realizedEquityUSDT:1000}}});
test("terminal shows both verified metals without netting separate crypto capital",()=>{
 const s=metalMarketStatus(data());
 assert.equal(Object.keys(s.metals).length,2);
 assert.equal(s.metals.XAU.mark,4000);
 assert.equal(s.metals.XAG.mark,null);
 assert.equal(s.metals.XAG.unrealizedNet,0);
 assert.equal(s.realOrders,false);
 assert.ok(s.disclaimer.includes("Do not add metals"));
 assert.deepEqual(METAL_TF.XAU,["30m","1h","4h"]);
});
test("metal open P&L stays unknown if market quote stale",()=>{
 const s=data({side:"LONG",entry:4000,qty:1,stop:3900,target:4250,entryTime:new Date(base).toISOString()});
 s.assets.XAU.marketPriceFresh=false;
 assert.equal(metalMarketStatus(s).metals.XAU.unrealizedNet,null);
 assert.equal(metalMarketStatus(s).metals.XAU.markToMarketEquity,null);
});
test("actual saved metal entry and exit render only over genuine Futures candles",()=>{
 const entryAt=new Date(base+25*1800000+30000).toISOString();
 const pos={side:"LONG",entry:100,stop:98,target:104,qty:1,entryTime:entryAt,trailingUpdates:1};
 const s=data(pos);
 const c=metalChartPayload("XAU","30m","both",candles(),s);
 assert.equal(c.candles.length,100);assert.equal(c.assetClass,"METALS_FUTURES");
 assert.equal(c.positions.length,1);assert.equal(c.positions[0].side,"LONG");
 assert.equal(c.positions[0].trailArmed,true);
 assert.equal(c.markers.length,1);assert.equal(c.positions[0].engine,"baseline");
 assert.equal(c.assetLedger.open,true);
 const only=metalChartPayload("XAU","30m","challenger",candles(),s);
 assert.equal(only.positions.length,0);
 assert.equal(only.candles.length,100);
});
test("unknown or fabricated metals candles and nonpaper data fail closed",()=>{
 assert.throws(()=>metalChartPayload("XAU","5m","both",candles(),data()));
 assert.throws(()=>metalChartPayload("XAU","30m","both",{...candles(),paperOnly:false},data()));
 assert.throws(()=>metalMarketStatus({...data(),realOrders:true}));
 const bad=candles();bad.bars[2].high=0;
 assert.throws(()=>metalChartPayload("XAU","30m","both",bad,data()),/invalid/i);
});
