import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const client=await readFile(new URL("../public/app.js",import.meta.url),"utf8");
const server=await readFile(new URL("../src/server.js",import.meta.url),"utf8");
const paper=await readFile(new URL("../src/night-volume-paper.js",import.meta.url),"utf8");
test("NIGHT front end shows gross-vs-costs and forward signal to quote-fill evidence",()=>{
 for(const key of ["NIGHT_MACRO_HYBRID_AUDIT","Gross USDT","Fees + slippage",
  "Stop exits","funnel.closedSignals","funnel.observedPaperEntries",
  "funnel.unfilledNextBarSignals","funnel.savedPaperExits",
  "unfilled paper signal does NOT prove","older events may be unavailable"])
  assert.ok(client.includes(key),"Missing NIGHT disclosure: "+key);
});
test("NIGHT preserved independent paper canary and hides obsolete baseline NIGHT books",()=>{
 assert.match(server,/delete paper\.NIGHT/);
 assert.match(server,/delete research\.NIGHT/);
 assert.match(server,/delete coins\.NIGHT/);
 assert.match(paper,/signalFunnel:nightSignalFunnel\(b\)/);
 assert.match(paper,/autoPromotion:false/);
 assert.match(paper,/liveOrders:false/);
});
