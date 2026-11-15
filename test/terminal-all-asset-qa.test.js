import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
import {COINS,NON_BINANCE} from "../src/config.js";
import {buildCoinHistory} from "../src/coin-terminal-history.js";
import {paperCoinCoverageRow,paperCoinCoverageReport} from "../src/coin-coverage.js";
const chart=await readFile(new URL("../public/trading-chart.js",import.meta.url),"utf8");
const ledger=await readFile(new URL("../public/coin-ledger.js",import.meta.url),"utf8");

test("saved ISO and numeric epoch activity clicks map to the same trade timestamp",()=>{
 const start=chart.indexOf("function activityTimestamp(raw){");
 const end=chart.indexOf("function jumpTo(at){",start);
 assert.ok(start>=0&&end>start);
 const parse=runInNewContext(chart.slice(start,end)+"\nactivityTimestamp",{
  Date,Number,String
 });
 const iso="2026-11-15T07:03:40.000Z",ms=Date.parse(iso);
 assert.equal(parse(iso),ms);
 assert.equal(parse(String(ms)),ms);
 assert.equal(parse("2026-11-15T07:03:40+00:00"),ms);
 assert.equal(parse("unknown"),null);
 assert.equal(parse(""),null);
 assert.match(chart,/const at=activityTimestamp\(button\.dataset\.jump\)/);
});
test("normal SUI selection stays on forward-live chart until user chooses history",()=>{
 const chartCoin={value:"BTC",options:[{value:"BTC"},{value:"SUI"}]};
 const chartTimeframe={value:"5m",options:[]};
 const window={};
 const document={getElementById:id=>
   id==="chartCoin"?chartCoin:id==="chartTimeframe"?chartTimeframe:null};
 runInNewContext(chart,{window,document,Date,Number,Math,Intl,console,String});
 const api=window.BasitTradeChart;
 const backtest={historicalBacktest:{trades:[{
  entryAt:"2026-11-01T00:00:00Z",exitAt:"2026-11-02T00:00:00Z",
  side:"LONG",entryPrice:1,exitPrice:1.1,netPnl:2
 }]}};
 api.setSuiHistory(backtest);
 assert.equal(api.getStatus().suiHistoricalFocus,false);
 api.setCoin("SUI");
 assert.equal(api.getStatus().coin,"SUI");
 assert.equal(api.getStatus().timeframe,"4h");
 assert.equal(api.getStatus().newSuiHistoricalTrades,1);
 assert.equal(api.getStatus().suiHistoricalFocus,false);
 assert.equal(api.showLatestSuiHistoricalTrade(),true);
 assert.equal(api.getStatus().suiHistoricalFocus,true);
 api.returnToLiveSui();
 assert.equal(api.getStatus().suiHistoricalFocus,false);
});
test("all 31 markets expose independent sample and cost-evidence labels",()=>{
 const records=COINS.map(coin=>{
  const kind=NON_BINANCE.has(coin)?"FUTURES_PAPER":
   ["SUI","NIGHT"].includes(coin)?"DEDICATED_4H":"SPOT";
  return paperCoinCoverageRow(coin,kind,buildCoinHistory(coin,[]));
 });
 const coverage=paperCoinCoverageReport(COINS,records);
 assert.equal(coverage.checked,31);
 assert.equal(coverage.rows.length,31);
 assert.deepEqual(coverage.unavailable,[]);
 assert.equal(coverage.rows.find(r=>r.coin==="SUI").engines.baseline,undefined);
 assert.equal(coverage.rows.find(r=>r.coin==="XAU").engines.challenger,undefined);
 const exits=[{coin:"ICP",engine:"baseline",side:"LONG",entryAt:"2026-11-10T00:00:00Z",
  exitAt:"2026-11-10T01:00:00Z",entryPrice:10,exitPrice:9,quantity:1,
  netPnl:-1,reason:"STOP",executionSource:"BINANCE_SPOT_BEST_BID_ASK"}];
 const icp=paperCoinCoverageRow("ICP","SPOT",buildCoinHistory("ICP",exits,{
  initialCapitalByEngine:{baseline:1000},realizedEquityByEngine:{baseline:999}}));
 assert.equal(icp.engines.baseline.closed,1);
 assert.equal(icp.engines.baseline.realizedNetPnlUSDT,-1);
 assert.equal(icp.engines.baseline.reviewStatus,"NEGATIVE_SAVED_PNL");
 assert.equal(icp.engines.baseline.observedSpotExitQuotes,1);
 assert.equal(icp.engines.baseline.notQualifiedForLiveTrading,true);
 assert.equal(icp.engines.baseline.reviewMinimumExits,30);
});
test("coverage UI labels research, not broker PnL or automatically approved strategy",()=>{
 assert.match(ledger,/profitFactor/);
 assert.match(ledger,/maxClosedDrawdownUSDT/);
 assert.match(ledger,/NOT LIVE-QUALIFIED/);
 const start=ledger.indexOf("function coverageCell(e){");
 const end=ledger.indexOf("function renderCoverage(){",start);
 assert.ok(start>0&&end>start);
 const ui=runInNewContext(ledger.slice(start,end)+"\n({coverageCell})",{
  Number,esc:String,
  money:(n,d=2)=>Number.isFinite(n)?n.toFixed(d):"—",
  signed:n=>Number.isFinite(n)?(n>0?"+":"")+n.toFixed(2)+" USDT":"NOT VERIFIED"
 });
 const one=ui.coverageCell({closed:1,realizedNetPnlUSDT:-2,
  pnlSource:"SAVED_EQUITY_DELTA",reviewStatus:"NEGATIVE_SAVED_PNL",
  winRatePct:0,profitFactor:0,maxClosedDrawdownUSDT:2});
 assert.match(one,/Negative saved P&amp;L|Negative saved P&L/);
 assert.match(one,/sample 1\/30 minimum/);
 assert.match(one,/NOT LIVE-QUALIFIED/);
});
