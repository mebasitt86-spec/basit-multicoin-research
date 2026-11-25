import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {v4SavedForwardAttribution} from "../src/v4-forward-attribution.js";
const base=Date.UTC(2026,10,24,9);
const quote="BINANCE_SPOT_BEST_BID_ASK",fallback="CLOSED_SPOT_OHLC_FALLBACK";
const short="V4_TREND_RECLAIM_SHORT",long="V4_SWEEP_RECLAIM_LONG";
function trade(coin,policy,source,net,i=0){
 return {coin,signalPolicy:policy,side:policy.endsWith("_LONG")?"LONG":"SHORT",
  entryTime:new Date(base+i*60000).toISOString(),
  exitTime:new Date(base+i*60000+30000).toISOString(),
  entryPrice:100,exitPrice:source===quote?99:98,qty:1,
  netPnl:net,executionSource:source,
  entryFee:.01,exitFee:.01,reason:net>=0?"TARGET":"STOP"};
}
test("Retained real V4 sample: ALL +1.2696 masks observed quote exits -0.7476",()=>{
 const books={
  OP:{trades:[trade("OP",short,fallback,1.3728996114769834)]},
  BTC:{trades:[trade("BTC",short,fallback,.6442639948597079)]},
  ETH:{trades:[trade("ETH",short,quote,1.1005711326307357)]},
  UNI:{trades:[trade("UNI",long,quote,-1.0175539227131352)]},
  DOGE:{trades:[trade("DOGE",long,quote,-.8305689872992351)]}
 };
 const before=JSON.stringify(books);
 const out=v4SavedForwardAttribution(books);
 const r=out.exitEvidenceBreakdown;
 assert.equal(out.retainedClosedCount,5);
 assert.equal(r.totalValidAttributedNetUSDT,1.2696);
 assert.equal(r.observedQuoteExitCount,3);
 assert.equal(r.observedQuoteExitNetUSDT,-.7476);
 assert.equal(r.observedQuoteExitWins,1);
 assert.equal(r.observedQuoteExitLosses,2);
 assert.equal(r.closedOHLCFallbackExitCount,2);
 assert.equal(r.closedOHLCFallbackExitNetUSDT,2.0172);
 assert.equal(r.unverifiedExitSourceCount,0);
 assert.equal(r.sourcePnlReconciled,true);
 assert.equal(r.quoteSourceIsNotBrokerFill,true);
 assert.equal(r.fallbackIsNotObservedExecutableQuote,true);
 assert.equal(out.policies[short].quoteObservedExitNetUSDT,1.1006);
 assert.equal(out.policies[short].closedOHLCFallbackExitNetUSDT,2.0172);
 assert.equal(out.policies[long].quoteObservedExitNetUSDT,-1.8481);
 assert.equal(out.policies[long].closedOHLCFallbackExitNetUSDT,0);
 assert.equal(out.sampleQualifiedForProfitClaims,false);
 assert.equal(JSON.stringify(books),before,"An evidence report must never mutate ledger");
});
test("Missing source does not silently become a quote-confirmed exit",()=>{
 const a=v4SavedForwardAttribution({BTC:{trades:[trade("BTC",short,"MISSING_BOOK_EVIDENCE",2)]}});
 assert.equal(a.exitEvidenceBreakdown.observedQuoteExitNetUSDT,0);
 assert.equal(a.exitEvidenceBreakdown.closedOHLCFallbackExitNetUSDT,0);
 assert.equal(a.exitEvidenceBreakdown.unverifiedExitSourceCount,1);
 assert.equal(a.exitEvidenceBreakdown.unverifiedExitSourceNetUSDT,2);
 assert.equal(a.exitEvidenceBreakdown.sourcePnlReconciled,true);
});
test("Exact duplicate saved V4 exit is not double-counted or attributed as profit",()=>{
 const t=trade("ETH",short,quote,2),out=v4SavedForwardAttribution({ETH:{trades:[t,{...t}]}});
 assert.equal(out.retainedClosedCount,1);
 assert.equal(out.exitEvidenceBreakdown.observedQuoteExitCount,1);
 assert.equal(out.exitEvidenceBreakdown.observedQuoteExitNetUSDT,2);
 assert.equal(out.policies[short].duplicateCandidateExits,1);
});
test("Visible V4 Terminal and production log include separately labelled honest exit sources",async()=>{
 const ui=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8");
 const server=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.match(ui,/Observed bid\/ask PAPER exit net/);
 assert.match(ui,/Closed-candle OHLC FALLBACK net/);
 assert.match(ui,/sourcePnlReconciled/);
 assert.match(ui,/Do not interpret a positive combined paper total as verified trading profit/);
 assert.match(server,/exitEvidenceBreakdown:attribution\.exitEvidenceBreakdown/);
});
