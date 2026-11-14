import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

const ledger=await readFile(new URL("../public/coin-ledger.js",import.meta.url),"utf8");
const chart=await readFile(new URL("../public/trading-chart.js",import.meta.url),"utf8");

test("selected DOGE open positions and open PnL stay separate from BTC and stale quotes",()=>{
 const open={innerHTML:""};
 const document={getElementById:id=>id==="chartCoinOpenDetails"?open:null};
 const window={BasitTradeChart:{getStatus:()=>({coin:"DOGE"})}};
 runInNewContext(ledger,{window,document,Date,Number,Math,Intl,console});
 const at=new Date().toISOString();
 const model={
  systemAudit:{positions:[
   {coin:"DOGE",engine:"baseline",side:"LONG",entry:.22,stop:.20,target:.27,targetActive:true},
   {coin:"DOGE",engine:"challenger",side:"SHORT",entry:.23,stop:.26,target:.19,targetActive:true},
   {coin:"BTC",engine:"baseline",side:"LONG",entry:100000,stop:98000,target:105000}
  ]},
  paperMarks:{at,positions:[
   {coin:"DOGE",engine:"baseline",markStatus:"FRESH_EXECUTABLE_SIDE_ESTIMATE",quoteAgeMs:100,netUnrealizedUSDT:1.25},
   {coin:"DOGE",engine:"challenger",markStatus:"INDICATIVE_ONLY_WIDE_SPREAD",quoteAgeMs:110,netUnrealizedUSDT:50},
   {coin:"BTC",engine:"baseline",markStatus:"FRESH_EXECUTABLE_SIDE_ESTIMATE",quoteAgeMs:100,netUnrealizedUSDT:7}
  ]}
 };
 window.BasitCoinLedger.setCoin("DOGE",model);
 assert.match(open.innerHTML,/DOGE · OPEN PAPER POSITIONS \(2\)/);
 assert.match(open.innerHTML,/ORIGINAL · LONG/);
 assert.match(open.innerHTML,/CHALLENGER · SHORT/);
 assert.match(open.innerHTML,/\+1\.25 USDT/);
 assert.match(open.innerHTML,/NOT PRICED/);
 assert.doesNotMatch(open.innerHTML,/\+50\.00 USDT|100,000/);
 window.BasitCoinLedger.setCoin("BTC",model);
 assert.match(open.innerHTML,/BTC · OPEN PAPER POSITIONS \(1\)/);
 assert.doesNotMatch(open.innerHTML,/DOGE ·|CHALLENGER · SHORT/);
 window.BasitCoinLedger.setCoin("ETH",model);
 assert.match(open.innerHTML,/ETH · NO OPEN SAVED PAPER POSITION/);
});
test("historical estimated liquidity uses closed candles and never overlays current SUI levels on old trade",()=>{
 const start=chart.indexOf("function inferLiquidityZones(points,settings={}){");
 const end=chart.indexOf("function renderPositionLines(data){",start);
 assert.ok(start>=0&&end>start);
 const state={liquidityEnabled:true,historyEndAt:1730000000000,suiHistoricalFocus:false,timeframe:"4h",liquidityZones:[]};
 const host={innerHTML:"",textContent:""},lines=[];
 const get=runInNewContext(chart.slice(start,end)+"\n({inferLiquidityZones,renderLiquidityLines})",{
  state,byId:()=>host,line:(price,title)=>lines.push({price,title}),
  L:()=>({LineStyle:{Dashed:2}}),esc:String,showPrice:n=>n.toFixed(4),Date,Math,Number
 });
 const candles=Array.from({length:160},(_,i)=>{
  const close=100+Math.sin(i*.35)*4+Math.sin(i*.17)*1.5;
  return {time:i,open:close,high:close+.5,low:close-.5,close,volume:100+i,provisional:false};
 });
 get.renderLiquidityLines({coin:"DOGE",candles});
 assert.ok(state.liquidityZones.length>=2);
 assert.match(host.innerHTML,/HISTORICAL swing liquidity · DOGE/);
 assert.ok(lines.every(x=>x.title.startsWith("HIST ")));
 state.historyEndAt=null;state.suiHistoricalFocus=true;lines.length=0;
 get.renderLiquidityLines({coin:"SUI",candles});
 assert.equal(lines.length,0);
 assert.match(host.textContent,/SUI historical trade focus/);
});
