import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {BTC_PILOT_RESULTS} from "../src/btc-pilot-results.js";
const base=new URL("../",import.meta.url);
test("BTC pilot snapshot matches completed research and explicitly blocks promotion",()=>{
 const x=BTC_PILOT_RESULTS;
 assert.equal(x.coin,"BTC");
 assert.equal(x.source,"BINANCE_SPOT_HISTORICAL_CLOSED_CANDLES");
 assert.match(x.evidenceUrl,/github\.com.*actions\/runs\/43512738137/);
 assert.equal(x.train.trades,11);
 assert.equal(x.review.trades,8);
 assert.equal(x.holdout.trades,11);
 assert.equal(x.train.net,18.942);
 assert.equal(x.review.net,-50.827);
 assert.equal(x.holdout.net,56.239);
 assert.equal(x.stressedHoldout.net,5.849);
 assert.equal(x.status,"UNQUALIFIED_FAILED_REVIEW");
 assert.equal(x.eligibleForAutomaticTrading,false);
 assert.equal(x.eligibleForPaperPromotion,false);
 assert.equal(x.newPaperPositionsCreated,0);
 assert.equal(x.existingLedgersChanged,0);
 assert.equal(x.feeBpsPerSide,10);
});
test("BTC pilot evidence is read-only and exposed in the Trading Terminal chart panel",async()=>{
 const [server,app]=await Promise.all([
  readFile(new URL("src/server.js",base),"utf8"),
  readFile(new URL("public/app.js",base),"utf8")]);
 assert.match(server,/btcResearchPilot:BTC_PILOT_RESULTS/);
 assert.match(app,/coin==="BTC"&&model\.btcResearchPilot/);
 assert.match(app,/BTC CUSTOM 1H \+ CLOSED 4H · NOT ACTIVE/);
 assert.match(app,/FAILED review — automatic promotion blocked/);
 assert.match(app,/KEEP CURRENT PAPER STRATEGY/);
 assert.match(app,/model\.btcResearchPilot=latest\.btcResearchPilot/);
});
