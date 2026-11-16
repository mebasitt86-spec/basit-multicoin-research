import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

test("Trading Terminal exposes isolated LINK/NEAR strict SHORT with never-shared Original capital",async()=>{
 const app=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
 const page=await readFile(new URL("../public/index.html",import.meta.url),"utf8");
 const server=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.match(page,/id="monitorStrictShort"/);
 assert.match(page,/id="shortRegimeSelected"/);
 assert.match(app,/renderStrictShortCanary\(\);/);
 assert.match(app,/model\.shortRegimePaper=latest\.shortRegimePaper/);
 assert.match(app,/model\.shortRegimePaper=data\.shortRegimePaper/);
 assert.match(server,/shortRegimePaper:\s*shortRegimePaper\?\.snapshot/);
 assert.match(server,/shortRegimeResearch/);
 assert.match(server,/STRICT_SHORT_REGIME_FORWARD_AUDIT/);
 assert.match(server,/shortRegimePaper\.observedQuote\(coin,quote,DEFAULT_COSTS/);
 assert.match(server,/await scanShortRegimePaper\(update\)/);
 assert.match(server,/new ShortRegimePaper\(process\.env\.DATA_DIR/);
});
test("forward-only values never aggregate hypothetical historical holdout with Original",async()=>{
 const source=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
 const a=source.indexOf("function renderStrictShortCanary(){");
 const b=source.indexOf("function renderOriginalScannerStatus(){",a);
 assert.ok(a>0&&b>a);
 const monitor={innerHTML:"",querySelectorAll:()=>[]},selected={innerHTML:"",style:{}};
 const values={monitorStrictShort:monitor,shortRegimeSelected:selected};
 const model={
  shortRegimePaper:{
   mode:"INDEPENDENT_FORWARD_SHORT_REGIME_PAPER",
   liveOrders:false,autoPromotion:false,
   coins:[
    {coin:"LINK",configured:true,initialized:true,closed:0,
     netPnlUSDT:0,open:null,pendingSignal:null,originalSettingsMatch:true},
    {coin:"NEAR",configured:true,initialized:true,closed:0,
     netPnlUSDT:0,open:null,pendingSignal:null,originalSettingsMatch:true}
   ]
  },
  shortRegimeHistorical:{mode:"READ_ONLY_SHORT_REGIME_HISTORICAL_CACHE",
   autoApply:false,results:{LINK:{
    decision:"HISTORICAL_OBSERVATION_ONLY_REQUIRES_INDEPENDENT_FORWARD_EXITS",
    periods:Object.fromEntries(["train","review","holdout"].map(x=>[
     x,{shortSignalsBeforeFilter:20,shortSignalsAfterFilter:15,
      unfiltered:{netPnlUSDT:-9.58,trades:12},
      strict:{netPnlUSDT:-8.62,trades:10}}]))}
   }}
 };
 const render=runInNewContext(source.slice(a,b)+"\nrenderStrictShortCanary",{
   model,coin:"LINK",el:id=>values[id]??null,
   html:String,num:(n,d)=>Number(n).toFixed(d),px:n=>String(n),
   openCoinChartFromTrade:()=>{}
 });
 render();
 assert.match(monitor.innerHTML,/Separate forward status/);
 assert.match(monitor.innerHTML,/0\.000 USDT/);
 assert.match(monitor.innerHTML,/−9\.58|-9\.580/);
 assert.match(selected.innerHTML,/INDEPENDENT|NOT ORIGINAL CAPITAL/);
 assert.match(selected.innerHTML,/−8\.62|-8\.620/);
 assert.match(selected.innerHTML,/neither|No automatic change|No automatic|Original positions and stops are unchanged/);
 assert.doesNotMatch(selected.innerHTML,/Original realized P&L: -8/);
 assert.doesNotMatch(selected.innerHTML,/Promote now|Apply candidate/);
});
test("non-target coins hide strict SHORT experiment chart panel",async()=>{
 const source=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
 const a=source.indexOf("function renderStrictShortCanary(){"),
  b=source.indexOf("function renderOriginalScannerStatus(){",a);
 const monitor={innerHTML:"",querySelectorAll:()=>[]},selected={innerHTML:"",style:{}};
 const render=runInNewContext(source.slice(a,b)+"\nrenderStrictShortCanary",{
  model:null,coin:"BTC",el:id=>id==="monitorStrictShort"?monitor:
   id==="shortRegimeSelected"?selected:null,html:String,
  num:n=>String(n),px:n=>String(n),openCoinChartFromTrade:()=>{}
 });
 render();
 assert.equal(selected.style.display,"none");
 assert.equal(selected.innerHTML,"");
});
