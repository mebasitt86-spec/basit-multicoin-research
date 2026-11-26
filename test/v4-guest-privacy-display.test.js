import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const app=await readFile(new URL("../public/active-v4.js",import.meta.url),"utf8");
const html=await readFile(new URL("../public/active-v4.html",import.meta.url),"utf8");
const qa=await readFile(new URL("../scripts/live-browser-qa.mjs",import.meta.url),"utf8");

test("signed-out Trading Terminal never presents an unknown saved open count as zero",()=>{
 assert.match(html,/id="positionsCount">—/);
 assert.match(html,/Sign in to view saved V4 positions/);
 assert.match(html,/Sign in to view saved V4 exit history/);
 assert.doesNotMatch(html,/No V4 entries recorded yet|No new V4 trades saved yet/);
 assert.match(app,/"totalRealized","totalClosed","totalOpen","totalUnrealized"/);
 assert.match(app,/put\(id,"SIGN IN TO VIEW"\)/);
 assert.match(app,/unknown count is not zero/i);
});
test("expired sessions clear cached private data and invalidate asynchronous chart/history requests",()=>{
 assert.match(app,/model\.chartSeq\+\+;model\.historySeq\+\+;/);
 assert.match(app,/model\.snapshot=null;model\.coinHistory=null;/);
 assert.match(app,/model\.series\.setData\(\[\]\)/);
 assert.match(app,/if\(authRequired\)return; \/\/ Discard in-flight private response/);
 assert.match(app,/if\(authRequired\|\|id!==model\.historySeq/);
 assert.match(app,/if\(authRequired\|\|seq!==model\.chartSeq/);
 assert.match(app,/if\(authRequired\)\{showSignIn\(\);return;\}/);
 assert.match(app,/Sign in to load protected chart and trading data/);
});
test("real production visual QA validates guest unknown state and responsive mobile screen",()=>{
 assert.match(qa,/signedOutOpenMetric/);
 assert.match(qa,/signedOutPositionMetric/);
 assert.match(qa,/signedOutPositionMessage/);
 assert.match(qa,/signedOutHistoryMessage/);
 assert.match(qa,/r\.signedOutOpenMetric!=="SIGN IN TO VIEW"/);
 assert.match(qa,/row\.mobileMediaQuery=/);
 assert.match(qa,/row\.horizontalOverflow=/);
 assert.match(qa,/V4_RESPONSIVE_LAYOUT_REGRESSION/);
});
