import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {COINS,NON_BINANCE,defaultCoinConfig} from "../src/config.js";
import {rankPaperQuoteEntries} from "../src/paper-entry-ranking.js";
import {limitsForEntry} from "../src/challenger-engine.js";

const now=Date.UTC(2026,10,17,22,0,10),TF=30*60000;
function profile(coin,targetAtr=2.8){
 return {...defaultCoinConfig(coin),enabled:true,targetAtr,exitMode:"fixed"};
}
function book(coin,side=1){
 return {coin,timeframe:"30m",capital:1000,realizedEquity:1000,
  position:null,pendingSignal:side,pendingSignalTime:now-TF-10000,
  pendingSignalAtr:1,trades:[],events:[]};
}
function quote(coin,spread=0.1){
 const bid=100,ask=100+spread;
 return {coin,symbol:coin+"USDT",bid,ask,bidQty:300,askQty:300,
  spreadBps:(ask-bid)/((bid+ask)/2)*10000,receivedAt:now};
}
const costs={feeBps:10,slippageBps:5};

test("evaluates every eligible coin, ranks strongest modeled net R before symbol order",()=>{
 const books={BTC:book("BTC"),ETH:book("ETH"),SOL:book("SOL")};
 const profiles={BTC:profile("BTC",2.8),ETH:profile("ETH",4),SOL:profile("SOL",3.3)};
 const quotes=new Map(Object.keys(books).map(c=>[c,quote(c)]));
 const prior=structuredClone(books);
 const r=rankPaperQuoteEntries(["BTC","SOL","ETH"],{books,profiles,quotes,costs,now});
 assert.deepEqual(r.order,["ETH","SOL","BTC"]);
 assert.equal(r.ready.length,3);
 assert.ok(r.ready[0].netReferenceR>r.ready[1].netReferenceR);
 assert.equal(r.paperOnly,true);
 assert.equal(r.liveOrders,false);
 assert.deepEqual(books,prior,"priority calculation never saves a position");
 const reversed=rankPaperQuoteEntries(["ETH","BTC","SOL"],{books,profiles,quotes,costs,now});
 assert.deepEqual(reversed.order,r.order,"symbol subscription order cannot pick winners");
});

test("existing position exits first; blocked or stale candidates cannot outrank ready quotes",()=>{
 const books={BTC:book("BTC"),ETH:book("ETH"),SOL:book("SOL"),
  ADA:book("ADA")};
 books.SOL.position={side:1,entry:100,stop:99,target:103};
 books.ADA.pendingSignal=0;
 const profiles=Object.fromEntries(Object.keys(books).map(c=>[c,profile(c)]));
 const quotes=new Map([["BTC",quote("BTC")],["ETH",quote("ETH",5)],
  ["SOL",quote("SOL")],["ADA",quote("ADA")]]);
 const a=rankPaperQuoteEntries(["BTC","ETH","SOL","ADA"],{books,profiles,quotes,costs,now});
 assert.equal(a.order[0],"SOL");
 assert.deepEqual(a.ready.map(x=>x.coin),["BTC"]);
 assert.equal(a.blockedByReason.SPREAD_TOO_WIDE,1);
 assert.equal(a.blockedByReason.NO_VERIFIED_CLOSED_SIGNAL,1);
 assert.equal(a.openPositionCoins.length,1);
 assert.equal(books.SOL.position.stop,99);
});

test("Challenger dynamic spread policy is reused when comparing coin setups",()=>{
 const b=book("LINK"),p=profile("LINK");
 const tooWide=quote("LINK",0.28);
 // ATR 1.0 and stop ATR 1.8: challenger limits to 25bps.
 const q=new Map([["LINK",tooWide]]);
 const a=rankPaperQuoteEntries(["LINK"],{books:{LINK:b},profiles:{LINK:p},
  quotes:q,costs,now,limitsForCoin:(_coin,book,quote,profile)=>
   limitsForEntry(book,quote,profile)});
 assert.equal(a.ready.length,0);
 assert.equal(a.blockedByReason.SPREAD_TOO_WIDE,1);
});

test("all 26 active baseline crypto coins can be considered; archived SUI/NIGHT and unready TON excluded",()=>{
 const all=COINS.filter(c=>!NON_BINANCE.has(c)&&!["TON","SUI","NIGHT"].includes(c)&&defaultCoinConfig(c).enabled);
 assert.equal(all.length,26);
 const books=Object.fromEntries(all.map(c=>[c,book(c)]));
 const profiles=Object.fromEntries(all.map(c=>[c,profile(c)]));
 const quotes=new Map(all.map(c=>[c,quote(c)]));
 const r=rankPaperQuoteEntries([...all,"SUI","NIGHT","TON","XAU","XAG"],{
  books,profiles,quotes,costs,now});
 assert.equal(r.comparedCoins,26);
 assert.equal(r.ready.length,26);
 assert.equal(new Set(r.order).size,26);
 assert.ok(!r.order.includes("SUI")&&!r.order.includes("NIGHT"));
});

test("production sweep and status share the same read-only ranking, including Challenger",async()=>{
 const source=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.match(source,/const originalPriority=originalEntryRanking\(\)/);
 assert.match(source,/for\(const coin of originalPriority.order\)/);
 assert.match(source,/const challengerPriority=challengerEntryRanking\(\)/);
 assert.match(source,/for\(const coin of challengerPriority.order\)/);
 assert.match(source,/limitsForCoin:\(_coin,book,quote,profile\)=>challengerEntryLimits/);
 assert.match(source,/originalEntryRanking:originalEntryRanking\(when\)/);
 assert.match(source,/challengerEntryRanking:challengerEntryRanking\(when\)/);
});

test("v2 rank excludes additional same-side entries while keeping opposite-side ready",()=>{
 const books={BTC:book("BTC"),ETH:book("ETH"),SOL:book("SOL"),
  LINK:book("LINK",1),ADA:book("ADA",-1)};
 books.BTC.position={side:1,entry:100,stop:98,target:103};
 books.ETH.position={side:1,entry:100,stop:98,target:103};
 books.SOL.position={side:1,entry:100,stop:98,target:103};
 const profiles=Object.fromEntries(Object.keys(books).map(coin=>[coin,profile(coin)]));
 const quotes=new Map(Object.keys(books).map(coin=>[coin,quote(coin)]));
 const r=rankPaperQuoteEntries(Object.keys(books),{books,profiles,quotes,costs,now});
 assert.equal(r.blockedByReason.ENGINE_LONG_CONCENTRATION_LIMIT,1);
 assert.ok(r.blocked.some(x=>x.coin==="LINK"&&x.reason==="ENGINE_LONG_CONCENTRATION_LIMIT"));
 assert.ok(r.ready.some(x=>x.coin==="ADA"&&x.side==="SHORT"));
 assert.equal(books.LINK.position,null);
 assert.equal(r.openPositionCoins.length,3);
});
