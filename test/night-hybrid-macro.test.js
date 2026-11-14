import test from "node:test";
import assert from "node:assert/strict";
import {parseMacroCsv,laggedMacroFactors,fetchFredMacroDaily,
 NIGHT_MACRO_SOURCES} from "../src/night-macro-daily.js";
import {nightHybridSignals,NIGHT_HYBRID_MODELS,NIGHT_HYBRID_SETUP} from
 "../src/night-hybrid-research.js";
import {defaultCoinConfig} from "../src/config.js";
const DAY=86400000,FOUR_HOURS=14400000;
const start=Date.UTC(2026,0,1);
const daily=(symbol,count=80,offset=0)=>
 "DATE,"+symbol+"\n"+Array.from({length:count},(_,i)=>{
  const at=new Date(start+i*DAY).toISOString().slice(0,10);
  return at+","+(symbol==="DGS10"?(4+i*.01+offset).toFixed(3):
   (105+i*.08+offset).toFixed(3));
 }).join("\n")+"\n";
const macro=()=>({yield10y:parseMacroCsv(daily("DGS10"),"DGS10"),
 dollarBroad:parseMacroCsv(daily("DTWEXBGS"),"DTWEXBGS")});
const bars=()=>Array.from({length:1100},(_,i)=>{
 const mid=0.05+0.00012*i+0.003*Math.sin(i/25);
 return {time:start+i*FOUR_HOURS,open:mid*.998,
  high:mid*1.013,low:mid*.988,close:mid,volume:1000+i%30*8};
});
test("official daily DGS10 and DTWEXBGS are NOT live 10Y ticks or DXY",()=>{
 assert.equal(NIGHT_MACRO_SOURCES.delayCalendarDays,8);
 assert.equal(NIGHT_MACRO_SOURCES.dollarIsDxy,false);
 assert.equal(parseMacroCsv(daily("DGS10"),"DGS10").length,80);
 assert.equal(parseMacroCsv(daily("DTWEXBGS"),"DTWEXBGS").length,80);
 assert.throws(()=>parseMacroCsv("DATE,US10Y\n2026-01-01,4.5","DGS10"),
  /Unexpected FRED CSV headers/);
});
test("never let a daily observation influence crypto bars before 8-day availability",()=>{
 const m=macro(),d=Date.UTC(2026,0,20);
 const a=laggedMacroFactors(d+7*DAY,m);
 assert.ok(a.yieldObservedAt<=d&&a.yieldAvailableAfter<=d+7*DAY);
 const second={...m,yield10y:m.yield10y.map(x=>({...x}))};
 second.yield10y.find(x=>x.observedAt===d).value=99;
 const before=laggedMacroFactors(d+7*DAY,second);
 assert.equal(before.yieldBp5,a.yieldBp5);
 const after=laggedMacroFactors(d+8*DAY,second);
 assert.ok(after.yieldBp5!==a.yieldBp5);
});
test("macro publication gaps produce null instead of made-up rates",()=>{
 const m=macro();assert.equal(laggedMacroFactors(start+DAY,m).yieldBp5,null);
 assert.equal(laggedMacroFactors(start+DAY,m).broadDollarPct5,null);
 const far=laggedMacroFactors(start+200*DAY,m);
 assert.equal(far.yieldBp5,null);
 assert.equal(far.broadDollarPct5,null);
});
test("custom strategy predeclares 32 choices and cannot change paper state",()=>{
 assert.equal(NIGHT_HYBRID_MODELS.length,32);
 assert.deepEqual([...NIGHT_HYBRID_SETUP],
  ["BREAKOUT","PULLBACK","SWEEP","REGIME_MIX"]);
 const price=bars(),original=JSON.stringify(price),p={...defaultCoinConfig("NIGHT"),timeframe:"4h"};
 const none=nightHybridSignals(price,p,{setup:"REGIME_MIX",macro:"NONE",btc:"OFF"});
 assert.equal(none.signals.length,price.length);
 assert.ok(none.signals.slice(0,260).every(v=>v===0));
 assert.ok(none.signals.every(v=>[-1,0,1].includes(v)));
 assert.equal(JSON.stringify(price),original);
 const x=nightHybridSignals(price,p,{setup:"REGIME_MIX",macro:"YIELD_DOLLAR",btc:"OFF"},macro());
 assert.equal(x.signals.length,price.length);
 assert.ok(x.rejected.macroMissing>=0);
 assert.throws(()=>nightHybridSignals(price,p,{setup:"SWEEP",macro:"YIELD",btc:"OFF"}),
  /requires both official series/);
 assert.throws(()=>nightHybridSignals(price,p,{setup:"SWEEP",macro:"NONE",btc:"BTC_TREND"}),
  /BTC history required/);
});
test("FRED unavailable cannot create synthetic macro observations",async()=>{
 const fail=()=>Promise.resolve({ok:false,status:403});
 await assert.rejects(fetchFredMacroDaily(fail),/HTTP 403/);
});
