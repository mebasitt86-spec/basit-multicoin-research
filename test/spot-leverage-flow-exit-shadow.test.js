import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {SpotLeverageFlowExitShadow} from "../src/spot-leverage-flow-exit-shadow.js";

const flowExit=(overrides={})=>({
 id:"leverage-trade-1",engine:"V4",coin:"BTC",side:"SHORT",
 entryAt:"2026-12-13T00:00:00.000Z",
 exitAt:"2026-12-13T00:10:00.000Z",
 entryPrice:100,exitPrice:100.2,qty:2,
 stopPriceAtExit:101,targetPrice:98,
 entryFeeUSDT:.2,feeBps:10,slippageBps:5,
 netPnlUSDT:-.65,sourceExitReason:"FLOW_REVERSAL_EXIT",
 flowExitEvidence:{status:"FLOW_CONFIRMED"},...overrides
});
const quote=(coin,receivedAt,{bid=99.9,ask=99.92,bidQty=100,askQty=100,spreadBps=2}={})=>({
 coin,symbol:coin+"USDT",receivedAt,bid,ask,bidQty,askQty,spreadBps
});
async function withShadow(fn){
 const dir=await mkdtemp(join(tmpdir(),"flow-exit-shadow-"));
 try{
  const shadow=await new SpotLeverageFlowExitShadow(dir,{clock:()=>Date.parse("2026-12-13T00:11:00Z")})
   .init({closed:[]});
  await fn(shadow,dir);
 }finally{await rm(dir,{recursive:true,force:true});}
}

test("flow-exit shadow observes only later quotes and records hold-to-target comparison",async()=>{
 await withShadow(async(shadow)=>{
  const row=flowExit(),exitAt=Date.parse(row.exitAt);
  const overlayState={closed:[row]},sameTime=new Map([["BTC",quote("BTC",exitAt,{bid:99.99,ask:100.01})]]);
  const started=await shadow.sync({overlayState,quotes:sameTime,now:exitAt});
  assert.equal(started.started.length,1);
  assert.equal(started.snapshot.active,1);
  assert.equal(started.snapshot.completed,0);

  const later=exitAt+5000;
  const targetQuotes=new Map([["BTC",quote("BTC",later,{bid:97.96,ask:97.98})]]);
  const result=await shadow.sync({overlayState,quotes:targetQuotes,now:later});
  assert.equal(result.resolved.length,1);
  assert.equal(result.resolved[0].outcome,"HOLD_SHADOW_TARGET_TOUCH");
  assert.equal(result.resolved[0].realized,true);
  assert.ok(result.resolved[0].netPnlUSDT>0);
  assert.ok(result.resolved[0].deltaVsActualFlowExitUSDT>0);
  assert.equal(result.snapshot.active,0);
  assert.equal(result.snapshot.realized,1);
  assert.equal(result.snapshot.realOrders,false);
  assert.equal(result.snapshot.modifiesTradingLedgers,false);
  assert.equal(overlayState.closed.length,1,"shadow must not alter the actual leverage ledger");
 });
});

test("first initialization baselines old flow exits instead of replaying them",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"flow-exit-shadow-baseline-"));
 try{
  const old=flowExit({id:"old-trade"});
  const shadow=await new SpotLeverageFlowExitShadow(dir).init({closed:[old]});
  const result=await shadow.sync({overlayState:{closed:[old]},
   quotes:new Map(),now:Date.parse("2026-12-13T00:11:00Z")});
  assert.equal(result.started.length,0);
  assert.equal(result.snapshot.active,0);
  assert.equal(result.snapshot.baselineExistingFlowExits,1);
  const saved=JSON.parse(await readFile(join(dir,"spot-leverage-flow-exit-shadow.json"),"utf8"));
  assert.deepEqual(saved.seenFlowExitIds,["old-trade"]);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("one-hour unresolved path is a mark, never counted as a realized fill",async()=>{
 await withShadow(async(shadow)=>{
  const row=flowExit(),exitAt=Date.parse(row.exitAt);
  const overlayState={closed:[row]};
  await shadow.sync({overlayState,quotes:new Map(),now:exitAt});
  const afterHour=exitAt+60*60*1000+1000;
  const result=await shadow.sync({overlayState,
   quotes:new Map([["BTC",quote("BTC",afterHour,{bid:99.5,ask:99.52})]]),
   now:afterHour});
  assert.equal(result.resolved.length,1);
  assert.equal(result.resolved[0].outcome,"HOLD_SHADOW_ONE_HOUR_MARK");
  assert.equal(result.resolved[0].realized,false);
  assert.equal(result.snapshot.realized,0);
  assert.equal(result.snapshot.timeoutMarks,1);
 });
});
