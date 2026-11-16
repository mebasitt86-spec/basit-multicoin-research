import test from "node:test";
import assert from "node:assert/strict";
import {compareOriginalExitModes} from "../src/original-exit-comparison.js";
import {defaultCoinConfig,INTERVAL_MS} from "../src/config.js";
import {backtest,segments,metrics} from "../src/backtest.js";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

const start=Date.UTC(2026,5,1),step=INTERVAL_MS["30m"],now=Date.UTC(2026,10,16);
const bars=Array.from({length:960},(_,i)=>{
 const prior=100+Math.sin((i-1)/16)*6+Math.sin((i-1)/5)*1.5+(i-1)*0.006;
 const close=100+Math.sin(i/16)*6+Math.sin(i/5)*1.5+i*0.006;
 return {time:start+i*step,open:prior,close,
  high:Math.max(prior,close)+0.5,low:Math.min(prior,close)-0.5,
  volume:100+(i%13)};
});
const profile={...defaultCoinConfig("BTC"),enabled:true};

test("counterfactual uses the same current Original entry setup, two exit modes, and 1,000 seed",()=>{
 const p=structuredClone(profile),input=structuredClone(bars);
 const result=compareOriginalExitModes(bars,profile,{feeBps:10,slippageBps:5,startingCapital:1000},now);
 assert.equal(result.mode,"READ_ONLY_ORIGINAL_FIXED_VS_ATR_TRAIL_HISTORY");
 assert.equal(result.coin,"BTC");
 assert.equal(result.candles,960);
 assert.equal(result.currentSavedExitMode,"fixed");
 assert.equal(result.paperOnly,true);
 assert.equal(result.liveOrders,false);
 assert.equal(result.autoApply,false);
 assert.equal(result.configChanged,false);
 assert.equal(result.assumptions.initialCapitalPerIndependentRunUSDT,1000);
 assert.equal(result.assumptions.feeBpsPerSide,10);
 assert.equal(result.assumptions.slippageBpsPerSide,5);
 assert.ok(Date.parse(result.period.reviewStart)<Date.parse(result.period.holdoutStart));
 for(const method of ["fixed","atr_trail"])
  for(const segment of ["train","review","holdout"]){
   const r=result.runs[method][segment];
   assert.ok(Number.isFinite(r.netPnlUSDT));
   assert.ok(Number.isSafeInteger(r.trades));
   assert.ok(r.trades>=0);
   assert.ok(r.trailStopExits>=0);
  }
 assert.deepEqual(profile,p,"Never edit current Original paper profile");
 assert.deepEqual(bars,input,"Never modify historical candle source");
});

test("fixed and ATR training use the same exact research signal profile and history, and match independent calculations",()=>{
 const x=compareOriginalExitModes(bars,profile,{feeBps:10,slippageBps:5,startingCapital:1000},now);
 const {train}=segments(bars);
 const first=backtest(train,"30m",{...profile,exitMode:"fixed"},
  {feeBps:10,slippageBps:5,startingCapital:1000});
 const second=backtest(train,"30m",{...profile,exitMode:"atr_trail"},
  {feeBps:10,slippageBps:5,startingCapital:1000});
 assert.equal(x.runs.fixed.train.trades,first.metrics.trades);
 assert.equal(x.runs.atr_trail.train.trades,second.metrics.trades);
 assert.equal(x.runs.fixed.train.netPnlUSDT,Math.round(first.metrics.netPnl*10000)/10000);
 assert.equal(x.runs.atr_trail.train.netPnlUSDT,Math.round(second.metrics.netPnl*10000)/10000);
 assert.equal(x.differences.train.fixedClosed,x.runs.fixed.train.trades);
 assert.equal(x.differences.train.atrTrailClosed,x.runs.atr_trail.train.trades);
});

test("research cannot use unclosed candles, insufficient data or inactive Original models",()=>{
 assert.throws(()=>compareOriginalExitModes(bars.slice(0,200),profile,{},now),/at least 600/);
 assert.throws(()=>compareOriginalExitModes(bars,profile,{},bars.at(-1).time+step-1),/only closed candles/);
 assert.throws(()=>compareOriginalExitModes(bars,{...profile,enabled:false},{},now),/enabled verified Original/);
 assert.throws(()=>compareOriginalExitModes(bars,{...profile,exitMode:"invalid"},{},now),/enabled verified Original/);
 const gap=bars.map(b=>({...b}));gap.splice(180,1);
 assert.throws(()=>compareOriginalExitModes(gap,profile,{},now),/Missing/);
});

