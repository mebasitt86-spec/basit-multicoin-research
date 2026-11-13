import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";
const base=new URL("../",import.meta.url);
test("changing Trading Terminal chart coin informs the selected-coin evidence panel",async()=>{
 const source=await readFile(new URL("public/trading-chart.js",base),"utf8");
 const app=await readFile(new URL("public/app.js",base),"utf8");
 const events={},selected=[];
 const select={options:[{value:"BTC"},{value:"ETH"}],dataset:{},value:"BTC",
  addEventListener:(name,fn)=>{events[name]=fn;}};
 const document={getElementById:id=>id==="chartCoin"?select:null};
 const window={LightweightCharts:null};
 runInNewContext(source,{window,document,Date,Number,Math,Intl,setTimeout,clearTimeout,console});
 window.BasitTradeChart.init(async()=>({}),["BTC","ETH"],"BTC",coin=>selected.push(coin));
 select.value="ETH";events.change();
 assert.deepEqual(selected,["ETH"]);
 assert.equal(window.BasitTradeChart.getStatus().coin,"ETH");
 assert.match(app,/selected=>\{\s*if\(COINS\.includes\(selected\)&&coin!==selected\)void selectCoin\(selected\);/);
 assert.match(app,/if\(coin!==firstOpen&&COINS\.includes\(firstOpen\)\)void selectCoin\(firstOpen\)/);
});
