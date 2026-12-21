import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createContext,runInContext} from "node:vm";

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
test("real production visual QA targets the current V4 service and validates guest privacy plus mobile layout",()=>{
 assert.match(qa,/paper-dashboard-production-a8ba6f76/);
 assert.match(qa,/signInNoticeVisible/);
 assert.match(qa,/signedOutOpenMetric/);
 assert.match(qa,/signedOutPositionMetric/);
 assert.match(qa,/signedOutPositions/);
 assert.match(qa,/signedOutHistory/);
 assert.match(qa,/apiRejectsGuest/);
 assert.match(qa,/privateApiRequests\.length!==0/);
 assert.match(qa,/row\.mobileMediaQuery=/);
 assert.match(qa,/row\.horizontalOverflow=/);
});

test("real V4 guest renderer wipes a cached open trade and shows no false zero",()=>{
 const ids=[...html.matchAll(/id="([^"]+)"/g)].map(x=>x[1]);
 const nodes=Object.fromEntries(ids.map(id=>[id,{
  textContent:"",innerHTML:"",className:"",hidden:false,value:"",
  style:{},addEventListener(){} }]));
 const context=createContext({
  document:{getElementById:id=>nodes[id]??null,addEventListener(){},
   querySelectorAll:()=>[]},
  location:{pathname:"/"},sessionStorage:{getItem:()=>null,removeItem(){}},
  window:{},setInterval(){},fetch(){throw Error("Guest must not fetch private data");}
 });
 runInContext(app,context);
 runInContext(`model.snapshot={coins:[{coin:"NIGHT",open:{side:"SHORT"}}]};
  model.coinHistory={trades:[{netPnl:100}]};
  model.chartSeq=6;model.historySeq=11;
  model.series={setData(rows){globalThis.chartCleared=rows.length===0;}};
  model.seriesMarkers={setMarkers(rows){globalThis.markersCleared=rows.length===0;}};
  showSignIn();render();
  globalThis.cleared=(model.snapshot===null&&model.coinHistory===null);
  globalThis.seqProtected=model.chartSeq===8&&model.historySeq===13;`,context);
 assert.equal(context.cleared,true);
 assert.equal(context.chartCleared,true);
 assert.equal(context.markersCleared,true);
 assert.equal(context.seqProtected,true);
 assert.equal(nodes.totalOpen.textContent,"SIGN IN TO VIEW");
 assert.equal(nodes.positionsCount.textContent,"SIGN IN TO VIEW");
 assert.equal(nodes.totalRealized.textContent,"SIGN IN TO VIEW");
 assert.match(nodes.positionCards.innerHTML,/Sign in/);
 assert.match(nodes.coinHistory.innerHTML,/Sign in/);
 assert.equal(nodes.v4AuthNotice.hidden,false);
});
