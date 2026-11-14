#!/usr/bin/env node
// NIGHT research-only ensemble audit: Binance closed 4h bars and official,
// daily DELAYED Treasury/FED dollar macro. Never touches live paper books.
import {mkdir,writeFile} from "node:fs/promises";
import {fetchCandles} from "../src/market.js";
import {fetchFredMacroDaily,NIGHT_MACRO_SOURCES,laggedMacroFactors} from "../src/night-macro-daily.js";
import {nightHybridAudit,nightHybridSignals,NIGHT_HYBRID_MODELS} from "../src/night-hybrid-research.js";
import {NIGHT_PAPER_PROFILE} from "../src/night-volume-paper.js";
import {backtest,metrics,DEFAULT_COSTS} from "../src/backtest.js";
import {attributeBacktestCosts} from "../src/backtest-cost-attribution.js";
import {multifactorTradeAudit} from "../src/multifactor-research.js";
const costs={...DEFAULT_COSTS,startingCapital:1000},STRESS={...costs,slippageBps:15};
const [bars,btcBars,macro]=await Promise.all([
 fetchCandles("NIGHT","4h",1800,{noCache:true}),
 fetchCandles("BTC","4h",1800,{noCache:true}),
 fetchFredMacroDaily()
]);
if(bars.length<1100||btcBars.length<bars.length-30)
 throw Error("Missing genuine closed BTC/NIGHT history; refusing unsupported combined test");
const m=nightHybridAudit(bars,NIGHT_PAPER_PROFILE,macro,btcBars,costs);
const a=Math.floor(bars.length*.5),b=Math.floor(bars.length*.75),warm=270;
const sections=[{name:"TRAIN",bars:bars.slice(0,a),first:bars[0].time},
 {name:"REVIEW",bars:bars.slice(a-warm,b),first:bars[a].time},
 {name:"HOLDOUT",bars:bars.slice(b-warm),first:bars[b].time}];
const simulate=(choice,c)=>sections.map(s=>{
 const sig=nightHybridSignals(s.bars,NIGHT_PAPER_PROFILE,choice,macro,btcBars);
 const bt=backtest(s.bars,"4h",NIGHT_PAPER_PROFILE,c,{signals:sig.signals});
 const trades=bt.trades.filter(t=>t.entryTime>=s.first);
 const stats=metrics(trades,c.startingCapital);
 return {period:s.name,...stats,
  modeledCostAttribution:attributeBacktestCosts(trades,c.slippageBps),
  trades:trades.map(t=>({
  period:s.name,side:t.side,entryAt:new Date(t.entryTime).toISOString(),
  exitAt:new Date(t.exitTime).toISOString(),
  entry:t.entryPrice,exit:t.exitPrice,qty:t.qty,net:t.pnl,
  reason:t.reason,commissionAndSlippageMode:"ASSUMPTIONS_NOT_BROKER_FILLS"}))};
});
const selected=m.selectedOnTrain?simulate(m.selectedOnTrain,costs):null;
const stressed=m.selectedOnTrain?simulate(m.selectedOnTrain,STRESS):null;
// A fixed predeclared candidate is recorded even if nothing qualifies.
const fixedChoice={setup:"REGIME_MIX",macro:"YIELD_DOLLAR",btc:"BTC_TREND"};
const fixed=simulate(fixedChoice,costs),fixedStress=simulate(fixedChoice,STRESS);
const baseline=multifactorTradeAudit("NIGHT","4h",bars,NIGHT_PAPER_PROFILE,
 {strategy:"channel_breakout",filter:"RELATIVE_VOLUME",exitMode:"atr_trail"},null,costs);
