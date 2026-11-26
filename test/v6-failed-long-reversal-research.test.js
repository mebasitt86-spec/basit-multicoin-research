import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {v6FailedLongConfirmation,v6FailedLongSignals,simulateV6FailedLong,
 v6FailedLongResearchAudit} from "../src/v6-failed-long-reversal-research.js";

const base=Date.UTC(2026,10,26);
const bars=Array.from({length:260},(_,i)=>{
 const close=100+i*.018+Math.sin(i/5)*.6;
 return {time:base+i*1800000,open:close-.08,high:close+.45,
  low:close-.46,close,volume:300+40*Math.sin(i/7)};
});
test("V6 confirms a failed LONG only from the next CLOSED bearish candle",()=>{
 const setup={open:100,high:101,low:99.2},
  confirm={open:100.1,high:100.2,low:99.1,close:99.3,volume:125};
 assert.equal(v6FailedLongConfirmation(setup,confirm,1,100),true);
 assert.equal(v6FailedLongConfirmation(setup,{...confirm,close:100.2},1,100),false);
 assert.equal(v6FailedLongConfirmation(setup,{...confirm,volume:50},1,100),false);
 assert.equal(v6FailedLongConfirmation(setup,{...confirm,close:99.95},1,100),false);
});
test("V6 historical signal audit is prefix stable; no future data or input mutation",()=>{
 const saved=JSON.stringify(bars),full=v6FailedLongSignals(bars);
 for(let n=180;n<bars.length;n+=10){
  const head=v6FailedLongSignals(bars.slice(0,n));
  assert.deepEqual(head.signals,full.signals.slice(0,n));
 }
 assert.ok(full.signals.every(x=>x===0||x===-1));
 assert.equal(full.noPaperLedgerMutation,true);
 assert.equal(JSON.stringify(bars),saved);
});
test("V6 selective and naive control remain hypothetical with modeled costs",()=>{
 const a=simulateV6FailedLong(bars),b=simulateV6FailedLong(bars,"BLIND_FLIP_CONTROL");
 for(const x of [a,b]){
  assert.equal(x.noSavedForwardPaperTrades,true);
  assert.equal(x.noRealOrders,true);
  assert.equal(x.historicalNextOpenNotQuoted,true);
  assert.equal(x.stats.trades,x.trades.length);
 }
 const review=v6FailedLongResearchAudit(bars);
 assert.equal(review.autoPromotion,false);
 assert.equal(review.profitabilityProven,false);
 assert.equal(review.modes.CONFIRMED_FAILURE.autoPromote,false);
 assert.equal(review.modes.BLIND_FLIP_CONTROL.autoPromote,false);
});
test("V6 source is not imported into active paper engine or broker-order routes",async()=>{
 const paper=await readFile(new URL("../src/active-regime-v4-paper.js",import.meta.url),"utf8");
 const server=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.doesNotMatch(paper,/from ["']\.\/v6-failed-long-reversal-research\.js/);
 assert.doesNotMatch(server,/from ["']\.\/v6-failed-long-reversal-research\.js/);
});
