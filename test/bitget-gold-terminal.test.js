import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
test("gold account has isolated paper totals, history and guest clearing",async()=>{
 const html=await readFile(new URL("../public/active-v4.html",import.meta.url),"utf8"),js=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8");
 for(const id of ["goldPaperStatus","goldPaperTotals","goldPaperOpen","goldPaperClosed","goldPaperDecision"]){assert.ok(html.includes('id="'+id+'"'));assert.ok(js.includes('"'+id+'"'));}
 assert.match(html,/Not included in Binance Spot totals/);
 assert.ok(js.includes('g?.venue!=="BITGET"'));assert.match(js,/g\.realOrders!==false/);assert.match(js,/age<=10000/);
 assert.ok(js.includes('renderGoldPaper(s.bitgetGoldPaper,s.bitgetGoldQuoteHealth,s.bitgetGoldInitError)'));
 assert.match(js,/LIVE ENTRY \/ REJECTION MONITOR/);
 assert.match(js,/Recent gate counts/);
 assert.match(js,/metal==="silver"\?age<=3000:age<=10000/);
 assert.match(js,/completed10sBarAt/);
 const guest=js.slice(js.indexOf("function showSignIn()"),js.indexOf('put("bitgetMetalsStatus"'));
 assert.match(guest,/goldPaperClosed/);assert.match(guest,/goldPaperTotals/);
});
