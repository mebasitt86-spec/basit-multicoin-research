import test from "node:test";
import assert from "node:assert/strict";
import {v4TenSecondDecision,V4_TEN_SECOND_RESEARCH_ID,
 v4TenSecondResearchSnapshot} from "../src/v4-ten-second-research.js";

const STEP30=1800000,STEP10=10000;
const now=Date.UTC(2026,11,18,12,0,0);
function context(direction=1){
 return Array.from({length:200},(_,i)=>{
  const close=direction===1?100+i*.08:200-i*.08;
  return {time:now-STEP30-(199-i)*STEP30,open:close-.01,
   high:close+.04,low:close-.04,close,volume:10000};
 });
}
function micro(direction=1){
 const start=now-410000;
 const rows=Array.from({length:40},(_,i)=>{
  let close=direction===1?110+i*.004:120-i*.004;
  let open=direction===1?close-.002:close+.002;
  let high=close+.006,low=close-.006;
  if(i===37){
   low=direction===1?close-.03:close-.006;
   high=direction===-1?close+.03:close+.006;
  }
  if(i===39){
   close=direction===1?110+38*.004+.03:120-38*.004-.03;
   open=direction===1?close-.025:close+.025;
   high=direction===1?close+.005:close+.03;
   low=direction===1?close-.03:close-.005;
  }
  const buy=direction===1?700:250,sell=direction===1?250:700;
  return {time:start+i*STEP10,open,high,low,close,volume:10,
   buyNotionalUSDT:buy,sellNotionalUSDT:sell,
   quoteVolumeUSDT:buy+sell,tradeCount:16};
 });
 return rows;
}

test("10-second independent LONG signal requires completed bullish 30m regime, micro reclaim, trade flow and fresh quote",()=>{
 const contextBars=context(1),microBars=micro(1);
 const quote={coin:"BTC",symbol:"BTCUSDT",bid:111,ask:111.001,
  spreadBps:.1,receivedAt:now-100};
 const r=v4TenSecondDecision({contextBars,microBars,quote,now});
 assert.equal(r.id,V4_TEN_SECOND_RESEARCH_ID);
 assert.equal(r.side,1,r.reason);
 assert.equal(r.policy,"V4_10S_REGIME_PULLBACK_LONG");
 assert.equal(r.mode,"FORWARD_10S_SIGNAL_SHADOW");
 assert.equal(r.entriesCreated,false);
 assert.equal(r.realOrders,false);
});

test("10-second SHORT signal is mirrored and requires bearish 30m regime and sell-flow confirmation",()=>{
 const r=v4TenSecondDecision({contextBars:context(-1),microBars:micro(-1),
  quote:{coin:"BTC",symbol:"BTCUSDT",bid:111,ask:111.001,
   spreadBps:.1,receivedAt:now-100},now});
 assert.equal(r.side,-1,r.reason);
 assert.equal(r.policy,"V4_10S_REGIME_PULLBACK_SHORT");
});

test("10-second shadow fails closed for missing or gapped micro bars",()=>{
 const contextBars=context(1),microBars=micro(1);
 assert.equal(v4TenSecondDecision({contextBars,microBars:microBars.slice(1),
  quote:{bid:1,ask:1.0001,spreadBps:1,receivedAt:now-10},now}).reason,
  "WAIT_FOR_40_CONTIGUOUS_CLOSED_10S_BARS");
 const gap=micro(1);gap[20]={...gap[20],time:gap[20].time+STEP10};
 assert.equal(v4TenSecondDecision({contextBars,microBars:gap,
  quote:{bid:1,ask:1.0001,spreadBps:1,receivedAt:now-10},now}).reason,
  "WAIT_FOR_40_CONTIGUOUS_CLOSED_10S_BARS");
});

test("10-second candidate requires fresh narrow spread; it cannot bypass the primary V4 policy guard",()=>{
 const contextBars=context(1),microBars=micro(1);
 const stale=v4TenSecondDecision({contextBars,microBars,
  quote:{bid:111,ask:111.001,spreadBps:.1,receivedAt:now-2000},now});
 assert.equal(stale.side,0);
 assert.equal(stale.reason,"WAIT_FOR_FRESH_SPOT_QUOTE");
 const wide=v4TenSecondDecision({contextBars,microBars,
  quote:{bid:111,ask:111.1,spreadBps:20,receivedAt:now-100},now});
 assert.equal(wide.side,0);
 assert.equal(wide.reason,"10S_SPREAD_GATE");
});

test("10-second research snapshot is explicitly shadow-only and never a saved fill",()=>{
 const out=v4TenSecondResearchSnapshot({marketsConfigured:31,marketsWithContext:30,
  barsScanned:120,longSignals:4,shortSignals:2,asOf:new Date(now).toISOString(),
  latestByCoin:{BTC:{side:1,reason:"V4_10S_LONG_SHADOW_SIGNAL",checkedAt:new Date(now).toISOString()}}});
 assert.equal(out.mode,"V4_10_SECOND_MICRO_ENTRY_RESEARCH");
 assert.equal(out.longSignals,4);
 assert.equal(out.entriesEnabled,false);
 assert.equal(out.paperEntriesCreated,false);
 assert.equal(out.ledgerModified,false);
 assert.equal(out.realOrders,false);
});
