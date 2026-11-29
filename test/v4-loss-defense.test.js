import test from "node:test";
import assert from "node:assert/strict";
import {v4LossDefense,applyV4LossDefense} from "../src/v4-loss-defense.js";
const base=Date.UTC(2026,10,29);
const books=values=>({OP:{trades:values.map((netPnl,i)=>({entryTime:new Date(base+i*1000-500).toISOString(),exitTime:new Date(base+i*1000).toISOString(),netPnl,side:"SHORT",qty:1,entryPrice:100,exitPrice:101}))}});
test("three successive saved losses activate half-risk until two winning exit times",()=>{
 const d=v4LossDefense(books([1,-1,-1,-1]),base+10000);
 assert.equal(d.defensive,true);assert.equal(d.lossStreak,3);
 assert.equal(v4LossDefense(books([1,-1,-1,-1,1]),base+10000).defensive,true);
 assert.equal(v4LossDefense(books([1,-1,-1,-1,1,1]),base+10000).defensive,false);
 assert.equal(v4LossDefense(books([1,-1,-1,-1,1,-1,1]),base+10000).defensive,true);
});
test("defense caps only new admission and never increases smaller pilot risk",()=>{
 const admission={profile:{riskPct:.15,maxExposurePct:5,stopAtr:1.7,targetAtr:3.1},minimumNetReferenceR:1.3};
 const d=v4LossDefense(books([-1,-1,-1]),base+10000);
 const x=applyV4LossDefense(admission,d);
 assert.equal(x.profile.riskPct,.075);assert.equal(x.profile.maxExposurePct,2.5);
 assert.equal(x.profile.stopAtr,1.7);assert.equal(x.minimumNetReferenceR,1.3);
 assert.equal(admission.profile.riskPct,.15);
 assert.equal(applyV4LossDefense({profile:{riskPct:.03,maxExposurePct:1}},d).profile.riskPct,.03);
});
test("future, duplicates, invalid rows cannot manufacture a loss streak",()=>{
 const b=books([-1,-1,-1]);b.OP.trades.push({...b.OP.trades[0]}, {exitTime:new Date(base).toISOString(),netPnl:null});
 const d=v4LossDefense(b,base+1000);assert.equal(d.closed,2);assert.equal(d.defensive,false);assert.equal(d.invalid,1);
 assert.equal(v4LossDefense(b,base+10000).closed,3);
});
test("same-time correlated wins do not count as two recovery events",()=>{
 const b=books([-1,-1,-1,1]);b.LINK={trades:[{...b.OP.trades.at(-1)}]};
 const d=v4LossDefense(b,base+10000);assert.equal(d.defensive,true);assert.equal(d.recoveryWins,1);
});
