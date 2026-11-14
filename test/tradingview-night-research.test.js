import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const pine=await readFile(new URL("../tradingview/night-us10y-dxy-hybrid-v6.pine",import.meta.url),"utf8");
const doc=await readFile(new URL("../tradingview/NIGHT-HYBRID-TESTING.md",import.meta.url),"utf8");
const client=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
test("Pine NIGHT study includes separate selected strategy pieces, costs and simulated ATR risk",()=>{
 assert.match(pine,/\/\/@version=6/);
 assert.match(pine,/strategy\("NIGHT \| Custom Hybrid/);
 for(const key of ["REGIME_MIX","BREAKOUT","PULLBACK","SWEEP","yieldSymbol",
  "dxySymbol","btcSymbol","pyramiding=0","commission_value=0.10",
  "maxExposure","plannedRisk","stopMult","trailingMult","activateR"])
  assert.ok(pine.includes(key),"Missing predeclared NIGHT component: "+key);
 assert.match(pine,/barstate\.isconfirmed/);
 assert.match(pine,/process_orders_on_close=false/);
});
test("Every TradingView higher-timeframe daily request uses a past value plus lookahead_on",()=>{
 for(const x of pine.split("\n").filter(x=>/request\.security\((yieldSymbol|dxySymbol)/.test(x))){
  assert.match(x,/close\[(8|13)\]/);
  assert.match(x,/lookahead=barmerge\.lookahead_on/);
 }
 assert.equal(pine.match(/request\.security\((yieldSymbol|dxySymbol)/g).length,4);
 assert.doesNotMatch(pine,/request\.security\((yieldSymbol|dxySymbol),"D",close,/);
});
test("Docs disclose TradingView symbols differ from official FRED macro and lack compiler verification",()=>{
 for(const word of ["TVC:US10Y","TVC:DXY","DGS10","DTWEXBGS","NOT",
   "TradingView Pine compiler","8 calendar","8 **daily","funding"])
  assert.ok(doc.includes(word),"Missing data-parity warning "+word);
 assert.match(client,/NIGHT_MACRO_HYBRID_AUDIT/);
 assert.match(client,/audit\.trainQualified|trainQualified:0/);
 assert.match(client,/compilation\/Strategy Tester not verified/);
});
