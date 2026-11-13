import test from "node:test";
import assert from "node:assert/strict";
import {defaultCoinConfig,INTERVAL_MS} from "../src/config.js";
import {parseEmaOptions,emaTimeframePlan} from "../scripts/ema-audit.mjs";
import {evaluateEmaResearch,emaResearchTradeLedger} from "../src/ema-research.js";
const date=Date.UTC(2026,10,14,16,0,0);
test("BTC remains the sole default pilot; no hidden cross-coin updates",()=>{
 const opts=parseEmaOptions([]);
 assert.deepEqual(opts.coins,["BTC"]);
 assert.equal(opts.days,60);
 assert.throws(()=>parseEmaOptions(["--coins=BTC,BTC"]),/unique/);
 assert.throws(()=>parseEmaOptions(["--coins=XAU"]),/Spot/);
 assert.throws(()=>parseEmaOptions(["--coins=TON"]),/Spot/);
});
test("equal 60-day clock windows are distinct from 240-day 4h study",()=>{
 const a=["15m","30m","1h"].map(tf=>emaTimeframePlan(tf,60,date));
 const four=emaTimeframePlan("4h",60,date);
 assert.ok(a.every(v=>v.days===60&&v.comparableWithinSameWindow));
 assert.equal(new Set(a.map(x=>x.range.startInclusive)).size,1);
 assert.equal(new Set([...a,four].map(x=>x.range.endExclusive)).size,1);
 assert.equal(four.days,240);
 assert.equal(four.comparableWithinSameWindow,false);
 assert.ok(four.requestedBars<=6000&&a.every(x=>x.requestedBars<=6000));
 assert.equal(four.range.endExclusive-four.range.startInclusive,240*86400000);
});
function candles(n=1440){
 const start=Date.UTC(2026,0,1),step=INTERVAL_MS["30m"];let prev=100;
 return Array.from({length:n},(_,i)=>{
  const next=Math.max(10,prev+.03+.31*Math.sin(i*.19)+.14*Math.sin(i*.037));
  const bar={time:start+i*step,open:prev,high:Math.max(prev,next)+.21,
   low:Math.min(prev,next)-.21,close:next,volume:120+i%10};prev=next;return bar;
 });
}
test("BTC train, review and holdout trade-by-trade audit reconciles with reported aggregates",()=>{
 const rows=candles(),profile={...defaultCoinConfig("BTC"),timeframe:"30m"};
 const before=JSON.stringify({rows,profile});
 const study=evaluateEmaResearch("BTC","30m",rows,profile);
 for(const variant of [study.trainingSelected??"UNCHANGED_21_55_PULLBACK","UNCHANGED_21_55_PULLBACK"]){
  const r=emaResearchTradeLedger("BTC","30m",rows,profile,variant);
  const m=study.candidates.find(c=>c.variant===variant);
  for(const [label,field] of [["TRAIN","train"],["REVIEW","review"],["HOLDOUT","holdout"]]){
   const subset=r.rows.filter(t=>t.period===label);
   assert.equal(subset.length,m[field].trades);
   const net=subset.reduce((sum,t)=>sum+t.netPnlUSDT,0);
   assert.ok(Math.abs(net-m[field].netPnl)<.01);
  }
  assert.ok(r.rows.every(t=>t.simulated&&t.entryTime<=t.exitTime));
  assert.equal(r.autoPromotion,false);
  assert.equal(r.existingPaperLedgersModified,false);
 }
 assert.equal(JSON.stringify({rows,profile}),before);
});

test("selected per-coin CSV report preserves stressed holdout net and profit factor",async()=>{
 const {summaryRow}=await import("../scripts/ema-audit.mjs");
 const model={variant:"EMA_9_21_CROSS",
   train:{trades:12,netPnl:22,profitFactor:1.5},
   review:{trades:11,netPnl:9,profitFactor:1.4},
   holdout:{trades:10,netPnl:7,profitFactor:1.2,maxClosedDrawdownPct:2.1}};
 const out=summaryRow("BTC","1h",{trainingSelected:"EMA_9_21_CROSS",historicalStatus:"UNQUALIFIED"},model,
   {trades:10,netPnl:-4.33,profitFactor:.89});
 assert.equal(out.stressHoldoutNet,-4.33);
 assert.equal(out.stressHoldoutPF,.89);
 assert.equal(out.trainingSelected,true);
 assert.equal(out.historicalStatus,"UNQUALIFIED");
 const notSelected=summaryRow("BTC","1h",{trainingSelected:"EMA_9_21_CROSS",historicalStatus:"UNQUALIFIED"},
  {...model,variant:"EMA_20_50_CROSS"},null);
 assert.equal(notSelected.stressHoldoutNet,null);
});
