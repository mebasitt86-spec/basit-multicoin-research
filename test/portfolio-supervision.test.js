import test from "node:test";
import assert from "node:assert/strict";
import {buildPaperSystemAudit} from "../src/portfolio-supervision.js";

const at=Date.UTC(2026,10,13,7,15,0);
const pos=(side,entry,stop,target,trail=false)=>({side,entry,stop,target,qty:2,entryTime:at-3600000,
 exitMode:trail?"atr_trail":"fixed",trailActive:trail});
const trade=(net,atMs,source,reason="STOP")=>({side:"SHORT",entryTime:new Date(atMs-30000).toISOString(),
 exitTime:new Date(atMs).toISOString(),entryPrice:100,exitPrice:101,netPnl:net,reason,
 executionSource:source,simulated:true});
test("reads each ledger set separately, flags opposing positions and concentration without mutations",()=>{
 const base={coins:{ETH:{enabled:true,timeframe:"30m",strategy:"trend_pullback"},
  ETC:{enabled:true,timeframe:"30m"},DOGE:{enabled:true,timeframe:"30m"},
  XRP:{enabled:true,timeframe:"30m"},SHIB:{enabled:true,timeframe:"30m"},
  UNI:{enabled:true,timeframe:"30m"},SOL:{enabled:true,timeframe:"30m"}},
 paper:{
  ETH:{position:pos(-1,100,102,96),trades:[trade(-2,at-8000,"BINANCE_SPOT_BEST_BID_ASK")]},
  ETC:{position:pos(-1,100,102,96),trades:[]},
  DOGE:{position:pos(-1,100,102,96),trades:[]},
  XRP:{position:pos(-1,100,102,96),trades:[]},
  SHIB:{position:pos(-1,100,102,96),trades:[]},
  UNI:{position:pos(-1,100,102,96),trades:[]},
  SOL:{position:null,trades:[]}
 }};
 const challenger={coins:{
  ETC:{profile:{timeframe:"1h",strategy:"channel_breakout"},book:{
    position:pos(1,100,98,104,true),trades:[trade(-3,at-2000,"BINANCE_SPOT_BEST_BID_ASK")]}},
  SOL:{profile:{timeframe:"1h",strategy:"rsi_reversion"},book:{
    position:pos(1,100,98,104),trades:[
      trade(2,at-900,"CLOSED_SPOT_OHLC_FALLBACK","TIME_EXIT_BAR_CLOSE_FALLBACK"),
      trade(1,at-100,"BINANCE_SPOT_BEST_BID_ASK","TRAIL_STOP")]}}
 }};
 const before=JSON.stringify({base,challenger});
 const r=buildPaperSystemAudit(base,challenger,at);
 assert.equal(r.mode,"READ_ONLY_PAPER_SYSTEM_AUDIT");
 assert.equal(r.open,8);
 assert.equal(r.sides.short,6);assert.equal(r.sides.long,2);assert.equal(r.crowding,true);
 assert.deepEqual(r.oppositeSameCoin,[{coin:"ETC",baseline:"SHORT",challenger:"LONG"}]);
 assert.equal(r.totalNotionalAcrossIndependentLedgersUSDT,1600);
 assert.equal(r.estimatedStopLossAcrossIndependentLedgersUSDT,32);
 assert.equal(r.challengerClosed.count,3);
 assert.equal(r.challengerClosed.quoteDriven,2);
 assert.equal(r.challengerClosed.candleFallback,1);
 assert.equal(r.challengerClosed.netPnl,0);
 assert.equal(r.challengerClosed.wins,2);assert.equal(r.challengerClosed.losses,1);
 assert.equal(r.challengerClosed.qualification,"INSUFFICIENT_FORWARD_EXIT_SAMPLE");
 assert.equal(r.positions.find(x=>x.coin==="ETC"&&x.engine==="challenger").targetActive,false);
 assert.ok(r.warnings.some(x=>x.startsWith("DIRECTION_CROWDING")));
 assert.ok(r.warnings.some(x=>x.startsWith("CANDLE_FALLBACK")));
 assert.equal(r.latestExits[0].reason,"TRAIL_STOP");
 assert.equal(JSON.stringify({base,challenger}),before);
});
test("empty and bad sample cannot manufacture trades or PnL",()=>{
 const out=buildPaperSystemAudit({coins:{BTC:{enabled:true}},paper:{}},{coins:{}},at);
 assert.equal(out.challengerClosed.count,0);assert.equal(out.open,0);
 assert.equal(out.challengerClosed.winRatePct,null);
 assert.equal(out.challengerClosed.profitFactor,null);
 assert.equal(out.totalNotionalAcrossIndependentLedgersUSDT,0);
 assert.equal(out.liveOrders,false);
});
test("trailing stop above long entry has zero remaining loss, and missing targets flag corrupted setups",()=>{
 const base={coins:{BTC:{enabled:true}},paper:{BTC:{position:pos(1,100,102,106,true),trades:[]}}};
 let out=buildPaperSystemAudit(base,{coins:{}},at);
 assert.equal(out.estimatedStopLossAcrossIndependentLedgersUSDT,0);
 assert.equal(out.positions[0].trailArmed,true);
 base.paper.BTC.position.target=null;
 out=buildPaperSystemAudit(base,{coins:{}},at);
 assert.deepEqual(out.invalidPositions,["baseline:BTC"]);
});

