import test from "node:test";
import assert from "node:assert/strict";
import {ExactExitDepthObserver} from "../src/spot-venue-depth-research.js";

const groups={V4:{books:{OP:{position:{side:-1,qty:830}}}}};
const baseTime=Date.UTC(2026,11,21,18);
const makeQuotes=(t,qty=1000)=>new Map([["OP",{receivedAt:t,bidQty:10,askQty:qty}]]);
const response={ok:true,json:async()=>({bids:[[.0588,400]],asks:[[.0589,1000]]})};
const diagnostics=o=>o.report().positionDiagnostics[0];

test("fresh sufficient top book, missing and stale quotes explain a skipped exact-depth request",async()=>{
 let calls=0,t=baseTime;const o=new ExactExitDepthObserver({clock:()=>t,fetcher:async()=>{calls++;return response;}});
 await o.scan(groups,makeQuotes(t));
 assert.equal(diagnostics(o).status,"NOT_REQUIRED_TOP_BOOK_SUFFICIENT");
 assert.equal(diagnostics(o).topQuantity,1000);assert.equal(diagnostics(o).quantity,830);
 assert.equal(diagnostics(o).lastDepthSnapshot,null);
 t+=2000;await o.scan(groups,makeQuotes(t-1501,10));
 assert.equal(diagnostics(o).status,"STRICT_QUOTE_STALE_OR_UNAVAILABLE");
 assert.equal(diagnostics(o).quoteAgeMs,1501);
 await o.scan(groups,new Map());assert.equal(diagnostics(o).quoteAgeMs,null);
 assert.equal(diagnostics(o).status,"STRICT_QUOTE_STALE_OR_UNAVAILABLE");
 await o.scan(groups,makeQuotes(t+1,10));assert.equal(diagnostics(o).status,"STRICT_QUOTE_STALE_OR_UNAVAILABLE");
 assert.equal(calls,0);
});

test("insufficient fresh depth retains original 15-second scheduling; old snapshot never executable",async()=>{
 let calls=0,t=baseTime;const o=new ExactExitDepthObserver({clock:()=>t,fetcher:async url=>{calls++;assert.equal(url.searchParams.get("symbol"),"OPUSDT");return response;}});
 await o.scan(groups,makeQuotes(t,10));
 assert.equal(diagnostics(o).status,"REFRESHED");
 assert.equal(o.report().rows[0].snapshotStatus,"RECENT_UNVERIFIED_SNAPSHOT");
 assert.equal(o.report().rows[0].executionEligible,false);
 t+=2000;await o.scan(groups,makeQuotes(t,10));
 assert.equal(diagnostics(o).status,"DEPTH_FETCH_COOLDOWN");assert.equal(calls,1);
 assert.equal(diagnostics(o).lastDepthSnapshot.snapshotStatus,"HISTORICAL_SNAPSHOT");
 await o.scan(groups,makeQuotes(t));assert.equal(diagnostics(o).status,"NOT_REQUIRED_TOP_BOOK_SUFFICIENT");
 t+=180000;
 await o.scan(groups,makeQuotes(t));assert.equal(calls,1);
 assert.equal(o.report().rows[0].snapshotStatus,"HISTORICAL_SNAPSHOT");assert.equal(o.report().executionEligible,false);
 await o.scan(groups,makeQuotes(t,10));assert.equal(calls,2);assert.equal(diagnostics(o).status,"REFRESHED");
 await o.scan({V4:{books:{}}},new Map());
 assert.equal(o.report().positionDiagnostics.length,0);
 assert.equal(o.report().rows.length,1); // retain prior diagnostic evidence
});

test("HTTP error and existing exponential cooldown remain visible without extra REST requests",async()=>{
 let calls=0,t=baseTime;const o=new ExactExitDepthObserver({clock:()=>t,fetcher:async()=>{calls++;return {ok:false,status:429};}});
 await o.scan(groups,makeQuotes(t,10));assert.equal(diagnostics(o).status,"DEPTH_FETCH_ERROR");
 assert.equal(diagnostics(o).lastDepthSnapshot.error,"HTTP_429");assert.equal(o.report().rows[0].snapshotStatus,"FETCH_ERROR");
 t+=15000;await o.scan(groups,makeQuotes(t,10));assert.equal(calls,1);
 assert.equal(diagnostics(o).status,"DEPTH_FETCH_COOLDOWN");
 t+=45000;await o.scan(groups,makeQuotes(t,10));assert.equal(calls,2);
 assert.equal(diagnostics(o).status,"DEPTH_FETCH_ERROR");
});

test("in-flight status is diagnostic only and never adds concurrent requests",async()=>{
 let release,calls=0,t=baseTime;const gate=new Promise(r=>release=r);
 const o=new ExactExitDepthObserver({clock:()=>t,fetcher:async()=>{calls++;await gate;return response;}});
 const first=o.scan(groups,makeQuotes(t,10));await o.scan(groups,makeQuotes(t,10));
 assert.equal(calls,1);assert.equal(diagnostics(o).status,"DEPTH_FETCH_IN_PROGRESS");
 release();await first;
 assert.equal(diagnostics(o).status,"REFRESHED");assert.equal(diagnostics(o).executionEligible,false);
});
