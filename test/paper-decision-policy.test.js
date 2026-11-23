import test from "node:test";
import assert from "node:assert/strict";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {paperEngineAdmission} from "../src/paper-admission.js";
import {evaluatePaperEntryQuality} from "../src/entry-quality.js";
import {applySpotPaperEntry} from "../src/spot-paper-entry.js";
import {ForwardChallengerStore} from "../src/challenger-engine.js";
import {originalLossRiskProfile} from "../src/original-loss-risk-guard.js";

const now=Date.UTC(2026,10,17,20),hour=3600000;
const quote=(coin,bid=100,ask=100.1)=>({coin,symbol:coin+"USDT",bid,ask,bidQty:100,
 askQty:100,spreadBps:(ask-bid)/((ask+bid)/2)*10000,receivedAt:now});
const signalBook=(coin)=>({coin,timeframe:"1h",realizedEquity:1000,
 pendingSignal:1,pendingSignalTime:now-hour,pendingSignalAtr:1,
 position:null,trades:[],events:[]});

test("five open positions block ONLY new entries in that engine; old archives ignored",()=>{
 const position={side:1,entry:100,stop:99};
 const books=Object.fromEntries(["BTC","ETH","SOL","BNB","LINK","SUI","NIGHT"]
   .map(coin=>[coin,{position}]));
 const untouched=structuredClone(books);
 const result=paperEngineAdmission(books);
 assert.equal(result.allowed,false);
 assert.equal(result.openCount,5);
 assert.equal(result.reason,"ENGINE_POSITION_CAP_REACHED");
 assert.deepEqual(books,untouched);
 books.LINK.position=null;
 assert.equal(paperEngineAdmission(books).allowed,true);
 assert.equal(paperEngineAdmission(undefined).allowed,false);
});
test("positive predicted gain is not sufficient unless net reference >= stop risk",()=>{
 const q=evaluatePaperEntryQuality({side:1,entry:100,qty:1,entryFee:.1,
  referenceDistance:1.3,plannedStopLossAtEntryUSDT:2,feeBps:10,
  slippageBps:5,referenceKind:"FIXED_TARGET"});
 assert.ok(q.modeledNetRewardUSDT>0);
 assert.ok(q.referenceRewardRisk<1);
 assert.equal(q.eligible,false);
 assert.equal(q.reason,"NET_REFERENCE_REWARD_BELOW_STOP_RISK");
 const original=signalBook("BTC"),profile={
  coin:"BTC",timeframe:"1h",riskPct:.75,maxExposurePct:15,
  stopAtr:1.8,targetAtr:1,exitMode:"fixed",maxHoldingBars:32};
 const attempt=applySpotPaperEntry(original,quote("BTC"),profile,
  {feeBps:10,slippageBps:5},now);
 assert.equal(attempt.changed,false);
 assert.equal(attempt.reason,"NET_REFERENCE_REWARD_BELOW_STOP_RISK");
 assert.equal(original.position,null);
});
test("Original capacity checked at quote preview, serialized insert and status",async()=>{
 const source=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.match(source,/preCapacity=paperEngineAdmission\(store\.state\.paper,\{/);
 assert.match(source,/const admission=paperEngineAdmission\(state\.paper,\{/);
 assert.match(source,/if\(!admission\.allowed\)return null/);
 assert.match(source,/originalEntryCapacity:paperEngineAdmission\(st\.paper\)/);
});
test("Challenger cap does not stop exits or mix with Original ledgers",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"trade-admission-"));
 try{
  const store=await new ForwardChallengerStore(dir).init();
  for(const coin of ["ETH","SOL","BNB","LINK","AVAX"]){
   await store.updateCoin(coin,item=>{
    item.book={...signalBook(coin),timeframe:item.profile.timeframe,
     position:{side:1,entry:100,entryFee:0.1,qty:0.1,
      entryTime:now-hour,entryBarTime:now-hour,stop:99,target:104,
      riskDistance:1,exitMode:"fixed"}};
    return {changed:true};
   });
  }
  await store.updateCoin("BTC",item=>{
   item.book={...signalBook("BTC"),timeframe:item.profile.timeframe};
   return {changed:true};
  });
  assert.equal(store.entryCapacity().openCount,5);
  const blocked=await store.observedQuote("BTC",quote("BTC"),{},now);
  assert.equal(blocked.changed,false);
  assert.equal(blocked.reason,"ENGINE_POSITION_CAP_REACHED");
  assert.equal(store.snapshot().openCount,5);
  const stop=await store.observedQuote("ETH",quote("ETH",97,97.1),{},now);
  assert.equal(stop.kind,"EXIT");
  assert.equal(store.entryCapacity().openCount,4);
  assert.equal(store.snapshot().coins.ETH.open,null);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("Challenger entry risk inherits three-verified-loss defensive size, without resetting trade history",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"trade-risk-"));
 try{
  const store=await new ForwardChallengerStore(dir).init();
  await store.updateCoin("BTC",item=>{
   item.book={...signalBook("BTC"),timeframe:item.profile.timeframe,
    trades:[180000,120000,60000].map(delta=>({
     coin:"BTC",side:"LONG",entryTime:new Date(now-delta-hour).toISOString(),
     exitTime:new Date(now-delta).toISOString(),netPnl:-1,
     entryExecutionSource:"OBSERVED_SPOT_BOOK",
     executionSource:"BINANCE_SPOT_BEST_BID_ASK"}))};
   return {changed:true};
  });
  const book=store.state.coins.BTC.book,before=structuredClone(book);
  const risk=originalLossRiskProfile(book,store.state.coins.BTC.profile,now);
  assert.equal(risk.verifiedLosses,3);
  assert.ok(risk.profile.riskPct<=.25);
  assert.ok(risk.profile.maxExposurePct<=7.5);
  assert.deepEqual(book,before);
  assert.equal(store.snapshot(now).coins.BTC.effectiveNextEntryRiskPct,risk.profile.riskPct);
 }finally{await rm(dir,{recursive:true,force:true});}
});
