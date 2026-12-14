import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {V4HighConvictionLeverageWallet,HIGH_CONVICTION_RULES} from "../src/v4-high-conviction-leverage.js";

const makeQuote=(coin,now,{bid=100.01,ask=100.02,bidQty=1000,askQty=1000}={})=>({
 coin,symbol:coin+"USDT",bid,ask,bidQty,askQty,
 spreadBps:(ask-bid)/((ask+bid)/2)*10000,receivedAt:now-100,
 source:"BINANCE_SPOT_BOOKTICKER_WS"
});
const makeWindow=(side)=>({complete:true,signal:side===1?"BUY_PRESSURE":"SELL_PRESSURE",
 deltaPct:side*30,priceChangePct:side*.12,tradeCount:35,totalNotionalUSDT:5000});
const makeFlow=(coin,now,side=1,sixty=true)=>({
 coin,status:"FRESH",source:"BINANCE_SPOT_AGGTRADE",spotOnly:true,futuresDataUsed:false,
 lastReceivedAt:new Date(now-100).toISOString(),
 windows:{"5m":makeWindow(side),"15m":makeWindow(side),...(sixty?{"60m":makeWindow(side)}:{})},
 assessment:{LONG:{status:side===1?"FLOW_CONFIRMED":"FLOW_CONFLICT"},
  SHORT:{status:side===-1?"FLOW_CONFIRMED":"FLOW_CONFLICT"}}
});
const makeBook=(coin,entryTime,overrides={})=>({
 coin,timeframe:"30m",
 position:{side:1,entry:100,qty:1,stop:99.5,target:102,entryTime,
  entryQuoteSource:"OBSERVED_SPOT_BOOK",entrySpreadBps:2,signalPolicy:"V4_SWEEP_RECLAIM_LONG",
  ...overrides},
 trades:[]
});
async function fixture(fn){
 const dir=await mkdtemp(join(tmpdir(),"v4-high-conviction-"));
 try{let now=1_000_000;
  const wallet=await new V4HighConvictionLeverageWallet(dir,{clock:()=>now}).init();
  await fn({dir,wallet,setNow:v=>now=v,getNow:()=>now});
 }finally{await rm(dir,{recursive:true,force:true});}
}

test("wallet is independent, starts at 1,000 USDT and ignores every pre-existing V4 position",async()=>{
 await fixture(async({wallet,setNow,getNow})=>{
  const now=getNow(),old=makeBook("BTC",now-1);
  const original=structuredClone(old);
  const quote=new Map([["BTC",makeQuote("BTC",now)]]);
  await wallet.sync({books:{BTC:old},quotes:quote,footprints:new Map([["BTC",makeFlow("BTC",now)] ]),now});
  const s=wallet.snapshot({quotes:quote,now});
  assert.equal(s.initialBalanceUSDT,1000);
  assert.equal(s.open,0);
  assert.equal(s.realOrders,false);
  assert.equal(s.spotOnly,true);
  assert.deepEqual(old,original);
 });
});

test("new V4 trade opens only with fresh aligned 5m/15m flow, spread, depth and score",async()=>{
 await fixture(async({wallet,setNow,getNow,dir})=>{
  const now=getNow()+20_000;setNow(now);
  const book=makeBook("BTC",now-10_000),original=structuredClone(book);
  const quotes=new Map([["BTC",makeQuote("BTC",now)]]);
  const flows=new Map([["BTC",makeFlow("BTC",now)]]);
  await wallet.sync({books:{BTC:book},quotes,footprints:flows,now});
  const s=wallet.snapshot({quotes,now});
  assert.equal(s.open,1);
  assert.equal(s.positions[0].sourceEngine,"V4");
  assert.equal(s.positions[0].side,"LONG");
  assert.ok(s.positions[0].confluenceScore>=HIGH_CONVICTION_RULES.minScore);
  assert.ok(s.positions[0].leverage>=3&&s.positions[0].leverage<=20);
  assert.ok(s.positions[0].plannedStopRiskPctOfMargin<=15.0001);
  assert.equal(s.positions[0].riskBudgetUSDT<=s.initialBalanceUSDT*.005+1e-8,true);
  assert.deepEqual(book,original,"source V4 book must remain unchanged");
  const saved=JSON.parse(await readFile(join(dir,"v4-high-conviction-leverage-wallet.json"),"utf8"));
  assert.equal(saved.realOrders,false);
  assert.equal(Object.keys(saved.positions).length,1);
 });
});

