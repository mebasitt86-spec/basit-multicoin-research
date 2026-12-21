import test from "node:test";
import assert from "node:assert/strict";
import {auditDailyLiquidity,emaZoneSignals,failedBreakoutSignals,dailyStructureSignals,doubleRejectionSignals,rangeEdgeSignals,impulsePullbackSignals,GOLD_RESEARCH_SPEC} from "../src/gold-daily-liquidity-research.js";
const M=60000,D=86400000,T=Date.UTC(2026,10,30);
function fixture(stopFirst=false){
 const rows=Array.from({length:2880},(_,i)=>({t:T+i*M,o:100,h:100.1,l:99.9,c:100}));
 const p=1440+10;
 rows[p]={t:rows[p].t,o:101.1,h:101.15,l:100.98,c:101};
 rows[p+1]={t:rows[p+1].t,o:101,h:stopFirst?101.2:101.02,l:stopFirst?100.3:100.9,c:100.92};
 rows[p+2]={t:rows[p+2].t,o:100.9,h:101,l:100.2,c:100.4};
 return rows;
}
const zero={...GOLD_RESEARCH_SPEC,feeBps:0};
test("two-line setup needs previous complete session and following minute break",()=>{
 const rows=fixture(),a=auditDailyLiquidity(rows,{executionBps:0,spec:zero});
 assert.equal(a.eligibleSessions,1);assert.equal(a.trades.length,1);assert.equal(a.trades[0].side,"SHORT");
 assert.equal(a.trades[0].entryAt,rows[1451].t);
 assert.ok(a.trades[0].netR>0);assert.equal(a.spec.realOrders,false);
 assert.equal(a.spec.qualifiedForTrading,false);
});
test("OHLC ambiguity is resolved stop first; actual costs can reject the same narrow setup",()=>{
 const a=auditDailyLiquidity(fixture(true),{executionBps:0,spec:zero});
 assert.equal(a.trades[0].reason,"FULL_STOP");assert.ok(a.trades[0].netR<=-1);
 const cost=auditDailyLiquidity(fixture(),{executionBps:3});
 assert.equal(cost.trades.length,0);
 assert.ok(Object.values(cost.rejected).reduce((a,b)=>a+b,0)>0);
});
test("invalid/duplicate data is rejected; incomplete days excluded",()=>{
 const rows=fixture();assert.throws(()=>auditDailyLiquidity([...rows,rows[0]]),/DUPLICATE/);
 assert.throws(()=>auditDailyLiquidity([{...rows[0],l:-1}]),/INVALID/);
 assert.equal(auditDailyLiquidity(rows.filter((_,i)=>i>=100),{executionBps:0,spec:zero}).eligibleSessions,0);
});
test("higher-timeframe models do not use future bars to alter earlier signals",()=>{
 const rows=Array.from({length:450},(_,i)=>{const x=100+i*.015;return {t:T+i*M,o:x,h:x+.08,l:x-.08,c:x+.01};});
 for(const f of [emaZoneSignals,failedBreakoutSignals,rangeEdgeSignals]){
  const partial=f(rows.slice(0,300)),full=f(rows);
  assert.deepEqual([...partial],[...full].filter(([t])=>t<rows[300].t));
  assert.equal(f(rows.slice(0,25)).size,0);
 }
});
test("failed breakout needs closed 15m trap, later closed 5m confirmation, then 1m rejection",()=>{
 const a=Array.from({length:160},(_,i)=>({t:T+i*M,o:100,h:100.1,l:99.9,c:100}));
 // Eight prior complete 15m bars, then trap bar crosses resistance and closes down.
 for(let i=120;i<135;i++)a[i]={t:a[i].t,o:100.2,h:100.4,l:99.95,c:100.05};
 // Following 5m candle confirms bearish reversal.
 for(let i=135;i<140;i++)a[i]={t:a[i].t,o:100.05,h:100.08,l:99.7,c:99.8};
 // Next closed 1m retests the old level and rejects.
 a[140]={t:a[140].t,o:100.06,h:100.12,l:99.85,c:99.9};
 const signals=failedBreakoutSignals(a);
 assert.equal(signals.get(a[140].t),-1);
 assert.equal(failedBreakoutSignals(a.slice(0,140)).size,0);
});

test("daily structure cannot use future minutes for a prior signal",()=>{
 const rows=fixture();const t=rows[1500].t;
 const full=dailyStructureSignals(rows),partial=dailyStructureSignals(rows.slice(0,1500));
 assert.deepEqual([...partial],[...full].filter(([at])=>at<t));
});

test("two rejection candles require context and both wick extremes; a single candle is insufficient",()=>{
 const rows=fixture(),i=1450;const one=rows.slice(0,1452);
 rows[i-3]={...rows[i-3],o:100,c:100,h:100.1,l:99.9};
 rows[i]={...rows[i],o:100.22,h:100.65,l:100.05,c:100.18};
 rows[i+1]={...rows[i+1],o:100.2,h:100.6,l:100.0,c:100.1};
 assert.equal(doubleRejectionSignals(rows.slice(0,i+1)).size,0);
 const s=doubleRejectionSignals(rows).get(rows[i+1].t);
 assert.deepEqual(s,{side:-1,stop:100.65});
});

test("daily impulse model uses prior completed sessions and never a future same-day bar",()=>{
 const rows=fixture();
 assert.equal(impulsePullbackSignals(rows).size,0);
 const more=[...rows,...rows.map(b=>({...b,t:b.t+2*D}))];
 const cutoff=more[3000].t;
 assert.deepEqual([...impulsePullbackSignals(more.slice(0,3000))],[...impulsePullbackSignals(more)].filter(([t])=>t<cutoff));
});

