import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

const [server,ledger,chart,html,app]=await Promise.all([
 "../src/server.js","../public/coin-ledger.js",
 "../public/trading-chart.js","../public/index.html","../public/app.js"
].map(path=>readFile(new URL(path,import.meta.url),"utf8")));

test("old SUI strategy records are not exposed through paper or chart API routes",()=>{
 const history=server.slice(
  server.indexOf('if(req.method==="GET"&&url.pathname==="/api/paper/sui-strategy-history")'),
  server.indexOf('if(req.method==="GET"&&url.pathname==="/api/paper/night-strategy-history")'));
 const chartRoute=server.slice(
  server.indexOf('if(req.method==="GET"&&url.pathname==="/api/chart")'),
  server.indexOf('if(req.method==="GET"&&url.pathname==="/api/paper/live-ticker")'));
 assert.ok(history.length>100&&chartRoute.length>100);
 assert.doesNotMatch(history,/archivedPaper:|archivedSuiTradeHistory\(/);
 assert.doesNotMatch(chartRoute,/suiArchive:|chartArchivedSuiPaper\(/);
 assert.match(history,/historicalBacktest:historical/);
 assert.match(chartRoute,/suiCanary:independentSui/);
});

test("old SUI archive toggle and chart markers cannot reappear",()=>{
 assert.doesNotMatch(html,/id="suiShowArchive"/);
 assert.doesNotMatch(chart,/suiArchiveMarkers|suiShowArchive|OLD SUI PAPER|OLD ARCHIVE/);
 assert.match(chart,/suiBacktestLayer\(data\)/);
 const window={};
 runInNewContext(chart,{window,document:{getElementById:()=>null},Date,Number,Math,Intl,console});
 assert.equal(window.BasitTradeChart.getStatus().coin,"BTC");
});

test("SUI new historical strategy rows render even if old archive data is supplied",()=>{
 const hosts={
  coinLedgerEngine:{options:[],innerHTML:"",value:"all"},
  coinLedgerRecordList:{innerHTML:"",querySelectorAll:()=>[]},
  coinLedgerResearchHistory:{innerHTML:"",querySelectorAll:()=>[]},
  coinLedgerSummary:{innerHTML:""}
 };
 const window={};
 const document={getElementById:id=>hosts[id]??null};
 runInNewContext(ledger,{window,document,Date,Number,Math,Intl,console});
 window.BasitCoinLedger.setCoin("SUI",{coins:["SUI"],systemAudit:{positions:[]}});
 window.BasitCoinLedger.setHistorical("SUI",{
  archivedPaper:{trades:[{coin:"SUI",engine:"sui_legacy_baseline",
   exitAt:"2025-01-01T00:00:00Z",netPnl:99999}]},
  historicalBacktest:{trades:[{coin:"SUI",engine:"SUI_4H_HISTORICAL_BACKTEST",
   entryAt:"2026-10-01T00:00:00Z",exitAt:"2026-10-02T00:00:00Z",
   side:"LONG",entryPrice:1,exitPrice:1.1,netPnl:2}]}
 });
 const rendered=hosts.coinLedgerResearchHistory.innerHTML;
 assert.match(rendered,/NEW SUI|SUI · HISTORICAL STRATEGY BACKTEST/);
 assert.match(rendered,/SUI_4H_HISTORICAL_BACKTEST|View chart/);
 assert.doesNotMatch(rendered,/sui_legacy_baseline|OLD SAVED PAPER ARCHIVE|99999/);
});

test("every retained trade chart link supplies its saved engine",()=>{
 assert.match(ledger,/data-ledger-engine="/);
 assert.match(ledger,/navigate\(button\.dataset\.ledgerCoin,ms,\s*button\.dataset\.ledgerEngine/);
});

test("selected-coin script resolves under signed-in desk and direct backend",()=>{
 assert.ok(html.includes('<script src="/coin-ledger.js" defer></script>')); // /desk login gateway rewrites absolute static asset paths
 assert.ok(server.includes('"/coin-ledger.js"'));
});

test("no retired SUI strategy archive can render in the main application",()=>{
 assert.doesNotMatch(app,/suiStrategyHistory\\?\\.archivedPaper|archivedTrades|archiveBlock|OLD SUI ORIGINAL|View old SUI archive|No old SUI closed paper trades/);
 assert.match(app,/SUI NEW 4H HISTORICAL:/);
 assert.match(app,/View new SUI 4h historical and forward-paper records/);
 // Retired SUI rows are excluded from the shared all-coin trade history.
 assert.match(app,/\.filter\(t=>t\.coin!==\"SUI\"\|\|t\.engine===\"sui_volume_4h\"\)/);
});
