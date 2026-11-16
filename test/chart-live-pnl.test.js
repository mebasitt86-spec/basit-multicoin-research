import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
const script=await readFile(new URL("../public/trading-chart.js",import.meta.url),"utf8");
const setup=()=>{
 const host={innerHTML:""};
 const select={options:[{value:"BTC"},{value:"SUI"},{value:"XAU"},{value:"XAG"}],value:"BTC"};
 const document={getElementById:id=>id==="chartLivePositions"?host:
   id==="chartCoin"?select:null};
 const window={};
 runInNewContext(script,{document,window,Date,Number,Math,Intl,console,setTimeout,clearTimeout});
 return {host,chart:window.BasitTradeChart};
};
const paper=(engine,markStatus,net)=>({
 coin:"BTC",engine,side:engine==="baseline"?"SHORT":"LONG",
 entry:60000,stop:62000,target:59000,
 observedExitQuote:59800,quoteAgeMs:125,markStatus,
 netUnrealizedUSDT:net
});
test("chart visibly reports each engine's valid paper P&L independently",()=>{
 const {host,chart}=setup();
 chart.updateLiveQuote({at:new Date().toISOString(),positions:[
  paper("baseline","FRESH_EXECUTABLE_SIDE_ESTIMATE",2.25),
  paper("challenger","INDICATIVE_ONLY_INSUFFICIENT_DEPTH",-4)
 ]},null,null);
 assert.match(host.innerHTML,/ORIGINAL/);
 assert.match(host.innerHTML,/CHALLENGER/);
 assert.match(host.innerHTML,/\+2\.250 USDT/);
 assert.match(host.innerHTML,/NOT PRICED/);
 assert.doesNotMatch(host.innerHTML,/-4\.000 USDT/);
 assert.match(host.innerHTML,/Ask to exit/);
 assert.match(host.innerHTML,/Bid to exit/);
});
test("expired quote snapshot never appears as current profit",()=>{
 const {host,chart}=setup();
 chart.updateLiveQuote({at:new Date(Date.now()-20000).toISOString(),
  positions:[paper("baseline","FRESH_EXECUTABLE_SIDE_ESTIMATE",1234)]},null,null);
 assert.match(host.innerHTML,/EXPIRED SNAPSHOT/);
 assert.match(host.innerHTML,/NOT PRICED/);
 assert.doesNotMatch(host.innerHTML,/1,?234\.000 USDT/);
});
test("unknown and wide-spread crypto marks never become zero or verified P&L",()=>{
 const {host,chart}=setup();
 for(const status of ["STALE_OR_FUTURE_QUOTE","INDICATIVE_ONLY_WIDE_SPREAD"]){
  chart.updateLiveQuote({at:new Date().toISOString(),
   positions:[paper("baseline",status,8.55)]},null,null);
  assert.match(host.innerHTML,/NOT PRICED/);
  assert.doesNotMatch(host.innerHTML,/\+8\.550 USDT/);
 }
});
test("metals P&L is labeled separate and refuses unverified Futures prices",()=>{
 const {host,chart}=setup();chart.setCoin("XAU");
 const now=new Date().toISOString(),m={open:true,side:"LONG",entry:4000,stop:3960,
  target:4080,bid:4006,ask:4007,quoteFresh:true,quoteAt:now,unrealizedNet:3.5};
 chart.updateLiveQuote(null,null,{asOf:now,metals:{XAU:m}});
 assert.match(host.innerHTML,/METALS PAPER/);
 assert.match(host.innerHTML,/\+3\.500 USDT/);
 chart.updateLiveQuote(null,null,{asOf:now,metals:{XAU:{...m,quoteFresh:false}}});
 assert.match(host.innerHTML,/NOT PRICED/);
 assert.doesNotMatch(host.innerHTML,/\+3\.500 USDT/);
});

