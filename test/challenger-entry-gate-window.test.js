import test from "node:test";
import assert from "node:assert/strict";
import {ForwardChallengerStore} from "../src/challenger-engine.js";
import {defaultCoinConfig,INTERVAL_MS} from "../src/config.js";
import {readFile} from "node:fs/promises";

const now=Date.parse("2026-11-15T15:00:00.000Z");
const interval=INTERVAL_MS["30m"];
const signalAt=now-interval-5*60000;
const profile={...defaultCoinConfig("SHIB"),timeframe:"30m"};
const pending={coin:"SHIB",timeframe:"30m",pendingSignal:1,pendingSignalTime:signalAt,
 pendingSignalAtr:0.00001,position:null};

test("a SHIB quote gate is observed only during the signal's executable next-bar window",()=>{
 const s=new ForwardChallengerStore("/tmp/no-io-challenger-test");
 assert.equal(s.recordEntryGate("SHIB",pending,profile,"SPREAD_TOO_WIDE",signalAt+interval-1),false);
 assert.equal(s.recordEntryGate("SHIB",pending,profile,"SPREAD_TOO_WIDE",now),true);
 assert.equal(s.recordEntryGate("SHIB",pending,profile,"SPREAD_TOO_WIDE",now+500),false);
 assert.equal(s.recordEntryGate("SHIB",pending,profile,"INSUFFICIENT_TOP_OF_BOOK_DEPTH",now+500),true);
 assert.equal(s.recordEntryGate("SHIB",pending,profile,"SPREAD_TOO_WIDE",now+11000),true);
 assert.equal(s.recordEntryGate("SHIB",pending,profile,"SIGNAL_EXPIRED",signalAt+2*interval),false);
 const observed=s.entryGateWindows.get("SHIB");
 assert.equal(observed.length,1);
 assert.equal(observed[0].samples,3);
 assert.equal(observed[0].reasonSamples.SPREAD_TOO_WIDE,2);
 assert.equal(observed[0].reasonSamples.INSUFFICIENT_TOP_OF_BOOK_DEPTH,1);
 assert.equal(observed[0].reasonSamples.SIGNAL_EXPIRED,undefined);
 assert.equal(s.state,null,"No initialization or saving of paper data");
});
test("preexisting positions and books without confirmed signals are never recorded as missed entries",()=>{
 const s=new ForwardChallengerStore("/tmp/no-io-challenger-test");
 assert.equal(s.recordEntryGate("SHIB",{...pending,pendingSignal:0},profile,"NO_FRESH_SPOT_QUOTE",now),false);
 assert.equal(s.recordEntryGate("SHIB",{...pending,pendingSignalTime:null},profile,"NO_FRESH_SPOT_QUOTE",now),false);
 assert.equal(s.recordEntryGate("SHIB",pending,profile,"SPREAD_TOO_WIDE",now),true);
 assert.equal(s.entryGateWindows.get("SHIB")[0].samples,1);
});
test("per-coin gate observations are bounded to 6 independent signal windows",()=>{
 const s=new ForwardChallengerStore("/tmp/no-io-challenger-test");
 for(let i=0;i<12;i++){
  const observedAt=now+i*interval*2;
  const book={...pending,pendingSignalTime:observedAt-interval-1000};
  assert.equal(s.recordEntryGate("SHIB",book,profile,"NO_FRESH_SPOT_QUOTE",observedAt),true);
 }
 assert.equal(s.entryGateWindows.get("SHIB").length,6);
 assert.equal(s.entryGateWindows.get("SHIB")[0].samples,1);
 assert.equal(s.entryGateWindows.has("BTC"),false);
});
test("same engine snapshot exposes only ephemeral gate information, not modified strategy or fills",async()=>{
 const source=await readFile(new URL("../src/challenger-engine.js",import.meta.url),"utf8");
 assert.match(source,/recentEntryGateWindows:this\.entryGateWindows\.get\(coin\)\?\?\[\]/);
 assert.match(source,/recordEntryGate\(coin,book,item\.profile,/);
 assert.match(source,/ENTRY_GATE_ELIGIBLE/);
 assert.doesNotMatch(source,/\.updateCoin\(coin,.*recordEntryGate/);
});
