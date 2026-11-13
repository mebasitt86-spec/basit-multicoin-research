import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
const script=await readFile(new URL("../public/trading-chart.js",import.meta.url),"utf8");
const setup=()=>{
 const host={innerHTML:""};
 const select={options:[{value:"BTC"},{value:"XAU"},{value:"XAG"}],value:"BTC"};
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
