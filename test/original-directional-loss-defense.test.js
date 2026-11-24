import test from "node:test";
import assert from "node:assert/strict";
import {originalDirectionalLossDefense,effectiveDirectionalEntryLimits}
 from "../src/original-directional-loss-defense.js";
import {effectiveOriginalPaperRisk} from "../src/original-portfolio-loss-defense.js";
const now=Date.UTC(2026,10,24,7,0,0);
const names=["LINK","DOGE","XRP","ARB","BTC","ETH"];
const cfg=coin=>({coin,enabled:true,stopAtr:1.5,targetAtr:2.4,
 timeframe:"30m",riskPct:0.75,maxExposurePct:15});
const exit=(coin,i,side="LONG",net=-2)=>({
 coin,side,entryTime:new Date(now-((i%2)+1)*24*3600000-3*3600000-i*2000).toISOString(),
 exitTime:new Date(now-((i%2)+1)*24*3600000-i*2000).toISOString(),
 netPnl:net,entryFee:.15,exitFee:.16,
 entryExecutionSource:"OBSERVED_SPOT_BOOK",
 executionSource:"BINANCE_SPOT_BEST_BID_ASK"});
function seed(){
 const coins=Object.fromEntries(names.map(c=>[c,cfg(c)]));
 const paper=Object.fromEntries(names.map(c=>[c,{coin:c,
  position:null,trades:Array.from({length:5},(_,i)=>exit(c,i))}]));
 return {coins,paper};
}
test("broad 2+ UTC-day LONG losses cap ONLY new LONG, never SHORT",()=>{
 const state=seed(),before=structuredClone(state),
  audit=originalDirectionalLossDefense(state,now);
 assert.equal(audit.directions.LONG.verifiedExits,30);
 assert.equal(audit.directions.LONG.distinctCoins,6);
 assert.ok(audit.directions.LONG.distinctUtcExitDays>=2);
 assert.deepEqual(audit.activeSides,["LONG"]);
 const longBook={...state.paper.LINK,pendingSignal:1};
 const shortBook={...state.paper.LINK,pendingSignal:-1};
 const long=effectiveOriginalPaperRisk(longBook,state.coins.LINK,state,now);
 const short=effectiveOriginalPaperRisk(shortBook,state.coins.LINK,state,now);
 assert.equal(long.directionalActive,true);
 assert.equal(long.directionalSide,"LONG");
 assert.equal(long.profile.riskPct,.10);
 assert.equal(long.profile.maxExposurePct,3);
 assert.equal(long.entryLimits.minNetReferenceR,1.35);
 assert.equal(short.directionalActive,false);
 assert.equal(short.portfolioActive,true);
 assert.equal(short.profile.riskPct,.25);
 assert.equal(short.profile.maxExposurePct,7.5);
 assert.equal(short.entryLimits.minNetReferenceR,1.2);
 assert.deepEqual(state,before);
 assert.equal(audit.noReversal,true);
});
test("missing quote attribution, mixed dates, small sample or profitable recovery cannot activate",()=>{
 const original=seed();
 const missing=structuredClone(original);for(const book of Object.values(missing.paper))
  for(const tr of book.trades)tr.entryFee=null;
 assert.deepEqual(originalDirectionalLossDefense(missing,now).activeSides,[]);
 const fewer=structuredClone(original);
 for(const book of Object.values(fewer.paper))book.trades=book.trades.slice(0,2);
 assert.deepEqual(originalDirectionalLossDefense(fewer,now).activeSides,[]);
 const oneDay=structuredClone(original);
 for(const book of Object.values(oneDay.paper))for(const tr of book.trades){
  tr.exitTime=new Date(now-60000).toISOString();
  tr.entryTime=new Date(now-180000).toISOString();
 }
 assert.deepEqual(originalDirectionalLossDefense(oneDay,now).activeSides,[]);
 const recovered=structuredClone(original);
 for(const book of Object.values(recovered.paper))
  for(const tr of book.trades)tr.netPnl=2;
 assert.deepEqual(originalDirectionalLossDefense(recovered,now).activeSides,[]);
});
test("strict per-side small sample and nonverified duplicates never count as broad evidence",()=>{
 const s=seed();
 s.coins.BTC.enabled=false;
 assert.equal(originalDirectionalLossDefense(s,now).directions.LONG.distinctCoins,5);
 for(const book of Object.values(s.paper))book.trades=book.trades.slice(0,3);
 assert.equal(originalDirectionalLossDefense(s,now).directions.LONG.verifiedExits,15);
 s.paper.LINK.trades.push({...s.paper.LINK.trades[0]});
 assert.equal(originalDirectionalLossDefense(s,now).directions.LONG.verifiedExits,15);
});
test("directional cap never raises a naturally conservative risk and side N/A is no-op",()=>{
 const r=originalDirectionalLossDefense(seed(),now);
 const low={...cfg("LINK"),riskPct:.05,maxExposurePct:1.5};
 const x=effectiveDirectionalEntryLimits(low,{minNetReferenceR:1.6},r,"LONG");
 assert.equal(x.profile.riskPct,.05);
 assert.equal(x.profile.maxExposurePct,1.5);
 assert.equal(x.entryLimits.minNetReferenceR,1.6);
 const y=effectiveDirectionalEntryLimits(low,{},r,"");
 assert.equal(y.active,false);assert.equal(y.profile,low);
});
test("out-of-window and dedicated/non-SPOT exits cannot activate directional defense",()=>{
 const old=seed();
 for(const book of Object.values(old.paper))
  for(const tr of book.trades){
   tr.exitTime=new Date(now-4*24*3600000).toISOString();
   tr.entryTime=new Date(now-4*24*3600000-10000).toISOString();
  }
 assert.deepEqual(originalDirectionalLossDefense(old,now).activeSides,[]);
 const separate=seed();
 separate.coins.SUI=cfg("SUI");
 separate.paper.SUI={trades:Array.from({length:100},(_,i)=>exit("SUI",i,"SHORT",-100))};
 assert.equal(originalDirectionalLossDefense(separate,now).directions.SHORT.verifiedExits,0);
});

