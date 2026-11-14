#!/usr/bin/env node
// Read-only market research. No orders, exchange keys, or broker connections.
import {mkdir,writeFile} from "node:fs/promises";
import {dirname,resolve} from "node:path";
import {COINS,NON_BINANCE,TIMEFRAMES,defaultCoinConfig} from "../src/config.js";
import {fetchCandles} from "../src/market.js";
import {compareOnBars,DEFAULT_COSTS} from "../src/backtest.js";
import {alignedRange,requestedBars,cropToRange,validateDays} from "../src/research-window.js";
export {alignedRange,requestedBars,cropToRange} from "../src/research-window.js";

export function parseOptions(args){
  const values=Object.fromEntries(args.map(v=>v.split("=",2)).filter(v=>v.length===2));
  const days=Number(values["--days"]??60),concurrency=Number(values["--concurrency"]??2);
  validateDays(days);
  if(!Number.isInteger(concurrency)||concurrency<1||concurrency>4)throw Error("--concurrency must be 1–4");
  const symbols=values["--coins"]?values["--coins"].toUpperCase().split(","):COINS.filter(x=>!NON_BINANCE.has(x)&&x!=="NIGHT");
  if(!symbols.length||new Set(symbols).size!==symbols.length||symbols.some(x=>!COINS.includes(x)||NON_BINANCE.has(x)))
    throw Error("--coins must be unique supported Binance spot symbols");
  const out=resolve(values["--out"]??"reports/real-market-audit");
  return {days,concurrency,symbols,out};
}

const fmt=v=>typeof v==="number"&&Number.isFinite(v)?v.toFixed(4):"";
const esc=v=>'"'+String(v??"").replaceAll('"','""')+'"';
const summaryHeaders=["Coin","Timeframe","Strategy","Direction","Exit Mode","Train Trades","Train Win %","Train Net USD",
  "Review Trades","Review Win %","Review Net USD","Review Profit Factor","Holdout Trades","Holdout Win %",
  "Holdout Net USD","Holdout Profit Factor","Holdout Drawdown %","Qualification","Reason"];
function csvRow(result){
  const w=result?.winner;
  if(!w)return null;
  const fields=[result.coin,result.timeframe,w.strategy,w.direction,w.exitMode,w.train.trades,fmt(w.train.winRatePct),
    fmt(w.train.netPnl),w.review.trades,fmt(w.review.winRatePct),fmt(w.review.netPnl),fmt(w.review.profitFactor),
    w.holdout.trades,fmt(w.holdout.winRatePct),fmt(w.holdout.netPnl),fmt(w.holdout.profitFactor),
    fmt(w.holdout.maxClosedDrawdownPct),w.qualification,w.reasons.join("; ")];
  return fields.map(esc).join(",");
}
export async function auditCoin(coin,range,days,fetcher=fetchCandles){
  const results={},errors={};
  for(const timeframe of TIMEFRAMES){
    try{
      const bars=await fetcher(coin,timeframe,requestedBars(timeframe,days));
      const common=cropToRange(bars,timeframe,range);
      if(common.length<300)throw Error(`Only ${common.length} common-window candles; 300 required`);
      const result=compareOnBars(coin,timeframe,common,defaultCoinConfig(coin),DEFAULT_COSTS);
      result.candles=common.length;
      results[timeframe]=result;
    }catch(err){errors[timeframe]=err.message;}
  }
  // Select using training metrics only. Review + holdout never decide which candidate wins.
  const ranked=Object.values(results).filter(r=>Number.isFinite(r.winner.trainScore))
    .sort((a,b)=>b.winner.trainScore-a.winner.trainScore||TIMEFRAMES.indexOf(a.timeframe)-TIMEFRAMES.indexOf(b.timeframe));
  const choice=ranked[0]??null;
  return {coin,range:{start:new Date(range.startInclusive).toISOString(),endExclusive:new Date(range.endExclusive).toISOString()},
    selected:choice?{timeframe:choice.timeframe,strategy:choice.winner.strategy,direction:choice.winner.direction,exitMode:choice.winner.exitMode,
      qualification:choice.winner.qualification,trainingScore:choice.winner.trainScore,
      holdout:choice.winner.holdout,reasons:choice.winner.reasons}:null,
    timeframes:results,errors,selectedFrom:"TRAIN ONLY",assumptions:DEFAULT_COSTS,
    notice:"Research only. No real fills, futures funding, borrow costs or forward proof. 64 variants per asset increase selection risk."};
}
export async function runAudit(options,fetcher=fetchCandles){
  const range=alignedRange(Date.now(),options.days),data=new Array(options.symbols.length);
  let next=0;
  await Promise.all(Array.from({length:Math.min(options.concurrency,options.symbols.length)},async()=>{
    while(next<options.symbols.length){
      const index=next++,coin=options.symbols[index];
      const started=Date.now();
      try{data[index]=await auditCoin(coin,range,options.days,fetcher);}
      catch(e){data[index]={coin,timeframes:{},errors:{general:e.message},selected:null};}
      console.log(`${index+1}/${options.symbols.length} ${coin}: ${data[index].selected?.timeframe??"NO ELIGIBLE TIMEFRAME"} | ${Math.round((Date.now()-started)/1000)}s`);
    }
  }));
  return {createdAt:new Date().toISOString(),provider:"Binance SPOT public historical OHLC",
    equalCalendarWindowDays:options.days,range,coins:data,
    qualificationNote:"Only a historical candidate; must pass untouched forward paper trading before considering real use."};
}
async function main(){
  const opts=parseOptions(process.argv.slice(2));
  const report=await runAudit(opts);
  const csv=[summaryHeaders.map(esc).join(",")];
  for(const coin of report.coins)for(const tf of TIMEFRAMES){
    const row=coin.timeframes?.[tf]&&csvRow(coin.timeframes[tf]);if(row)csv.push(row);
  }
  await mkdir(dirname(opts.out),{recursive:true});
  await Promise.all([writeFile(opts.out+".json",JSON.stringify(report,null,2)+"\n"),
    writeFile(opts.out+".csv",csv.join("\n")+"\n")]);
  const completed=report.coins.filter(x=>x.selected).length;
  const passed=report.coins.filter(x=>x.selected?.qualification==="HISTORICAL_PAPER_CANDIDATE").length;
  console.log(`COMPLETE: ${completed}/${report.coins.length} coins with a train-eligible timeframe; ${passed} historical candidates. No profit guarantees.`);
  console.log(`FILES: ${opts.out}.json and ${opts.out}.csv`);
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(new URL(import.meta.url).pathname))main().catch(e=>{console.error(e.message);process.exitCode=1;});
