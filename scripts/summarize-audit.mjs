#!/usr/bin/env node
// Convert the read-only OHLC audit into an executive, one-line-per-coin table.
// Never equate a positive isolated holdout result with a verified trading system.
import {readFile,writeFile} from "node:fs/promises";
import {resolve} from "node:path";

const HEADERS=["Coin","Training-Selected TF","Selected Strategy","Signal Direction","Exit Mode",
  "Training Trades","Training Net USD","Review Trades","Review Net USD","Holdout Trades",
  "Holdout Net USD","Holdout Win %","Holdout Expectancy USD","Holdout Avg Win USD",
  "Holdout Avg Loss USD","Holdout Profit Factor","Holdout Drawdown %","Historical Status",
  "Rejection Reasons"];
const escapeCsv=x=>'"'+String(x??"").replaceAll('"','""')+'"';
const amount=x=>typeof x==="number"&&Number.isFinite(x)?x.toFixed(2):"";

export function summarize(report){
  if(!report||!Array.isArray(report.coins))throw Error("Expected a completed research audit JSON");
  const rows=report.coins.map(c=>{
    const pick=c.selected,win=pick?c.timeframes?.[pick.timeframe]?.winner:null;
    return [c.coin,pick?.timeframe??"NONE",pick?.strategy??"NONE",pick?.direction??"NONE",pick?.exitMode??"NONE",
      win?.train.trades??0,amount(win?.train.netPnl),win?.review.trades??0,amount(win?.review.netPnl),
      win?.holdout.trades??0,amount(win?.holdout.netPnl),amount(win?.holdout.winRatePct),
      amount(win?.holdout.expectancy),amount(win?.holdout.avgWin),amount(win?.holdout.avgLoss),
      amount(win?.holdout.profitFactor),amount(win?.holdout.maxClosedDrawdownPct),
      pick?.qualification??"NO ELIGIBLE TRAINING CANDIDATE",
      (pick?.reasons?.length?pick.reasons:[...(Object.entries(c.errors??{}).map(([tf,msg])=>`${tf}: ${msg}`))]).join("; ")];
  });
  return [HEADERS,...rows].map(r=>r.map(escapeCsv).join(",")).join("\n")+"\n";
}

async function main(){
  const input=resolve(process.argv[2]??"reports/full-60d.json");
  const output=resolve(process.argv[3]??"reports/coin-selection-summary.csv");
  const audit=JSON.parse(await readFile(input,"utf8"));
  await writeFile(output,summarize(audit),"utf8");
  const passed=audit.coins.filter(c=>c.selected?.qualification==="HISTORICAL_PAPER_CANDIDATE").length;
  console.log(`${audit.coins.length} coins audited; ${passed} historical candidates; 0 confirmed live systems. Saved ${output}`);
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(new URL(import.meta.url).pathname))main().catch(e=>{console.error(e.message);process.exitCode=1;});
