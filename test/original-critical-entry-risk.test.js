import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {defaultCoinConfig} from "../src/config.js";
import {originalPortfolioLossDefense,effectiveOriginalPaperRisk} from "../src/original-portfolio-loss-defense.js";
import {applySpotPaperEntry} from "../src/spot-paper-entry.js";
import {rankPaperQuoteEntries} from "../src/paper-entry-ranking.js";

const NOW=Date.UTC(2026,10,18,11,0),TF=1800000;
const COINS=["BTC","ETH","SOL","BNB","XRP","DOGE","ADA","LINK","AVAX","NEAR",
 "UNI","AAVE","TRX","LTC","BCH","XLM","HBAR","ETC","DOT","ATOM",
 "FIL","ICP","SHIB","OP","ARB","PEPE"];
const costs={feeBps:10,slippageBps:5};
function sampleState(){
 const coins=Object.fromEntries(COINS.map(coin=>[coin,{...defaultCoinConfig(coin),
  riskPct:.75,maxExposurePct:15,targetAtr:2.8,timeframe:"30m",enabled:true}]));
 const paper=Object.fromEntries(COINS.map((coin,j)=>[coin,{coin,capital:1000,
  realizedEquity:1000,position:null,pendingSignal:0,pendingSignalTime:null,
  pendingSignalAtr:null,trades:Array.from({length:4},(_,k)=>({
   side:k%2?"SHORT":"LONG",netPnl:j<22?-2.25:1.25,
   entryFee:.1,exitFee:.1,
   entryExecutionSource:"OBSERVED_SPOT_BOOK",
   executionSource:"BINANCE_SPOT_BEST_BID_ASK",
   exitTime:new Date(NOW-(j*4+k+1)*10000).toISOString()
  }))}]));
 return {coins,paper};
}
function pending(state,coin="BTC"){
 const b=state.paper[coin];b.pendingSignal=1;b.pendingSignalTime=NOW-TF-10000;
 b.pendingSignalAtr=1;
 return b;
}
const quote=coin=>({coin,symbol:coin+"USDT",bid:100,ask:100.1,
 askQty:100,bidQty:100,spreadBps:9.995,receivedAt:NOW});
test("100+ verified losses across 26 crypto coins activate critical .10% and 3% NEW-paper tier",()=>{
 const state=sampleState(),before=structuredClone(state);
 const d=originalPortfolioLossDefense(state,NOW);
 assert.equal(d.verifiedExits,104);
 assert.equal(d.distinctCoins,26);
 assert.equal(d.active,true);
 assert.equal(d.criticalActive,true);
 assert.equal(d.tier,"CRITICAL_DRAWDOWN");
 assert.equal(d.cap.riskPct,.10);
 assert.equal(d.cap.maxExposurePct,3);
 assert.equal(d.entryLimits.minNetReferenceR,1.35);
 const r=effectiveOriginalPaperRisk(state.paper.BTC,state.coins.BTC,state,NOW);
 assert.equal(r.portfolioCritical,true);
 assert.equal(r.profile.riskPct,.10);
 assert.equal(r.profile.maxExposurePct,3);
 assert.equal(r.entryLimits.minNetReferenceR,1.35);
 assert.deepEqual(state,before);
 assert.equal(d.realOrders,false);
});
test("critical tier reverts to ordinary cap as independent recent losses ease",()=>{
 const x=sampleState(),a=originalPortfolioLossDefense(x,NOW);
 assert.equal(a.criticalActive,true);
 // Not enough severe net losses; 88 losing trades remain but size of losses drops.
 for(const p of Object.values(x.paper))for(const t of p.trades)if(t.netPnl<0)t.netPnl=-.3;
 const r=originalPortfolioLossDefense(x,NOW);
 assert.equal(r.criticalActive,false);
 assert.equal(r.active,false);
 assert.equal(r.entryLimits.minNetReferenceR,undefined);
});
test("the LIVE Original paper entry enforces critical modeled net-R without affecting existing histories",()=>{
 const x=sampleState(),b=pending(x),p=x.coins.BTC;
 const effective=effectiveOriginalPaperRisk(b,p,x,NOW);
 const before=structuredClone(x);
 const q=quote("BTC");
 const normal=applySpotPaperEntry(b,q,p,costs,NOW);
 assert.equal(normal.changed,true,"ordinary 1R cost-aware entry is eligible");
 const limited=applySpotPaperEntry(b,q,effective.profile,costs,NOW,effective.entryLimits);
 assert.equal(limited.changed,false);
 assert.equal(limited.reason,"PORTFOLIO_DEFENSIVE_NET_R_FLOOR");
 assert.ok(limited.entryQuality.referenceRewardRisk>=1);
 assert.ok(limited.entryQuality.referenceRewardRisk<1.35);
 assert.deepEqual(x,before);
 const highReward=applySpotPaperEntry(b,q,{...effective.profile,targetAtr:5},costs,NOW,effective.entryLimits);
 assert.equal(highReward.changed,true);
 assert.ok(highReward.position.plannedStopLossAtEntryUSDT<=1000*.10/100+1e-8);
 assert.ok(highReward.position.entryQuality.referenceRewardRisk>=1.35);
 assert.equal(highReward.position.defensiveMinimumNetReferenceR,1.35);
 assert.equal(b.position,null);
});
test("read-only terminal ranking uses the exact same defense gate as serialized paper entry",()=>{
 const s=sampleState(),b=pending(s);
 const o={books:{BTC:b},profiles:{BTC:s.coins.BTC},
  quotes:new Map([["BTC",quote("BTC")]]),costs,now:NOW};
 const normal=rankPaperQuoteEntries(["BTC"],o);
 assert.equal(normal.ready.length,1);
 const gated=rankPaperQuoteEntries(["BTC"],{...o,riskResolver:(_coin,book,profile,at)=>
  effectiveOriginalPaperRisk(book,profile,s,at)});
 assert.equal(gated.ready.length,0);
 assert.equal(gated.blockedByReason.PORTFOLIO_DEFENSIVE_NET_R_FLOOR,1);
 assert.equal(b.position,null);
});
test("production has a consistent risk model at ranking, preview, and serialized save",async()=>{
 const source=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.match(source,/riskResolver:\(_coin,book,profile,at\)=>/);
 assert.match(source,/applySpotPaperEntry\(current,q,preRisk\.profile,DEFAULT_COSTS,preAt,preRisk\.entryLimits\)/);
 assert.match(source,/applySpotPaperEntry\(liveBook,q,effective\.profile,DEFAULT_COSTS,liveAt,effective\.entryLimits\)/);
 assert.match(source,/applySpotPaperEntry\(book,quote,risk\.profile,DEFAULT_COSTS,now,risk\.entryLimits\)/);
 assert.match(source,/portfolioCriticalDefense:opened\.portfolioCriticalDefense/);
});
