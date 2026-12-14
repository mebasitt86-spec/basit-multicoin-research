import test from "node:test";
import assert from "node:assert/strict";
import {advanceBitgetGold,validGoldQuote,freshestValidGoldQuote,goldBitgetSignal,BitgetGoldPaper,parseGoldInstrument,fetchGoldInstrument} from "../src/bitget-gold-paper.js";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
const now=Date.UTC(2026,10,29,12),step=1800000,t=now+step;
const bars=Array.from({length:100},(_,i)=>({time:now-(100-i)*step,open:3600,high:3610,low:3590,close:3600,volume:100}));
const later=bars.map(b=>({...b,time:b.time+step}));
const quote=(at=now,bid=3600,ask=3600.01)=>({symbol:"XAUUSDT",venue:"BITGET",state:"SAMPLE_VERIFIED",bid,ask,bidQty:20,askQty:20,quoteAt:new Date(at).toISOString()});
const make=()=>({version:1,venue:"BITGET",symbol:"XAUUSDT",paperOnly:true,realOrders:false,initialCapital:1000,equity:1000,lastBar:null,position:null,trades:[],decisions:[],signals:0});
const sig=side=>()=>({side,atr:35,policy:"TEST"});
test("no retrospective entries and no duplicate candles; observed LONG stop accounting",()=>{
 const g=make();assert.ok(advanceBitgetGold(g,bars,quote(),now,sig(1)));assert.equal(g.position,null);
 assert.ok(advanceBitgetGold(g,later,quote(t),t,sig(1)));const p=g.position;
 assert.equal(p.side,1);assert.ok(p.entry>3600.01&&p.stop<p.entry&&p.target>p.entry);
 assert.equal(advanceBitgetGold(g,later,quote(t),t,sig(1)),false);assert.equal(g.signals,1);
 assert.ok(advanceBitgetGold(g,later,quote(t+1000,p.stop-1,p.stop-.99),t+1000,sig(1)));
 assert.equal(g.position,null);assert.equal(g.trades[0].reason,"STOP");assert.ok(g.trades[0].net<0&&g.equity<1000);
});
test("observed SHORT target accounting",()=>{
 const g=make();advanceBitgetGold(g,bars,quote(),now,sig(-1));advanceBitgetGold(g,later,quote(t),t,sig(-1));
 const p=g.position;assert.equal(p.side,-1);assert.ok(p.entry<3600&&p.stop>p.entry&&p.target<p.entry);
 advanceBitgetGold(g,later,quote(t+1000,p.target-1.01,p.target-1),t+1000,sig(-1));
 assert.equal(g.trades[0].reason,"TARGET");assert.ok(g.trades[0].net>0&&g.equity>1000);
});
test("invalid quotes, missed candle, and insufficient cost-adjusted R fail closed",()=>{
 assert.equal(validGoldQuote(quote(now-11000),now),false);
 assert.equal(validGoldQuote(quote(now,3601,3600),now),false);
 assert.equal(validGoldQuote({...quote(),venue:"BINANCE"},now),false);
 const g=make();advanceBitgetGold(g,bars,quote(),now,sig(1));
 advanceBitgetGold(g,later,quote(t),t,()=>({side:1,atr:1,policy:"TEST"}));
 assert.equal(g.position,null);assert.equal(g.decisions.at(-1).reason,"COST_RISK_REJECTED");
 const z=make();advanceBitgetGold(z,bars,quote(),now,sig(1));
 advanceBitgetGold(z,bars.map(b=>({...b,time:b.time+2*step})),quote(now+2*step),now+2*step,sig(1));
 assert.equal(z.position,null);assert.equal(z.decisions.at(-1).reason,"BASELINE_OR_MISSED_WINDOW");
 assert.equal(goldBitgetSignal(bars),null);
});
test("independent file persists and restart preserves baseline; no real orders",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"bitget-xau-"));try{
  const engine=await new BitgetGoldPaper(dir).init();
  await engine.observe(bars,quote(),now);
  const data=JSON.parse(await readFile(join(dir,"bitget-xau-paper-v1.json"),"utf8"));
  assert.equal(data.lastBar,bars.at(-1).time);assert.equal(data.realOrders,false);
  const restored=await new BitgetGoldPaper(dir).init();
  assert.equal(restored.report(now).lastBar,data.lastBar);
  assert.equal(restored.report(now).quoteFresh,false);
  assert.equal(restored.report(now).position,null);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test("quote-only observation updates exits but cannot open a new candle entry",()=>{
 const g=make();advanceBitgetGold(g,bars,quote(),now,sig(1));
 advanceBitgetGold(g,null,quote(t),t,sig(1));assert.equal(g.position,null);assert.equal(g.lastBar,bars.at(-1).time);
 advanceBitgetGold(g,later,quote(t),t,sig(1));const p=g.position;assert.ok(p);
 advanceBitgetGold(g,null,quote(t+1000,p.stop-1,p.stop-.99),t+1000,sig(1));assert.equal(g.position,null);assert.equal(g.trades.length,1);
});

test("a newer WebSocket quote is retained while an older REST quote cannot suppress a new candle",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"bitget-xau-quote-order-"));try{
  const engine=await new BitgetGoldPaper(dir).init();
  await engine.observe(bars,quote(),now);
  await engine.observe(null,quote(t),t);
  const streamQuoteAt=engine.quote.quoteAt;
  await engine.observe(later,quote(t-1000,3599,3599.01),t+1000);
  assert.equal(engine.state.lastBar,later.at(-1).time);
  assert.equal(engine.state.decisions.at(-1).reason,"NO_SIGNAL");
  assert.equal(engine.quote.quoteAt,streamQuoteAt);
  const saved=JSON.parse(await readFile(join(dir,"bitget-xau-paper-v1.json"),"utf8"));
  assert.equal(saved.lastBar,later.at(-1).time);
  assert.equal(saved.decisions.at(-1).reason,"NO_SIGNAL");
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("freshest quote selection keeps the newest valid quote and rejects expired quotes",()=>{
 const current=quote(now),newer=quote(now+1000),older=quote(now-1000);
 assert.equal(freshestValidGoldQuote(current,older,now+1000).quoteAt,current.quoteAt);
 assert.equal(freshestValidGoldQuote(current,newer,now+1000).quoteAt,newer.quoteAt);
 assert.equal(freshestValidGoldQuote(quote(now-11000),null,now),null);
});

test("processes a consecutive closed Bitget candle when publication is delayed but still within 12 minutes",()=>{
 const g=make();advanceBitgetGold(g,bars,quote(),now,sig(1));
 const delayedAt=t+8*60*1000;
 assert.ok(advanceBitgetGold(g,later,quote(delayedAt),delayedAt,sig(1)));
 assert.ok(g.position,"a fresh quote after the closed candle should allow the forward paper entry");
 assert.equal(g.position.entryAt,delayedAt);
 assert.equal(g.position.entryQuoteAt,new Date(delayedAt).toISOString());
 assert.equal(g.decisions.at(-1).reason,"PAPER_ENTRY");
});

test("a Bitget candle delayed beyond 12 minutes is skipped without replay",()=>{
 const g=make();advanceBitgetGold(g,bars,quote(),now,sig(1));
 const delayedAt=t+13*60*1000;
 assert.ok(advanceBitgetGold(g,later,quote(delayedAt),delayedAt,sig(1)));
 assert.equal(g.position,null);
 assert.equal(g.signals,0);
 assert.equal(g.decisions.at(-1).reason,"BASELINE_OR_MISSED_WINDOW");
 assert.equal(g.decisions.at(-1).lateByMs,13*60*1000);
 assert.equal(g.decisions.at(-1).maxLateMs,12*60*1000);
});

test("gold quote-only sampler validates exact symbol, category, age and book",async()=>{
 const {sampleBitgetGoldQuote}=await import("../src/bitget-metals-probe.js");
 const row={symbol:"XAUUSDT",category:"USDT-FUTURES",bid1Price:"3600",ask1Price:"3600.01",bid1Size:"20",ask1Size:"20",markPrice:"3600",ts:String(now)};
 const fetcher=async url=>{assert.equal(url.hostname,"api.bitget.com");assert.equal(url.searchParams.get("symbol"),"XAUUSDT");return {ok:true,json:async()=>({code:"00000",data:[row]})};};
 const q=await sampleBitgetGoldQuote({fetcher,clock:()=>now});assert.equal(q.venue,"BITGET");assert.equal(q.bid,3600);
 await assert.rejects(()=>sampleBitgetGoldQuote({fetcher,clock:()=>now+10001}),/STALE/);
 row.ask1Price="3599";await assert.rejects(()=>sampleBitgetGoldQuote({fetcher,clock:()=>now}),/INVALID/);
});


const goldInstrumentRow={
 symbol:"XAUUSDT",category:"USDT-FUTURES",baseCoin:"XAU",quoteCoin:"USDT",
 symbolType:"metal",instrumentType:"metal",type:"perpetual",status:"online",
 minOrderQty:"0.01",maxOrderQty:"2700",pricePrecision:"2",quantityPrecision:"2",
 priceMultiplier:"0.01",quantityMultiplier:"0.01",minOrderAmount:"5",
 maxMarketOrderQty:"500",fundInterval:"4",makerFeeRate:"0.0002",takerFeeRate:"0.0006",
 feeRateUpRatio:"0.005"
};

test("XAU instrument rules are fetched and validated from Bitget USDT futures",async()=>{
 const meta=parseGoldInstrument(goldInstrumentRow,now);
 assert.ok(meta);assert.equal(meta.minQty,.01);assert.equal(meta.step,.01);
 assert.equal(meta.minNotional,5);assert.equal(meta.maxQty,2700);
 assert.equal(meta.takerFeeRate,.0006);assert.equal(meta.fundInterval,4);
 assert.equal(parseGoldInstrument({...goldInstrumentRow,status:"offline"},now),null);
 assert.equal(parseGoldInstrument({...goldInstrumentRow,symbol:"XAGUSDT"},now),null);
 const fetched=await fetchGoldInstrument({clock:()=>now,fetcher:async url=>{
  assert.equal(url.hostname,"api.bitget.com");
  assert.equal(url.pathname,"/api/v3/market/instruments");
  assert.equal(url.searchParams.get("category"),"USDT-FUTURES");
  assert.equal(url.searchParams.get("symbol"),"XAUUSDT");
  return {ok:true,json:async()=>({code:"00000",data:[goldInstrumentRow]})};
 }});
 assert.deepEqual(fetched,meta);
});

test("XAU forward paper entry rounds down to the verified 0.01 lot and stays within exposure and risk caps",()=>{
 const meta=parseGoldInstrument(goldInstrumentRow,now),g=make();
 assert.ok(advanceBitgetGold(g,bars,quote(),now,sig(1),meta,true));
 assert.ok(advanceBitgetGold(g,later,quote(t),t,sig(1),meta,true));
 assert.ok(g.position);
 assert.equal(g.position.qty,.01);
 assert.equal(g.position.contractRules.step,.01);
 assert.ok(g.position.qty* g.position.entry<=50);
 assert.ok(g.position.entryFee>0);
 assert.ok(g.position.netR>=1.3);
 assert.equal(g.position.side,1);
});

test("XAU refuses a contract minimum that would exceed the configured stop-risk budget",()=>{
 const meta=parseGoldInstrument(goldInstrumentRow,now),g=make();
 advanceBitgetGold(g,bars,quote(),now,sig(1),meta,true);
 advanceBitgetGold(g,later,quote(t),t,()=>({side:1,atr:60,policy:"TEST_HIGH_ATR"}),meta,true);
 assert.equal(g.position,null);
 assert.equal(g.decisions.at(-1).reason,"BELOW_MINIMUM_CONTRACT_QUANTITY");
});

test("XAU keeps cost-adjusted reward-risk admission unchanged after contract rounding",()=>{
 const meta=parseGoldInstrument(goldInstrumentRow,now),g=make();
 advanceBitgetGold(g,bars,quote(),now,sig(1),meta,true);
 advanceBitgetGold(g,later,quote(t),t,()=>({side:1,atr:25,policy:"TEST_LOW_NET_R"}),meta,true);
 assert.equal(g.position,null);
 assert.equal(g.decisions.at(-1).reason,"COST_RISK_REJECTED");
});