test("audit separates legacy positions from fee-budgeted ones and exposes gap overruns",()=>{
 const base={coins:{ETH:{enabled:true,timeframe:"30m"}},
 paper:{ETH:{position:{...pos(1,100,99,102),feeAwareRiskSizing:true,
   riskBudgetUSDT:1.5,plannedStopLossAtEntryUSDT:1.42},trades:[
    {...trade(-3,at-1000,"BINANCE_SPOT_BEST_BID_ASK"),
      feeAwareRiskSizing:true,riskBudgetUSDT:1.5,
      plannedStopLossAtEntryUSDT:1.4,riskBudgetBreachedAtExit:true}
 ]}}};
 const shadow={coins:{ETH:{profile:{timeframe:"1h"},book:{
   position:pos(-1,100,102,96),trades:[trade(-2,at-900,"LEGACY_UNVERIFIED")]
 }}}};
 const before=JSON.stringify({base,shadow});
 const result=buildPaperSystemAudit(base,shadow,at);
 assert.deepEqual(result.riskBudgetAudit,{
   feeAwareOpen:1,legacyOpen:1,assessedClosed:1,unassessedClosed:1,
   riskBreaches:1,totalExceededUSDT:1.5,breachedExits:[{engine:"baseline",coin:"ETH",
     exitTime:new Date(at-1000).toISOString(),netPnl:-3,riskBudgetUSDT:1.5,reason:"STOP",
     exceededByUSDT:1.5,overBudgetPct:100}]
 });
 assert.equal(result.positions.find(p=>p.engine==="baseline").riskBudgetUSDT,1.5);
 assert.ok(result.warnings.some(x=>x.startsWith("MODELED_RISK_BUDGET_EXCEEDED")));
 assert.ok(result.warnings.some(x=>x.startsWith("LEGACY_OPEN_RISK")));
 assert.equal(JSON.stringify({base,shadow}),before,"audit must never mutate a ledger");
});

test("missing or blank paper exit P&L is not counted as a genuine flat trade",()=>{
 const base={coins:{BTC:{enabled:true}},paper:{BTC:{position:null,trades:[]}}};
 const shadow={coins:{BTC:{profile:{timeframe:"1h"},book:{position:null,trades:[
  trade(null,at-2000,"LEGACY_UNVERIFIED"),
  trade("",at-1500,"LEGACY_UNVERIFIED"),
  {...trade(0,at-1000,"BINANCE_SPOT_BEST_BID_ASK"),reason:"TIME_EXIT"},
  trade(-2,at-500,"BINANCE_SPOT_BEST_BID_ASK")
 ]}}}};
 const before=JSON.stringify(shadow);
 const out=buildPaperSystemAudit(base,shadow,at);
 assert.equal(out.challengerClosed.count,2);
 assert.equal(out.challengerClosed.flat,1);
 assert.equal(out.challengerClosed.losses,1);
 assert.equal(out.challengerClosed.netPnl,-2);
 assert.equal(out.latestExits.length,2);
 assert.equal(JSON.stringify(shadow),before);
});

test("saved realized P&L determines risk overrun even if legacy saved breach flag is wrong",()=>{
 const loss={...trade(-1.532148,at-3000,"BINANCE_SPOT_BEST_BID_ASK"),
  feeAwareRiskSizing:true,riskBudgetUSDT:1.5,riskBudgetBreachedAtExit:false};
 const base={coins:{XLM:{enabled:true}},paper:{XLM:{trades:[loss],position:null}}};
 const before=JSON.stringify(base);
 const a=buildPaperSystemAudit(base,{coins:{}},at);
 assert.equal(a.riskBudgetAudit.riskBreaches,1);
 assert.equal(a.riskBudgetAudit.totalExceededUSDT,0.0321);
 assert.deepEqual(a.riskBudgetAudit.breachedExits[0],{
  engine:"baseline",coin:"XLM",exitTime:loss.exitTime,
  netPnl:-1.532148,riskBudgetUSDT:1.5,reason:"STOP",
  exceededByUSDT:0.0321,overBudgetPct:2.14
 });
 assert.equal(a.latestExits[0].riskBudgetBreachedAtExit,true);
 assert.equal(JSON.stringify(base),before);
});
test("unknown or zero saved risk budget is unassessed, not a fabricated breach",()=>{
 const base={coins:{BTC:{enabled:true}},paper:{BTC:{position:null,trades:[
  {...trade(-2,at-3000,"BINANCE_SPOT_BEST_BID_ASK"),
   feeAwareRiskSizing:true,riskBudgetUSDT:null,riskBudgetBreachedAtExit:true},
  {...trade(-2,at-2000,"BINANCE_SPOT_BEST_BID_ASK"),
   feeAwareRiskSizing:true,riskBudgetUSDT:0,riskBudgetBreachedAtExit:true}
 ]}}};
 const a=buildPaperSystemAudit(base,{coins:{}},at);
 assert.equal(a.riskBudgetAudit.assessedClosed,0);
 assert.equal(a.riskBudgetAudit.unassessedClosed,2);
 assert.equal(a.riskBudgetAudit.riskBreaches,0);
 assert.equal(a.riskBudgetAudit.totalExceededUSDT,0);
 assert.ok(a.latestExits.every(t=>t.riskBudgetUSDT===null&&t.riskBudgetBreachedAtExit===false));
});