test("UI exposes Original paper open count and net P&L without adding Challenger balances",async()=>{
 const src=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
 const html=await readFile(new URL("../public/index.html",import.meta.url),"utf8");
 const beginning=src.indexOf("function renderOriginalPulse(){");
 const end=src.indexOf("const originalExitCompareCache=",beginning);
 assert.ok(beginning>0&&end>beginning);
 const host={innerHTML:""},note={textContent:""};
 const model={_baselineRealizedNet:-31.11,
  profiles:{BTC:{coin:"BTC",enabled:true,exitMode:"fixed"},
   ETH:{coin:"ETH",enabled:true,exitMode:"fixed"}},
  paper:{BTC:{capital:1000,realizedEquity:990}},
  systemAudit:{ledgerSets:{baseline:{closed:230}}},
  paperMarks:{at:new Date(Date.now()-1200).toISOString(),
   byEngine:{baseline:{openCount:9,markedCount:7,netForMarkedOnlyUSDT:-11.9745}},
   positions:[{engine:"baseline",coin:"BTC",side:"SHORT"},
    {engine:"baseline",coin:"ETH",side:"LONG"},
    {engine:"challenger",coin:"DOGE",side:"LONG"}]}};
 const render=runInNewContext(src.slice(beginning,end)+"\nrenderOriginalPulse",{
  model,el:id=>id==="originalPulseValues"?host:id==="originalPulseNote"?note:null,
  html:s=>String(s),num:(x,d)=>Number(x).toFixed(d),
  isFreshObservedTime:(value,now,maxAgeMs)=>Date.parse(value)<=now&&
    now-Date.parse(value)<maxAgeMs,
  renderOriginalDriftStatus:()=>{},Date,Number,Object
 });
 render();
 assert.match(host.innerHTML,/ORIGINAL OPEN|OPEN ORIGINAL/);
 assert.match(host.innerHTML,/230/);
 assert.match(host.innerHTML,/-31\.11 USDT/);
 assert.match(host.innerHTML,/-11\.975 USDT/);
 assert.match(host.innerHTML,/7 of 9 marked/);
 assert.doesNotMatch(host.innerHTML,/CHALLENGER|DOGE/);
 assert.match(note.textContent,/Market marks as of/);
 assert.match(html,/id="originalPortfolioPulse"/);
 assert.match(html,/id="originalCompareExits"/);
 assert.match(src,/originalShowOpen.*addEventListener/);
});

test("stale snapshot cannot be shown as current Original unrealized P&L",async()=>{
 const src=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
 const start=src.indexOf("function renderOriginalPulse(){"),end=src.indexOf("const originalExitCompareCache=",start);
 const host={innerHTML:""};
 const model={profiles:{BTC:{coin:"BTC",enabled:true,exitMode:"fixed"}},
  paper:{BTC:{capital:1000,realizedEquity:1000}},
  systemAudit:{ledgerSets:{baseline:{closed:1}}},
  paperMarks:{at:new Date(Date.now()-60000).toISOString(),
   byEngine:{baseline:{openCount:1,markedCount:1,netForMarkedOnlyUSDT:999999}},
   positions:[{engine:"baseline",side:"LONG"}]}};
 const render=runInNewContext(src.slice(start,end)+"\nrenderOriginalPulse",{
  model,el:id=>id==="originalPulseValues"?host:{textContent:""},
  html:s=>String(s),num:(x,d)=>Number(x).toFixed(d),
  isFreshObservedTime:(value,now,maxAgeMs)=>now-Date.parse(value)<maxAgeMs,
  renderOriginalDriftStatus:()=>{},Date,Number,Object
 });
 render();
 assert.match(host.innerHTML,/NOT PRICED/);
 assert.doesNotMatch(host.innerHTML,/999999|999,999/);
});

test("comparison URL validates coin and remains GET-only and research-only",async()=>{
 const s=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.match(s,/req\.method==="GET"&&url\.pathname==="\/api\/research\/original-exits"/);
 assert.match(s,/compareOriginalExitModes\(bars,profile/);
 assert.match(s,/originalExitComparisonCache\.set\(coin/);
 assert.match(s,/if\(!authorized\(req\)\)return json\(res,401/);
});
