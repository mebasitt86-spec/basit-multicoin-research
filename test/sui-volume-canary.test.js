import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {advancePaper} from "../src/paper.js";
import {signalSeries} from "../src/strategy.js";
import {defaultCoinConfig,defaultState} from "../src/config.js";
import {SuiVolumeCanary,SUI_CANARY_PROFILE} from "../src/sui-volume-canary.js";
const STEP=4*3600000,NOW=Date.UTC(2026,10,14,16,0,0);
const bars=n=>Array.from({length:n},(_,i)=>{
 const p=1+.0002*i;return {time:NOW-n*STEP+i*STEP,open:p,high:p+.002,
  low:p-.002,close:p+.0001,volume:100+i%13};
});
test("external canary signal override never changes existing default paper engine",()=>{
 const h=bars(300),p={...defaultCoinConfig("SUI"),timeframe:"4h"};
 const baseline=advancePaper(null,h,p,{}, {quoteDrivenEntries:true});
 const same=advancePaper(null,h,p,{}, {quoteDrivenEntries:true,signals:signalSeries(h,p).signals});
 // Invalid override must fail closed, not corrupt the book.
 assert.equal(baseline.newCandles,1);
 assert.ok(baseline.book);
 assert.throws(()=>advancePaper(null,h,p,{}, {quoteDrivenEntries:true,signals:[1]}),/Invalid independent/);
 assert.throws(()=>advancePaper(null,h,p,{}, {quoteDrivenEntries:true,signals:Array(h.length).fill(2)}),/Invalid independent/);
 assert.equal(same.book?.pendingSignal,baseline.book?.pendingSignal);
 assert.deepEqual(same.book?.events,baseline.book?.events);
});
test("SUI 4h canary starts only on the last closed candle and preserves separate state across restart",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"basit-sui-canary-"));
 const baseline=defaultState(),baselineText=JSON.stringify(baseline);
 try{
  const store=await new SuiVolumeCanary(dir).init();
  const first=await store.scan(bars(350),{},NOW);
  assert.equal(first.changed,true);
  assert.equal(first.newCandles,1,"historical trades must not be fabricated at bootstrap");
  assert.equal(store.snapshot().initialized,true);
  assert.equal(store.snapshot().performance?.trades??0,0);
  assert.equal(SUI_CANARY_PROFILE.riskPct,0.15);
  assert.equal(store.snapshot().autoPromotion,false);
  assert.equal((await store.scan(bars(350),{},NOW)).changed,false);
  const again=await new SuiVolumeCanary(dir).init();
  assert.equal(again.snapshot().lastProcessedCandleAt,new Date(NOW-STEP).toISOString());
  assert.equal(JSON.stringify(baseline),baselineText);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("separate SUI paper canary accepts observed bid/ask only, persists exits, rejects stale data",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"basit-sui-quotes-"));
 try{
  const lab=await new SuiVolumeCanary(dir).init();
  const snapshot=lab.state;
  snapshot.book={coin:"SUI",timeframe:"4h",capital:1000,realizedEquity:1000,
   lastProcessedTime:NOW-STEP,pendingSignal:1,pendingSignalTime:NOW-STEP,
   pendingSignalAtr:.04,position:null,trades:[],events:[]};
  await writeFile(join(dir,"sui-4h-volume-canary.json"),JSON.stringify(snapshot));
  const restarted=await new SuiVolumeCanary(dir).init();
  const at=NOW+1000;
  const quote=(bid,ask,receivedAt)=>({coin:"SUI",symbol:"SUIUSDT",bid,ask,bidQty:500,
   askQty:500,receivedAt,spreadBps:(ask-bid)/((bid+ask)/2)*10000});
  const before=await restarted.observedQuote(quote(1,1.001,at),{},at+5000);
  assert.equal(before.changed,false,"stale reference cannot enter");
  const entry=await restarted.observedQuote(quote(1,1.001,at),{},at);
  assert.equal(entry.changed,true);
  assert.equal(entry.kind,"ENTRY");
  assert.equal(restarted.snapshot().open.side,"LONG");
  const exitAt=at+3000;
  const exit=await restarted.observedQuote(quote(.91,.911,exitAt),{},exitAt);
  assert.equal(exit.changed,true);
  assert.equal(exit.kind,"EXIT");
  assert.equal(restarted.snapshot().performance.trades,1);
  assert.equal(restarted.snapshot().open,null);
  assert.equal(restarted.snapshot().lastExits[0].executionSource,"BINANCE_SPOT_BEST_BID_ASK");
  const reloaded=await new SuiVolumeCanary(dir).init();
  assert.equal(reloaded.snapshot().performance.trades,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("incompatible canary version fails without wiping saved positions",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"basit-canary-safety-"));
 try{
  const lab=await new SuiVolumeCanary(dir).init();
  const file=join(dir,"sui-4h-volume-canary.json");
  const data={...lab.state,experiment:"unexpected-mutation",book:{coin:"SUI",timeframe:"4h",position:{side:1}}};
  await writeFile(file,JSON.stringify(data));
  await assert.rejects(()=>new SuiVolumeCanary(dir).init(),/Incompatible/);
  const after=JSON.parse(await readFile(file,"utf8"));
  assert.equal(after.experiment,"unexpected-mutation","never reset an unknown existing file");
 }finally{await rm(dir,{recursive:true,force:true});}
});
