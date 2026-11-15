import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

const [app,html,server]=await Promise.all([
 "public/app.js","public/index.html","src/server.js"
].map(p=>readFile(new URL("../"+p,import.meta.url),"utf8")));

const start=app.indexOf("function renderOriginalScannerStatus(){");
const end=app.indexOf("function renderMonitor(){",start);
assert.ok(start>=0&&end>start,"Original scanner panel renderer must exist");
const source=app.slice(start,end)+"\nrenderOriginalScannerStatus()";
function render(coin,model){
 const target={innerHTML:"",textContent:""};
 runInNewContext(source,{coin,model,el:()=>target,Date,Number,Array,
  html:s=>String(s??"").replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]))
 });
 return target.innerHTML||target.textContent;
}
const timestamp=new Date().toISOString();
const specimen=(code,open,coin="BTC")=>({
 signalFrequency:{at:timestamp,rows:[{coin,kind:"SPOT",engines:[{
  engine:"baseline",code,open,savedSignals7d:13,savedEntries7d:6,
  strategy:"trend_pullback",timeframe:"30m",scannedAt:timestamp,
  processedAt:timestamp,eventsAtCapacity:false}]}]},
 paper:{[coin]:{open,tradeCount:7}}
});
test("Original user status explains saved open positions instead of claiming no trades",()=>{
 const page=render("BTC",specimen("ALREADY_OPEN",true));
 assert.match(page,/BTC · ORIGINAL TRADE ACTIVITY/);
 assert.match(page,/OPEN POSITION · NO SECOND ORIGINAL ENTRY/);
 assert.match(page,/SAVED ENTRIES · 7D/);
 assert.match(page,/>6<\/strong>/);
 assert.match(page,/CLOSED TRADES · TOTAL/);
 assert.match(page,/>7<\/strong>/);
 assert.match(page,/One Original position per coin/);
});
test("Original inactive coin explicitly explains awaiting signal and preserves real counts",()=>{
 const page=render("DOGE",specimen("OBSERVED_SIGNAL_ACTIVITY",false,"DOGE"));
 assert.match(page,/DOGE · ORIGINAL TRADE ACTIVITY/);
 assert.match(page,/NO OPEN POSITION · AWAITING NEW SIGNAL/);
 assert.match(page,/timely bid\/ask quote/);
 assert.doesNotMatch(page,/ORIGINAL ENGINE DISABLED/);
});
test("old SUI Original trades are not exposed or restarted by the status panel",()=>{
 const page=render("SUI",specimen("ALREADY_OPEN",true,"SUI"));
 assert.match(page,/Old SUI Original is archived/);
 assert.doesNotMatch(page,/SAVED ENTRIES · 7D/);
});
test("expired scanner audit is not misreported as zero entries or healthy scanner",()=>{
 const d=specimen("ALREADY_OPEN",true);
 d.signalFrequency.at=new Date(Date.now()-180000).toISOString();
 const page=render("BTC",d);
 assert.match(page,/AUDIT UNAVAILABLE OR OLD/);
 assert.match(page,/not verified from a recent saved audit/);
 assert.doesNotMatch(page,/NO OPEN POSITION · AWAITING NEW SIGNAL/);
});
test("UI and read-only Railway diagnostic summaries use active engines not archived SUI",()=>{
 assert.match(html,/id="chartOriginalScanner"/);
 assert.match(app,/renderEssentialCoinLedger\(\);renderOriginalScannerStatus\(\);/);
 assert.match(server,/paperPortfolioSnapshot\(visibleBaseline\(\)\)/);
 assert.match(server,/buildForwardLossDiagnostics\(visibleBaseline\(\),visibleChallengers\(\)\)/);
 assert.match(server,/buildPaperSystemAudit\(visibleBaseline\(\),visibleChallengers\(\)\)/);
 assert.doesNotMatch(server,/paperPortfolioSnapshot\(store\.state\)/);
});

test("numeric Original quote-gate samples explain why a new paper entry did not save",()=>{
 const now=Date.now(),coin="DOGE",d=specimen("SIGNAL_PENDING",false,coin);
 d.pendingEntryGates=[{coin,gate:"SPREAD_TOO_WIDE",quoteAgeMs:170,
  expiresAt:now+600000}];
 d.originalEntryGateObservations={
  mode:"READ_ONLY_ORIGINAL_ENTRY_GATE_OBSERVATIONS",ephemeral:true,
  rows:[{coin,windows:[{signalAt:now-1800000,side:"SHORT",
   lastSampleAt:now-5000,samples:6,savedEntryAt:null,
   reasonSamples:{SPREAD_TOO_WIDE:4,NO_FRESH_SPOT_QUOTE:2}}]}]};
 const page=render(coin,d);
 assert.match(page,/WAITING FOR VERIFIED NEXT-BAR QUOTE/);
 assert.match(page,/RIGHT NOW \/ PENDING SIGNAL/);
 assert.match(page,/SPREAD TOO WIDE × 4/);
 assert.match(page,/QUOTE TOO OLD × 2/);
 assert.match(page,/6 sampled quote checks/);
 assert.match(page,/checks since deployment/);
 assert.match(page,/NOT separate missed trades/);
 assert.doesNotMatch(page,/NOT VERIFIED · NOT VERIFIED/);
 assert.doesNotMatch(page,/NaN|Invalid Date/);
});

test("coin-ledger JavaScript resolves correctly through authenticated /desk static proxy",()=>{
 assert.match(html,/<script src="\/coin-ledger\.js" defer><\/script>/);
 assert.doesNotMatch(html,/src="coin-ledger\.js"/,
  "relative /desk/coin-ledger.js bypassed the login gateway asset rewrite");
});
