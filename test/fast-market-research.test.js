import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {FAST_PROFILES,FastResearch,fastSignals,fastOutcome,advanceFast,fetchFastBars,validateFastBars} from "../src/fast-market-research.js";
const now=Date.UTC(2026,10,29,12),p=FAST_PROFILES[0];
const bars=(p,t=now)=>Array.from({length:100},(_,i)=>({time:t-(100-i)*p.step,open:100,high:102,low:98,close:100,volume:100}));
const sig=()=>({reason:"SIGNAL",signals:[{policy:"LIQUIDITY_SWEEP",side:1,atr:4}]});
const none=()=>({reason:"NO_SETUP",signals:[]});
test("fast scanner isolates twelve fixed profiles, including Bitget metals",()=>{
 assert.equal(FAST_PROFILES.length,12);assert.equal(new Set(FAST_PROFILES.map(p=>p.id)).size,12);
 assert.equal(FAST_PROFILES.filter(p=>p.venue==="BITGET").length,2);
 assert.equal(fastSignals(p,bars(p)).signals.length,0);
 const volatile=bars(p);volatile.at(-1).low=96;volatile.at(-1).close=101;assert.equal(fastSignals(p,volatile).reason,"VOLATILITY_GATE");
 const b=bars(p).map(x=>({...x,high:101,low:99}));b.at(-1).low=98;b.at(-1).close=100.5;
 assert.ok(fastSignals(p,b).signals.some(s=>s.policy==="LIQUIDITY_SWEEP"&&s.side===1));
 assert.throws(()=>validateFastBars(p,b,now+p.step),/STALE/);
});
test("fast outcome models both costs and takes stop before target",()=>{
 const b=bars(p,now+p.step);b.at(-1).low=90;b.at(-1).high=120;
 for(const stress of [false,true]){const x=fastOutcome(p,{signalAt:now-p.step,side:1,atr:4},b,stress);assert.equal(x.reason,"STOP");assert.ok(x.net<0);}
});
test("provider routes and exact closed candle cadence verified",async()=>{
 for(const x of [p,FAST_PROFILES.at(-1)]){
 const fetcher=async url=>{assert.equal(url.hostname,x.venue==="BITGET"?"api.bitget.com":"data-api.binance.vision");assert.equal(url.searchParams.get("symbol"),x.coin+"USDT");const data=bars(x).map(b=>[b.time,b.open,b.high,b.low,b.close,b.volume]);return {ok:true,json:async()=>x.venue==="BITGET"?{code:"00000",data}:data};};
 assert.equal((await fetchFastBars(x,now,fetcher)).length,100);
 }
 await assert.rejects(()=>fetchFastBars({...p,coin:"BAD"},now),/UNAPPROVED/);
});
test("no retrospective entries or duplicate results; restart preserves independent scanner",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"fast-test-"));try{
 const fetcher=async url=>{const x=FAST_PROFILES.find(x=>url.searchParams.get("symbol")===x.coin+"USDT"&&url.searchParams.get("interval")===x.tf);const data=bars(x).map(b=>[b.time,b.open,b.high,b.low,b.close,b.volume]);return {ok:true,json:async()=>x.venue==="BITGET"?{code:"00000",data}:data};};
 const a=await new FastResearch(dir,{clock:()=>now,fetcher}).init();await a.scan();assert.equal(a.report().current,12);assert.equal(a.report().signals,0);
 const b=await new FastResearch(dir,{clock:()=>now}).init();assert.equal(b.report().current,12);
 const r=b.state.rows[p.id];advanceFast(p,r,bars(p,now+p.step),now+p.step,sig);assert.ok(r.cohorts.LIQUIDITY_SWEEP.pending);
 const next=bars(p,now+2*p.step);next.at(-1).low=90;next.at(-1).high=120;advanceFast(p,r,next,now+2*p.step,none);assert.equal(r.cohorts.LIQUIDITY_SWEEP.base.n,1);advanceFast(p,r,next,now+2*p.step,none);assert.equal(r.cohorts.LIQUIDITY_SWEEP.base.n,1);
 const saved=JSON.parse(await readFile(join(dir,"fast-market-research-v1.json"),"utf8"));assert.equal(saved.mode,"FAST_MARKET_RESEARCH_ONLY");
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("terminal identifies research as hypothetical and clears at sign-in",async()=>{
 const h=await readFile(new URL("../public/active-v4.html",import.meta.url),"utf8"),j=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8");assert.ok(h.includes('id="fastRows"'));assert.match(h,/no real orders or actual paper fills/);assert.ok(j.includes('renderFast(s.fastResearch,s.fastResearchInitError)'));assert.ok(j.includes('put("fastStatus","Sign in to view")'));
});

test("fast rejection diagnostics distinguish invalid levels and cost-adjusted risk without changing legacy reason",()=>{
 const b=bars(p,now+p.step);
 const invalid=fastOutcome(p,{signalAt:now-p.step,side:1,atr:100},b);
 assert.equal(invalid.state,"REJECTED");assert.equal(invalid.reason,"SIZE_OR_LEVEL");
 assert.equal(invalid.diagnostic.reason,"INVALID_STOP_OR_TARGET");
 const small=fastOutcome(p,{signalAt:now-p.step,side:1,atr:.05},b);
 assert.equal(small.state,"REJECTED");assert.equal(small.reason,"COST_ADJUSTED_R");
 assert.equal(small.diagnostic.reason,"MODELED_COSTS_EXCEED_REFERENCE_REWARD");
 assert.ok(small.diagnostic.netReferenceRewardUSDT<0);
 assert.equal(small.diagnostic.observedSpreadBps,null);
 assert.equal(small.diagnostic.feeBpsPerSide,10);
});
test("fast rejection counts retain old unknown reasons and classify base/stress once per completed pair",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"fast-reject-test-"));try{
 const a=await new FastResearch(dir,{clock:()=>now}).init();
 const r=a.state.rows[p.id],c=r.cohorts.LIQUIDITY_SWEEP;
 c.rejected=5;r.gates.COST_OR_SIZE_REJECTED=5;
 const report=()=>a.report().rows.find(x=>x.id===p.id).cohorts.find(x=>x.policy==="LIQUIDITY_SWEEP").rejectionDiagnostics;
 assert.equal(report().legacyUnclassified,5);
 advanceFast(p,r,bars(p),now,none);
 const small=()=>({reason:"SIGNAL",signals:[{policy:"LIQUIDITY_SWEEP",side:1,atr:.05}]});
 advanceFast(p,r,bars(p,now+p.step),now+p.step,small);
 const next=bars(p,now+2*p.step);
 advanceFast(p,r,next,now+2*p.step,none);
 advanceFast(p,r,next,now+2*p.step,none);
 assert.equal(c.rejected,6);assert.equal(r.gates.COST_OR_SIZE_REJECTED,6);
 const d=report();assert.equal(d.legacyUnclassified,5);assert.equal(d.detailedPairs,1);
 assert.equal(d.base.MODELED_COSTS_EXCEED_REFERENCE_REWARD,1);
 assert.equal(d.stress.MODELED_COSTS_EXCEED_REFERENCE_REWARD,1);
 assert.equal(d.recent.length,1);assert.equal(c.base.n,0);assert.equal(c.stress.n,0);
 assert.equal(d.recent[0].base.slippageBpsPerSide,8);
 assert.equal(d.recent[0].stress.slippageBpsPerSide,19);
 }finally{await rm(dir,{recursive:true,force:true});}
});
