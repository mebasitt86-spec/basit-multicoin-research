import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const base=new URL("../",import.meta.url);
const [html,js,css]=await Promise.all(["public/index.html","public/app.js","public/style.css"]
 .map(p=>readFile(new URL(p,base),"utf8")));
test("workspace is a three-pane trading terminal, not a long chart-below-reports feed",()=>{
 for(const id of ["terminalFrame","terminalCenter","terminalRight","terminalChart","monitorTrades",
  "monitorAllClosed","chartExpand","chartActivityToggle","terminalOpenCount","terminalClosedCount"]){
  assert.match(html,new RegExp('id="'+id+'"'));
 }
 const chart=html.indexOf('id="terminalChart"'),positions=html.indexOf('data-side-panel="positions"'),
  history=html.indexOf('data-side-panel="history"'),alerts=html.indexOf('data-side-panel="alerts"');
 assert.ok(chart>0&&positions>chart&&history>positions&&alerts>history);
 assert.match(css,/\.terminal-frame\{display:grid;grid-template-columns:minmax\(0,1fr\) minmax\(305px,29%\)/);
 assert.match(css,/\.terminal-right\{min-width:0;position:sticky/);
 assert.match(css,/chart-maximized/);
});
test("four mobile views are wired to visible controls, not inert decoration",()=>{
 for(const view of ["markets","chart","positions","history"]){
  assert.match(html,new RegExp('data-terminal-view="'+view+'"'));
 }
 assert.match(css,/\.mobile-terminal-nav\{display:grid;position:fixed/);
 assert.match(css,/data-mobile-view="chart"/);
 assert.match(css,/data-mobile-view="markets"/);
 assert.match(js,/function setMobileTerminalView\(view\)/);
 assert.match(js,/button\.addEventListener\("click",\(\)=>\{setTab\("overview"\);setMobileTerminalView/);
 assert.match(js,/function setTerminalSide\(view\)/);
 assert.match(js,/function openCoinChartFromTrade/);
 assert.match(js,/chartEl\.classList\.toggle\("chart-maximized"\)/);
 assert.match(js,/e\.key==="Escape"/);
});
test("no fake live coin prices and no broker order activation",()=>{
 assert.match(js,/watchlistLabel\(c\)/);
 assert.match(js,/P&L UNVERIFIED/);
 assert.match(js,/QUOTE NOT VERIFIED/);
 assert.match(js,/BID /);
 assert.match(js,/FRESH_EXECUTABLE_SIDE_ESTIMATE/);
 assert.match(js,/window\.BasitTradeChart\?\.focusTrade/);
 assert.match(js,/refreshPaperFast/);
 assert.match(js,/async function syncSavedClosedHistory/);
 assert.match(js,/void syncSavedClosedHistory\(\)/);
 assert.match(js,/Not verified/);
 assert.match(html,/SIMULATED TRADES ONLY/);
 assert.doesNotMatch(js,/fetch\(["']https:\/\/api\.binance\.com\/api\/v3\/order/);
});
