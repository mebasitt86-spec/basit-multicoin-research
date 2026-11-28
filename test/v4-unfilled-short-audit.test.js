import test from "node:test";
import assert from "node:assert/strict";
import {savedUnfilledShortEvents,auditUnfilledShortCoin,summarizeUnfilledShortAudit} from "../src/v4-blocked-outcome-audit.js";
const S=1800000,T=Date.UTC(2026,10,28,10),bars=Array.from({length:300},(_,i)=>({time:T-(300-i)*S,open:100,close:100,high:101,low:99,volume:100}));
const event=(i,reason)=>({type:"CLOSED_SIGNAL_UNFILLED",side:"SHORT",signalPolicy:"V4_TREND_RECLAIM_SHORT",signalCandleAt:new Date(bars[i].time).toISOString(),denialEvidence:"OBSERVED_FIRST_REJECTED_ENTRY_QUOTE",observedFirstDenialReason:reason});
test("unfilled SHORT research selects saved expired eligible windows only and deduplicates",()=>{
 const x=event(280,"V4_SAME_SIDE_CONCENTRATION_LIMIT"),p=event(295,"PORTFOLIO_DEFENSIVE_NET_R_FLOOR");
 const book={events:[x,x,p,{...x,side:"LONG"},{...x,type:"CLOSED_BAR_SIGNAL"},{...x,signalPolicy:"UNKNOWN"},event(299,"EXPIRED")]};
 const before=JSON.stringify(book);
 assert.equal(savedUnfilledShortEvents(book,T).length,2);
 const result=auditUnfilledShortCoin("BTC",book,bars,T);
 assert.equal(result.rows[0].state,"COMPARED");assert.equal(result.rows[1].state,"PENDING");
 assert.ok(result.rows[0].stress.pnlUSDT<result.rows[0].normal.pnlUSDT);
 const summary=summarizeUnfilledShortAudit([result],T);
 assert.equal(summary.counts.compared,1);assert.equal(summary.counts.pending,1);
 assert.equal(summary.byFirstDenial.V4_SAME_SIDE_CONCENTRATION_LIMIT.compared,1);
 assert.equal(summary.byFirstDenial.PORTFOLIO_DEFENSIVE_NET_R_FLOOR.base.netUSDT,null);
 assert.equal(summary.qualifiedForTrading,false);assert.equal(JSON.stringify(book),before);
});
test("unfilled audit fails closed for stale candles and unknown denial remains unknown",()=>{
 const x={...event(280,"SOME_REASON"),denialEvidence:"NOT_CAPTURED"};
 assert.throws(()=>auditUnfilledShortCoin("BTC",{events:[x]},bars.slice(0,-1),T),/STALE/);
 const result=auditUnfilledShortCoin("BTC",{events:[x]},bars,T);
 assert.equal(result.rows[0].firstDenial,"UNKNOWN");
});
