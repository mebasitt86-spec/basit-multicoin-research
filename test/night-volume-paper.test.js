import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {advancePaper} from "../src/paper.js";
import {signalSeries} from "../src/strategy.js";
import {defaultCoinConfig,defaultState} from "../src/config.js";
import {NightVolumePaper,NIGHT_PAPER_PROFILE} from "../src/night-volume-paper.js";
const STEP=4*3600000,NOW=Date.UTC(2026,10,14,16,0,0);
const bars=n=>Array.from({length:n},(_,i)=>{
 const p=1+.0002*i;return {time:NOW-n*STEP+i*STEP,open:p,high:p+.002,
  low:p-.002,close:p+.0001,volume:100+i%13};
});
test("external canary signal override never changes existing default paper engine",()=>{
 const h=bars(300),p={...defaultCoinConfig("NIGHT"),timeframe:"4h"};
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
test("NIGHT 4h canary starts only on the last closed candle and preserves separate state across restart",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"basit-night-canary-"));
 const baseline=defaultState(),baselineText=JSON.stringify(baseline);
 try{
  const store=await new NightVolumePaper(dir).init();
  const first=await store.scan(bars(350),{},NOW);
  assert.equal(first.changed,true);
  assert.equal(first.newCandles,1,"historical trades must not be fabricated at bootstrap");
  assert.equal(store.snapshot().initialized,true);
  assert.equal(store.snapshot().performance?.trades??0,0);
  assert.equal(NIGHT_PAPER_PROFILE.riskPct,0.15);
  assert.equal(store.snapshot().autoPromotion,false);
  assert.equal((await store.scan(bars(350),{},NOW)).changed,false);
  const again=await new NightVolumePaper(dir).init();
  assert.equal(again.snapshot().lastProcessedCandleAt,new Date(NOW-STEP).toISOString());
  assert.equal(JSON.stringify(baseline),baselineText);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("separate NIGHT paper canary accepts observed bid/ask only, persists exits, rejects stale data",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"basit-night-quotes-"));
 try{
  const lab=await new NightVolumePaper(dir).init();
  const snapshot=lab.state;
  snapshot.book={coin:"NIGHT",timeframe:"4h",capital:1000,realizedEquity:1000,
   lastProcessedTime:NOW-STEP,pendingSignal:1,pendingSignalTime:NOW-STEP,
   pendingSignalAtr:.04,position:null,trades:[],events:[]};
  await writeFile(join(dir,"night-4h-volume-canary.json"),JSON.stringify(snapshot));
  const restarted=await new NightVolumePaper(dir).init();
  const at=NOW+1000;
  const quote=(bid,ask,receivedAt)=>({coin:"NIGHT",symbol:"NIGHTUSDT",bid,ask,bidQty:500,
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
  const reloaded=await new NightVolumePaper(dir).init();
  assert.equal(reloaded.snapshot().performance.trades,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("incompatible canary version fails without wiping saved positions",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"basit-canary-safety-"));
 try{
  const lab=await new NightVolumePaper(dir).init();
  const file=join(dir,"night-4h-volume-canary.json");
  const data={...lab.state,experiment:"unexpected-mutation",book:{coin:"NIGHT",timeframe:"4h",position:{side:1}}};
  await writeFile(file,JSON.stringify(data));
  await assert.rejects(()=>new NightVolumePaper(dir).init(),/Incompatible/);
  const after=JSON.parse(await readFile(file,"utf8"));
  assert.equal(after.experiment,"unexpected-mutation","never reset an unknown existing file");
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("canary live PnL is only marked on fresh correct-symbol quote with sufficient executable-side depth",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"basit-night-mark-"));
 try{
  const lab=await new NightVolumePaper(dir).init();
  const now=Date.UTC(2026,10,14,12,0,0);
  lab.state.book={coin:"NIGHT",timeframe:"4h",capital:1000,realizedEquity:1000,
   lastProcessedTime:now-STEP,pendingSignal:0,position:{side:1,qty:100,entry:1,
    entryTime:now-STEP,entryFee:.1,stop:.96,target:1.1,exitMode:"atr_trail"},trades:[],events:[]};
  const quote={coin:"NIGHT",symbol:"NIGHTUSDT",bid:1.03,ask:1.031,
   bidQty:150,askQty:180,spreadBps:9.7,receivedAt:now-100};
  const good=lab.snapshot(now,quote,{feeBps:10,slippageBps:5});
  assert.equal(good.mark.status,"FRESH_EXECUTABLE_SIDE_ESTIMATE");
  assert.ok(good.mark.estimatedNetPnlUSDT>0);
  assert.ok(good.mark.estimatedEquityUSDT>1000);
  for(const [q,status] of [
   [{...quote,receivedAt:now-1700},"STALE_OR_FUTURE_QUOTE"],
   [{...quote,coin:"BTC"},"QUOTE_SYMBOL_MISMATCH_OR_MISSING"],
   [{...quote,bidQty:10},"INSUFFICIENT_TOP_BOOK_DEPTH"],
   [{...quote,spreadBps:30},"SPREAD_TOO_WIDE"]]){
   const out=lab.snapshot(now,q);
   assert.equal(out.mark.status,status);
   assert.equal(out.mark.estimatedNetPnlUSDT,null);
   assert.equal(out.mark.estimatedEquityUSDT,null);
  }
  const noQuote=lab.snapshot(now);
  assert.equal(noQuote.mark.estimatedNetPnlUSDT,null);
  assert.equal(noQuote.mark.status,"QUOTE_SYMBOL_MISMATCH_OR_MISSING");
  assert.equal(lab.snapshot(now,quote).separateFromBaseline,true);
 }finally{await rm(dir,{recursive:true,force:true});}
});
