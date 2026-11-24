import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {auditV4Position,auditV4PortfolioPositions} from "../src/v4-position-integrity.js";
const signal=Date.UTC(2026,10,24,9),entry=signal+32*60000;
const saved=()=>({coin:"OP",timeframe:"30m",capital:1000,realizedEquity:1000,
 trades:[],events:[{time:new Date(entry).toISOString(),type:"PAPER_ENTRY"}],
 position:{side:-1,entry:.0703648,qty:200,stop:.073,target:.066,
  signalCandleStart:signal,entryTime:entry,
  entryFee:.018,entrySpreadBps:2,entryQuoteAgeMs:300,
  entryQuoteSource:"OBSERVED_SPOT_BOOK",feeAwareRiskSizing:true,
  riskBudgetUSDT:2,plannedStopLossAtEntryUSDT:1.5}
});
test("read-only OP short entry validates stop, target, direction, fee and saved signal window",()=>{
 const book=saved(),before=JSON.stringify(book);
 const mark={markStatus:"FRESH_EXECUTABLE_SIDE_ESTIMATE",netUnrealizedUSDT:.77,quoteAgeMs:200};
 const a=auditV4Position("OP",book,mark,entry+500);
 assert.equal(a.opened,true);assert.equal(a.status,"VERIFIED_OPEN_PAPER_WITH_FRESH_MARK");
 assert.equal(a.riskBudgetUSDT,2);assert.equal(a.plannedStopLossAtEntryUSDT,1.5);
 assert.equal(a.entryQuoteSource,"OBSERVED_SPOT_BOOK");
 assert.equal(a.modeledUnrealizedUSDT,.77);
 assert.deepEqual(a.faults,[]);
 assert.equal(JSON.stringify(book),before);
});
test("stale/unavailable quote never creates false green profit",()=>{
 const a=auditV4Position("OP",saved(),{markStatus:"STALE_QUOTE",netUnrealizedUSDT:11,quoteAgeMs:1600},entry+7000);
 assert.equal(a.opened,true);assert.equal(a.status,"VERIFIED_OPEN_PAPER_MARK_UNAVAILABLE");
 assert.equal(a.modeledUnrealizedUSDT,null);
 assert.ok(a.warnings.includes("OPEN_PNL_NOT_FRESHLY_PRICED"));
});
test("spot stop, wrong coin, fake entry time, upside down short and risk overrun fail closed",()=>{
 const bad=saved();
 bad.coin="AVAX";bad.position.stop=.06;bad.position.target=.075;
 bad.position.signalCandleStart=entry+5*60000;
 bad.position.plannedStopLossAtEntryUSDT=2.5;
 const result=auditV4Position("OP",bad,null,entry+7000);
 assert.equal(result.status,"INVALID_SAVED_POSITION");
 for(const k of ["BOOK_COIN_MISMATCH","INVALID_STOP_TARGET_ORIENTATION",
   "ENTRY_OUTSIDE_SIGNAL_NEXT_BAR","PLANNED_RISK_EXCEEDS_BUDGET"])
  assert.ok(result.faults.includes(k),k);
});
test("28-coin independent portfolio audit does not import any old ledger and cannot silently count unpriced marks as zero",()=>{
 const b={OP:saved(),BTC:null,ETH:{coin:"ETH",timeframe:"30m",capital:1000,
  realizedEquity:1000,trades:[],events:[],position:null}};
 const audit=auditV4PortfolioPositions(b,{OP:{markStatus:"STALE_QUOTE",quoteAgeMs:5000}},entry+7000);
 assert.equal(audit.mode,"V4_SAVED_OPEN_POSITION_INTEGRITY");
 assert.equal(audit.total.configured,3);
 assert.equal(audit.total.open,1);
 assert.equal(audit.total.validatedOpen,1);
 assert.equal(audit.total.invalidOpen,0);
 assert.equal(audit.total.freshMarked,0);
 assert.equal(audit.total.unpricedOpen,1);
 assert.equal(audit.total.plannedRiskUSDT,2);
 assert.equal(audit.olderLedgerIncluded,false);
});
test("V4 Terminal places open quote integrity and fresh indicative equity beside selected coin",async()=>{
 const html=await readFile(new URL("../public/active-v4.html",import.meta.url),"utf8"),
  ui=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8"),
  engine=await readFile(new URL("../src/active-regime-v4-paper.js",import.meta.url),"utf8"),
  server=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
 assert.match(html,/id="coinEstimatedEquity"/);
 assert.match(html,/id="v4PositionIntegrity"/);
 assert.match(ui,/renderV4PositionIntegrity\(\)/);
 assert.match(ui,/Estimated equity|ESTIMATE/);
 assert.match(ui,/Position integrity audit unavailable/);
 assert.match(ui,/validQuote\(s,mark\)/);
 assert.match(engine,/positionIntegrity:auditV4PortfolioPositions/);
 assert.match(server,/summary\.openV4PositionIntegrity/);
 assert.doesNotMatch(engine,/from ".\/archive\/strategy/);
});

test("V4 equity matches only its own complete saved forward exits",()=>{
 const b=saved();
 b.trades=[{coin:"OP",timeframe:"30m",side:"SHORT",
  entryTime:new Date(entry-3600000).toISOString(),
  exitTime:new Date(entry-1800000).toISOString(),
  entryPrice:.07,exitPrice:.069,qty:2,netPnl:-1.125}];
 b.realizedEquity=998.875;
 const ok=auditV4Position("OP",b,null,entry+6000);
 assert.equal(ok.equityReconciliation,"MATCH");
 assert.equal(ok.faults.length,0);
 b.realizedEquity=1000;
 const wrong=auditV4Position("OP",b,null,entry+6000);
 assert.equal(wrong.equityReconciliation,"MISMATCH");
 assert.ok(wrong.faults.includes("REALIZED_EQUITY_V4_EXIT_SUM_MISMATCH"));
 b.realizedEquity=998.875;
 b.trades.push({...b.trades[0]});
 const duplicate=auditV4Position("OP",b,null,entry+6000);
 assert.ok(duplicate.faults.includes("DUPLICATED_SAVED_EXIT"));
});
test("300-trade retention cap is not mistaken for full lifecycle PnL",()=>{
 const b=saved();
 const item={coin:"OP",side:"SHORT",
  entryTime:new Date(entry-900000).toISOString(),
  exitTime:new Date(entry-500000).toISOString(),
  entryPrice:.07,exitPrice:.069,qty:1,netPnl:.1};
 b.trades=Array.from({length:300},(_,i)=>({...item,exitTime:new Date(entry-500000+i).toISOString()}));
 const z=auditV4Position("OP",b,null,entry+9000);
 assert.equal(z.equityReconciliation,"RETAINED_EXIT_CAP");
 assert.ok(z.warnings.includes("RETAINED_EXIT_CAP_LIFETIME_EQUITY_NOT_RECONCILABLE"));
 assert.ok(!z.faults.includes("REALIZED_EQUITY_V4_EXIT_SUM_MISMATCH"));
});