test("SUI canary card remains independent from baseline and challenger live PnL",()=>{
 const {host,chart}=setup();
 chart.setCoin("SUI");
 const t=new Date().toISOString();
 const canary={enabled:true,at:t,open:{side:"LONG",entry:1.00,stop:.94,qty:30},
  mark:{status:"FRESH_EXECUTABLE_SIDE_ESTIMATE",estimatedNetPnlUSDT:0.721,
   quoteAgeMs:130,referencePrice:1.028,asOf:t}};
 chart.updateLiveQuote({at:t,positions:[]},null,null,canary);
 assert.match(host.innerHTML,/SEPARATE 4H CANARY/);
 assert.match(host.innerHTML,/\+0\.721 USDT/);
 assert.match(host.innerHTML,/SL/);
 assert.match(host.innerHTML,/No open saved position in the selected paper engine/);
});
test("SUI canary refuses old, shallow or missing quote and does not treat missing mark as zero",()=>{
 const {host,chart}=setup();
 chart.setCoin("SUI");
 const t=new Date().toISOString();
 const canary={enabled:true,at:t,open:{side:"SHORT",entry:1.00,stop:1.03,qty:33},
  mark:{status:"INSUFFICIENT_TOP_BOOK_DEPTH",estimatedNetPnlUSDT:null,
   quoteAgeMs:120,referencePrice:.99,asOf:t}};
 chart.updateLiveQuote({at:t,positions:[]},null,null,canary);
 assert.match(host.innerHTML,/NOT PRICED/);
 assert.doesNotMatch(host.innerHTML,/0\.000 USDT/);
 canary.mark={status:"FRESH_EXECUTABLE_SIDE_ESTIMATE",estimatedNetPnlUSDT:500,
    quoteAgeMs:0,referencePrice:.99,asOf:new Date(Date.now()-15000).toISOString()};
 chart.updateLiveQuote({at:t,positions:[]},null,null,canary);
 assert.doesNotMatch(host.innerHTML, /500\.000 USDT/);
});

test("SUI canary chart card lists ONLY independently saved forward exits, preserving missing PnL",()=>{
 const {host,chart}=setup();chart.setCoin("SUI");
 const t=new Date().toISOString();
 chart.updateLiveQuote({at:t,positions:[]},null,null,{
  enabled:true,open:null,mark:{status:"NO_OPEN_POSITION"},
  performance:{trades:2},realizedEquityUSDT:998.75,
  lastExits:[
   {side:1,reason:"TRAIL_STOP",netPnl:0.75,exitTime:t,
    executionSource:"BINANCE_SPOT_BEST_BID_ASK"},
   {side:-1,reason:"STOP",netPnl:null,exitTime:t,executionSource:"UNKNOWN"}
  ]
 });
 assert.match(host.innerHTML,/FORWARD CANARY HISTORY · 2 saved exits/);
 assert.match(host.innerHTML,/Realized 998\.75 USDT/);
 assert.match(host.innerHTML,/SAVED CANARY EXIT · LONG/);
 assert.match(host.innerHTML,/SAVED CANARY EXIT · SHORT/);
 assert.match(host.innerHTML,/\+0\.750 USDT/);
 assert.match(host.innerHTML,/NET NOT VERIFIED/);
 assert.doesNotMatch(host.innerHTML,/0\.000 USDT/);
 assert.match(host.innerHTML,/No open saved position in the selected paper engine/);
});

test("2.5-second cached mark must not show live Original P&L despite a valid server quote-age field",()=>{
 const {host,chart}=setup();
 const old=new Date(Date.now()-2500).toISOString();
 chart.updateLiveQuote({at:old,positions:[paper("baseline","FRESH_EXECUTABLE_SIDE_ESTIMATE",123.45)]},null,null);
 assert.match(host.innerHTML,/ORIGINAL/);
 assert.match(host.innerHTML,/NOT PRICED/);
 assert.match(host.innerHTML,/QUOTE EXPIRED AT DISPLAY/);
 assert.doesNotMatch(host.innerHTML,/\+123\.450 USDT/);
});
test("fresh executable-side mark remains visible after combined-age validation",()=>{
 const {host,chart}=setup();
 chart.updateLiveQuote({at:new Date().toISOString(),
  positions:[paper("baseline","FRESH_EXECUTABLE_SIDE_ESTIMATE",2.25)]},null,null);
 assert.match(host.innerHTML,/\+2\.250 USDT/);
 assert.match(host.innerHTML,/FRESH EXIT-SIDE ESTIMATE/);
});
test("stale SUI quote as-of cannot masquerade as live paper profit",()=>{
 const {host,chart}=setup();
 chart.setCoin("SUI");
 const old=new Date(Date.now()-3300).toISOString();
 chart.updateLiveQuote({at:new Date().toISOString(),positions:[]},null,null,{
  enabled:true,open:{side:"LONG",entry:1,stop:.95,qty:30},
  mark:{asOf:old,quoteAgeMs:120,status:"FRESH_EXECUTABLE_SIDE_ESTIMATE",
    estimatedNetPnlUSDT:65.123}
 });
 assert.match(host.innerHTML,/SEPARATE 4H CANARY/);
 assert.match(host.innerHTML,/NOT PRICED/);
 assert.doesNotMatch(host.innerHTML,/\+65\.123 USDT/);
});
