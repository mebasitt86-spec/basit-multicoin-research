import test from "node:test";
import assert from "node:assert/strict";
import {auditBlockedCoin,summarizeBlockedAudit,savedBlockedLongEvents} from "../src/v4-blocked-outcome-audit.js";
const STEP=1800000,now=Date.UTC(2026,10,27,14);
const bars=Array.from({length:220},(_,i)=>({time:now-(220-i)*STEP,open:100,high:100.4,low:99.6,close:100,volume:100}));
const event=i=>({time:new Date(bars[i].time+STEP).toISOString(),side:"LONG",type:"V4_POLICY_SIGNAL_BLOCKED",signalPolicy:"V4_TREND_RECLAIM_LONG"});
test("only saved unique blocked LONG events are compared; equal horizon and no ledger changes",()=>{
 const book={events:[event(200),event(200),event(219),{...event(201),side:"SHORT"},{...event(202),type:"PAPER_ENTRY"}]};
 const before=JSON.stringify(book);
 const r=auditBlockedCoin("BTC",book,bars,now),s=summarizeBlockedAudit([r],now);
 assert.equal(s.counts.recorded,2);assert.equal(s.counts.compared,1);assert.equal(s.counts.pending,1);
 assert.ok(s.counts.followNetUSDT<0&&s.counts.reverseNetUSDT<0);
 assert.ok(s.counts.followStressNetUSDT<s.counts.followNetUSDT);
 assert.equal(s.realOrders,false);assert.equal(s.automaticPromotion,false);
 assert.equal(JSON.stringify(book),before);
});
test("long and reverse compare same completed sample, with conservative stop-first OHLC",()=>{
 const data=structuredClone(bars);data[201].high=104;data[201].low=96;
 const r=auditBlockedCoin("BTC",{events:[event(200)]},data,now).rows[0];
 assert.equal(r.state,"COMPARED");assert.equal(r.follow.reason,"STOP");assert.equal(r.reverse.reason,"STOP");
 assert.ok(r.follow.pnlUSDT<0&&r.reverse.pnlUSDT<0);
});
test("missing warmup and stale data are never counted as profitable or neutral samples",()=>{
 const r=auditBlockedCoin("BTC",{events:[event(4),event(219)]},bars,now);
 const s=summarizeBlockedAudit([r],now);
 assert.equal(s.counts.unavailable,1);assert.equal(s.counts.pending,1);assert.equal(s.counts.compared,0);
 assert.equal(s.counts.followNetUSDT,null);assert.equal(s.counts.reverseNetUSDT,null);
 assert.throws(()=>auditBlockedCoin("BTC",{events:[event(200)]},bars.slice(0,-1),now),/STALE/);
 assert.equal(savedBlockedLongEvents({events:[{...event(200),time:"invalid"}]},now).length,0);
});

test("exact sixth closed candle completes the predeclared research horizon",()=>{
 const r=auditBlockedCoin("BTC",{events:[event(213)]},bars,now);
 assert.equal(r.rows[0].state,"COMPARED");
});
