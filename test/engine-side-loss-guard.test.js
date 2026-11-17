import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {engineSideLossEvidence,engineEntryRiskProfile,engineSideRiskReport} from "../src/engine-side-loss-guard.js";
import {applySpotPaperEntry} from "../src/spot-paper-entry.js";
import {rankPaperQuoteEntries} from "../src/paper-entry-ranking.js";
const now=Date.UTC(2026,10,18,4),hour=3600000;
const profile={coin:"AVAX",timeframe:"1h",strategy:"trend_pullback",direction:"normal",exitMode:"fixed",
 riskPct:0.75,maxExposurePct:15,stopAtr:1.8,targetAtr:4,trailActivateR:1.5};
function trade(coin,side,netPnl,minutesAgo=40,extra={}){
 const exit=now-minutesAgo*60000;
 return {coin,side,netPnl,entryTime:new Date(exit-30*60000).toISOString(),
  exitTime:new Date(exit).toISOString(),
  entryExecutionSource:"OBSERVED_SPOT_BOOK",
  executionSource:"BINANCE_SPOT_BEST_BID_ASK",...extra};
}
function recent(){
 return {BTC:{trades:[trade("BTC","LONG",-2,10),trade("BTC","SHORT",2,8)]},
 ETH:{trades:[trade("ETH","LONG",-1,15),trade("ETH","LONG",3,50)]},
 SOL:{trades:[trade("SOL","LONG",-1.2,20),trade("SOL","LONG",-0.9,25)]},
 AVAX:{trades:[],coin:"AVAX",timeframe:"1h",
  position:null,pendingSignal:1,pendingSignalTime:now-hour,pendingSignalAtr:1,
  realizedEquity:1000,events:[]}};
}
const costs={feeBps:10,slippageBps:5};
function quote(){return {coin:"AVAX",symbol:"AVAXUSDT",bid:100,ask:100.1,
 bidQty:100,askQty:100,receivedAt:now,spreadBps:9.995};}
test("cross-coin verified LONG loss cluster cuts only NEW LONG risk, without cooldown",()=>{
 const books=recent(),unchanged=structuredClone(books);
 const proof=engineSideLossEvidence(books,"LONG",now);
 assert.equal(proof.active,true);
 assert.equal(proof.verifiedExits,5);
 assert.equal(proof.losses,4);
 assert.equal(proof.distinctCoins,3);
 assert.equal(engineSideLossEvidence(books,-1,now).active,false);
 const low=engineEntryRiskProfile(books,"AVAX",profile,now);
 assert.equal(low.engineLossCluster.active,true);
 assert.equal(low.profile.riskPct,0.2);
 assert.equal(low.profile.maxExposurePct,5);
 assert.equal(low.active,true);
 const raw=applySpotPaperEntry(books.AVAX,quote(),profile,costs,now);
 const changed=applySpotPaperEntry(books.AVAX,quote(),low.profile,costs,now);
 assert.equal(changed.changed,true);
 assert.equal(raw.changed,true);
 assert.ok(changed.notional<raw.notional);
 assert.ok(changed.riskBudgetUSDT<raw.riskBudgetUSDT);
 assert.equal(changed.position.side,1);
 assert.equal(changed.position.exitMode,"fixed");
 assert.deepEqual(books,unchanged,"no ledger mutation by gate, ranking or preview");
 books.AVAX.pendingSignal=-1;
 const short=engineEntryRiskProfile(books,"AVAX",profile,now);
 assert.equal(short.engineLossCluster.active,false);
 assert.equal(short.profile.riskPct,0.75);
});
test("cross-coin guard never mines older, unverified or duplicate exits for a winning rule",()=>{
 const books=recent();
 const baseline=engineSideLossEvidence(books,1,now);
 assert.equal(baseline.active,true);
 books.BTC.trades.unshift(trade("BTC","LONG",null,2));
 assert.equal(engineSideLossEvidence(books,1,now).active,false,
  "latest unpriced exit must prevent apparent 4/5 losing streak");
 books.BTC.trades.shift();
 books.BTC.trades[0].entryExecutionSource="LEGACY_OR_UNVERIFIED_ENTRY";
 assert.equal(engineSideLossEvidence(books,1,now).active,false);
 books.BTC.trades[0].entryExecutionSource="OBSERVED_SPOT_BOOK";
 books.ETH.trades.push({...books.ETH.trades[0]});
 assert.equal(engineSideLossEvidence(books,1,now).active,false);
 books.ETH.trades.pop();
 books.SOL.trades[0].exitTime=new Date(now-13*hour).toISOString();
 assert.equal(engineSideLossEvidence(books,1,now).active,false,
  "no reaching across 12-hour boundary to manufacture a cluster");
});
test("fail open for separate engines, mixed directions, fewer than three coins and archives",()=>{
 const books=recent();
 const onlyOneCoin={BTC:{trades:[
  trade("BTC","LONG",-1,5),trade("BTC","LONG",-1,10),trade("BTC","LONG",-1,15),
  trade("BTC","LONG",-1,20),trade("BTC","LONG",-1,25)]}};
 assert.equal(engineSideLossEvidence(onlyOneCoin,1,now).active,false);
 const originals=engineSideRiskReport(books,now);
 const challengers=engineSideRiskReport({ETH:{trades:[trade("ETH","SHORT",-2,3)]}},now);
 assert.equal(originals.long.active,true);
 assert.equal(originals.short.active,false);
 assert.equal(challengers.long.active,false);
 assert.equal(challengers.short.active,false);
 assert.equal(originals.paperOnly,true);
 const archived={...books,SUI:{trades:[trade("SUI","LONG",-4,1)]},
  NIGHT:{trades:[trade("NIGHT","LONG",-3,2)]}};
 assert.deepEqual(engineSideLossEvidence(archived,1,now),engineSideLossEvidence(books,1,now));
});
test("ranked observed opportunities use exactly the same throttled risk and remain read-only",()=>{
 const books=recent(),before=structuredClone(books),p={...profile};
 const result=rankPaperQuoteEntries(["AVAX"],{
  books,profiles:{AVAX:p},quotes:new Map([["AVAX",quote()]]),costs,now
 });
 assert.equal(result.ready.length,1);
 assert.equal(result.ready[0].effectiveRiskPct,0.2);
 assert.equal(result.ready[0].crossCoinLossRiskReduced,true);
 assert.equal(result.paperOnly,true);
 assert.deepEqual(books,before);
});
test("production Original/Challenger preserve exits and revalidate risk inside queued writes",async()=>{
 const source=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 const challenger=await readFile(new URL("../src/challenger-engine.js",import.meta.url),"utf8");
 assert.match(source,/preRisk=engineEntryRiskProfile\(store\.state\.paper,coin,profile,preAt\)/);
 assert.match(source,/effective=engineEntryRiskProfile\(state\.paper,coin,liveProfile,liveAt\)/);
 assert.match(source,/const r=applySpotPaperEntry\(liveBook,q,effective\.profile,DEFAULT_COSTS,liveAt\)/);
 assert.match(source,/const pre=applySpotPaperExit\(current,q,DEFAULT_COSTS,Date\.now\(\)\)/);
 assert.match(challenger,/const risk=book\.position\?null:engineEntryRiskProfile/);
 assert.match(challenger,/const effective=before\.position\?null:engineEntryRiskProfile/);
 assert.match(challenger,/applySpotPaperExit\(before,quote,costs,now/);
 assert.match(source,/engineSideRisk:\{original:engineSideRiskReport\(st\.paper,when\)/);
});
