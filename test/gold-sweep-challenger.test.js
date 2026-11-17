import test from "node:test";
import assert from "node:assert/strict";
import {goldSweepConfirm,planGoldSweepPaperEntry} from "../src/gold-sweep-challenger.js";
const T=Date.parse("2026-11-17T13:30:00Z"),M=1800000;
function example(){
 const bars=Array.from({length:80},(_,i)=>({t:T-(79-i)*M,o:3868,h:3871,l:3859,c:3867,v:500}));
 bars[78]={t:T-2*M,o:3867,h:3870.71,l:3859.51,c:3864.09,v:12196.969};
 bars[79]={t:T-M,o:3864.07,h:3864.07,l:3842.81,c:3857.21,v:28711.643};
 bars.push({t:T,o:3857.21,h:3870.19,l:3856.88,c:3867.73,v:22368.569});
 return bars;
}
test("nov 17 example waits for confirmed candle and creates a genuinely separate LONG research signal",()=>{
 const rows=example(),s=goldSweepConfirm(rows);
 assert.equal(s.side,"LONG");assert.equal(s.sweepExtreme,3842.81);
 assert.equal(s.sweepAt,T-M);assert.equal(s.signalAt,T);
 assert.equal(s.realOrders,false);assert.equal(s.experimental,true);
 assert.equal(goldSweepConfirm(rows.slice(0,-1)),null);
 const p=planGoldSweepPaperEntry(s,3867.8,3868,1000);
 assert.ok(p);assert.equal(p.side,"LONG");assert.ok(p.stop<3842.81);
 assert.ok(p.target>p.entry);assert.ok(p.notional<1200);
 assert.equal(p.paperOnly,true);
});
test("reject if no previous-level sweep, no confirmation, stale incomplete bars or weak volume",()=>{
 const b=example();b[79].l=3859.5;
 assert.equal(goldSweepConfirm(b),null);
 const q=example();q[80].c=3858;assert.equal(goldSweepConfirm(q),null);
 const z=example();z[80].v=0;assert.equal(goldSweepConfirm(z),null);
 const broken=example();broken[80].t+=60000;assert.equal(goldSweepConfirm(broken),null);
});
test("sweep signal is computed from closed candles with no future information",()=>{
 const b=example(),original=goldSweepConfirm(b);
 b.push({t:T+M,o:3867.73,h:4000,l:3857,c:3999,v:1000000});
 assert.deepEqual(goldSweepConfirm(b.slice(0,-1)),original);
});
test("never force a paper entry when proposed stop too wide or quote invalid",()=>{
 const s=goldSweepConfirm(example());
 assert.equal(planGoldSweepPaperEntry(s,3900,3901,1000),null);
 assert.equal(planGoldSweepPaperEntry(s,3850,3849,1000),null);
 assert.equal(planGoldSweepPaperEntry(s,3868,3869,0),null);
});
