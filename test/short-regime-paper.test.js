import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {defaultCoinConfig,defaultState,INTERVAL_MS} from "../src/config.js";
import {ShortRegimePaper,SHORT_REGIME_COINS,stricterShortSignals,
 eligibleOriginalShortProfile,independentShortProfile} from "../src/short-regime-paper.js";
import {compareShortRegimeHistory} from "../src/short-regime-research.js";
import {signalSeries} from "../src/strategy.js";
const STEP=INTERVAL_MS["30m"],NOW=Date.UTC(2026,10,16,18,0,0);
const baseline=defaultState();
const bars=(n,coin="LINK")=>Array.from({length:n},(_,i)=>{
 const mid=(coin==="LINK"?9:1.25)+0.012*Math.sin(i/13)+
  0.006*Math.sin(i/5)-.00015*i;
 const open=mid+.001*Math.sin(i/2),close=mid+.001*Math.cos(i/2);
 return {time:NOW-n*STEP+i*STEP,open,close,
  high:Math.max(open,close)+.012,low:Math.min(open,close)-.012,
  volume:200+i%21};
});
const costs={feeBps:10,slippageBps:5};
const q=(coin,bid,ask,at)=>({coin,symbol:coin+"USDT",bid,ask,
 bidQty:600,askQty:600,receivedAt:at,
 spreadBps:(ask-bid)/((bid+ask)/2)*10000});
