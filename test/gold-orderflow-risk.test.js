import test from "node:test";
import assert from "node:assert/strict";
import {inspectGoldDepth,GoldOrderflowResearch,assessGoldCostAndRisk} from "../src/gold-orderflow-risk.js";
import {goldSweepConfirm,planGoldSweepPaperEntry} from "../src/gold-sweep-challenger.js";

const T=Date.parse("2026-11-17T17:00:00Z");
const depth=(now=T,id=100)=>{
 const bids=Array.from({length:20},(_,i)=>[(3860-i*.01).toFixed(2),(i===0?30:1).toFixed(3)]);
 const asks=Array.from({length:20},(_,i)=>[(3860.01+i*.01).toFixed(2),(i===0?15:1).toFixed(3)]);
 return {e:"depthUpdate",s:"XAUUSDT",E:now,T:now,lastUpdateId:id,b:bids,a:asks};
};
test("real visible Binance futures depth shows bids/asks, not hidden pending stops",()=>{
 const r=inspectGoldDepth(depth(),T+200);
 assert.equal(r.bestBid,3860);assert.equal(r.bestAsk,3860.01);
 assert.ok(r.imbalance5>0);assert.equal(r.levels,20);
 assert.equal(r.canSeeHiddenStops,false);
 assert.equal(r.visibleOnly,true);
 assert.equal(inspectGoldDepth(depth(T-6000),T),null);
 const crossed=depth();crossed.a[0][0]="3859.99";
 assert.equal(inspectGoldDepth(crossed,T),null);
});
test("observed taker flow is deduplicated and cannot authorize trades",()=>{
 const flow=new GoldOrderflowResearch();
 assert.equal(flow.ingestDepth(depth(T,50),T),true);
 assert.equal(flow.ingestDepth(depth(T,50),T),false);
 for(let i=0;i<32;i++)flow.ingestAggTrade({
  e:"aggTrade",s:"XAUUSDT",E:T+i*100,a:i+1,p:"3860",q:"1",m:i%4!==0
 },T+i*100);
 assert.equal(flow.ingestAggTrade({E:T,a:1,p:"3860",q:"5000",m:false},T+4000),false);
 const x=flow.snapshot(T+4000);
 assert.equal(x.taker60s.trades,32);
 assert.equal(x.taker60s.evidenceReady,true);
 assert.equal(x.taker60s.buyQty,8);
 assert.equal(x.taker60s.sellQty,24);
 assert.ok(x.taker60s.aggressiveDelta<0);
 assert.equal(x.useForAutoEntries,false);
 assert.equal(x.depth,null); // 4-second-old depth is stale
});
test("cost-aware gold sizing budgets exit fee/slippage, not just raw SL distance",()=>{
 const sig={strategy:"gold_sweep_confirmation_v1",side:"LONG",atr:12,sweepExtreme:3830};
 // A 1.6 gross target does not clear modeled costs here; 2R is a
 // separate test hypothesis, not proof that raising TP improves results.
 const p=planGoldSweepPaperEntry(sig,3850,3850.01,1000,{riskPct:.25,maxNotional:1200,targetR:2});
 assert.ok(p);assert.ok(p.qty>0);
 const q={mark:3850.01,bid:3850,ask:3850.01,spreadPct:.001};
 const x=assessGoldCostAndRisk({plan:p,signal:sig,equity:1000,quote:q,now:T,trades:[]});
 assert.equal(x.allowed,true);
 assert.ok(x.estimatedWorstLossUSDT<=2.5);
 assert.ok(x.netRewardRisk>=1.20);
});
test("paper-only guard blocks low net reward/risk and excessive spread",()=>{
 const signal={side:"LONG"},plan={side:"LONG",qty:1,entry:100,stop:98,target:100.5};
 const q={mark:100,bid:99.9,ask:100,spreadPct:.02};
 const a=assessGoldCostAndRisk({signal,plan,quote:q,equity:1000,now:T,trades:[]});
 assert.equal(a.allowed,false);assert.ok(a.reasons.includes("EXPECTED_NET_REWARD_RISK_BELOW_1_20"));
 const b=assessGoldCostAndRisk({signal,plan:{...plan,target:104},quote:{...q,spreadPct:.06},
  equity:1000,now:T,trades:[]});
 assert.ok(b.reasons.includes("SPREAD_OVER_3_5_BPS"));
});
test("daily max loss, trade count and 3-loss lock apply to new entries only",()=>{
 const signal={side:"LONG"},plan={side:"LONG",qty:1,entry:100,stop:98,target:104};
 const trades=[-3,-4,-5].map((netPnl,i)=>({
  exitTime:new Date(T-100000+i*1000).toISOString(),netPnl}));
 const result=assessGoldCostAndRisk({signal,plan,
  quote:{mark:100,bid:99.9,ask:100,spreadPct:0.01},
  equity:988,startingCapital:1000,now:T,trades});
 assert.equal(result.allowed,false);
 assert.ok(result.reasons.includes("DAILY_REALIZED_LOSS_LIMIT"));
 assert.ok(result.reasons.includes("THREE_CONSECUTIVE_LOSSES_TODAY"));
 const otherDay=trades.map(x=>({...x,exitTime:new Date(T-86400000).toISOString()}));
 const recovery=assessGoldCostAndRisk({signal,plan,
  quote:{mark:100,bid:99.9,ask:100,spreadPct:.01},
  equity:988,startingCapital:1000,now:T,trades:otherDay});
 assert.equal(recovery.allowed,true);
});
