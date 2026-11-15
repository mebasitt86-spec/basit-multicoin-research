import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
const source=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
const begin=source.indexOf("function renderOrdinaryCoinSavedHistory(host,count){");
const end=source.indexOf("function humanMonitorStatus(",begin);
assert.ok(begin>0&&end>begin);
const implementations=source.slice(begin,end)+"\nrenderSavedClosedHistory";
const exits=[
 {coin:"DOGE",engine:"baseline",side:"SHORT",entryAt:"2026-11-14T10:00:00Z",
  exitAt:"2026-11-14T12:00:00Z",entryPrice:.2,exitPrice:.19,netPnl:2,reason:"TARGET"},
 {coin:"DOGE",engine:"challenger",side:"LONG",entryAt:"2026-11-15T08:00:00Z",
  exitAt:"2026-11-15T09:00:00Z",entryPrice:.19,exitPrice:.18,netPnl:-3,reason:"STOP"},
 {coin:"BTC",engine:"baseline",side:"LONG",entryAt:"2026-11-15T08:00:00Z",
  exitAt:"2026-11-15T09:00:00Z",entryPrice:63000,exitPrice:62000,netPnl:-1,reason:"STOP"},
 {coin:"SUI",engine:"sui_legacy_baseline",side:"LONG",entryAt:"2025-01-01T00:00:00Z",
  exitAt:"2025-01-01T01:00:00Z",entryPrice:1,exitPrice:2,netPnl:999,reason:"TARGET"}
];
function display(coin){
 const host={innerHTML:"",querySelectorAll:()=>[]},count={textContent:""};
 const el=id=>id==="monitorAllClosedList"?host:
  id==="monitorFullCount"?count:null;
 const render=runInNewContext(implementations,{coin,
  savedClosedHistory:{trades:exits},el,
  html:String,px:n=>String(n),num:(n,d)=>Number(n).toFixed(d),
  humanExitReason:String,openCoinChartFromTrade:()=>{},Date,Number,Array});
 render();
 return {html:host.innerHTML,count:count.textContent};
}
test("DOGE selected history shows only DOGE original and challenger exits",()=>{
 const {html,count}=display("DOGE");
 assert.match(count,/DOGE · saved exits 2 · Original 1 · Challenger 1/);
 assert.match(html,/DOGE · SELECTED-COIN SAVED PAPER TRADE HISTORY/);
 assert.match(html,/data-selected-exit-engine="baseline"/);
 assert.match(html,/data-selected-exit-engine="challenger"/);
 assert.match(html,/\+2\.000 USDT/);
 assert.match(html,/-3\.000 USDT/);
 assert.doesNotMatch(html,/SUI NEW|OLD SUI|999|BTC|63000/);
});
test("switching to BTC changes the history instead of showing a SUI heading",()=>{
 const {html,count}=display("BTC");
 assert.match(count,/BTC · saved exits 1/);
 assert.match(html,/BTC · SELECTED-COIN SAVED PAPER TRADE HISTORY/);
 assert.doesNotMatch(html,/DOGE|SUI 4H|999/);
});
test("metals bypass the ordinary crypto history view",()=>{
 assert.match(source,/if\\(coin==="XAU"\\|\\|coin==="XAG"\\)return renderIndependentFuturesSavedHistory\\(host,count\\);/);
 // The isolated Futures provider history is checked separately.
 assert.doesNotMatch(display("DOGE").html,/XAU · SEPARATE FUTURES PAPER HISTORY/);
});
test("SUI-only view defaults to new 4H history, never retired baseline",()=>{
 assert.match(source,/let suiNewHistoryOnly=true;/);
 assert.match(source,/if\(coin!=="SUI"\)return renderOrdinaryCoinSavedHistory\(host,count\);/);
 assert.doesNotMatch(source,/suiStrategyHistory\?\.archivedPaper/);
});
