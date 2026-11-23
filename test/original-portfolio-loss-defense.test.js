import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {originalPortfolioLossDefense,effectiveOriginalPaperRisk} from "../src/original-portfolio-loss-defense.js";
const now=Date.UTC(2026,10,18,10);
const names=["LINK","NEAR","DOT","ADA","ARB"];
const profile=coin=>({coin,enabled:true,riskPct:.75,maxExposurePct:15,timeframe:"30m"});
const trade=(coin,i,net=-1)=>({coin,side:i%2?"SHORT":"LONG",netPnl:net,
 entryFee:.12,exitFee:.12,exitTime:new Date(now-(i+1)*600000).toISOString(),
 entryExecutionSource:"OBSERVED_SPOT_BOOK",executionSource:"BINANCE_SPOT_BEST_BID_ASK"});
function losing(){
 const coins=Object.fromEntries(names.map(coin=>[coin,profile(coin)]));
 const paper=Object.fromEntries(names.map(coin=>[coin,{capital:1000,
  position:null,trades:Array.from({length:6},(_,i)=>trade(coin,i))}]));
 return {coins,paper};
}
test("30 recent cost-verified losses across five coins activate new-entry portfolio cap",()=>{
 const state=losing(),before=structuredClone(state);
 const x=originalPortfolioLossDefense(state,now);
 assert.equal(x.verifiedExits,30);assert.equal(x.distinctCoins,5);
 assert.equal(x.netUSDT,-30);assert.equal(x.lossRate,1);
 assert.equal(x.active,true);
 assert.equal(x.reason,"WIDESPREAD_RECENT_VERIFIED_PORTFOLIO_LOSSES");
 const effective=effectiveOriginalPaperRisk(state.paper.LINK,state.coins.LINK,state,now);
 assert.equal(effective.portfolioActive,true);
 assert.equal(effective.profile.riskPct,.25);
 assert.equal(effective.profile.maxExposurePct,7.5);
 assert.deepEqual(state,before);
 assert.equal(x.existingPositionsUnchanged,true);
 assert.equal(x.savedProfilesUnchanged,true);
 assert.equal(x.noProvenProfitability,true);
});
test("cross-coin population, verified actual costs, and recent timestamp are mandatory",()=>{
 const source=losing();
 const tooFew=structuredClone(source);
 tooFew.coins.ARB.enabled=false;
 assert.equal(originalPortfolioLossDefense(tooFew,now).active,false);
 const missing=structuredClone(source);
 missing.paper.ARB.trades.forEach(x=>delete x.entryFee);
 assert.equal(originalPortfolioLossDefense(missing,now).active,false);
 const old=structuredClone(source);
 old.paper.LINK.trades.forEach(x=>x.exitTime=new Date(now-4*86400000).toISOString());
 assert.equal(originalPortfolioLossDefense(old,now).active,false);
 const fake=structuredClone(source);
 fake.paper.NEAR.trades.forEach(x=>x.entryExecutionSource="LEGACY_OR_UNVERIFIED_ENTRY");
 assert.equal(originalPortfolioLossDefense(fake,now).active,false);
 const irrelevant=structuredClone(source);
 irrelevant.coins.XAU={...profile("XAU")};
 irrelevant.paper.XAU={trades:Array.from({length:100},(_,i)=>trade("XAU",i,-100))};
 assert.equal(originalPortfolioLossDefense(irrelevant,now).netUSDT,-30);
});
test("do not cap a recovered portfolio, even with many verified historical losses",()=>{
 const source=losing();
 for(const book of Object.values(source.paper)){
  book.trades=[...book.trades,...Array.from({length:3},(_,i)=>trade(book.trades[0].coin,i+8,4))];
 }
 const r=originalPortfolioLossDefense(source,now);
 assert.equal(r.active,false);assert.equal(r.verifiedExits,45);
 assert.equal(r.netUSDT,30);
 assert.equal(r.reason,"PORTFOLIO_DRAWDOWN_THRESHOLD_NOT_MET");
});
test("never increase the risk of an already conservative profile",()=>{
 const state=losing();
 const low={...state.coins.LINK,riskPct:.10,maxExposurePct:4};
 const p=effectiveOriginalPaperRisk(state.paper.LINK,low,state,now);
 assert.equal(p.profile.riskPct,.1);assert.equal(p.profile.maxExposurePct,4);
});
test("three verified coin losses and portfolio cap are combined, never bypassed",()=>{
 const state=losing();
 const b=state.paper.LINK;
 b.trades=[trade("LINK",12),trade("LINK",10),trade("LINK",8)];
 const result=effectiveOriginalPaperRisk(b,state.coins.LINK,state,now);
 assert.equal(result.profile.riskPct,.25);
 assert.equal(result.profile.maxExposurePct,7.5);
 assert.equal(result.portfolioActive,true);
 assert.equal(result.verifiedLosses,3);
});

test("portfolio status is visible on the Trading Terminal without modifying stored settings",async()=>{
 const src=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
 assert.match(src,/portfolioDefense=model\.originalPortfolioLossDefense/);
 assert.match(src,/NEW ENTRY RISK CAPPED/);
 assert.match(src,/model\.originalPortfolioLossDefense=data\.originalPortfolioLossDefense/);
 assert.match(src,/model\.originalPortfolioLossDefense=latest\.originalPortfolioLossDefense/);
 const server=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.match(server,/ORIGINAL_PORTFOLIO_DEFENSE_AUDIT/);
 assert.match(server,/portfolioDefensiveRiskActive:effective\.portfolioActive/);
});

test("broad verified portfolio PnL loss activates protection even with 60.3% losing exits",()=>{
 const state=losing();
 for(const coin of names)state.paper[coin].trades=[];
 for(let i=0;i<63;i++){
  const coin=names[i%names.length];
  // 38 negative, 25 positive: 60.3% loss count; net -23.75 USDT.
  const net=i<38?-2:2.09;
  state.paper[coin].trades.push(trade(coin,i,net));
 }
 const x=originalPortfolioLossDefense(state,now);
 assert.equal(x.verifiedExits,63);
 assert.equal(x.distinctCoins,5);
 assert.equal(x.losses,38);
 assert.equal(x.netUSDT,-23.75);
 assert.equal(x.lossRate,.603);
 assert.equal(x.active,true);
 assert.equal(x.criticalActive,false);
 assert.equal(x.entryLimits.minNetReferenceR,1.20);
 assert.equal(x.lossCountRatioIsDiagnosticOnly,true);
 const risk=effectiveOriginalPaperRisk(state.paper.LINK,state.coins.LINK,state,now);
 assert.equal(risk.profile.riskPct,0.25);
 assert.equal(risk.profile.maxExposurePct,7.5);
 assert.equal(risk.entryLimits.minNetReferenceR,1.20);
});
