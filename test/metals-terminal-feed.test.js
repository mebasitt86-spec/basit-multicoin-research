import test from "node:test";
import assert from "node:assert/strict";
import {metalMarketStatus,metalChartPayload,METAL_TF,interpretYieldCorrelationEvidence,fetchYieldCorrelationEvidence} from "../src/metals-terminal-feed.js";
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

const yieldTestAt=Date.UTC(2026,10,13,17);
const exampleYieldStudy=()=>({
 state:"PASS",source:"FRED_DGS10_DAILY",
 updatedAt:new Date(yieldTestAt-60000).toISOString(),
 results:Object.fromEntries(["BTC","XAU","XAG"].map(coin=>[coin,{
  sampleCount:77,correlation:coin==="BTC"?-0.079:coin==="XAU"?0.075:0.007,
  first:"2026-07-28",last:"2026-11-11",
  upYield:{n:27,meanNextDayPct:0.3,pctUp:59.26},
  downYield:{n:24,meanNextDayPct:-0.1,pctUp:45.83},
  flatYield:{n:26,meanNextDayPct:0.01,pctUp:50}
 }]))
});
test("import 77 real published-daily yield research observations separately for BTC, gold and silver",()=>{
 const a=interpretYieldCorrelationEvidence(exampleYieldStudy(),yieldTestAt);
 assert.equal(a.state,"PASS");assert.equal(a.paperOnly,true);
 assert.equal(a.canTrade,false);assert.equal(a.canMeasureFiveSecondLag,false);
 assert.equal(a.assets.BTC.samples,77);
 assert.equal(a.assets.BTC.correlation,-0.079);
 assert.equal(a.assets.XAU.correlation,0.075);
 assert.equal(a.assets.XAG.correlation,0.007);
 assert.equal(a.assets.XAU.periodEnd,"2026-11-11");
});
test("reject unsupported, stale, contradictory or implausible daily leadlag estimates",()=>{
 const r=exampleYieldStudy();
 assert.throws(()=>interpretYieldCorrelationEvidence({...r,source:"UNLICENSED_LIVE_TICKS"},yieldTestAt));
 assert.throws(()=>interpretYieldCorrelationEvidence({...r,updatedAt:"2026-10-01T00:00:00Z"},yieldTestAt),/stale/);
 assert.throws(()=>interpretYieldCorrelationEvidence({...r,results:{...r.results,BTC:{...r.results.BTC,correlation:1.5}}},yieldTestAt));
 assert.throws(()=>interpretYieldCorrelationEvidence({...r,results:{...r.results,XAG:{...r.results.XAG,sampleCount:80}}},yieldTestAt),/bucket/);
 assert.throws(()=>interpretYieldCorrelationEvidence({...r,results:{...r.results,XAU:{...r.results.XAU,last:"2026-12-01"}}},yieldTestAt));
});
test("if separate metals provider fails, return unavailable and never block paper trading",async()=>{
 const fake=async()=>({ok:false,status:503});
 const result=await fetchYieldCorrelationEvidence(fake,yieldTestAt+100000);
 assert.equal(result.state,"NOT_AVAILABLE");
 assert.equal(result.canTrade,false);
});

test("XAU confirmed-sweep challenger is independent and visible in both/selected chart, ORIGINAL untouched",()=>{
 const baseline=data();
 const c=candles();
 const at=new Date(base+25*1800000+30000).toISOString();
 const candidate={strategy:"gold_sweep_confirmation_v1",paperOnly:true,realOrders:false,
  equity:999.5,realizedPnl:-0.5,tradeCount:1,
  position:{side:"LONG",entry:100,stop:97,target:105,qty:1,
   entryTime:at,trailArmed:false,trailingUpdates:0},
  trades:[{side:"SHORT",entry:100,entryPrice:100,exitPrice:99,qty:1,
   entryTime:at,exitTime:new Date(base+30*1800000).toISOString(),
   netPnl:0.4,reason:"TARGET"}],pending:null};
 const raw={...baseline,goldChallenger:candidate};
 const status=metalMarketStatus(raw);
 assert.equal(status.goldChallenger.strategy,"gold_sweep_confirmation_v1");
 assert.equal(status.goldChallenger.equity,999.5);
 assert.equal(status.metals.XAU.closed,0);
 const both=metalChartPayload("XAU","30m","both",c,raw);
 assert.equal(both.positions.length,1);
 assert.equal(both.positions[0].engine,"challenger");
 assert.equal(both.trades.filter(t=>t.engine==="challenger").length,1);
 const original=metalChartPayload("XAU","30m","baseline",c,raw);
 assert.equal(original.positions.length,0);
 assert.equal(original.trades.filter(t=>t.engine==="challenger").length,0);
 const silver=metalChartPayload("XAG","15m","both",candles("XAG","15m"),raw);
 assert.equal(silver.goldChallenger,null);
 const noNew=metalMarketStatus({...baseline,goldChallenger:{...candidate,realOrders:true}});
 assert.equal(noNew.goldChallenger,null);
});

test("gold terminal distinguishes fresh quotes for stopping an open trade from safe quotes for new entries",()=>{
 const input={...data(),goldChallenger:{
  strategy:"gold_sweep_confirmation_v1",paperOnly:true,realOrders:false,
  tradeCount:0,equity:1000,realizedPnl:0,
  quoteFresh:true,entryQuoteEligible:false,observedSpreadPct:.14,
  pending:{side:"LONG",spreadWaitLogged:true},position:null,trades:[]
 }};
 const status=metalMarketStatus(input).goldChallenger;
 assert.equal(status.quoteFresh,true);
 assert.equal(status.entryQuoteEligible,false);
 assert.equal(status.observedSpreadPct,.14);
 assert.equal(status.waitingForSafeSpread,true);
 const chart=metalChartPayload("XAU","30m","both",candles(),input);
 assert.equal(chart.goldChallenger.entryQuoteEligible,false);
 assert.equal(chart.goldChallenger.quoteFresh,true);
 assert.equal(chart.goldChallenger.waitingForSafeSpread,true);
 assert.equal(chart.positions.length,0);
 assert.equal(metalMarketStatus({...data(),goldChallenger:{...input.goldChallenger,realOrders:true}}).goldChallenger,null);
});
