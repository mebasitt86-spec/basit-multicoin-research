import test from "node:test";
import assert from "node:assert/strict";
import {evaluatePaperEntryQuality} from "../src/entry-quality.js";
import {applySpotPaperEntry} from "../src/spot-paper-entry.js";

const at=Date.UTC(2026,10,13,15,30,0),step=30*60*1000;
const book=(side=1,atr=1)=>({coin:"BTC",timeframe:"30m",capital:1000,realizedEquity:1000,
  position:null,pendingSignal:side,pendingSignalTime:at-step,pendingSignalAtr:atr,trades:[],events:[]});
const profile=(exitMode="fixed")=>({coin:"BTC",timeframe:"30m",riskPct:.75,maxExposurePct:15,
  stopAtr:1.8,targetAtr:2.8,maxHoldingBars:32,exitMode,trailAtr:2.2,trailActivateR:1.5});
const quote=()=>({coin:"BTC",symbol:"BTCUSDT",bid:100,ask:100.1,
  bidQty:100,askQty:100,spreadBps:10,receivedAt:at+500});
test("structural fee-aware quality does not assume a positive reference is a proven edge",()=>{
 const s=evaluatePaperEntryQuality({side:1,entry:100,qty:1,entryFee:.10,
   referenceDistance:3,plannedStopLossAtEntryUSDT:2,feeBps:10,slippageBps:5,
   referenceKind:"FIXED_TARGET"});
 assert.equal(s.eligible,true);
 assert.ok(s.referenceRewardRisk>1);
 assert.match(s.disclaimer,/not an expected win probability/);
 const no=evaluatePaperEntryQuality({side:1,entry:100,qty:1,entryFee:.1,
   referenceDistance:.05,plannedStopLossAtEntryUSDT:1,feeBps:10,slippageBps:5,
   referenceKind:"FIXED_TARGET"});
 assert.equal(no.eligible,false);assert.equal(no.reason,"MODELED_COSTS_EXCEED_REFERENCE_REWARD");
 const invalid=evaluatePaperEntryQuality({side:-1,entry:100,qty:1,entryFee:.1,
   referenceDistance:101,plannedStopLossAtEntryUSDT:1,feeBps:10,slippageBps:5,
   referenceKind:"FIXED_TARGET"});
 assert.equal(invalid.reason,"UNREACHABLE_REFERENCE_PRICE");
});
test("fresh long and short only open if plausible reference beats assumed costs",()=>{
 for(const side of [-1,1]){
  const good=applySpotPaperEntry(book(side),quote(),profile(),{},at+500);
  assert.equal(good.changed,true,good.reason);
  assert.equal(good.position.entryQuality.referenceKind,"FIXED_TARGET");
  assert.ok(good.position.entryQuality.modeledNetRewardUSDT>0);
  const bad=applySpotPaperEntry(book(side,.01),quote(),profile(),{},at+500);
  assert.equal(bad.changed,false);
  assert.equal(bad.reason,"MODELED_COSTS_EXCEED_REFERENCE_REWARD");
  assert.equal(bad.book.trades.length,0);
 }
});
test("ATR trailing is assessed at arming reference, NEVER labeled a take-profit",()=>{
 const r=applySpotPaperEntry(book(1),quote(),profile("atr_trail"),{},at+500);
 assert.equal(r.changed,true);
 assert.equal(r.position.entryQuality.referenceKind,"TRAIL_ARMING_REFERENCE");
 assert.equal(r.position.exitMode,"atr_trail");
 assert.equal(r.position.entryQuality.modelIncludesExitFee,true);
 assert.equal(r.book.events.at(-1).referenceKind,"TRAIL_ARMING_REFERENCE");
});