test("severe SHORT losses cap SHORT while independently profitable LONG remains uncapped",()=>{
 const s=seed();
 for(const b of Object.values(s.paper))
  for(const t of b.trades)t.side="SHORT";
 const audit=originalDirectionalLossDefense(s,now);
 assert.deepEqual(audit.activeSides,["SHORT"]);
 assert.equal(audit.directions.LONG.verifiedExits,0);
 const sh=effectiveOriginalPaperRisk({...s.paper.LINK,pendingSignal:-1},
  s.coins.LINK,s,now);
 const lo=effectiveOriginalPaperRisk({...s.paper.LINK,pendingSignal:1},
  s.coins.LINK,s,now);
 assert.equal(sh.directionalActive,true);
 assert.equal(sh.profile.riskPct,.10);
 assert.equal(lo.directionalActive,false);
 assert.equal(lo.profile.riskPct,.25); // broad portfolio loss guard remains
});
test("existing open ORIGINAL position is not resized or reversed",()=>{
 const s=seed(),current={...s.paper.LINK,
  pendingSignal:1,position:{side:1,entry:100,qty:5,stop:98,target:103}};
 const before=structuredClone(current);
 const r=effectiveOriginalPaperRisk(current,s.coins.LINK,s,now);
 assert.equal(r.directionalActive,false);
 assert.equal(r.portfolioActive,true);
 assert.deepEqual(current,before);
});
test("strict feature wiring is present in authenticated read-only Terminal",async()=>{
 const {readFile}=await import("node:fs/promises");
 const app=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
 const server=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.match(app,/ORIGINAL_RECENT_DIRECTIONAL_DEFENSE_PAPER_ONLY/);
 assert.match(app,/originalDirectionalLossDefense=data\.originalDirectionalLossDefense/);
 assert.match(app,/originalDirectionalLossDefense=latest\.originalDirectionalLossDefense/);
 assert.match(server,/originalDirectionalLossDefense:originalDirectionalLossDefense\(st,when\)/);
 assert.match(server,/ORIGINAL_DIRECTIONAL_DEFENSE_AUDIT/);
 assert.match(server,/directionalDefensiveRiskActive:effective\.directionalActive/);
});