test("missing 5m/15m flow, stale quote, or insufficient depth never opens a wallet position",async()=>{
 await fixture(async({wallet,setNow,getNow})=>{
  const now=getNow()+20_000;setNow(now);
  const cases=[
   {coin:"ETH",book:makeBook("ETH",now-1000),quote:makeQuote("ETH",now),flow:{...makeFlow("ETH",now),windows:{}}},
   {coin:"SOL",book:makeBook("SOL",now-1000),quote:makeQuote("SOL",now-5000),flow:makeFlow("SOL",now)},
   {coin:"XRP",book:makeBook("XRP",now-1000),quote:makeQuote("XRP",now,{askQty:0.001}),flow:makeFlow("XRP",now)},\n   {coin:"ADA",book:makeBook("ADA",now-1000),quote:makeQuote("ADA",now,{bid:99.9,ask:100.1}),flow:makeFlow("ADA",now)}
  ];
  const books=Object.fromEntries(cases.map(x=>[x.coin,x.book]));
  const quotes=new Map(cases.map(x=>[x.coin,x.quote]));
  const flows=new Map(cases.map(x=>[x.coin,x.flow]));
  await wallet.sync({books,quotes,footprints:flows,now});
  assert.equal(wallet.snapshot({quotes,now}).open,0);
  const reasons=wallet.snapshot({quotes,now}).denied.map(x=>x.reason);
  assert.ok(reasons.includes("ALIGNED_5M_15M_SPOT_FLOW_REQUIRED"));
  assert.ok(reasons.includes("FRESH_SPOT_QUOTE_REQUIRED"));
  assert.ok(reasons.includes("INSUFFICIENT_ENTRY_TOP_BOOK_DEPTH"));\n  assert.ok(reasons.includes("SPREAD_TOO_WIDE"));
 });
});

test("completed opposing 60m flow is a hard rejection and does not create a trade",async()=>{
 await fixture(async({wallet,setNow,getNow})=>{
  const now=getNow()+20_000;setNow(now);
  const flow=makeFlow("BTC",now);
  flow.windows["60m"]={...makeWindow(-1)};
  const quotes=new Map([["BTC",makeQuote("BTC",now)]]);
  await wallet.sync({books:{BTC:makeBook("BTC",now-1000)},quotes,
   footprints:new Map([["BTC",flow]]),now});
  assert.equal(wallet.snapshot({quotes,now}).open,0);
  assert.ok(wallet.snapshot({quotes,now}).denied.some(x=>x.reason==="60M_FLOW_CONFLICT"));
 });
});

test("same source trade cannot duplicate; position closes on its own stop with fresh depth",async()=>{
 await fixture(async({wallet,setNow,getNow})=>{
  const openAt=getNow()+20_000;setNow(openAt);
  const book=makeBook("BTC",openAt-1000);
  const original=structuredClone(book);
  const quotes=new Map([["BTC",makeQuote("BTC",openAt)]]);
  const footprints=new Map([["BTC",makeFlow("BTC",openAt)]]);
  await wallet.sync({books:{BTC:book},quotes,footprints,now:openAt});
  await wallet.sync({books:{BTC:book},quotes,footprints,now:openAt+500});
  assert.equal(wallet.snapshot({quotes,now:openAt+500}).open,1);
  const opened=wallet.snapshot({quotes,now:openAt+500}).positions[0];
  const exitAt=openAt+1000;setNow(exitAt);
  const stopQuote=makeQuote("BTC",exitAt,{bid:opened.stopPrice-0.01,ask:opened.stopPrice+0.2,bidQty:1000,askQty:1000});\n  assert.ok(stopQuote.spreadBps>HIGH_CONVICTION_RULES.maxSpreadBps,"wide spread should remain exit-monitored");
  quotes.set("BTC",stopQuote);
  await wallet.sync({books:{BTC:book},quotes,footprints,now:exitAt});
  const s=wallet.snapshot({quotes,now:exitAt});
  assert.equal(s.open,0);
  assert.equal(s.closedCount,1);
  assert.ok(["STOP_TOUCH","FEE_AWARE_BREAK_EVEN"].includes(s.closed[0].exitReason));
  assert.equal(s.realOrders,false);
  assert.deepEqual(book,original,"closing the leverage paper trade must not change source V4");
 });
});

test("persisted wallet cannot reset on restart and records separate balance and closed history",async()=>{
 await fixture(async({wallet,setNow,getNow,dir})=>{
  const now=getNow()+20_000;setNow(now);
  const book=makeBook("BTC",now-1000);
  const quotes=new Map([["BTC",makeQuote("BTC",now)]]);
  await wallet.sync({books:{BTC:book},quotes,footprints:new Map([["BTC",makeFlow("BTC",now)]]),now});
  const before=wallet.snapshot({quotes,now});
  const restarted=await new V4HighConvictionLeverageWallet(dir,{clock:()=>now+1000}).init();
  const after=restarted.snapshot({quotes,now:now+1000});
  assert.equal(after.initialBalanceUSDT,before.initialBalanceUSDT);
  assert.equal(after.open,1);
  assert.equal(after.positions[0].id,before.positions[0].id);
 });
});
