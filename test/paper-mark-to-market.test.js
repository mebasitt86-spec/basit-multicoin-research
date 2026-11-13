import test from "node:test";
import assert from "node:assert/strict";
import {paperMarkToMarket} from "../src/paper-mark-to-market.js";

const now=Date.UTC(2026,10,13,9,30);
const pos=(side,entry=100,qty=1,fee=.10)=>({
 side,entry,qty,entryFee:fee,stop:side===1?98:102,
 target:side===1?105:95,exitMode:"fixed",trailActive:false,
 entryTime:now-60000,entryBarTime:now-60000});
const baseline=(x,y)=>({coins:{BTC:{enabled:true},ETH:{enabled:true}},
 paper:{BTC:{coin:"BTC",position:x},ETH:{coin:"ETH",position:y}}});
const challenger=(x)=>({coins:{BTC:{profile:{strategy:"rsi_reversion",timeframe:"1h"},
 book:{coin:"BTC",position:x}}}});
function quote(coin,bid,ask,at=now,depth=20){
 return {coin,symbol:coin+"USDT",bid,ask,bidQty:depth,askQty:depth,
 spreadBps:(ask-bid)/((ask+bid)/2)*10000,receivedAt:at};
}
test("long and short use correct executable quote sides, include saved entry fee and estimated exit fee",()=>{
 const base=baseline(pos(1),null),shadow=challenger(pos(-1));
 const q=new Map([["BTC",quote("BTC",101,101.01)]]);
 const result=paperMarkToMarket(base,shadow,q,{feeBps:10,slippageBps:5},now);
 const l=result.positions.find(p=>p.engine==="baseline");
 const s=result.positions.find(p=>p.engine==="challenger");
 assert.equal(l.markStatus,"FRESH_EXECUTABLE_SIDE_ESTIMATE");
 assert.equal(s.markStatus,"FRESH_EXECUTABLE_SIDE_ESTIMATE");
 const longExit=101*(1-.0005),shortExit=101.01*(1+.0005);
 assert.ok(Math.abs(l.netUnrealizedUSDT-Number((longExit-100-.1-longExit*.001).toFixed(4)))<1e-8);
 assert.ok(Math.abs(s.netUnrealizedUSDT-Number((100-shortExit-.1-shortExit*.001).toFixed(4)))<1e-8);
 assert.equal(result.byEngine.baseline.openCount,1);
 assert.equal(result.byEngine.challenger.openCount,1);
 assert.equal(result.byEngine.baseline.markedCount,1);
 assert.equal(result.byEngine.challenger.markedCount,1);
});
test("stale or missing quotes never turn into a misleading zero unrealized PnL",()=>{
 const x=paperMarkToMarket(baseline(pos(1),pos(-1)),challenger(pos(1)),
 new Map([["BTC",quote("BTC",120,120.01,now-1800)]]),{},now);
 assert.equal(x.overallOpen,3);
 assert.equal(x.byEngine.baseline.unmarkedCount,2);
 assert.equal(x.byEngine.challenger.unmarkedCount,1);
 assert.equal(x.byEngine.baseline.netForMarkedOnlyUSDT,null);
 assert.ok(x.positions.every(p=>p.netUnrealizedUSDT===null));
 assert.ok(x.positions.some(p=>p.markStatus==="NO_QUOTE"));
});
test("depth and spread are marked as indicative and excluded from both aggregates",()=>{
 const b=baseline(pos(1),null),ch=challenger(pos(1));
 const poorDepth=paperMarkToMarket(b,ch,new Map([["BTC",quote("BTC",102,102.02,now,.1)]]),{},now);
 assert.equal(poorDepth.byEngine.baseline.markedCount,0);
 assert.equal(poorDepth.byEngine.challenger.markedCount,0);
 assert.ok(poorDepth.positions.every(p=>p.markStatus==="INDICATIVE_ONLY_INSUFFICIENT_DEPTH"));
 assert.ok(poorDepth.positions.every(p=>p.netUnrealizedUSDT!==null),"indicative prices remain clearly labeled");
 const wide=paperMarkToMarket(b,ch,new Map([["BTC",quote("BTC",101,101.5)]]),{},now);
 assert.equal(wide.positions.find(p=>p.engine==="baseline").markStatus,"FRESH_EXECUTABLE_SIDE_ESTIMATE");
 assert.equal(wide.positions.find(p=>p.engine==="challenger").markStatus,"INDICATIVE_ONLY_WIDE_SPREAD");
});
test("missing fee cannot be silently treated as zero, and saved paper ledgers never mutate",()=>{
 const missing=pos(1);delete missing.entryFee;
 const base=baseline(missing,null),shadow=challenger(pos(-1));
 const before=JSON.stringify({base,shadow});
 const a=paperMarkToMarket(base,shadow,new Map([["BTC",quote("BTC",99,99.01)]]),{},now);
 assert.equal(a.positions.find(x=>x.engine==="baseline").markStatus,"INVALID_POSITION_OR_UNKNOWN_ENTRY_FEE");
 assert.equal(a.positions.find(x=>x.engine==="baseline").netUnrealizedUSDT,null);
 assert.equal(a.byEngine.baseline.coveragePct,0);
 assert.equal(a.byEngine.challenger.coveragePct,100);
 assert.equal(JSON.stringify({base,shadow}),before);
});
test("ATR trailing target is only a reference, and inactive positions are not marked",()=>{
 const p=pos(1);p.exitMode="atr_trail";p.trailActive=true;
 const r=paperMarkToMarket(baseline(p,null),{coins:{}},new Map([["BTC",quote("BTC",101,101.02)]]),{},now);
 assert.equal(r.positions.length,1);
 assert.equal(r.positions[0].target,null);
 assert.equal(r.positions[0].targetReference,105);
 assert.equal(r.positions[0].trailArmed,true);
 assert.equal(r.positions[0].markStatus,"FRESH_EXECUTABLE_SIDE_ESTIMATE");
});

test("ATR trail live progress is indicative and never marks a stop armed before candle close",()=>{
 const p=pos(1);p.exitMode="atr_trail";p.trailActive=false;
 p.riskDistance=2;p.trailActivateR=1.5;
 const current=paperMarkToMarket(baseline(p,null),{coins:{}},
   new Map([["BTC",quote("BTC",101.5,101.52)]]),{},now).positions[0];
 assert.equal(current.markStatus,"FRESH_EXECUTABLE_SIDE_ESTIMATE");
 assert.equal(current.trailArmed,false);
 assert.equal(current.trailLiveProgressPct,50);
 assert.equal(current.trailCurrentR,.75);
 assert.equal(current.trailActivationR,1.5);
 const stale=paperMarkToMarket(baseline(p,null),{coins:{}},
   new Map([["BTC",quote("BTC",101.5,101.52,now-5000)]]),{},now).positions[0];
 assert.equal(stale.trailLiveProgressPct,null);
 assert.equal(stale.trailArmed,false);
});
