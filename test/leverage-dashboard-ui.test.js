import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const [html,js,css,server]=await Promise.all([
 readFile(new URL("../public/leverage.html",import.meta.url),"utf8"),
 readFile(new URL("../public/leverage.js",import.meta.url),"utf8"),
 readFile(new URL("../public/leverage.css",import.meta.url),"utf8"),
 readFile(new URL("../src/server.js",import.meta.url),"utf8")
]);

test("leverage page loads the tested portfolio analytics module as a browser module",()=>{
 assert.match(html,/<script type="module" src="\/leverage\.js"><\/script>/);
 assert.match(js,/import \{buildLeveragePortfolioAnalytics\} from "\.\/leverage-analytics\.js"/);
 assert.match(js,/buildLeveragePortfolioAnalytics\(\{/);
});

test("portfolio view exposes realized, unrealized and fully priced combined P&L separately",()=>{
 for(const id of ["realizedNetPnl","unrealizedNetPnl","combinedNetPnl","winRatePct",
  "profitFactor","closedReturnPct","maxRealizedDrawdown","closedAverage",
  "portfolioMarginValue","portfolioNotionalValue","portfolioLeverageValue",
  "portfolioStopRiskValue","portfolioUnpricedValue","portfolioCurve",
  "engineAllocation","sideAllocation","coinExposureRows"])
  assert.ok(html.includes('id="'+id+'"'),"missing portfolio element "+id);
 assert.match(js,/stats\.unrealizedComplete/);
 assert.match(js,/stats\.combinedNetPnl===null/);
 assert.match(html,/fresh Spot mark/);
});

test("closed history exports trade-level costs, stop risk, P&L and return data",()=>{
 assert.ok(html.includes('id="exportClosedCsv"'));
 assert.match(js,/function exportClosedCsv\(\)/);
 for(const field of ["netPnlUSDT","entryFeeUSDT","exitFeeUSDT",
  "plannedStopLossUSDT","plannedStopRiskPctOfMargin","executionSource"])
  assert.ok(js.includes('"'+field+'"'),"CSV is missing "+field);
 assert.match(html,/colspan="9"/);
});

test("portfolio data is cleared when the protected session signs out",()=>{
 assert.match(js,/function clearPrivate\(\)/);
 const block=js.slice(js.indexOf("function clearPrivate"),js.indexOf("async function loadSnapshot"));
 assert.match(block,/realizedNetPnl/);
 assert.match(block,/coinExposureRows/);
 assert.match(block,/portfolioCurve/);
});

test("server serves the imported leverage analytics module as JavaScript",()=>{
 assert.match(html,/import \{buildLeveragePortfolioAnalytics\} from "\.\/leverage-analytics\.js"/);
 assert.match(server,/"\/leverage-analytics\.js"/);
 assert.match(server,/url\.pathname\.endsWith\("\.js"\)\?"text\/javascript/);
});

test("leverage sign-in displays API failures instead of hiding them in the private panel",()=>{
 const block=js.slice(js.indexOf("async function loadSnapshot"),js.indexOf("function evaluatedMark"));
 assert.match(block,/HTTP \"\+response\.status/);
 assert.match(block,/gate&&!gate\.hidden/);
 assert.match(block,/authError/);
 assert.match(block,/not rejected as an invalid key/);
 assert.match(block,/401\/403/);
});

test("portfolio analytics layouts adapt to tablet and mobile widths",()=>{
 assert.match(css,/@media\(max-width:900px\)/);
 assert.match(css,/@media\(max-width:720px\)/);
 assert.match(css,/portfolio-metric-grid/);
 assert.match(css,/portfolio-breakdown-grid/);
});
