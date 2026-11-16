import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const html=await readFile(new URL("../public/index.html",import.meta.url),"utf8");
const app=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
const chart=await readFile(new URL("../public/trading-chart.js",import.meta.url),"utf8");
const style=await readFile(new URL("../public/style.css",import.meta.url),"utf8");
test("main navigation leads with interactive paper chart, open trade cards and complete exits",()=>{
 for(const id of ["overviewPanel","tvChart","chartCoin","chartTimeframe","chartEngine",
 "monitorTrades","monitorExits","monitorAllClosed","monitorAllClosedList","monitorNewTrade","monitorRisk"]) {
  assert.match(html,new RegExp('id="'+id+'"'));
 }
 assert.match(html,/data-tab="overview"/);
 assert.match(html,/Open positions/);
 assert.match(html,/Closed trades/);
 assert.match(html,/TradingView/);
 assert.match(style,/\.tv-chart\{height:480px/);
});
test("slower full status never regresses a newer 4-second market quote; stale metal equities fail closed",()=>{
 assert.match(app,/incomingMarkAt/);
 assert.match(app,/existingMarkAt/);
 assert.match(app,/incomingMarkAt>=existingMarkAt/);
 assert.match(app,/if\(acceptQuoteUpdate\)/);
 assert.match(app,/const markedEquity=fresh/);
 assert.match(app,/isFreshObservedTime\(m.quoteAt,Date.now\(\),15000\)/);
 assert.match(app,/renderMonitor\(\);renderMetalsTerminal\(\);updateWatchlistLive\(\)/);
});
test("single-replica transient gateway failures retry GET only and never mislabel outage as sign-in",()=>{
 assert.match(app,/const safeRead=method==="GET"/);
 assert.match(app,/const tries=safeRead\?3:1/);
 assert.match(app,/\[502,503,504\]\.includes\(r.status\)/);
 assert.match(app,/signInRequired\?"SIGN IN":"RECONNECTING"/);
 assert.match(app,/bootstrapRetries<3/);
 assert.match(app,/if\(!bootstrapAuthRequired\)void load\(\)/);
});
test("stale quote snapshots expire unrealized P&L, watchlist prices and live chart overlays together",()=>{
 assert.match(app,/isFreshTerminalSnapshot/);
 assert.match(app,/Last market snapshot EXPIRED/);
 assert.match(app,/Expired quote snapshot — refresh required/);
 assert.match(app,/EXPIRED SNAPSHOT · NOT LIVE/);
 assert.match(app,/const profit=pnl==null\?"NOT PRICED"/);
 assert.match(app,/const trusted=isFreshTerminalSnapshot/);
 assert.match(chart,/!recent\(marks\?\.at,12000\)\|\|!recent\(marketQuotes\?\.asOf,12000\)/);
 assert.match(chart,/Number\.isFinite\(q\.ageMs\).*q\.ageMs<=1500/);
 assert.match(chart,/recent\(q\.receivedAt,1500\)/);
 assert.match(chart,/livePriceLineVisible:!!state.quoteLine/);
 assert.match(app,/Re-evaluate cached quote age/);
});
test("real TradingView library runs before chart controller and app, with safe self-hosted assets",()=>{
 const a=html.indexOf('src="/vendor/lightweight-charts.js"');
 const b=html.indexOf('src="/trading-chart.js"');
 const c=html.indexOf('src="/app.js"');
 assert.ok(a>=0&&a<b&&b<c);
 assert.match(chart,/LightweightCharts/);
 assert.match(chart,/createSeriesMarkers/);
 assert.match(chart,/createPriceLine/);
 assert.match(chart,/subscribeCrosshairMove/);
 assert.match(chart,/timeScale\(\)\.setVisibleRange/);
 assert.match(app,/refreshPaperFast/);
 assert.match(app,/api\/paper\/live-ticker/);
 assert.match(app,/setInterval\(refreshPaperFast,4000\)/);
});
test("paper risk radar keeps crowding, coverage and stop risk separate from realized P&L",()=>{
 assert.match(html,/id="monitorRiskRadar"/);
 assert.match(app,/riskLong.*riskShort/);
 assert.match(app,/DIRECTION CROWDING/);
 assert.match(app,/P&L marks excluded · not zero/);
 assert.match(app,/riskRadar=data\.riskRadar/);
 assert.match(app,/New-entry cost check/);
});
test("prices and fill state stay clearly segregated from hypothetical orders",()=>{
 assert.match(html,/SIMULATED TRADES ONLY/);
 assert.match(chart,/no fabricated fills/i);
 assert.match(app,/FRESH_EXECUTABLE_SIDE_ESTIMATE/);
 assert.match(app,/NOT PRICED/);
 assert.match(chart,/OUTSIDE_VISIBLE_HISTORY|No synthetic price bar|no price bar is invented/i);
 assert.doesNotMatch(html,/placeholder="Admin token"/);
});

test("all-coin strategy health shows real separately saved forward evidence, never a guessed profit",()=>{
 assert.match(html,/id="strategyHealth"/);
 assert.match(html,/id="healthSearch"/);
 assert.match(app,/function renderStrategyHealth\(\)/);
 assert.match(app,/model\.strategyHealth=latest\.strategyHealth/);
 assert.match(app,/no automatic promotion/);
 assert.match(app,/regime_adaptive|All 16 variants/);
 assert.match(app,/forward\?\.trades/);
});

test("newly detected saved paper trade banner includes true entry, stop, target and modeled size",()=>{
 assert.match(app,/target:p.target,targetActive:p.targetActive/);
 assert.match(app,/notional:p.notionalUSDT,timeframe:p.timeframe,strategy:p.strategy/);
 assert.match(app,/entry:t.entryPrice,exit:t.exitPrice/);
 assert.match(app,/TRAIL reference /);
 assert.match(app,/Size /);
 assert.match(app,/TP /);
 assert.match(app,/Paper trade closed/);
});
test("detected opens and exits are queued rather than dropping later same-tick events",()=>{
 assert.match(app,/priorExitTradeKeys/);
 assert.match(app,/savedExitKey/);
 assert.match(app,/queuedPaperAlerts/);
 assert.match(app,/queuedPaperAlerts\.push\(\.\.\.added\)/);
 assert.match(app,/function acknowledgePaperAlert\(/);
 assert.match(app,/trackNewPaperPositions\(\[\.\.\.\(a\.positions\?\?\[\]\),\.\.\.dedicated\.positions\]/);
 assert.match(app,/\.\.\.\(a\.latestExits\?\?\[\]\),\.\.\.dedicated\.exits/);
 assert.match(app,/dedicatedPaperTerminal\(\)/);
 assert.match(app,/engine===\"night_volume_4h\"|coin===\"NIGHT\"/);
 assert.match(app,/Paper trade closed/);
 assert.match(app,/New PAPER trade opened/);
 assert.match(app,/64-candidate audit/);
});

test("paper trade alerts support numeric Binance quote entry timestamps and ISO saved exits",()=>{
 assert.match(app,/const paperAlertTimestamp=/);
 assert.match(app,/typeof v==="number"\?v/);
 assert.match(app,/paperAlertTimestamp\(activePaperAlert\.at\)/);
 assert.match(app,/paperAlertTimestamp\(x\.at\)/);
 assert.match(app,/typeof amount==="string"&&\!amount\.trim\(\)/);
});

test("the signed-in terminal is the only main interface and lists 30 including metals",()=>{
 assert.match(app,/loginLink\?\.remove\(\)/);
 assert.doesNotMatch(app,/href="\/legacy"/);
  assert.match(app,/BasitTradeChart\?\.init\(request,COINS,firstOpen,selected=>\{/);
 assert.match(chart,/Gold Futures/);
 assert.match(chart,/Silver Futures/);
 assert.match(html,/id="metalsTerminal"/);
 assert.match(html,/id="chartPriceSource"/);
 assert.match(app,/async function refreshMetals\(/);
 assert.match(app,/READ_ONLY_SEPARATE_METALS_TERMINAL/);
});

test("terminal shows live bid and ask for flat crypto markets without fabricated fills",()=>{
 assert.match(app,/model\.marketQuotes=data\.marketQuotes/);
 assert.match(app,/model\.marketQuotes=latest\.marketQuotes/);
 assert.match(app,/BID .*ASK /);
 assert.match(chart,/SPOT INDICATIVE MID · NO FILL/);
 assert.match(chart,/FUTURES MARK · PAPER/);
});

test("selected-coin terminal shows original, challenger and holdout evidence without claims of profit",()=>{
 assert.match(html,/id="chartStrategyEvidence"/);
 assert.match(app,/function renderCoinEvidence\(/);
 assert.match(app,/NO SAVED EXITS/);
 assert.match(app,/Original paper/);
 assert.match(app,/Coin challenger/);
 assert.match(app,/Previous holdout/);
 assert.match(app,/no candidate automatically qualified or promoted/);
});

test("only the signed-in terminal presents market-money context and asset coverage",()=>{
 assert.match(html,/id="macroContext"/);
 assert.match(app,/async function refreshMacroContext/);
 assert.match(app,/api\/markets\/macro-context/);
 assert.match(app,/USDT dominance/);
 assert.match(app,/U\.S\. 10-year yield/);
 assert.match(app,/NO LIVE FEED/);
 assert.match(app,/TON.*observation only/);
 assert.match(app,/record\.forwardStatus/);
 assert.match(app,/const sample=record\.challengerPaper/);
 assert.match(app,/setInterval\(refreshMacroContext,300000\)/);
 assert.match(style,/\.macro-context-grid/);
});

test("selected coin shows post-hoc per-coin alternatives without implying historical approval",()=>{
 assert.match(app,/record\.retrospectiveResearch\?\.length/);
 assert.match(app,/Extra research watch · NOT ACTIVE/);
 assert.match(app,/Selected after looking at holdout/);
 assert.match(app,/new forward testing required/);
});

test("Treasury 10-year rate appears only as dated daily data, never a five-second trading signal",()=>{
 assert.match(app,/U\.S\. 10-year yield · daily/);
 assert.match(app,/FRED H\.15/);
 assert.match(app,/NOT INTRADAY/);
 assert.match(app,/STALE_DAILY_REFERENCE/);
});

test("verified per-coin forward loss diagnosis appears on the signed-in terminal without promoting strategy",()=>{
 assert.match(html,/id="monitorLossAudit"/);
 assert.match(app,/function renderLossDiagnostics\(\)/);
 assert.match(app,/lossDiagnostics=data\.lossDiagnostics/);
 assert.match(app,/Original loss diagnosis/);
 assert.match(app,/Challenger loss diagnosis/);
 assert.match(html,/Saved completed exits/);
});

test("published-daily BTC, gold and silver US10Y research is visibly non-tradable",()=>{
 assert.match(app,/historicalYieldCorrelation/);
 assert.match(app,/US10Y → /);
 assert.match(app,/next-day market correlations/);
 assert.match(app,/NOT 5s/);
 assert.match(app,/DXY.*NO LIVE FEED/);
});

test("fixed forward condition breakdown is visible beside selected market and does not auto-promote",()=>{
 assert.match(app,/function renderCoinEvidence/);
 assert.match(app,/Worst saved UTC entry bin/);
 assert.match(app,/Worst saved holding-time bin/);
 assert.match(app,/Latest saved forward half/);
 assert.match(app,/No automatic promotion/);
});

test("quote-age coverage explains quiet markets, preserves strict trading quote freshness",()=>{
 assert.match(app,/Spot quote-age coverage/);
 assert.match(app,/marketQuotes\.coverage\.staleUnder10s/);
 assert.match(app,/qualityByCoin\?\.\[c\]/);
 assert.match(app,/QUOTE STALE /);
 assert.match(app,/QUOTE SNAPSHOT EXPIRED/);
 assert.match(app,/Observed Spot book receipt/);
 assert.match(app,/strict 1\.5s forward paper entry\/exit gate remains unchanged/);
});

test("forward reviewer enforces observations across multiple days and both chronological saved halves",()=>{
 assert.match(app,/Forward validation gate/);
 assert.match(app,/5 distinct UTC days per half/);
 assert.match(app,/Latest half losing or weak/);
 assert.match(app,/never auto-applies/);
});

test("historical positive exits are not mistaken for proven entry and exit quote records",()=>{
 assert.match(app,/Both quote sides saved/);
 assert.match(app,/Proven quote-to-quote paper exits/);
 assert.match(app,/historical entry provenance remains unverified/);
 assert.match(app,/Entry and exit evidence incomplete/);
});


test("SUI terminal exposes only the new 4h paper engine and separately labeled backtest history",()=>{
 assert.match(app,/SUI NEW STRATEGY · SAVED FORWARD PAPER EXITS/);
 assert.match(app,/SUI NEW 4H STRATEGY · HISTORICAL BACKTEST RECORDS/);
 assert.match(app,/loadSuiStrategyHistory/);
 assert.match(app,/historySuiNew/);
 assert.match(app,/SUI ACTIVE PAPER STRATEGY/);
 assert.match(app,/SUI · ACTIVE 4H VOLUME/);
 assert.doesNotMatch(app,/historySuiOnly|ARCHIVED_SUI_LEGACY|SUI OLD ORIGINAL/);
 assert.match(chart,/engine.disabled=metals\|\|sui/);
 assert.match(chart,/if\(coin==="SUI"\|\|coin==="NIGHT"\)engine="both";/);
 assert.match(chart,/state.timeframe="4h"/);
 assert.match(app,/model\.suiStrategyRouting=data\.suiStrategyRouting/);
});

test("display-time paper total refuses expired, duplicate or unverified unrealized marks",async()=>{
 const {runInNewContext}=await import("node:vm");
 const begin=app.indexOf("function browserSidePaperTotals(");
 const end=app.indexOf("const el=id=>document.getElementById(id);",begin);
 assert.ok(begin>=0&&end>begin);
 const f=runInNewContext(app.slice(begin,end)+"\nbrowserSidePaperTotals",{Date,Math,Number,Array,Map,Set});
 const now=Date.now(),at=new Date(now-250).toISOString();
 const mark=(coin,net,age)=>({coin,engine:"baseline",quoteAgeMs:age,
   markStatus:"FRESH_EXECUTABLE_SIDE_ESTIMATE",netUnrealizedUSDT:net});
 const good=mark("BTC",2,100),bad=mark("ETH",1000,1400);
 const snap={at,positions:[good,bad],byEngine:{baseline:{openCount:2},challenger:{openCount:0}}};
 const priced=f(snap,now);
 assert.equal(priced.byEngine.baseline.markedCount,1);
 assert.equal(priced.byEngine.baseline.unmarkedCount,1);
 assert.equal(priced.byEngine.baseline.netForMarkedOnlyUSDT,2);
 assert.equal(priced.verifiedPositions.has(bad),false);
 const stale=f({...snap,at:new Date(now-2600).toISOString()},now);
 assert.equal(stale.snapshotFresh,false);
 assert.equal(stale.byEngine.baseline.netForMarkedOnlyUSDT,null);
 const duplicate=f({...snap,positions:[good,{...good}]},now);
 assert.equal(duplicate.byEngine.baseline.markedCount,0);
});
