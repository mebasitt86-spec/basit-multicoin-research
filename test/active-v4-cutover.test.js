import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {activeRegimeV4Signals} from "../src/active-regime-v4-signals.js";
import {ActiveRegimeV4Paper,ACTIVE_V4_COINS,ACTIVE_V4_EXPANSION_COINS,v4ExpansionSignalAllowed} from "../src/active-regime-v4-paper.js";
import {archivePriorPaperStrategies} from "../src/active-v4-archive.js";
const now=Date.UTC(2026,10,24,9,0);
const bars=(count=240)=>Array.from({length:count},(_,i)=>{
 const close=100+.065*i+Math.sin(i/6)*1.1;
 return {time:now-count*1800000+i*1800000,
  open:close-.12,high:close+.42,low:close-.43,close,
  volume:300+Math.sin(i/9)*60};});
test("V4 signal calculation is prefix-stable, closed-bar only, no future leak",()=>{
 const data=bars(),saved=JSON.stringify(data);
 const full=activeRegimeV4Signals(data);
 assert.equal(full.signals.length,data.length);
 assert.equal(full.policies.length,data.length);
 assert.equal(full.noLookahead,true);
 assert.equal(full.liquidityIsOHLCProxy,true);
 for(let n=170;n<=data.length;n+=5){
  const prefix=activeRegimeV4Signals(data.slice(0,n));
  assert.deepEqual(prefix.signals,full.signals.slice(0,n));
  assert.deepEqual(prefix.policies,full.policies.slice(0,n));
 }
 assert.ok(full.signals.every(v=>[-1,0,1].includes(v)));
 assert.deepEqual(JSON.stringify(data),saved);
});
test("V4 scans only newest closed 30m candle, creates no retrospective entries or PnL",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v4-paper-"));
 try{
  const pilot=await new ActiveRegimeV4Paper(dir).init();
  assert.equal(ACTIVE_V4_COINS.length,32);
  assert.equal(pilot.snapshot(now).coinsConfigured,32);
  assert.equal(pilot.snapshot(now).closedTradesRetained,0);
  assert.equal(pilot.state.profiles.NIGHT.enabled,true);
  assert.equal(pilot.state.profiles.LINK.riskPct,.15);
  for(const coin of ACTIVE_V4_EXPANSION_COINS){
   assert.equal(pilot.state.profiles[coin].riskPct,.075);
   assert.equal(pilot.state.profiles[coin].maxExposurePct,2.5);
   assert.equal(pilot.state.profiles[coin].entryCohort,"V4_EXPANSION_TREND_SHORT_2R_PILOT");
   assert.equal(pilot.state.profiles[coin].targetR,2);
   assert.equal(pilot.state.books[coin],null);
  }
  const data=bars();
  const out=await pilot.scan("BTC",data,{},now);
  assert.equal(out.changed,true);
  const book=pilot.state.books.BTC;
  assert.equal(book.lastProcessedTime,data.at(-1).time);
  assert.equal(book.trades.length,0);
  assert.equal(book.position,null);
  const history=pilot.coinHistory("BTC");
  assert.equal(history.oldRecordsIncluded,false);
  assert.equal(history.retainedClosed,0);
  assert.equal(history.initialCapitalUSDT,1000);
  assert.equal((await pilot.scan("BTC",data,{},now)).changed,false);
  const restored=await new ActiveRegimeV4Paper(dir).init();
  assert.equal(restored.snapshot(now).coinsInitialized,1);
  assert.equal(restored.coinHistory("BTC").trades.length,0);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("V4 cannot open on stale quote or without new completed candle",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v4-quote-"));
 try{
  const pilot=await new ActiveRegimeV4Paper(dir).init();
  let result=await pilot.observedQuote("BTC",{coin:"BTC",symbol:"BTCUSDT"}, {},now);
  assert.equal(result.changed,false);
  assert.equal(result.reason,"WAITING_FOR_NEW_V4_CANDLE");
  await pilot.scan("BTC",bars(),{},now);
  result=await pilot.observedQuote("BTC",{coin:"BTC",symbol:"BTCUSDT",
   bid:100,ask:100.01,bidQty:50,askQty:50,spreadBps:1,
   receivedAt:now-5000},{},now);
  assert.equal(result.changed,false);
  assert.equal(pilot.coinHistory("BTC").trades.length,0);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("one-time archive leaves source files byte-for-byte unchanged and verifies persistent hashes",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v4-archive-"));
 try{
  const state=JSON.stringify({version:1,paper:{BTC:{trades:[{netPnl:-100}]}}});
  const challenge=JSON.stringify({version:1,coins:{BTC:{book:{trades:[{netPnl:17}]}}}});
  await writeFile(join(dir,"state.json"),state);
  await writeFile(join(dir,"coin-challengers.json"),challenge);
  const first=await archivePriorPaperStrategies(dir);
  assert.equal(first.archiveReady,true);assert.equal(first.existingArchive,false);
  assert.equal(first.files,2);assert.equal(first.oldDataDeleted,false);
  assert.equal(await readFile(join(dir,"state.json"),"utf8"),state);
  const second=await archivePriorPaperStrategies(dir);
  assert.equal(second.existingArchive,true);assert.equal(second.digestVerified,true);
  await writeFile(join(dir,"state.json"),'{"changed":true}');
  assert.equal((await archivePriorPaperStrategies(dir)).existingArchive,true,
   "subsequent live exit activity must not change immutable cutover archive");
  await writeFile(join(dir,"archive/strategy-v4-cutover-2026-11-24/state.json"),"tampered");
  await assert.rejects(()=>archivePriorPaperStrategies(dir),/Archived paper state changed/);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("cutover fails closed without source records; no invented archive",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v4-archive-missing-"));
 try{
  await writeFile(join(dir,"state.json"),"{}");
  await assert.rejects(()=>archivePriorPaperStrategies(dir),
   /Cannot archive required live paper file: coin-challengers.json/);
 }finally{await rm(dir,{recursive:true,force:true});}
});


test("V4 adds the four expansion books to a legacy 28-coin file without changing old trades or open positions",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v4-expansion-migration-"));
 try{
  const initial=await new ActiveRegimeV4Paper(dir,{retestEntries:true,anchoredEntries:true}).init();
  const legacy=structuredClone(initial.state);
  for(const coin of ACTIVE_V4_EXPANSION_COINS){
   delete legacy.books[coin];
   delete legacy.profiles[coin];
  }
  const retained={coin:"BTC",timeframe:"30m",lastProcessedTime:now-1800000,
   position:{side:-1,entry:100,stop:102,target:96,qty:.2,entryTime:now-120000},
   trades:[{coin:"BTC",entryPrice:100,exitPrice:99,qty:.2,netPnl:-.25,
    entryTime:new Date(now-7200000).toISOString(),exitTime:new Date(now-3600000).toISOString()}],
   customMarker:"must remain unchanged"};
  legacy.books.BTC=retained;
  await writeFile(initial.file,JSON.stringify(legacy));
  const migrated=await new ActiveRegimeV4Paper(dir,{retestEntries:true,anchoredEntries:true}).init();
  assert.equal(migrated.snapshot(now).coinsConfigured,32);
  assert.deepEqual(migrated.state.books.BTC,retained);
  assert.equal(migrated.state.books.ZEC,null);
  assert.equal(migrated.state.books.HYPE,null);
  assert.equal(migrated.state.books.ENA,null);
  assert.equal(migrated.state.books.TAO,null);
  assert.deepEqual(migrated.state.expansionMigrations.at(-1).addedCoins,
   [...ACTIVE_V4_EXPANSION_COINS]);
  assert.equal(migrated.state.expansionMigrations.at(-1).existingBooksUnchanged,true);
  assert.equal(migrated.state.expansionMigrations.at(-1).historyImported,false);
 }finally{await rm(dir,{recursive:true,force:true});}
});


test("expansion cohort admits trend-reclaim shorts only and leaves core policies untouched",()=>{
 for(const coin of ACTIVE_V4_EXPANSION_COINS){
  assert.equal(v4ExpansionSignalAllowed(coin,-1,"V4_TREND_RECLAIM_SHORT"),true);
  assert.equal(v4ExpansionSignalAllowed(coin,1,"V4_TREND_RECLAIM_LONG"),false);
  assert.equal(v4ExpansionSignalAllowed(coin,-1,"V4_SWEEP_RECLAIM_SHORT"),false);
  assert.equal(v4ExpansionSignalAllowed(coin,1,"V4_SWEEP_RECLAIM_LONG"),false);
 }
 for(const policy of ["V4_TREND_RECLAIM_LONG","V4_TREND_RECLAIM_SHORT",
  "V4_SWEEP_RECLAIM_LONG","V4_SWEEP_RECLAIM_SHORT"]){
  assert.equal(v4ExpansionSignalAllowed("BTC",policy.endsWith("_SHORT")?-1:1,policy),true);
 }
});
