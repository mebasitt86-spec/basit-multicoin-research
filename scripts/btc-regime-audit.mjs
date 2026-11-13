#!/usr/bin/env node
// BTC-only research. Compare 1h EMA pullbacks against CLOSED 4h EMA trend confirmation.
// All results are simulated. No key, paper ledger, or live order access.
import {mkdir,writeFile} from "node:fs/promises";
import {dirname,resolve} from "node:path";
import {defaultCoinConfig} from "../src/config.js";
import {fetchCandles} from "../src/market.js";
import {alignedRange,requestedBars,cropToRange} from "../src/research-window.js";
import {DEFAULT_COSTS} from "../src/backtest.js";
import {emaTimeframePlan} from "./ema-audit.mjs";
import {evaluateBtcMultitimeframe,btcMultitimeframeTradeAudit} from "../src/btc-multitimeframe-research.js";

const COST_STRESS={...DEFAULT_COSTS,slippageBps:15};
const format=x=>Number.isFinite(x)?Math.round(x*1000)/1000:null;
const csv=data=>{
 if(!data.length)return "";
 const columns=Object.keys(data[0]);const escaped=x=>'"'+String(x==null?"":x).replaceAll('"','""')+'"';
 return [columns.join(","),...data.map(r=>columns.map(k=>escaped(r[k])).join(","))].join("\n")+"\n";
};
export async function auditBtcRegime(fetcher=fetchCandles,now=Date.now()){
 const same=alignedRange(now,60),context=emaTimeframePlan("4h",60,now);
 const [source,htfSource]=await Promise.all([
  fetcher("BTC","1h",requestedBars("1h",60),{noCache:true,now}),
  fetcher("BTC","4h",context.requestedBars,{noCache:true,now})
 ]);
 const h1=cropToRange(source,"1h",same);
 const h4=cropToRange(htfSource,"4h",context.range);
 const profile={...defaultCoinConfig("BTC"),timeframe:"1h"};
 const result=evaluateBtcMultitimeframe(h1,h4,profile,DEFAULT_COSTS,COST_STRESS);
 const rows=[],tradeRows=[];
 for(const candidate of result.candidates){
  rows.push({
   coin:"BTC",entryTimeframe:"1h",confirmationTimeframe:
      candidate.variant.includes("CONFIRMED")?"4h":"NONE_BASELINE",
   variant:candidate.variant,exitMode:candidate.exitMode,
   trainingSelected:result.selectedOnTraining?.variant===candidate.variant&&
     result.selectedOnTraining?.exitMode===candidate.exitMode,
   trainTrades:candidate.train.trades,trainNet:format(candidate.train.netPnl),
   trainPF:format(candidate.train.profitFactor),
   reviewTrades:candidate.review.trades,reviewNet:format(candidate.review.netPnl),
   reviewPF:format(candidate.review.profitFactor),
   holdoutTrades:candidate.holdout.trades,holdoutNet:format(candidate.holdout.netPnl),
   holdoutPF:format(candidate.holdout.profitFactor),
   stressHoldoutNet:format(candidate.stress?.HOLDOUT?.netPnl),
   stressHoldoutPF:format(candidate.stress?.HOLDOUT?.profitFactor),
   simulatedOnly:true,approved:false
  });
  tradeRows.push(...btcMultitimeframeTradeAudit(h1,h4,profile,candidate.variant,candidate.exitMode,DEFAULT_COSTS));
  console.log("BTC_MULTITF_RESEARCH "+JSON.stringify({
   variant:candidate.variant,exit:candidate.exitMode,
   trainNet:format(candidate.train.netPnl),trainTrades:candidate.train.trades,
   reviewNet:format(candidate.review.netPnl),reviewTrades:candidate.review.trades,
   holdoutNet:format(candidate.holdout.netPnl),holdoutTrades:candidate.holdout.trades,
   holdoutPF:format(candidate.holdout.profitFactor),
   stressHoldoutNet:format(candidate.stress?.HOLDOUT?.netPnl),
   selectedOnTraining:rows.at(-1).trainingSelected
  }));
 }
 return {mode:"BTC_CLOSED_1H_4H_RESEARCH_ONLY",createdAt:new Date(now).toISOString(),
  priceSources:["BINANCE_SPOT_1H_CLOSED_KLINES","BINANCE_SPOT_4H_CLOSED_KLINES"],
  dates:{h1Start:result.start,h1End:result.end,h4Start:new Date(h4[0].time).toISOString(),
   h4End:new Date(h4.at(-1).time).toISOString()},
  assumptions:DEFAULT_COSTS,stressedAssumptions:COST_STRESS,
  results:result,summary:rows,tradeAudit:tradeRows,
  decision:result.evaluationStatus,autoPromotion:false,liveOrders:false,
  originalPaperLedgersModified:false,
  warnings:[result.warning,
   "Reusing the same already-inspected 60-day period for new hypotheses is exploratory, NOT independent holdout proof.",
   "Full 4h indicator history is available before the 60-day 1h test; 4h candle must close before use.",
   "Do not select a winning hour, side, exit reason or EMA from holdout; forward samples are essential."]};
}
async function main(){
 const out=resolve(process.argv.find(x=>x.startsWith("--out="))?.slice(6)??"reports/btc-multitf-pilot");
 const result=await auditBtcRegime();
 await mkdir(dirname(out),{recursive:true});
 await Promise.all([
  writeFile(out+".json",JSON.stringify(result,null,2)+"\n"),
  writeFile(out+"-summary.csv",csv(result.summary)),
  writeFile(out+"-trade-by-trade.csv",csv(result.tradeAudit))
 ]);
 console.log("BTC_MULTITF_AUDIT_COMPLETE "+JSON.stringify({
  candidates:result.summary.length,tradeRows:result.tradeAudit.length,
  selectedOnTraining:result.results.selectedOnTraining,
  status:result.decision,realMoney:false,existingLedgersChanged:false
 }));
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(new URL(import.meta.url).pathname))
 main().catch(e=>{console.error(String(e?.stack??e));process.exitCode=1;});
