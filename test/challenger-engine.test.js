import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {makeForwardChallenger,TRAIN_SELECTED} from "../src/coin-challengers.js";
import {ForwardChallengerStore} from "../src/challenger-engine.js";
import {defaultState} from "../src/config.js";

test("every historically researched coin has its own validated TRAIN-selected shadow profile",()=>{
 const coins=Object.keys(TRAIN_SELECTED);
 assert.equal(coins.length,27,"TON missing public historical bars; metals remain separate futures research");
 const unique=new Set(coins.map(c=>{const p=makeForwardChallenger(c);assert.equal(p.profile.coin,c);
  assert.equal(p.status,"UNQUALIFIED_FORWARD_RESEARCH_ONLY");
  assert.ok(p.profile.riskPct>=0.15&&p.profile.riskPct<=0.30);
  assert.equal(p.profile.maxExposurePct,8);
  assert.equal(p.risks.selection,"TRAIN_ONLY_NO_HOLDOUT_OPTIMIZATION");
  return p.profile.timeframe+"|"+p.profile.strategy+"|"+p.profile.direction+"|"+p.profile.exitMode;
 }));
 assert.ok(unique.size>=8,"must not use one identical parameter set for all coins");
 assert.equal(makeForwardChallenger("TON"),null);
 assert.equal(makeForwardChallenger("XAU"),null);
 assert.equal(makeForwardChallenger("XAG"),null);
 assert.equal(makeForwardChallenger("TRX").profile.riskPct,0.15,"negative train evidence gets lowest budget");
 assert.equal(makeForwardChallenger("AAVE").profile.riskPct,0.30,"risk derives from train count, not future holdout");
});
test("challenger's forward quote entry, real-time stop and persistence never touch incumbent ledger",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"basit-challenger-")),baseline=defaultState();
 const original=JSON.stringify(baseline);
 try{
  const lab=await new ForwardChallengerStore(dir).init();
  let view=lab.snapshot();assert.equal(view.markets,27);assert.equal(view.initialized,0);
  const now=Date.UTC(2026,10,13,13,0,10),tf=3600000;
  const init={coin:"BTC",timeframe:"1h",capital:1000,realizedEquity:1000,
   lastProcessedTime:now-tf-10000,pendingSignal:1,pendingSignalTime:now-tf-1000,
   pendingSignalAtr:1,position:null,trades:[],events:[]};
  await lab.updateCoin("BTC",item=>{item.book=init;return {changed:true};});
  const quotes=(bid,ask,time)=>({coin:"BTC",symbol:"BTCUSDT",bid,ask,
   bidQty:50,askQty:50,spreadBps:(ask-bid)/((bid+ask)/2)*10000,receivedAt:time});
  const open=await lab.observedQuote("BTC",quotes(100,100.1,now),{feeBps:10,slippageBps:5},now);
  assert.equal(open.kind,"ENTRY");assert.equal(open.changed,true);
  view=lab.snapshot();assert.equal(view.openCount,1);
  assert.equal(view.coins.BTC.open.side,"LONG");
  assert.equal(view.coins.BTC.open.targetActive,false,"trailing challenger has reference-only fixed target");
  assert.equal(view.coins.BTC.open.trailArmed,false);
  const stale=await lab.observedQuote("BTC",quotes(98,98.1,now),{},now+4000);
  assert.equal(stale.changed,false,"stale price must never exit");
  assert.equal(lab.snapshot().openCount,1);
  const exit=await lab.observedQuote("BTC",quotes(98,98.1,now+5000),{feeBps:10,slippageBps:5},now+5000);
  assert.equal(exit.kind,"EXIT");assert.equal(lab.snapshot().closedTrades,1);
  assert.equal(lab.snapshot().openCount,0);
  const again=await new ForwardChallengerStore(dir).init();
  assert.equal(again.snapshot().closedTrades,1,"completed simulated trades persist across restarts");
  assert.equal(JSON.stringify(baseline),original,"original trade settings/ledgers unchanged");
  const disk=JSON.parse(await readFile(join(dir,"coin-challengers.json"),"utf8"));
  assert.ok(disk.coins.BTC.book.trades[0].simulated);
  assert.equal(disk.coins.BTC.book.trades[0].executionSource,"BINANCE_SPOT_BEST_BID_ASK");
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("stale or too-wide spreads never open a shadow position",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"basit-chal-gates-"));
 try{
  const lab=await new ForwardChallengerStore(dir).init();
  const now=Date.UTC(2026,10,13,14),tf=3600000;
  await lab.updateCoin("BTC",i=>{i.book={coin:"BTC",timeframe:"1h",capital:1000,realizedEquity:1000,
   lastProcessedTime:now-tf,pendingSignal:1,pendingSignalTime:now-tf,pendingSignalAtr:1,
   position:null,trades:[],events:[]};return {changed:true};});
  const bad={coin:"BTC",symbol:"BTCUSDT",bid:98,ask:102,bidQty:100,askQty:100,
   spreadBps:400,receivedAt:now+1000};
  const result=await lab.observedQuote("BTC",bad,{},now+1000);
  assert.equal(result.reason,"SPREAD_TOO_WIDE");assert.equal(lab.snapshot().openCount,0);
 }finally{await rm(dir,{recursive:true,force:true});}
});


