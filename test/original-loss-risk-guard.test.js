import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {originalLossRiskProfile,originalLossRiskReport} from "../src/original-loss-risk-guard.js";
const now=Date.UTC(2026,10,16,19);
const profile={coin:"LINK",enabled:true,riskPct:0.75,maxExposurePct:15,timeframe:"30m"};
const exit=(m,net=-2)=>({coin:"LINK",netPnl:net,exitTime:new Date(now-m*60000).toISOString(),
 entryExecutionSource:"OBSERVED_SPOT_BOOK",executionSource:"BINANCE_SPOT_BEST_BID_ASK"});
test("three recent verified exits losing -> only next entry shrinks risk and exposure",()=>{
 const book={coin:"LINK",trades:[exit(90),exit(60),exit(30)],position:null};
 const copy=structuredClone(book),old=structuredClone(profile);
 const decision=originalLossRiskProfile(book,profile,now);
 assert.equal(decision.active,true);
 assert.equal(decision.profile.riskPct,0.25);
 assert.equal(decision.profile.maxExposurePct,7.5);
 assert.equal(decision.profile.timeframe,"30m");
 assert.deepEqual(book,copy);assert.deepEqual(profile,old);
});
test("win, unverified entry, stale loss or duplicated exit timestamp disables cap",()=>{
 const report=t=>originalLossRiskProfile({trades:t},profile,now);
 assert.equal(report([exit(90),exit(60),exit(30,0.5)]).active,false);
 assert.equal(report([exit(90),exit(60),{...exit(30),entryExecutionSource:"LEGACY"}]).active,false);
 assert.equal(report([exit(90),exit(60),{...exit(30),executionSource:"CANDLE"}]).active,false);
 assert.equal(report([exit(10090),exit(60),exit(30)]).active,false);
 assert.equal(report([exit(60),exit(30),exit(30)]).active,false);
 assert.equal(report([exit(60),exit(30)]).active,false);
});
test("no risk increase; disabled markets and independent SUI/NIGHT excluded",()=>{
 const trades=[exit(90),exit(60),exit(30)];
 const tiny={...profile,riskPct:.1,maxExposurePct:5};
 const s=originalLossRiskProfile({trades},tiny,now);
 assert.equal(s.active,false);
 assert.equal(s.profile.riskPct,.1);
 assert.equal(s.profile.maxExposurePct,5);
 const r=originalLossRiskReport({coins:{LINK:profile,SUI:{...profile,coin:"SUI"},
  NIGHT:{...profile,coin:"NIGHT"},BTC:{...profile,coin:"BTC",enabled:false}},
  paper:{LINK:{trades}}},now);
 assert.deepEqual(r.activeCoins,["LINK"]);
 assert.equal(r.noTradeCooldown,true);
 assert.equal(r.storedProfilesUnchanged,true);
});
test("original entry code applies effective risk before observed quote, Challenger untouched",async()=>{
 const code=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.match(code,/effectiveOriginalPaperRisk\(book,profile,state,now\)/);
 assert.match(code,/effectiveOriginalPaperRisk\(current,profile,store.state,preAt\)/);
 assert.match(code,/effectiveOriginalPaperRisk\(liveBook,liveProfile,state,liveAt\)/);
 assert.match(code,/originalPortfolioLossDefense\(st,when\)/);
 assert.match(code,/originalRiskGuards:originalLossRiskReport\(st,when\)/);
 assert.match(code,/existingPositionsUnchanged:true,storedProfilesUnchanged:true,liveOrders:false/);
});
