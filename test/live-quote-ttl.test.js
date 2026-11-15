import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

const src=await readFile(new URL("../public/coin-ledger.js",import.meta.url),"utf8");
const NOW=Date.parse("2026-11-15T12:00:00.000Z");
class TestDate extends Date {static now(){return NOW;}}

function mountedCoin(coin,model){
 const view={innerHTML:""};
 const window={BasitTradeChart:{getStatus:()=>({coin})}};
 const document={getElementById:id=>id==="chartCoinOpenDetails"?view:null};
 runInNewContext(src,{window,document,Date:TestDate,Number,Math,Intl,console});
 window.BasitCoinLedger.setCoin(coin,model);
 return view.innerHTML;
}
const isoAgo=ms=>new Date(NOW-ms).toISOString();

test("original: quote was fresh at snapshot but not when the browser displays it",()=>{
 const paperMarks={at:isoAgo(1350),positions:[{
  coin:"DOGE",engine:"baseline",markStatus:"FRESH_EXECUTABLE_SIDE_ESTIMATE",
  netUnrealizedUSDT:4.5,quoteAgeMs:500
 }]};
 const model={systemAudit:{positions:[{coin:"DOGE",engine:"baseline",
  side:"LONG",entry:.22,stop:.2,target:.26,targetActive:true}]},paperMarks};
 const html=mountedCoin("DOGE",model);
 assert.match(html,/DOGE · OPEN PAPER POSITIONS \(1\)/);
 assert.match(html,/NOT PRICED/);
 assert.doesNotMatch(html,/\+4\.50 USDT/);
 // Re-snapshot very recently. A truly recent quote may now be shown as indicative.
 paperMarks.at=isoAgo(80);
 const valid=mountedCoin("DOGE",model);
 assert.match(valid,/\+4\.50 USDT/);
 assert.match(valid,/Estimated open P&amp;L|Estimated open P&L/);
});

test("SUI 4H independent mark must use the same server-to-browser quote age gate",()=>{
 const model={suiFactorCanary:{
  open:{side:"SHORT",entry:1.4,stop:1.5},
  mark:{asOf:isoAgo(1300),quoteAgeMs:400,
   status:"FRESH_EXECUTABLE_SIDE_ESTIMATE",estimatedNetPnlUSDT:3.2}
 }};
 const old=mountedCoin("SUI",model);
 assert.match(old,/SUI · OPEN PAPER POSITIONS \(1\)/);
 assert.match(old,/NOT PRICED/);
 assert.doesNotMatch(old,/\+3\.20 USDT/);
 model.suiFactorCanary.mark.asOf=isoAgo(20);
 assert.match(mountedCoin("SUI",model),/\+3\.20 USDT/);
});

test("stale marks never erase saved open trades or mark them at zero",()=>{
 const model={systemAudit:{positions:[{coin:"ETH",engine:"challenger",
  side:"SHORT",entry:1830,stop:1920,target:1670,targetActive:true}]},
  paperMarks:{at:isoAgo(18000),positions:[]}};
 const html=mountedCoin("ETH",model);
 assert.match(html,/CHALLENGER · SHORT/);
 assert.match(html,/MISSING QUOTE MARK/);
 assert.match(html,/NOT PRICED/);
});
