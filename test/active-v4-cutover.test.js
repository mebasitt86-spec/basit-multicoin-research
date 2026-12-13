import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {activeRegimeV4Signals} from "../src/active-regime-v4-signals.js";
import {ActiveRegimeV4Paper,ACTIVE_V4_COINS} from "../src/active-regime-v4-paper.js";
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
  assert.equal(ACTIVE_V4_COINS.length,31);
  assert.equal(pilot.snapshot(now).coinsConfigured,31);
  assert.equal(pilot.snapshot(now).closedTradesRetained,0);
  assert.equal(pilot.state.profiles.NIGHT.enabled,true);
  assert.equal(pilot.state.profiles.LINK.riskPct,.15);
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
test("V4 migration appends FET/RENDER/APT books but preserves all existing saved books and positions",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v4-universe-migration-"));
 try{
  const legacyCoins=ACTIVE_V4_COINS.filter(c=>!["FET","RENDER","APT"].includes(c));
  const profiles=Object.fromEntries(legacyCoins.map(coin=>[coin,{
   coin,timeframe:"30m",enabled:true,strategy:"regime_adaptive",direction:"normal",
   riskPct:.15,maxExposurePct:5,stopAtr:1.7,targetAtr:3.1,exitMode:"fixed",
   maxHoldingBars:32,comment:"Existing saved V4 profile"
  }]));
  const existing={coin:"BTC",timeframe:"30m",capital:1000,realizedEquity:998,
   lastProcessedTime:now-1800000,pendingSignal:0,
   position:{side:-1,entry:100,qty:1,stop:102,target:96,entryTime:now-3600000,
    entryBarTime:now-3600000,signalPolicy:"V4_TREND_RECLAIM_SHORT"},
   trades:[{coin:"BTC",timeframe:"30m",side:"SHORT",
    entryTime:new Date(now-7200000).toISOString(),
    exitTime:new Date(now-3600000).toISOString(),
    entryPrice:100,exitPrice:102,qty:1,netPnl:-2,reason:"STOP",
    signalPolicy:"V4_TREND_RECLAIM_SHORT"}],events:[]};
  const books=Object.fromEntries(legacyCoins.map(coin=>[coin,null]));
  books.BTC=existing;
  await writeFile(join(dir,"active-regime-v4-paper.json"),JSON.stringify({
   version:1,experiment:"ACTIVE_REGIME_SWEEP_CONFIRMATION_V4_20261124",
   startedAt:new Date(now).toISOString(),paperOnly:true,realOrders:false,
   entryRevisionAt:now-86400000,anchoredEntryAt:now-86400000,profiles,books
  }));
  const before=JSON.stringify(existing);
  const pilot=await new ActiveRegimeV4Paper(dir,{retestEntries:true,anchoredEntries:true}).init();
  assert.equal(ACTIVE_V4_COINS.length,31);
  assert.deepEqual(pilot.state.books.BTC,existing);
  assert.equal(JSON.stringify(pilot.state.books.BTC),before);
  for(const coin of ["FET","RENDER","APT"]){
   assert.equal(pilot.state.books[coin],null);
   assert.equal(pilot.state.profiles[coin].timeframe,"30m");
   assert.equal(pilot.state.profiles[coin].riskPct,.15);
   assert.equal(pilot.state.profiles[coin].maxExposurePct,5);
   assert.equal(pilot.state.profiles[coin].stopAtr,1.7);
   assert.equal(pilot.state.profiles[coin].targetAtr,3.1);
  }
  const persisted=JSON.parse(await readFile(join(dir,"active-regime-v4-paper.json"),"utf8"));
  assert.deepEqual(persisted.books.BTC,existing);
  assert.equal(persisted.books.FET,null);
  assert.equal(persisted.books.RENDER,null);
  assert.equal(persisted.books.APT,null);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("new FET V4 book baselines the latest completed candle without historical fills",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v4-new-universe-baseline-"));
 try{
  const pilot=await new ActiveRegimeV4Paper(dir,{retestEntries:true,anchoredEntries:true}).init();
  const data=bars();
  const out=await pilot.scan("FET",data,{},now);
  assert.equal(out.changed,true);
  const book=pilot.state.books.FET;
  assert.equal(book.lastProcessedTime,data.at(-1).time);
  assert.equal(book.position,null);
  assert.equal(book.trades.length,0);
  assert.equal(pilot.coinHistory("FET").oldRecordsIncluded,false);
  assert.equal(pilot.coinHistory("FET").retainedClosed,0);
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
