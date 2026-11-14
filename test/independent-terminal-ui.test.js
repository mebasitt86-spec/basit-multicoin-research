import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {runInNewContext} from "node:vm";

const app=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
const html=await readFile(new URL("../public/index.html",import.meta.url),"utf8");
const begin=app.indexOf("function dedicatedPaperTerminal(now=Date.now()){");
const end=app.indexOf("\nfunction renderMonitor(){",begin);
assert.ok(begin>=0&&end>begin,"Independent paper account display helper must exist");
const helper=app.slice(begin,end);
const now=Date.UTC(2026,10,14,12,30,0);
const isFreshObservedTime=(input,clock,maxAgeMs=45000)=>{
 const at=typeof input==="number"?input:Date.parse(input??"");
 return Number.isFinite(at)&&at<=clock&&clock-at>=0&&clock-at<=maxAgeMs;
};
const paperAlertTimestamp=value=>{
 const at=typeof value==="number"?value:Date.parse(value??"");
 return Number.isSafeInteger(at)&&at>0?at:null;
};
const read=(model,clock=now)=>runInNewContext(helper+
 "\ndedicatedPaperTerminal(clock)",{model,clock,Date,isFreshObservedTime,paperAlertTimestamp});

test("SUI and NIGHT independent forward paper positions appear in terminal without importing legacy trades",()=>{
 const t=new Date(now-300).toISOString();
 const model={
  suiFactorCanary:{enabled:true,open:null,performance:{trades:2},
   lastExits:[{side:"SHORT",entryTime:new Date(now-10000).toISOString(),
    exitTime:t,entryPrice:0.9,exitPrice:0.91,netPnl:-0.23,reason:"STOP"}],
   pendingSignal:"LONG",pendingSignalTime:now-4*3600000,
   lastQuoteGate:{at:t,reason:"SPREAD_TOO_WIDE"},realizedEquityUSDT:999.7},
  nightFactorPaper:{enabled:true,realizedEquityUSDT:1000.8,
   performance:{trades:1},open:{side:"LONG",entryTime:now-5000,
     entry:0.047,stop:0.045,qty:1000,trailActive:true},
   mark:{status:"FRESH_EXECUTABLE_SIDE_ESTIMATE",topBookSufficient:true,
    quoteAgeMs:150,asOf:t,estimatedNetPnlUSDT:0.18,
    referencePrice:0.048},lastExits:[{side:"LONG",entryTime:now-100000,
    exitTime:new Date(now-80000).toISOString(),entryPrice:0.045,
    exitPrice:0.047,netPnl:0.80,reason:"TRAIL_STOP"}]},
  marketQuotes:{quotes:{SUI:{fresh:true,receivedAt:now-300,ageMs:300}}}
 };
 const input=JSON.stringify(model),out=read(model);
 assert.equal(out.positions.length,1);
 assert.equal(out.positions[0].engine,"night_volume_4h");
 assert.equal(out.positions[0].coin,"NIGHT");
 assert.equal(out.positions[0].netUnrealizedUSDT,0.18);
 assert.equal(out.positions[0].notionalUSDT,47);
 assert.equal(out.positions[0].trailArmed,true);
 assert.equal(out.accounts.length,2);
 assert.equal(out.accounts.find(x=>x.coin==="NIGHT").realizedEquity,1000.8);
 assert.equal(out.accounts.find(x=>x.coin==="SUI").count,2);
 assert.equal(out.exits.length,2);
 assert.deepEqual([...out.exits.map(t=>t.coin)].sort(),["NIGHT","SUI"]);
 assert.equal(out.exits.find(t=>t.coin==="NIGHT").exitPrice,0.047);
 assert.equal(out.setups.length,1);
 assert.equal(out.setups[0].coin,"SUI");
 assert.equal(out.setups[0].gate,"SPREAD_TOO_WIDE");
 assert.equal(out.setups[0].eligibleAt,now);
 assert.equal(out.setups[0].expiresAt,now+4*3600000);
 assert.equal(JSON.stringify(model),input,"Rendering must not change production/saved books");
});

test("stale, shallow and missing independent PAPER quotes never become a verified PnL",()=>{
 const base={enabled:true,realizedEquityUSDT:1000,performance:{trades:0},
  open:{side:"LONG",entryTime:now-5000,entry:0.05,stop:0.047,qty:1000},
  mark:{status:"FRESH_EXECUTABLE_SIDE_ESTIMATE",
   topBookSufficient:true,quoteAgeMs:100,asOf:new Date(now-100).toISOString(),
   estimatedNetPnlUSDT:1.54,referencePrice:0.051}};
 const snap=mark=>read({nightFactorPaper:{...base,mark}}).positions[0];
 const ok=snap(base.mark);assert.equal(ok.netUnrealizedUSDT,1.54);
 const old=snap({...base.mark,asOf:new Date(now-9000).toISOString()});
 assert.equal(old.netUnrealizedUSDT,null);
 assert.equal(old.markStatus,"EXPIRED_MARK_SNAPSHOT");
 const shallow=snap({...base.mark,topBookSufficient:false,
   status:"INSUFFICIENT_TOP_BOOK_DEPTH",estimatedNetPnlUSDT:null});
 assert.equal(shallow.netUnrealizedUSDT,null);
 assert.equal(shallow.markStatus,"INSUFFICIENT_TOP_BOOK_DEPTH");
 const unknown=snap({status:"QUOTE_SYMBOL_MISMATCH_OR_MISSING"});
 assert.equal(unknown.netUnrealizedUSDT,null);
});

test("main Trading Terminal has separate SUI/NIGHT engine filters and truthful account count accounting",()=>{
 assert.match(html,/option value="sui_volume_4h"/);
 assert.match(html,/option value="night_volume_4h"/);
 assert.match(app,/\.\.\.dedicated\.positions/);
 assert.match(app,/\.\.\.dedicated\.exits/);
 assert.match(app,/const mismatch=Number\.isFinite\(independentBaseOpen\)/);
 assert.match(app,/dedicated\.accounts\.map/);
 assert.match(app,/const gates=\[\.\.\.\(model\?\.pendingEntryGates\?\?\[\]\),\.\.\.dedicatedPaperTerminal\(\)\.setups\]/);
 assert.doesNotMatch(helper,/\.\.\.\(.*historicalBacktest/);
});