const macroCoverage=Object.fromEntries(["TRAIN","REVIEW","HOLDOUT"].map((name,i)=>{
 const sec=sections[i],eligible=sec.bars.filter(x=>{
  const z=laggedMacroFactors(x.time,macro);
  return z.yieldBp5!==null&&z.broadDollarPct5!==null;
 }).length;
 return [name,{candles:sec.bars.length,macroEligibleCandles:eligible,
   percentage:Number((100*eligible/sec.bars.length).toFixed(2))}];
}));
// Descriptive component checks are NOT a method for selecting on holdout.
// Predeclare aggregate comparison of matched macro filters vs NONE.
const comps=Object.fromEntries(["BREAKOUT","PULLBACK","SWEEP","REGIME_MIX"].map(setup=>{
 const vals=m.results.filter(x=>x.choice.setup===setup);
 const avg=key=>Number((vals.reduce((n,x)=>n+x[key].netPnl,0)/vals.length).toFixed(4));
 const positive=key=>vals.filter(x=>x[key].netPnl>0).length;
 const trained=vals.filter(x=>x.TRAIN.netPnl>0);
 return [setup,{tested:vals.length,averageNetByPeriod:{
  TRAIN:avg("TRAIN"),REVIEW:avg("REVIEW"),HOLDOUT:avg("HOLDOUT")},
  positiveModelsByPeriod:{TRAIN:positive("TRAIN"),REVIEW:positive("REVIEW"),
    HOLDOUT:positive("HOLDOUT")},positiveTrainingModels:trained.length}];
}));
const matchedMacro=Object.fromEntries(["YIELD","DOLLAR","YIELD_DOLLAR"].map(mode=>{
 const pairs=m.results.filter(x=>x.choice.macro===mode).map(x=>{
  const none=m.results.find(y=>y.choice.setup===x.choice.setup&&
    y.choice.btc===x.choice.btc&&y.choice.macro==="NONE");
  if(!none)throw Error("Missing macro-disabled matched study");
  return {setup:x.choice.setup,btc:x.choice.btc,
   TRAIN:x.TRAIN.netPnl-none.TRAIN.netPnl,
   REVIEW:x.REVIEW.netPnl-none.REVIEW.netPnl,
   HOLDOUT:x.HOLDOUT.netPnl-none.HOLDOUT.netPnl};
 });
 return [mode,Object.fromEntries(["TRAIN","REVIEW","HOLDOUT"].map(period=>
  [period,{matchedPairs:pairs.length,improvedNetPairs:pairs.filter(p=>p[period]>0).length,
    averageDeltaUSDT:Number((pairs.reduce((n,p)=>n+p[period],0)/pairs.length).toFixed(4))}]))];
}));
const report={generatedAt:new Date().toISOString(),
 status:"READ_ONLY_EXPLORATORY_NOT_FORWARD_QUALIFIED",
 observedPeriod:m.studyFrom+" through "+m.lastClosedCandle,
 coins:["NIGHT","BTC"],modelCount:NIGHT_HYBRID_MODELS.length,
 source:{crypto:"BINANCE_SPOT_REAL_CLOSED_4H",macros:NIGHT_MACRO_SOURCES,
   sourceNotes:"DGS10 nominal yield, DTWEXBGS FED BROAD trade weighted dollar NOT TVC:DXY"},
 publicationPolicy:"ALL_MACRO_VALUES_DELAYED_8_CALENDAR_DAYS_FROM_OBSERVATION",
 dataLimitation:"DGS10 and broad USD daily cannot measure 5s crypto lag; revised historical series may differ from original known values",
 bars:bars.length,btcBars:btcBars.length,
 macroRows:{yield10y:macro.yield10y.length,dollarBroad:macro.dollarBroad.length},
 macroCoverage,
 chosenOnTrainOnly:m.selectedOnTrain,
 testedVariants:m.results.map(x=>({choice:x.choice,TRAIN:x.TRAIN,REVIEW:x.REVIEW,
  HOLDOUT:x.HOLDOUT,gates:x.gates})),
 trainQualifiedModels:m.trainCandidates,
 componentDiagnostics:comps,matchedMacroImpact:matchedMacro,
 historicalSelectionPassed:m.selectedPassedHistoricalFilters,
 selectedPeriods:selected?.map(x=>({period:x.period,closed:x.trades.length,
   net:x.netPnl,pf:x.profitFactor,dd:x.maxClosedDrawdownPct}))??null,
 stressedSelectedPeriods:stressed?.map(x=>({period:x.period,closed:x.trades.length,
   net:x.netPnl,pf:x.profitFactor,dd:x.maxClosedDrawdownPct}))??null,
 baselineHistoricalBacktest:baseline.map(t=>({period:t.period,net:t.netPnL,
  entry:t.entryAt,exit:t.exitAt})),
 fixed: {choice:fixedChoice,periods:fixed,
  stressedPeriods:fixedStress},
 selectedTradeHistory:selected?.flatMap(x=>x.trades)??[],
 audits:m,
 approvedForRealOrders:false,approvedForForwardPromotion:false,
 warning:"Previously viewed historical intervals are exploratory. No promotion to SUI/NIGHT live paper. Futures borrowing/funding and actual fills not represented."};
await mkdir("reports",{recursive:true});
await writeFile("reports/night-macro-hybrid-20261114.json",JSON.stringify(report,null,2));
console.log("NIGHT_MACRO_HYBRID_RESEARCH "+JSON.stringify({
 at:report.generatedAt,bars:report.bars,models:report.modelCount,
 macroRows:report.macroRows,macroCoverage:report.macroCoverage,
 trainQualified:report.trainQualifiedModels,trainSelected:report.chosenOnTrainOnly,
 historicalConsistency:report.historicalSelectionPassed,
 selected:report.selectedPeriods,selectedStressed:report.stressedSelectedPeriods,
 fixed:report.fixed.periods.map(x=>({period:x.period,net:x.netPnl,trades:x.trades.length,
  pf:x.profitFactor,dd:x.maxClosedDrawdownPct})),
 fixedStress:report.fixed.stressedPeriods.map(x=>({period:x.period,net:x.netPnl})),
 fixedExecutionCostBreakdown:report.fixed.periods.map(x=>({period:x.period,
  ...x.modeledCostAttribution})),
 components:report.componentDiagnostics,matchedMacroImpact:report.matchedMacroImpact,
 qualified:false,neverPromoted:true
}));