test("old SUI challenger never re-enters after switch but existing position can still stop out",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"basit-sui-legacy-"));
 try{
  const lab=await new ForwardChallengerStore(dir).init();
  const at=Date.UTC(2026,10,14,8,0,0),prior={coin:"SUI",timeframe:"1h",capital:1000,
   realizedEquity:997,lastProcessedTime:at-3600000,pendingSignal:1,
   pendingSignalTime:at-3600000,pendingSignalAtr:1,
   position:null,trades:[{coin:"SUI",side:"SHORT",entryTime:new Date(at-7200000).toISOString(),
    exitTime:new Date(at-5400000).toISOString(),entryPrice:100,exitPrice:102,
    qty:1,netPnl:-3,reason:"STOP_TOUCH"}],events:[]};
  await lab.updateCoin("SUI",i=>{i.book=prior;return {changed:true};});
  const quote=(bid,ask)=>({coin:"SUI",symbol:"SUIUSDT",bid,ask,bidQty:100,askQty:100,
   spreadBps:(ask-bid)/((bid+ask)/2)*10000,receivedAt:at});
  const noEntry=await lab.observedQuote("SUI",quote(100,100.01),{},at,{exitOnly:true});
  assert.equal(noEntry.reason,"LEGACY_SUI_ARCHIVED_NO_NEW_ENTRIES");
  const noScan=await lab.scan("SUI",[],{},at,{exitOnly:true});
  assert.equal(noScan.changed,false);assert.equal(noScan.reason,"LEGACY_SUI_ARCHIVED_NO_NEW_ENTRIES");
  assert.equal(lab.snapshot().coins.SUI.performance.trades,1);
  await lab.updateCoin("SUI",i=>{i.book.position={side:1,entry:100,qty:1,entryFee:.1,
   stop:98,target:105,entryTime:at-120000,entryBarTime:at-3600000,
   exitMode:"atr_trail",trailActive:false,riskDistance:2};return {changed:true};});
  const stop=await lab.observedQuote("SUI",quote(97,97.01),{feeBps:10,slippageBps:5},at,{exitOnly:true});
  assert.equal(stop.kind,"EXIT");assert.equal(lab.snapshot().coins.SUI.open,null);
  assert.equal(lab.snapshot().coins.SUI.performance.trades,2);
  const again=await lab.observedQuote("SUI",quote(100,100.01),{},at,{exitOnly:true});
  assert.equal(again.changed,false);
  const saved=JSON.parse(await readFile(join(dir,"coin-challengers.json"),"utf8"));
  assert.equal(saved.coins.SUI.book.trades.length,2,"old history was not deleted");
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("v2 challenger quote execution blocks same-direction crowding, but never blocks an existing stop exit",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"basit-side-diversity-"));
 try{
  const lab=await new ForwardChallengerStore(dir).init();
  const now=Date.UTC(2026,10,23,11,0,10);
  const mk=(coin,side,existing)=>({coin,timeframe:"30m",capital:1000,realizedEquity:1000,
   lastProcessedTime:now-1800000,pendingSignal:existing?0:side,pendingSignalTime:now-1800000,
   pendingSignalAtr:1,trades:[],events:[],
   position:existing?{side,qty:1,entry:100,entryFee:.1,entryTime:now-1800000,
    stop:side===1?99:101,target:side===1?103:97,
    entryBarTime:now-1800000,exitMode:"fixed",trailActive:false}:null});
  for(const coin of ["BTC","ETH","SOL"]){
   await lab.updateCoin(coin,item=>{
    item.book={...mk(coin,1,true),timeframe:item.profile.timeframe};
    return {changed:true};
   });
  }
  await lab.updateCoin("LINK",item=>{
   const tf={"15m":900000,"30m":1800000,"1h":3600000,"4h":14400000}[item.profile.timeframe];
   item.book={...mk("LINK",1,false),timeframe:item.profile.timeframe,
    lastProcessedTime:now-tf,pendingSignalTime:now-tf};
   return {changed:true};
  });
  const q=(coin,bid,ask)=>({coin,symbol:coin+"USDT",bid,ask,bidQty:100,askQty:100,
   spreadBps:(ask-bid)/((ask+bid)/2)*10000,receivedAt:now});
  const blocked=await lab.observedQuote("LINK",q("LINK",100,100.01),{feeBps:10,slippageBps:5},now);
  assert.equal(blocked.changed,false);
  assert.equal(blocked.reason,"ENGINE_LONG_CONCENTRATION_LIMIT");
  assert.equal(lab.state.coins.LINK.book.position,null);
  // Old positions still exit normally and release exposure in the saved state.
  const exit=await lab.observedQuote("BTC",q("BTC",98.8,98.9),
   {feeBps:10,slippageBps:5},now);
  assert.equal(exit.changed,true);
  assert.equal(exit.kind,"EXIT");
  assert.equal(lab.entryCapacity(1).allowed,true);
  const res=await lab.observedQuote("LINK",q("LINK",100,100.01),{feeBps:10,slippageBps:5},now);
  assert.equal(res.changed,true);
  assert.equal(res.kind,"ENTRY");
  assert.equal(lab.state.coins.LINK.book.position.side,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
