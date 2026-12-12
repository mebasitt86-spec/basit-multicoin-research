import test from "node:test";
import assert from "node:assert/strict";
import {COINS,NON_BINANCE} from "../src/config.js";
import {buildCoinHistory} from "../src/coin-terminal-history.js";
import {paperCoinCoverageRow,paperCoinCoverageReport} from "../src/coin-coverage.js";

const exit=(coin,engine,pnl,n)=>({coin,engine,side:"LONG",
 entryAt:new Date(Date.UTC(2026,10,10,10+n)).toISOString(),
 exitAt:new Date(Date.UTC(2026,10,10,11+n)).toISOString(),
 entryPrice:100,exitPrice:100+pnl,quantity:1,netPnl:pnl,
 reason:pnl<0?"STOP":"TARGET",executionSource:"BINANCE_SPOT_BEST_BID_ASK"});

test("all 35 configured assets appear in exact order, even if many have no paper ledger",()=>{
 assert.equal(COINS.length,35);
 assert.equal(COINS.filter(c=>NON_BINANCE.has(c)).length,2);
 const rows=COINS.map(coin=>{
  const kind=NON_BINANCE.has(coin)?"FUTURES_PAPER":
   ["SUI","NIGHT"].includes(coin)?"DEDICATED_4H":"SPOT";
  return paperCoinCoverageRow(coin,kind,buildCoinHistory(coin,[]),{
   scannerEnabled:coin!=="TON"});
 });
 const result=paperCoinCoverageReport(COINS,rows);
 assert.equal(result.configured,35);assert.equal(result.checked,35);
 assert.equal(result.rows.length,35);assert.deepEqual(result.unavailable,[]);
 assert.equal(new Set(result.rows.map(x=>x.coin)).size,35);
 for(const row of result.rows)assert.equal(row.state,"NO_SAVED_LEDGER");
 assert.equal(result.paperOnly,true);assert.equal(result.liveOrders,false);
 assert.throws(()=>paperCoinCoverageReport(COINS,rows.slice(1)),/Missing/);
 assert.throws(()=>paperCoinCoverageReport(COINS,[...rows.slice(0,-1),rows[0]]),/Missing/);
});
test("Original and Challenger P&L remain different per coin; history from ETH never leaks into BTC",()=>{
 const btc=buildCoinHistory("BTC",[
  exit("BTC","baseline",7,0),exit("BTC","challenger",-2,1),exit("ETH","baseline",99,2)
 ],{initialCapitalByEngine:{baseline:1000,challenger:1000},
    realizedEquityByEngine:{baseline:1007,challenger:998}});
 const r=paperCoinCoverageRow("BTC","SPOT",btc,{scannerEnabled:true});
 assert.equal(r.records,2);assert.equal(r.state,"SAVED_LEDGER_EXISTS");
 assert.equal(r.engines.baseline.realizedNetPnlUSDT,7);
 assert.equal(r.engines.baseline.closed,1);
 assert.equal(r.engines.baseline.pnlSource,"SAVED_EQUITY_DELTA");
 assert.equal(r.engines.challenger.realizedNetPnlUSDT,-2);
 assert.equal(r.engines.challenger.closed,1);
 assert.equal(r.engines.sui_volume_4h,undefined);
 assert.equal(r.engines.metals_futures_paper,undefined);
});
test("dedicated SUI/NIGHT 4H forward ledgers cannot import retired Original trades",()=>{
 const saved=buildCoinHistory("SUI",[],{
  initialCapitalByEngine:{sui_volume_4h:1000},
  realizedEquityByEngine:{sui_volume_4h:1000}});
 const row=paperCoinCoverageRow("SUI","DEDICATED_4H",saved,{
  scannerEnabled:true});
 assert.equal(row.engines.sui_volume_4h.realizedNetPnlUSDT,0);
 assert.equal(row.engines.sui_volume_4h.closed,0);
 assert.equal(row.engines.baseline,undefined);
 assert.equal(row.state,"SAVED_LEDGER_EXISTS");
 assert.match(row.note,/backtest/i);
 assert.throws(()=>paperCoinCoverageRow("SUI","SPOT",saved),/Dedicated coin/);
 const wrong=buildCoinHistory("SUI",[exit("SUI","baseline",5,0)]);
 assert.throws(()=>paperCoinCoverageRow("SUI","DEDICATED_4H",wrong),/Unexpected paper engine/);
});
test("unreachable metals provider remains explicitly unavailable rather than fabricated 0 P&L",()=>{
 const xau=paperCoinCoverageRow("XAU","FUTURES_PAPER",null,{
  scannerEnabled:null,error:"Futures paper provider unreachable"});
 assert.equal(xau.state,"UNAVAILABLE");
 assert.equal(xau.records,null);
 assert.equal(xau.engines.metals_futures_paper,null);
 const others=COINS.map(c=>c==="XAU"?xau:paperCoinCoverageRow(c,
  NON_BINANCE.has(c)?"FUTURES_PAPER":
  ["SUI","NIGHT"].includes(c)?"DEDICATED_4H":"SPOT",buildCoinHistory(c,[])));
 const report=paperCoinCoverageReport(COINS,others);
 assert.equal(report.checked,34);assert.deepEqual(report.unavailable,["XAU"]);
 assert.equal(report.rows.find(x=>x.coin==="XAG").state,"NO_SAVED_LEDGER");
});

test("independent V3 paper ledger never hides any of the 35 asset coverage rows",()=>{
 const coin="LINK",base=exit(coin,"baseline",-4,0),
  challenger=exit(coin,"challenger",2,1),
  v3=exit(coin,"selective_v3_forward",1,2);
 const original=JSON.stringify([base,challenger,v3]);
 const history=buildCoinHistory(coin,[base,challenger,v3],{
  initialCapitalByEngine:{baseline:1000,challenger:1000,selective_v3_forward:1000},
  realizedEquityByEngine:{baseline:996,challenger:1002,selective_v3_forward:1001}
 });
 const result=paperCoinCoverageRow(coin,"SPOT",history);
 assert.equal(result.state,"SAVED_LEDGER_EXISTS");
 assert.equal(result.records,3);
 assert.equal(result.engines.baseline.realizedNetPnlUSDT,-4);
 assert.equal(result.engines.challenger.realizedNetPnlUSDT,2);
 assert.equal(result.engines.selective_v3_forward.realizedNetPnlUSDT,1);
 assert.equal(result.engines.selective_v3_forward.notQualifiedForLiveTrading,true);
 assert.equal(JSON.stringify([base,challenger,v3]),original);
 const rows=COINS.map(c=>paperCoinCoverageRow(c,
  NON_BINANCE.has(c)?"FUTURES_PAPER":
   ["SUI","NIGHT"].includes(c)?"DEDICATED_4H":"SPOT",
  c===coin?history:buildCoinHistory(c,[])));
 const all=paperCoinCoverageReport(COINS,rows);
 assert.equal(all.configured,35);
 assert.equal(all.checked,35);
 assert.deepEqual(all.unavailable,[]);
});
test("V3 research engine cannot silently attach to BTC or archived SUI",()=>{
 const v3wrong=buildCoinHistory("BTC",[exit("BTC","selective_v3_forward",4,1)]);
 assert.throws(()=>paperCoinCoverageRow("BTC","SPOT",v3wrong),/Unexpected paper engine/);
 const suiwrong=buildCoinHistory("SUI",[exit("SUI","selective_v3_forward",4,1)]);
 assert.throws(()=>paperCoinCoverageRow("SUI","DEDICATED_4H",suiwrong),/Unexpected paper engine/);
});
