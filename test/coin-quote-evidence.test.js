import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

const ledger=await readFile(new URL("../public/coin-ledger.js",import.meta.url),"utf8");
const start=ledger.indexOf("function quoteEvidence(coin){");
const end=ledger.indexOf("function renderCoverage(){",start);
assert.ok(start>=0&&end>start);
const helper=ledger.slice(start,end)+"\nquoteEvidence";

const evaluate=(quotes,validSnapshot=true)=>
 runInNewContext(helper,{
  currentModel:{marketQuotes:quotes},
  fresh:()=>validSnapshot,
  esc:s=>String(s)
 });

test("each coin distinguishes observed execution-side freshness from saved paper equity",()=>{
 const q=evaluate({asOf:"2026-11-15T12:00:00Z",qualityByCoin:{
  BTC:{state:"FRESH",ageMs:130},
  XRP:{state:"STALE_UNDER_10S",ageMs:2100},
  TON:{state:"NOT_OBSERVED",ageMs:null}
 }});
 assert.match(q("BTC"),/FRESH at snapshot/);
 assert.match(q("BTC"),/130 ms/);
 assert.match(q("BTC"),/NOT a broker fill/);
 assert.match(q("XRP"),/STALE UNDER 10S/);
 assert.match(q("XRP"),/no executable quote verified/);
 assert.match(q("TON"),/No observed Spot quote/);
 assert.match(q("XAU"),/Futures price evidence separate/);
 assert.match(q("XAG"),/no Spot quote claim/);
});
test("old snapshot cannot make any coin look executable",()=>{
 const q=evaluate({asOf:"2026-11-15T12:00:00Z",
  qualityByCoin:{BTC:{state:"FRESH",ageMs:60}}},false);
 assert.match(q("BTC"),/snapshot too old/);
 assert.doesNotMatch(q("BTC"),/FRESH at snapshot/);
});
test("no quality data is not silently treated as a fresh quote",()=>{
 const q=evaluate(null);
 assert.match(q("ETH"),/not provided/);
});

test("all-asset review filters avoid counting unrelated engines or futures Spot quotes",()=>{
 const begin=ledger.indexOf("function coverageReviewMatch(r,filter){");
 const end=ledger.indexOf("function renderCoverage(){",begin);
 assert.ok(begin>=0&&end>begin);
 const match=runInNewContext(ledger.slice(begin,end)+"\ncoverageReviewMatch",{
  currentModel:{marketQuotes:{
   asOf:"2026-11-15T12:00:00Z",
   qualityByCoin:{BTC:{state:"FRESH"},ICP:{state:"STALE_UNDER_10S"}}
  }},
  fresh:()=>true,Number,Object
 });
 const positive={coin:"BTC",kind:"SPOT",engines:{
  baseline:{closed:5,realizedNetPnlUSDT:2},challenger:null}};
 const negative={coin:"ICP",kind:"SPOT",engines:{
  baseline:{closed:4,realizedNetPnlUSDT:-9}}};
 const futures={coin:"XAG",kind:"FUTURES_PAPER",engines:{
  metals_futures_paper:{closed:2,realizedNetPnlUSDT:-1}}};
 assert.equal(match(positive,"negative"),false);
 assert.equal(match(negative,"negative"),true);
 assert.equal(match(futures,"negative"),true);
 assert.equal(match(positive,"quote"),false);
 assert.equal(match(negative,"quote"),true);
 assert.equal(match(futures,"quote"),false);
 assert.equal(match(positive,"sample"),true);
 assert.equal(match(positive,"all"),true);
});
