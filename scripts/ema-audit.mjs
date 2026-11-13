#!/usr/bin/env node
// Safe, read-only EMA pilot. Fetches only CLOSED Binance Spot candles.
// No API keys, no profile changes, no paper trades or real orders.
import {mkdir,writeFile} from "node:fs/promises";
import {dirname,resolve} from "node:path";
import {COINS,NON_BINANCE,INTERVAL_MS,defaultCoinConfig} from "../src/config.js";
import {fetchCandles} from "../src/market.js";
import {evaluateEmaResearch,emaResearchTradeLedger} from "../src/ema-research.js";
import {alignedRange,requestedBars,cropToRange,validateDays} from "../src/research-window.js";
import {DEFAULT_COSTS} from "../src/backtest.js";

const DAY=86400000,FOUR_HOUR_DAYS=240;
const TEST_TIMEFRAMES=["15m","30m","1h","4h"];
const STRESS_COSTS=Object.freeze({...DEFAULT_COSTS,slippageBps:15});
export function parseEmaOptions(args){
 const kv=Object.fromEntries(args.map(x=>x.split("=",2)).filter(x=>x.length===2));
 const days=Number(kv["--days"]??60);validateDays(days);
 const concurrency=Number(kv["--concurrency"]??1);
 if(!Number.isInteger(concurrency)||concurrency<1||concurrency>2)throw Error("Concurrency must be 1 or 2");
 const coins=kv["--coins"]?kv["--coins"].toUpperCase().split(","):["BTC"];
 if(!coins.length||new Set(coins).size!==coins.length||
   coins.some(c=>!COINS.includes(c)||NON_BINANCE.has(c)||c==="TON"))
  throw Error("Select unique supported crypto Spot coins; TON lacks a verified active paper feed");
 return {coins,days,concurrency,out:resolve(kv["--out"]??"reports/btc-ema-pilot")};
}
export function emaTimeframePlan(tf,days,now=Date.now()){
 if(!TEST_TIMEFRAMES.includes(tf))throw Error("Unknown EMA research timeframe");
 validateDays(days);
 const equalEnd=alignedRange(now,days).endExclusive;
 const timeframeDays=tf==="4h"?FOUR_HOUR_DAYS:days;
 const range={startInclusive:equalEnd-timeframeDays*DAY,endExclusive:equalEnd};
 const requested=tf==="4h"?Math.ceil(timeframeDays*DAY/INTERVAL_MS[tf])+120:
   requestedBars(tf,days);
 if(requested>6000)throw Error("EMA lookback exceeds supported Binance page cap");
 return {tf,days:timeframeDays,range,requestedBars:requested,
  comparableWithinSameWindow:tf!=="4h",
  note:tf==="4h"?"4h uses 240 days so EMA200 has warmup; DO NOT rank against 60-day tests.":
    "Shared 60-day calendar window, evaluated independently by timeframe."};
}
const rounded=(x,d=3)=>Number.isFinite(x)?Math.round(x*10**d)/10**d:null;
const summaryRow=(coin,tf,study,model,stress)=>({
 coin,timeframe:tf,variant:model.variant,
 trainTrades:model.train.trades,trainNet:rounded(model.train.netPnl),trainPF:rounded(model.train.profitFactor),
 reviewTrades:model.review.trades,reviewNet:rounded(model.review.netPnl),reviewPF:rounded(model.review.profitFactor),
 holdoutTrades:model.holdout.trades,holdoutNet:rounded(model.holdout.netPnl),
 holdoutPF:rounded(model.holdout.profitFactor),holdoutDDPct:rounded(model.holdout.maxClosedDrawdownPct),
 stressHoldoutNet:rounded(stress?.holdout?.netPnl),stressHoldoutPF:rounded(stress?.holdout?.profitFactor),
 trainingSelected:model.variant===study.trainingSelected,historicalStatus:study.historicalStatus
});
function diagnostic(rows){
 const group=(select)=>{
  const bins={};
  for(const r of rows){
   const key=select(r);const b=bins[key]??{trades:0,wins:0,losses:0,net:0};
   b.trades++;b.net+=r.netPnlUSDT;b.wins+=r.netPnlUSDT>0?1:0;
   b.losses+=r.netPnlUSDT<0?1:0;bins[key]=b;
  }
  return Object.fromEntries(Object.entries(bins).map(([key,b])=>[key,{...b,net:rounded(b.net)}]));
 };
 return {bySide:group(r=>r.side),byExitReason:group(r=>r.exitReason),
  byUTCEntryPeriod:group(r=>String(Math.floor(new Date(r.entryTime).getUTCHours()/6)*6).padStart(2,"0")+"h UTC"),
  note:"Retrospective descriptive bins; testing many conditions creates multiple-comparison bias. Never turn a profitable-looking bin directly into a live signal."};
}
export async function runBtcEmaAudit(options,fetcher=fetchCandles,now=Date.now()){
 const all=[],detail=[],warnings=[];
 for(const coin of options.coins){
  const data={coin,timeframes:{},errors:{}};
  for(const tf of TEST_TIMEFRAMES){
   const plan=emaTimeframePlan(tf,options.days,now);
   try{
    const fetched=await fetcher(coin,tf,plan.requestedBars,{noCache:true,now});
    const bars=cropToRange(fetched,tf,plan.range);
    const profile={...defaultCoinConfig(coin),timeframe:tf};
    const study=evaluateEmaResearch(coin,tf,bars,profile,DEFAULT_COSTS);
    const stress=evaluateEmaResearch(coin,tf,bars,profile,STRESS_COSTS);
    const variant=study.trainingSelected??"UNCHANGED_21_55_PULLBACK";
    const baseline=emaResearchTradeLedger(coin,tf,bars,profile,"UNCHANGED_21_55_PULLBACK",DEFAULT_COSTS);
    const chosen=variant==="UNCHANGED_21_55_PULLBACK"?baseline:
      emaResearchTradeLedger(coin,tf,bars,profile,variant,DEFAULT_COSTS);
    const selected=study.candidates.find(x=>x.variant===variant);
    const selectedStressed=stress.candidates.find(x=>x.variant===variant);
    const ledgerRows=variant==="UNCHANGED_21_55_PULLBACK"?baseline.rows:
      [...baseline.rows,...chosen.rows];
    detail.push(...ledgerRows);
    const holdout=chosen.rows.filter(r=>r.period==="HOLDOUT");
    data.timeframes[tf]={
     plan,coveredCandles:bars.length,study,trainingSelection:variant,
     selectedHoldoutCostStress:{metrics:selectedStressed?.holdout??null,
       costs:STRESS_COSTS,variantFixedFromBaseTraining:true},
     trainingSelectionDiagnostics:{baselineSummary:baseline.summary,
       selectedSummary:chosen.summary,selectedHoldoutTrades:holdout.length,
       selectedHoldoutConditions:diagnostic(holdout)},
     worstCaseChecks:{holdoutPositive:!!selected&&selected.holdout.netPnl>0,
       stressHoldoutPositive:!!selectedStressed&&selectedStressed.holdout.netPnl>0,
       historicalQualification:study.historicalStatus,
       autoPromotion:false},
     paperChanges:0
    };
    const chosenModel=study.candidates.find(x=>x.variant===variant);
    console.log("BTC_EMA_PILOT "+coin+"/"+tf+" "+JSON.stringify({
     days:plan.days,bars:bars.length,
     selected:study.trainingSelected??"NO_ELIGIBLE_TRAIN_CANDIDATE",
     trainNet:rounded(chosenModel.train.netPnl),reviewNet:rounded(chosenModel.review.netPnl),
     holdoutNet:rounded(chosenModel.holdout.netPnl),
     holdoutPF:rounded(chosenModel.holdout.profitFactor),
     stressHoldoutNet:rounded(selectedStressed.holdout.netPnl),
     holdoutExits:chosenModel.holdout.trades,
     status:study.historicalStatus,liveChanges:false
    }));
   }catch(err){
    data.errors[tf]=String(err?.message??err).slice(0,250);
    console.warn("BTC_EMA_PILOT_DATA_ERROR "+coin+"/"+tf+" "+data.errors[tf]);
   }
  }
  all.push(data);
 }
 const csvRows=[];
 for(const x of all)for(const [tf,report] of Object.entries(x.timeframes)){
  for(const model of report.study.candidates){
   const stressReport=report.selectedHoldoutCostStress.variantFixedFromBaseTraining&&
     model.variant===report.trainingSelection?report.selectedHoldoutCostStress.metrics:null;
   csvRows.push(summaryRow(x.coin,tf,report.study,model,stressReport));
  }
 }
 return {mode:"READ_ONLY_BTC_FIRST_EMA_RESEARCH",createdAt:new Date(now).toISOString(),
  assumptions:DEFAULT_COSTS,stressedAssumptions:STRESS_COSTS,
  conditions:"NO_NEW_STRATEGY_APPLIED",autoPromotion:false,liveOrders:false,
  originalPaperLedgersChanged:false,
  comparisons:all,flatSummary:csvRows,tradeAudit:detail,
  warnings:[
   "Spot OHLC entries/exits are hypothetical, not observed executable bid/ask round trips.",
   "Zero real order placement. No access to brokerage accounts or paper ledger write paths.",
   "15m, 30m and 1h use the same calendar dates; 4h needs 240 days for EMA200 warmup, so it is NOT a same-period comparison.",
   "Baseline and candidate trades use identical fixed fee/slippage assumptions; stressed case keeps the ORIGINAL train-selected variant.",
   "Direction, exit reason and UTC-session performance are descriptive only; do not optimize from selected holdout winners.",
   "All 4 timeframes and all EMA hypotheses are multiple tests; a future untouched forward study is required before altering any production strategy.",
   ...warnings]};
}
function csv(rows){
 if(!rows.length)return "";
 const header=Object.keys(rows[0]);const escaped=v=>'"'+String(v==null?"":v).replaceAll('"','""')+'"';
 return [header.join(","),...rows.map(row=>header.map(k=>escaped(row[k])).join(","))].join("\n")+"\n";
}
async function main(){
 const opts=parseEmaOptions(process.argv.slice(2));
 const result=await runBtcEmaAudit(opts);
 await mkdir(dirname(opts.out),{recursive:true});
 await Promise.all([
  writeFile(opts.out+".json",JSON.stringify(result,null,2)+"\n"),
  writeFile(opts.out+"-summary.csv",csv(result.flatSummary)),
  writeFile(opts.out+"-trade-by-trade.csv",csv(result.tradeAudit))
 ]);
 const completed=result.comparisons.reduce((n,c)=>n+Object.keys(c.timeframes).length,0);
 console.log("BTC_EMA_AUDIT_COMPLETE "+JSON.stringify({coins:opts.coins,completedTimeframes:completed,
  summaryRows:result.flatSummary.length,historicalTrades:result.tradeAudit.length,approvedForPaperPromotion:false}));
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(new URL(import.meta.url).pathname)){
 main().catch(err=>{console.error(String(err?.stack??err));process.exitCode=1;});
}
