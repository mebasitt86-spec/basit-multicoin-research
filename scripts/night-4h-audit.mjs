#!/usr/bin/env node
// NIGHT fixed-model, complete closed-bar audit. Read only, no mutation / orders.
// Reuses exact source evaluator and cost model used by paper-engine research.
import {mkdir,writeFile} from "node:fs/promises";
import {fetchCandles} from "../src/market.js";
import {evaluateMultifactor,multifactorTradeAudit} from "../src/multifactor-research.js";
import {NIGHT_PAPER_PROFILE} from "../src/night-volume-paper.js";
import {DEFAULT_COSTS} from "../src/backtest.js";
const bars=await fetchCandles("NIGHT","4h",1800,{noCache:true});
const costs={...DEFAULT_COSTS,startingCapital:1000};
const study=evaluateMultifactor("NIGHT","4h",bars,NIGHT_PAPER_PROFILE,null,costs);
const fixed={strategy:"channel_breakout",filter:"RELATIVE_VOLUME",exitMode:"atr_trail"};
const trades=multifactorTradeAudit("NIGHT","4h",bars,NIGHT_PAPER_PROFILE,fixed,null,costs);
const summary=Object.fromEntries(["TRAIN","REVIEW","HOLDOUT"].map(name=>{
 const t=trades.filter(x=>x.period===name),gain=t.filter(x=>x.netPnL>0).reduce((n,x)=>n+x.netPnL,0),
  loss=-t.filter(x=>x.netPnL<0).reduce((n,x)=>n+x.netPnL,0);
 return [name,{trades:t.length,wins:t.filter(x=>x.netPnL>0).length,
  losses:t.filter(x=>x.netPnL<0).length,netUSDT:Number((gain-loss).toFixed(4)),
  pf:loss>0?Number((gain/loss).toFixed(4)):null}];
}));
const trainCandidates=study.candidates.filter(x=>x.train.trades>=10&&
 x.train.netPnl>0&&x.train.profitFactor>=1.2&&x.train.maxClosedDrawdownPct<=10);
const out={at:new Date().toISOString(),coin:"NIGHT",timeframe:"4h",
 candles:bars.length,from:new Date(bars[0].time).toISOString(),
 throughLastClosed:new Date(bars.at(-1).time).toISOString(),
 exactEvaluator:"src/multifactor-research.js:evaluateMultifactor",
 model:fixed,costs,profile:{riskPct:NIGHT_PAPER_PROFILE.riskPct,
 maxExposurePct:NIGHT_PAPER_PROFILE.maxExposurePct,stopAtr:NIGHT_PAPER_PROFILE.stopAtr},
 candidates:study.candidateCount,trainQualifiedCandidates:trainCandidates.length,
 trainingSelectedOnly:study.selectedTrainingOnly,
 trainingSelectedMetrics:study.selectedMetrics,
 historicalStatus:study.historicalStatus,
 fixedPerformance:summary,
 candidatesResults:study.candidates.map(x=>({strategy:x.strategy,filter:x.filter,
 exitMode:x.exitMode,train:x.train,review:x.review,holdout:x.holdout})),
 trades,
 discloser:"Backtest on Binance Spot OHLC; 10bps fee +5bps slippage each side, paper-only. Historic data reused after exploratory study. No futures margin/borrow costs. No forward performance proven."};
await mkdir("reports",{recursive:true});
await writeFile("reports/night-4h-exact-audit.json",JSON.stringify(out,null,2));
console.log("NIGHT_EXACT_CLOSED_CANDLE_AUDIT "+JSON.stringify({
 candles:out.candles,from:out.from,through:out.throughLastClosed,
 candidateCount:out.candidates,trainingQualified:out.trainQualifiedCandidates,
 trainingSelectedOnly:out.trainingSelectedOnly,
 fixed:out.fixedPerformance,
 historicalStatus:out.historicalStatus,
 bestTrain:out.candidatesResults.slice().sort((a,b)=>b.train.netPnl-a.train.netPnl).slice(0,4)
}));
