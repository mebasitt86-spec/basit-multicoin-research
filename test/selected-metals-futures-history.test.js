import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

const app=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
const start=app.indexOf("const independentFuturesHistory=new Map()");
const end=app.indexOf("function renderSavedClosedHistory(){",start);
assert.ok(start>0&&end>start);
const code=app.slice(start,end)+
 "\n({renderIndependentFuturesSavedHistory,loadIndependentFuturesHistory,independentFuturesHistory})";
const make=(coin,net,returns)=>({
 mode:"READ_ONLY_COIN_PAPER_HISTORY",coin,paperOnly:true,liveOrders:false,
 source:"SEPARATE_FUTURES_PAPER_LEDGER",historyComplete:true,records:returns,
 engines:[{engine:"metals_futures_paper",closed:returns,
  realizedNetFromEquityUSDT:net}],
 trades:Array.from({length:returns},(_,i)=>({
  coin,engine:"metals_futures_paper",side:i%2?"SHORT":"LONG",
  entryAt:"2026-11-11T00:00:00.000Z",exitAt:"2026-11-12T00:00:00.000Z",
  entryPrice:3500+i,exitPrice:3501+i,quantity:0.1,netPnl:net/returns,
  reason:"TRAIL_STOP"
 }))
});
function harness(request){
 const ctx={coin:"XAU",model:{},savedClosedHistory:{trades:[]},
  request,Date,Map,Number,Promise,
  html:s=>String(s),px:n=>String(n),num:(v,d)=>Number(v).toFixed(d),
  humanExitReason:String,
  openCoinChartFromTrade:()=>{},renderSavedClosedHistory:()=>{}};
 const api=runInNewContext(code,ctx);
 const host={innerHTML:"",querySelectorAll:()=>[]},count={textContent:""};
 return {ctx,api,host,count,show:()=>api.renderIndependentFuturesSavedHistory(host,count)};
}
test("XAU uses independent provider: five retained Futures exits and +9.058 paper equity",async()=>{
 const expected=make("XAU",9.058138,5);
 const seen=[];
 const h=harness(async route=>{seen.push(route);return expected;});
 h.show();assert.match(h.host.innerHTML,/Loading separate provider Futures exits/);
 await h.api.loadIndependentFuturesHistory("XAU");
 h.show();
 assert.deepEqual(seen,["/api/paper/coin-history?coin=XAU"]);
 assert.match(h.count.textContent,/XAU · 5 saved Futures exits/);
 assert.match(h.host.innerHTML,/\+9\.058 USDT/);
 assert.match(h.host.innerHTML,/SEPARATE FUTURES PAPER HISTORY/);
 assert.match(h.host.innerHTML,/Current chart/);
 assert.doesNotMatch(h.host.innerHTML,/ORIGINAL · 0|CHALLENGER · 0/);
});
test("XAG uses independent negative realized equity, not missing crypto Spot trades",async()=>{
 const h=harness(async route=>{
  assert.equal(route,"/api/paper/coin-history?coin=XAG");
  return make("XAG",-2.065181,4);
 });
 h.ctx.coin="XAG";h.show();
 await h.api.loadIndependentFuturesHistory("XAG");h.show();
 assert.match(h.count.textContent,/XAG · 4 saved Futures exits/);
 assert.match(h.host.innerHTML,/-2\.065 USDT/);
 assert.doesNotMatch(h.host.innerHTML,/NO RECORDED EXITS|ORIGINAL · 0|CHALLENGER · 0/);
});
test("a wrong coin/engine response is rejected, no phantom Futures trades",async()=>{
 const h=harness(async()=>make("BTC",100,5));
 h.show();await h.api.loadIndependentFuturesHistory("XAU");h.show();
 assert.match(h.host.innerHTML,/Futures history refresh failed/);
 assert.match(h.host.innerHTML,/No verified Futures records available/);
 assert.doesNotMatch(h.host.innerHTML, /\+100\.000 USDT/);
});
test("metals routing cannot fall into ordinary Spot zero-history table",()=>{
 assert.match(app,/if\(coin==="XAU"\|\|coin==="XAG"\)return renderIndependentFuturesSavedHistory\(host,count\)/);
 assert.match(app,/independentFuturesSession\+\+;independentFuturesHistory\.clear\(\)/);
});
