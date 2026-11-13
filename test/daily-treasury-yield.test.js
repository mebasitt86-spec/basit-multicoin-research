import test from "node:test";
import assert from "node:assert/strict";
import {parseDailyTreasuryYield} from "../src/daily-treasury-yield.js";
const at=Date.UTC(2026,10,13,16,30);
test("published H15 series is an explicitly dated DAILY reference, never a five-second trade feed",()=>{
 const r=parseDailyTreasuryYield("observation_date,DGS10\n2026-11-09,4.88\n2026-11-10,4.98\n2026-11-11,.\n",at);
 assert.equal(r.value,4.98);assert.equal(r.observationDate,"2026-11-10");
 assert.equal(r.lastChangeBps,10);assert.equal(r.status,"DELAYED_DAILY_REFERENCE");
 assert.equal(r.tradeSignal,false);assert.equal(r.canMeasureFiveSecondLag,false);
});
test("missing provider, dates in the future or impossible yields cannot become a live price",()=>{
 assert.throws(()=>parseDailyTreasuryYield("<html>blocked</html>",at));
 assert.throws(()=>parseDailyTreasuryYield("DATE,DGS10\n2026-11-11,250",at));
 const old=parseDailyTreasuryYield("DATE,DGS10\n2026-10-20,4.80",at);
 assert.equal(old.status,"STALE_DAILY_REFERENCE");
});