test("both targeted SHORT canaries use fixed, identical pre-registered rule and smaller independent risk",()=>{
 assert.deepEqual(SHORT_REGIME_COINS,["LINK","NEAR"]);
 for(const coin of SHORT_REGIME_COINS){
  const base=defaultCoinConfig(coin),cfg=independentShortProfile(base,coin);
  assert.equal(eligibleOriginalShortProfile(base,coin),true);
  assert.equal(cfg.riskPct,0.25);
  assert.equal(cfg.maxExposurePct,8);
  assert.equal(cfg.exitMode,"fixed");
  assert.equal(cfg.timeframe,"30m");
  assert.equal(cfg.direction,"normal");
  const b=bars(700,coin),series=stricterShortSignals(b,cfg),raw=signalSeries(b,cfg);
  assert.equal(series.signals.length,b.length);
  for(let i=0;i<b.length;i++){
   assert.ok(series.signals[i]===0||series.signals[i]===-1);
   if(series.signals[i]===-1)assert.equal(raw.signals[i],-1);
  }
  assert.equal(series.accepted+series.blocked,series.originalShortSignals);
  assert.equal(series.noLookahead,true);
 }
 const cfg={...defaultCoinConfig("LINK"),strategy:"channel_breakout"};
 assert.throws(()=>independentShortProfile(cfg,"LINK"),/not enabled/);
});
test("research compares strict short and unfiltered short on same profile and non-overlapping review/holdout",()=>{
 const before=structuredClone(baseline);
 const r=compareShortRegimeHistory("LINK",bars(1200),baseline.coins.LINK,costs,NOW);
 assert.equal(r.mode,"READ_ONLY_SHORT_ENTRY_STRICT_FILTER_HISTORICAL_COMPARISON");
 assert.equal(r.noAutoPromotion,true);assert.equal(r.originalUnchanged,true);
 assert.equal(r.sharedIndependentCapitalUSDT,1000);
 assert.equal(r.riskPct,0.25);
 assert.ok(Date.parse(r.period.reviewStart)<Date.parse(r.period.holdoutStart));
 for(const p of ["train","review","holdout"]){
  assert.ok(r.periods[p].shortSignalsAfterFilter<=r.periods[p].shortSignalsBeforeFilter);
  for(const mode of ["unfiltered","strict"])
   assert.ok(Number.isFinite(r.periods[p][mode].netPnlUSDT));
 }
 assert.deepEqual(baseline,before);
 assert.throws(()=>compareShortRegimeHistory("BTC",bars(1200),baseline.coins.BTC,costs,NOW),/Only LINK\/NEAR/);
 assert.throws(()=>compareShortRegimeHistory("LINK",bars(100),baseline.coins.LINK,costs,NOW),/900/);
});
test("out-of-sample strict-SHORT evidence must pass both review and holdout profit/cost checks",()=>{
 const report=compareShortRegimeHistory("NEAR",bars(1200,"NEAR"),
  baseline.coins.NEAR,costs,NOW);
 const review=report.periods.review.strict,holdout=report.periods.holdout.strict;
 const enough=report.periods.review.unfiltered.trades>=10&&review.trades>=10&&
  report.periods.holdout.unfiltered.trades>=10&&holdout.trades>=10;
 const qualified=enough&&[review,holdout].every(m=>m.netPnlUSDT>0&&
  m.profitFactor!==null&&m.profitFactor>=1.2&&m.maxClosedDrawdownPct<=5);
 assert.equal(report.strictOutOfSampleProfitChecksPassed,qualified);
 if(enough&&!qualified)
  assert.equal(report.decision,"STRICT_SHORT_FAILED_OUT_OF_SAMPLE_PROFIT_CHECK");
 if(!enough)
  assert.equal(report.decision,"INSUFFICIENT_REVIEW_AND_HOLDOUT_EXITS");
 assert.equal(report.noAutoPromotion,true);
 assert.equal(report.originalUnchanged,true);
});
test("new forward-only LINK and NEAR persistent ledgers start from one CLOSED candle, never backfill trades",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"short-regime-forward-"));
 const original=structuredClone(baseline);
 try{
  const lab=await new ShortRegimePaper(dir).init(original.coins);
  assert.equal(lab.snapshot(original.coins).coins.length,2);
  assert.equal(lab.snapshot(original.coins).liveOrders,false);
  assert.equal(lab.snapshot(original.coins).autoPromotion,false);
  assert.equal(lab.state.books.LINK,null);
  const out=await lab.scan("LINK",bars(1000),"",NOW);
  assert.equal(out.changed,true);
  assert.equal(out.candles,1,"No backfill of 999 historical candles");
  assert.equal(lab.snapshot(original.coins).coins.find(x=>x.coin==="LINK").closed,0);
  assert.equal((await lab.scan("LINK",bars(1000),{},NOW)).changed,false);
  const again=await new ShortRegimePaper(dir).init(original.coins);
  assert.equal(again.state.books.LINK.lastProcessedTime,NOW-STEP);
  assert.equal(again.state.books.NEAR,null);
  assert.deepEqual(baseline,original,"Original state never modified");
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("isolated SHORT entry and stop exit use fresh observed bid/ask, preserve saved data across restarts",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"short-regime-quotes-"));
 try{
  const lab=await new ShortRegimePaper(dir).init(baseline.coins);
  lab.state.books.LINK={coin:"LINK",timeframe:"30m",capital:1000,
   realizedEquity:1000,lastProcessedTime:NOW-STEP,
   pendingSignal:-1,pendingSignalTime:NOW-STEP,pendingSignalAtr:.10,
   position:null,trades:[],events:[]};
  await writeFile(lab.path,JSON.stringify(lab.state));
  const restored=await new ShortRegimePaper(dir).init(baseline.coins);
  const fresh=q("LINK",9.13,9.14,NOW+1000);
  assert.equal((await restored.observedQuote("LINK",fresh,costs,NOW+4000)).changed,false);
  const entry=await restored.observedQuote("LINK",fresh,costs,NOW+1000);
  assert.equal(entry.changed,true);
  assert.equal(entry.kind,"ENTRY");
  assert.equal(entry.side,"SHORT");
  assert.equal(restored.state.books.LINK.position.side,-1);
  assert.equal(restored.state.books.LINK.position.exitMode,"fixed");
  assert.equal(restored.state.books.LINK.position.entryQuoteSource,"OBSERVED_SPOT_BOOK");
  const exit=await restored.observedQuote("LINK",q("LINK",9.33,9.34,NOW+5000),costs,NOW+5000);
  assert.equal(exit.changed,true);
  assert.equal(exit.kind,"EXIT");
  assert.equal(restored.state.books.LINK.position,null);
  assert.equal(restored.state.books.LINK.trades.length,1);
  assert.equal(restored.state.books.LINK.trades[0].executionSource,"BINANCE_SPOT_BEST_BID_ASK");
  assert.equal(restored.state.books.LINK.trades[0].side,"SHORT");
  const after=await new ShortRegimePaper(dir).init(baseline.coins);
  assert.equal(after.state.books.LINK.trades.length,1);
  assert.equal(after.state.books.NEAR,null);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("canary rejects wrong symbol, missing fresh quote and incompatible saved experiment WITHOUT reset",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"short-regime-safety-"));
 try{
  const lab=await new ShortRegimePaper(dir).init(baseline.coins);
  assert.equal((await lab.observedQuote("LINK",q("BTC",9,9.01,NOW),costs,NOW)).changed,false);
  const state=structuredClone(lab.state);
  state.experiment="INCOMPATIBLE";
  state.books.LINK={coin:"LINK",timeframe:"30m",position:{side:-1},trades:[{netPnl:4}]};
  await writeFile(lab.path,JSON.stringify(state));
  await assert.rejects(()=>new ShortRegimePaper(dir).init(baseline.coins),/Incompatible/);
  const persisted=JSON.parse(await readFile(lab.path,"utf8"));
  assert.equal(persisted.experiment,"INCOMPATIBLE");
  assert.equal(persisted.books.LINK.trades.length,1);
 }finally{await rm(dir,{recursive:true,force:true});}
});
