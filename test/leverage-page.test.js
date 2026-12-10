import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const [html,js,css,server,activeHtml] = await Promise.all([
 readFile(new URL("../public/leverage.html",import.meta.url),"utf8"),
 readFile(new URL("../public/leverage.js",import.meta.url),"utf8"),
 readFile(new URL("../public/leverage.css",import.meta.url),"utf8"),
 readFile(new URL("../src/server.js",import.meta.url),"utf8"),
 readFile(new URL("../public/active-v4.html",import.meta.url),"utf8")
]);

test("dedicated leverage page uses separately served same-origin assets",()=>{
 assert.match(html,/<title>Leverage Trading/);
 assert.match(html,/href="\/leverage\.css"/);
 assert.match(html,/src="\/leverage\.js"/);
 assert.match(server,/url\.pathname==="\/leverage"/);
 assert.match(server,/url\.pathname==="\/leverage-trading"/);
 assert.match(server,/"\/leverage\.js"/);
 assert.match(server,/"\/leverage\.css"/);
 assert.ok(server.includes('"/futures-leverage-lab.js"'));
 assert.ok(html.includes('src="/vendor/lightweight-charts.js"'));
 assert.ok(html.includes('id="tradeDetailPanel"'));
 assert.ok(html.includes('id="tradeChartHost"'));
 assert.ok(html.includes('data-chart-tf="30m"'));
 assert.ok(css.includes(".trade-chart-host"));
 assert.ok(css.includes(".trade-progress-track"));
 assert.ok(css.includes(".position-grid"));
 assert.ok(activeHtml.includes('href="/leverage"'),"V4 dashboard must link to the standalone leverage page");
});

test("leverage page calls protected Spot-only endpoint with same dashboard token",()=>{
 assert.ok(js.includes('"/api/paper/v4/leverage"'));
 assert.ok(js.includes('sessionStorage.getItem("basitAdminToken")'));
 assert.ok(js.includes('Authorization:"Bearer "+model.token'));
 assert.ok(js.includes('payload.mode!=="ACTIVE_SPOT_LEVERAGE_TRADING_PAGE"'));
 assert.ok(js.includes("payload.futuresDataUsed!==false"));
 assert.ok(js.includes("payload.leverage?.spotDataOnly!==true"));
 assert.ok(js.includes('$("authError").textContent="";void loadSnapshot();startPolling();'));
});

test("leverage UI rejects stale marks and never presents partial portfolio PnL as total",()=>{
 assert.ok(js.includes('position.markStatus==="FRESH_SPOT_TOP_OF_BOOK_INDICATIVE"'));
 assert.ok(js.includes("age<=Number(model.snapshot?.maximumQuoteAgeMs??1500)"));
 assert.ok(js.includes("freshCount===all.length"));
 assert.ok(js.includes(':null;'));
 assert.ok(html.includes("Simulation limits"));
});

test("leverage page documents existing strategy levels and paper-only execution",()=>{
 assert.ok(html.includes("Each new overlay gets its own Spot-derived stop, 2R target"));
 assert.ok(js.includes("INDEPENDENT SL"));
 assert.ok(js.includes("INDEPENDENT TP"));
 assert.ok(js.includes("breakEvenArmed"));
 assert.ok(js.includes("/api/paper/v4/chart?coin="));
 assert.ok(js.includes("function tradeProgress"));
 assert.ok(js.includes("function openTradeChart"));
 assert.ok(js.includes("createPriceLine"));
 assert.ok(js.includes("createSeriesMarkers"));
 assert.ok(js.includes("data-trade-id"));
 assert.ok(js.includes("TRADE PROGRESS"));
 assert.ok(html.includes("NO LIVE ORDERS"));
 assert.ok(js.includes("position.stopPrice"));
 assert.ok(js.includes("position.targetPrice"));
});
