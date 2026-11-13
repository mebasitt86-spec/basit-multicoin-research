#!/usr/bin/env node
// Isolated coin-by-coin research of multiple market filters. No paper profile updates.
import {mkdir,writeFile} from "node:fs/promises";
import {dirname,resolve} from "node:path";
import {COINS,NON_BINANCE,defaultCoinConfig,INTERVAL_MS} from "../src/config.js";
import {fetchCandles} from "../src/market.js";
import {DEFAULT_COSTS,metrics} from "../src/backtest.js";
import {evaluateMultifactor,multifactorTradeAudit} from "../src/multifactor-research.js";
import {alignedRange,requestedBars,cropToRange} from "../src/research-window.js";

const TF=["15m","30m","1h","4h"],DAY=86400000;
const STRESS=Object.freeze({...DEFAULT_COSTS,slippageBps:15});
const round=(x,p=3)=>Number.isFinite(x)?Math.round(x*10**p)/10**p:null;
export function parseMultiOptions(args){
 const kv=Object.fromEntries(args.map(x=>x.split("=",2)).filter(x=>x.length===2));
 const coins=kv["--coins"]?kv["--coins"].toUpperCase().split(","):["BTC"];
 const frames=kv["--timeframes"]?kv["--timeframes"].split(","):["1h","4h"];
 if(!coins.length||new Set(coins).size!==coins.length||
    coins.some(c=>!COINS.includes(c)||NON_BINANCE.has(c)||c==="TON"))
  throw Error("Coins must be unique supported crypto Spot markets (TON feed unavailable)");
 if(!frames.length||new Set(frames).size!==frames.length||frames.some(t=>!TF.includes(t)))
  throw Error("Invalid unique timeframe list");
 return {coins,frames,out:resolve(kv["--out"]??"reports/multifactor-pilot")};
}
export function timeframePlan(timeframe,now=Date.now()){
 if(!TF.includes(timeframe))throw Error("Unknown timeframe");
 const ending=alignedRange(now,60).endExclusive,days=timeframe==="4h"?240:60;
 const requested=timeframe==="4h"?Math.ceil(days*DAY/INTERVAL_MS[timeframe])+120:
    requestedBars(timeframe,60);
 if(requested>6000)throw Error("Cannot safely obtain complete multi-factor history");
 return {days,range:{startInclusive:ending-days*DAY,endExclusive:ending},
  requestedBars:requested,consistentWith60Day:timeframe!=="4h"};
}
function csv(rows){
 if(!rows.length)return "";
 const keys=Object.keys(rows[0]),esc=s=>'"'+String(s??"").replaceAll('"','""')+'"';
 return [keys.join(","),...rows.map(r=>keys.map(k=>esc(r[k])).join(","))].join("\n")+"\n";
}
export async function runMultifactor(options,fetcher=fetchCandles,now=Date.now()){
 const all=[],flatSummary=[],allTrades=[];
 const btcNeeded=options.frames.includes("1h")&&options.coins.some(x=>x!=="BTC");
 let btcBars=null;
 if(btcNeeded){
  const plan=timeframePlan("1h",now);
  const fetched=await fetcher("BTC","1h",plan.requestedBars,{now,noCache:true});
  btcBars=cropToRange(fetched,"1h",plan.range);
 }
 for(const coin of options.coins){
  const record={coin,timeframes:{},errors:{}};
  for(const timeframe of options.frames){
   try{
    const plan=timeframePlan(timeframe,now);
    const fetched=coin==="BTC"&&timeframe==="1h"&&btcBars?btcBars:
      await fetcher(coin,timeframe,plan.requestedBars,{now,noCache:true});
    const bars=cropToRange(fetched,timeframe,plan.range);
    const profile={...defaultCoinConfig(coin),timeframe};
    const research=evaluateMultifactor(coin,timeframe,bars,profile,
      timeframe==="1h"&&coin!=="BTC"?btcBars:null,DEFAULT_COSTS);
    const selection=research.selectedTrainingOnly??{strategy:"trend_pullback",filter:"UNCHANGED",exitMode:"fixed"};
    const chosen=research.candidates.find(c=>c.strategy===selection.strategy&&
      c.filter===selection.filter&&c.exitMode===selection.exitMode);
    const btcref=timeframe==="1h"&&coin!=="BTC"?btcBars:null;
    const trades=multifactorTradeAudit(coin,timeframe,bars,profile,selection,btcref,DEFAULT_COSTS);
    const stress=multifactorTradeAudit(coin,timeframe,bars,profile,selection,btcref,STRESS);
    const stressHoldout=metrics(stress.filter(t=>t.period==="HOLDOUT")
      .map(t=>({pnl:t.netPnL,entryTime:Date.parse(t.entryAt),exitTime:Date.parse(t.exitAt)})),STRESS.startingCapital);
    const rows=research.candidates.map(c=>({
      coin,timeframe,days:plan.days,strategy:c.strategy,filter:c.filter,exitMode:c.exitMode,
      trainTrades:c.train.trades,trainNet:round(c.train.netPnl),trainPF:round(c.train.profitFactor),
      reviewTrades:c.review.trades,reviewNet:round(c.review.netPnl),reviewPF:round(c.review.profitFactor),
      holdoutTrades:c.holdout.trades,holdoutNet:round(c.holdout.netPnl),holdoutPF:round(c.holdout.profitFactor),
      holdoutDDPct:round(c.holdout.maxClosedDrawdownPct),
      selectedOnTraining:!!research.selectedTrainingOnly&&c===chosen,
      historicalStatus:research.historicalStatus
    }));
    flatSummary.push(...rows);allTrades.push(...trades);
    record.timeframes[timeframe]={plan,candles:bars.length,
      selectedOnTrain:research.selectedTrainingOnly,
      selectedSummary:chosen?{train:chosen.train,review:chosen.review,holdout:chosen.holdout}:null,
      stressedSelectedHoldout:stressHoldout,
      baseline:research.candidates.find(c=>c.strategy==="trend_pullback"&&c.filter==="UNCHANGED"&&c.exitMode==="fixed"),
      study:research,historicalStatus:research.historicalStatus,
      candidateCount:rows.length,selectedTradeCount:trades.length,autoPromoted:false};
    console.log("MULTIFACTOR_COIN "+JSON.stringify({coin,timeframe,days:plan.days,
      candidates:rows.length,selected:research.selectedTrainingOnly,
      trainingNet:round(chosen?.train.netPnl),reviewNet:round(chosen?.review.netPnl),
      holdoutNet:round(chosen?.holdout.netPnl),
      stressedHoldoutNet:round(stressHoldout.netPnl),closedTrades:trades.length,
      status:research.historicalStatus,liveChanges:false}));
   }catch(e){
    record.errors[timeframe]=String(e?.message??e).slice(0,300);
    console.error("MULTIFACTOR_DATA_ERROR "+coin+"/"+timeframe+": "+record.errors[timeframe]);
   }
  }
  all.push(record);
 }
 return {createdAt:new Date(now).toISOString(),mode:"READ_ONLY_MULTIFACTOR_COIN_AUDIT",
  dataSource:"PUBLIC_BINANCE_SPOT_CLOSED_OHLC",costs:DEFAULT_COSTS,stressCosts:STRESS,
  autoPromotion:false,paperTradesModified:false,liveOrders:false,results:all,
  summary:flatSummary,tradeAudit:allTrades,notice:[
   "Candidate signals use local EMA trend, volume, ATR regime, RSI momentum, plus BTC 1h confirmation for altcoins.",
   "1h BTC cross-market filter matches only synchronized, completed 1h closes.",
   "15m/30m/1h use 60d while 4h uses 240d; never compare 4h ranking directly with 60d.",
   "Separate train/review/holdout; choose only from train. But all periods have already been inspected in this project.",
   "28 or fewer hypotheses each timeframe mean repeated searching strongly increases false discoveries.",
   "Simulated Spot OHLC entries/exits with fixed 10bp fee and 5bp slippage per side; stress 15bp slippage.",
   "No spread, order-book depth, funding, real short access, dynamic fee tiers, outages or live fills modeled.",
   "No automatic promotion, no trading permissions and no changes to the existing 27 paper ledgers."
  ]};
}
async function main(){
 const opts=parseMultiOptions(process.argv.slice(2)),out=await runMultifactor(opts);
 await mkdir(dirname(opts.out),{recursive:true});
 await Promise.all([
  writeFile(opts.out+".json",JSON.stringify(out,null,2)+"\n"),
  writeFile(opts.out+"-summary.csv",csv(out.summary)),
  writeFile(opts.out+"-trades.csv",csv(out.tradeAudit))
 ]);
 console.log("MULTIFACTOR_COMPLETE "+JSON.stringify({coins:opts.coins,
  studies:out.results.reduce((a,x)=>a+Object.keys(x.timeframes).length,0),
  errors:out.results.reduce((a,x)=>a+Object.keys(x.errors).length,0),
  candidates:out.summary.length,simulatedTradeRows:out.tradeAudit.length,
  approvedForAutomaticPaperPromotion:false}));
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(new URL(import.meta.url).pathname))
 main().catch(err=>{console.error(err?.stack??err);process.exitCode=1;});
