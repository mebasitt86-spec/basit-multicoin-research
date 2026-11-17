import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const text=path=>readFile(new URL(path,import.meta.url),"utf8");
test("terminal Alerts exposes separately ranked Original and Challenger opportunities",async()=>{
 const html=await text("../public/index.html"),js=await text("../public/app.js");
 assert.match(html,/id="monitorOpportunityRank"/);
 assert.match(html,/id="monitorPriorityCount"/);
 assert.match(html,/Eligible setups ranked across coins/);
 assert.match(js,/model\.originalEntryRanking/);
 assert.match(js,/model\.challengerEntryRanking/);
 assert.match(js,/ELIGIBLE · NOT FILLED/);
 assert.match(js,/modeled net reference/);
 assert.match(js,/Date\.now\(\)-Date\.parse\(x\.at\)<12000/);
 assert.match(js,/Top blockers:/);
});
test("ranking uses the monitor's shared formatter, not a scanner-local helper",async()=>{
 const js=await text("../public/app.js");
 const begin=js.indexOf('const opportunityHost=el("monitorOpportunityRank")');
 const end=js.indexOf('const engine=el("monitorEngine").value,side=el("monitorSide").value,',begin);
 assert.ok(begin>0&&end>begin);
 const view=js.slice(begin,end);
 assert.doesNotMatch(view,/\\bn\\(/,"n is only scanner-local; the monitor would fail bootstrap");
 assert.match(view,/num\\(r\\.priority\\)/);
 assert.match(view,/num\\(x\\.comparedCoins\\)/);
});
test("both full and fast endpoint expose current priority snapshots without changing ledgers",async()=>{
 const js=await text("../src/server.js");
 const live=js.slice(js.indexOf('url.pathname==="/api/paper/live-ticker"'),
  js.indexOf('url.pathname==="/api/paper/unrealized"'));
 assert.match(live,/originalEntryRanking:originalEntryRanking\(when\)/);
 assert.match(live,/challengerEntryRanking:challengerEntryRanking\(when\)/);
 assert.match(live,/liveOrders:false/);
 assert.match(js,/const originalPriority=originalEntryRanking\(\)/);
 assert.match(js,/const challengerPriority=challengerEntryRanking\(\)/);
});
test("selected-coin Original pane explains rank or blocked entry without fabricated fills",async()=>{
 const js=await text("../public/app.js");
 assert.match(js,/CROSS-COIN ENTRY PRIORITY:/);
 assert.match(js,/Entry blocked:/);
 assert.match(js,/ownOpportunity\+sampleDescription/);
 assert.match(js,/priorityFresh/);
});
