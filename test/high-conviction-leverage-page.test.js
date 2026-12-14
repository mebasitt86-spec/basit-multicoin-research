import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const [html,js,css,server,activeHtml,leverageHtml,module] = await Promise.all([
 readFile(new URL("../public/high-conviction-leverage.html",import.meta.url),"utf8"),
 readFile(new URL("../public/high-conviction-leverage.js",import.meta.url),"utf8"),
 readFile(new URL("../public/high-conviction-leverage.css",import.meta.url),"utf8"),
 readFile(new URL("../src/server.js",import.meta.url),"utf8"),
 readFile(new URL("../public/active-v4.html",import.meta.url),"utf8"),
 readFile(new URL("../public/leverage.html",import.meta.url),"utf8"),
 readFile(new URL("../src/v4-high-conviction-leverage.js",import.meta.url),"utf8")
]);

test("high-conviction wallet is a separate responsive page reachable from both trading views",()=>{
 assert.match(html,/<title>High-Conviction Leverage/);
 assert.ok(html.includes('href="/high-conviction-leverage.css"'));
 assert.ok(html.includes('src="/high-conviction-leverage.js"'));
 assert.ok(activeHtml.includes('href="/leverage-pro"'));
 assert.ok(leverageHtml.includes('href="/leverage-pro"'));
 assert.ok(css.includes("@media(max-width:760px)"));
 assert.ok(server.includes('url.pathname==="/leverage-pro"'));
 assert.ok(server.includes('url.pathname==="/high-conviction-leverage"'));
 assert.ok(server.includes('"/high-conviction-leverage.js"'));
 assert.ok(server.includes('"/high-conviction-leverage.css"'));
});

test("high-conviction page uses the protected API and validates paper-only response",()=>{
 assert.ok(js.includes('"/api/paper/v4/high-conviction-leverage"'));
 assert.ok(js.includes('sessionStorage.getItem("basitAdminToken")'));
 assert.ok(js.includes('Authorization:"Bearer "+state.token'));
 assert.ok(js.includes('payload.mode!=="V4_HIGH_CONVICTION_LEVERAGE_PAGE"'));
 assert.ok(js.includes('w.realOrders!==false'));
 assert.ok(js.includes('w.calibratedWinProbability!==false'));
 assert.ok(server.includes('authorized(req)'));
 assert.ok(server.includes('url.pathname==="/api/paper/v4/high-conviction-leverage"'));
});

test("new wallet is an isolated V4-only paper ledger with transparent non-probability score",()=>{
 assert.ok(module.includes('"v4-high-conviction-leverage-wallet.json"'));
 assert.ok(module.includes('sourceEngine:"V4"'));
 assert.ok(module.includes('calibratedWinProbability:false'));
 assert.ok(module.includes('maxSetupAgeMs:5*60*1000'));
 assert.ok(module.includes('maxSpreadBps:10'));
 assert.ok(module.includes('maxLeverage:20'));
 assert.ok(module.includes('riskPctPerTrade:0.5'));
 assert.ok(module.includes('maxOpenPositions:2'));
 assert.ok(module.includes('realOrders:false'));
 assert.ok(!module.includes("fetch("));
 assert.ok(js.includes("not win probability"));
 assert.ok(html.includes("not a predicted win probability"));
});

test("server syncs the separate wallet from V4 books and the existing Spot-only feed",()=>{
 assert.ok(server.includes('new V4HighConvictionLeverageWallet(process.env.DATA_DIR).init()'));
 assert.ok(server.includes('books:activeV4Paper.state.books,quotes:quoteObserver.quotes,footprints,now'));
 assert.ok(server.includes('v4HighConvictionWallet.snapshot({quotes:quoteObserver.quotes,now})'));
 assert.ok(server.includes('futuresDataUsed:false,wallet'));
});
