import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {EXPANSION_COINS,EXPANSION_PROFILES,ExpansionObserver,advanceExpansion,expansionOutcome,fetchExpansionBars} from "../src/expansion-observer.js";
const p=EXPANSION_PROFILES.find(x=>x.id==="FET_30m"),step=p.step,now=Date.UTC(2026,10,28,18),base=now-500*step;
const bars=(at=now)=>Array.from({length:500},(_,i)=>({time:at-(500-i)*step,open:100,high:101,low:99,close:100,volume:1000}));
const signal=b=>({signals:b.map(()=>-1),policies:b.map(()=>"V4_SWEEP_RECLAIM_SHORT"),atr:b.map(()=>2)});
const none=b=>({signals:b.map(()=>0),policies:b.map(()=>""),atr:b.map(()=>2)});
const blank=()=>({lastClosedAt:null,signals:0,skippedBusy:0,missedWindows:0,pending:null,recent:[],base:{n:0,wins:0,losses:0,net:0,gain:0,loss:0,rejected:0},stress:{n:0,wins:0,losses:0,net:0,gain:0,loss:0,rejected:0},unavailable:0});
test("expansion universe is isolated and scanner never backfills a starting signal",()=>{
 assert.equal(EXPANSION_COINS.length,14);assert.equal(EXPANSION_PROFILES.length,22);
 const r=blank();advanceExpansion(p,r,bars(),now,signal);
 assert.equal(r.signals,0);assert.equal(r.pending,null);
 advanceExpansion(p,r,bars(now+step),now+step,signal);
 assert.equal(r.signals,1);assert.ok(r.pending);assert.equal(r.base.n,0);
 advanceExpansion(p,r,bars(now+step),now+step,signal);
 assert.equal(r.signals,1);
});
test("prospective signal evaluates only subsequent complete candles; stop-first and accounting once",()=>{
 const r=blank();advanceExpansion(p,r,bars(),now,none);
 advanceExpansion(p,r,bars(now+step),now+step,signal);
 assert.equal(expansionOutcome(p,r.pending,bars(now+step),false).state,"PENDING");
 const b=bars(now+2*step);b.at(-1).high=105;b.at(-1).low=90;
 advanceExpansion(p,r,b,now+2*step,none);
 assert.equal(r.pending,null);assert.equal(r.recent[0].base.reason,"STOP");assert.ok(r.base.net<0);assert.equal(r.base.n,1);
 advanceExpansion(p,r,b,now+2*step,none);assert.equal(r.base.n,1);
});
test("reject stale/gapped/future candles and count unobserved signal windows separately",()=>{
 const r=blank();advanceExpansion(p,r,bars(),now,none);
 assert.throws(()=>advanceExpansion(p,r,bars(),now+step,signal),/STALE/);
 advanceExpansion(p,r,bars(now+3*step),now+3*step,signal);
 assert.equal(r.missedWindows,2);assert.equal(r.signals,1);
});
test("fetch bounded approved public markets and persist independently across restart",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"expansion-observer-"));
 try{
  const fetcher=async url=>{
   assert.equal(url.hostname,"data-api.binance.vision");
   assert.ok(EXPANSION_PROFILES.some(p=>p.coin+"USDT"===url.searchParams.get("symbol")&&p.tf===url.searchParams.get("interval")));
   const ms={"15m":900000,"30m":1800000,"1h":3600000}[url.searchParams.get("interval")],end=Number(url.searchParams.get("endTime"))+1;
   return {ok:true,json:async()=>Array.from({length:500},(_,i)=>[end-(500-i)*ms,"100","101","99","100","1000"])};
  };
  const o=await new ExpansionObserver(dir,{clock:()=>now,fetcher}).init();
  await o.scan();const x=o.report();assert.equal(x.current,22);assert.equal(x.signals,0);assert.equal(x.paperEntriesCreated,false);
  const restored=await new ExpansionObserver(dir,{clock:()=>now,fetcher}).init();assert.equal(restored.report().current,22);
  assert.equal(restored.report().signals,0);
  const data=JSON.parse(await readFile(join(dir,"expansion-observer-v1.json"),"utf8"));assert.equal(data.mode,"EXPANSION_SIGNAL_RESEARCH_ONLY");assert.equal(Object.keys(data.rows).length,22);
  await assert.rejects(()=>fetchExpansionBars({...p,coin:"BAD"},now,fetcher),/UNAPPROVED/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("LONG research has directional costs and stop-first handling",()=>{
 const lp=EXPANSION_PROFILES.find(x=>x.id==="NIGHT_30m_LONG");assert.equal(lp.side,1);
 const r=blank(),long=b=>({signals:b.map(()=>1),policies:b.map(()=> "V4_TREND_RECLAIM_LONG"),atr:b.map(()=>2)});
 advanceExpansion(lp,r,bars(),now,none);advanceExpansion(lp,r,bars(now+step),now+step,long);assert.ok(r.pending);
 const b=bars(now+2*step);b.at(-1).high=110;b.at(-1).low=90;
 const win=bars(now+2*step);win.at(-1).high=110;
 const x=expansionOutcome(lp,r.pending,win,false);assert.equal(x.reason,"TARGET");assert.ok(x.net>0);
 advanceExpansion(lp,r,b,now+2*step,none);assert.equal(r.recent[0].base.reason,"STOP");assert.ok(r.base.net<0);
});
