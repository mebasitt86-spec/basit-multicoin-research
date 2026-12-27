import test from "node:test";import assert from "node:assert/strict";import fs from "node:fs";import vm from "node:vm";
test("read-only overlap renderer clears private values on sign-in and rejects unsafe modes",()=>{
 const source=fs.readFileSync(new URL("../public/active-v4.js",import.meta.url),"utf8");assert.doesNotThrow(()=>new vm.Script(source));
 const start=source.indexOf("function renderV4Overlap("),end=source.indexOf("function renderOIReversal(",start);
 const nodes=Object.fromEntries(["v4OverlapStatus","v4OverlapCurrent","v4OverlapHistory","v4OverlapShadow"].map(x=>[x,{textContent:""}]));
 const c={authRequired:false,$:x=>nodes[x],f:(v)=>String(v)};vm.createContext(c);vm.runInContext(source.slice(start,end),c);
 const a={closed:2,wins:1,netUSDT:1,netR:1,pending:0};const r={mode:"V4_SHORT_OVERLAP_RESEARCH_ONLY",paperOnly:true,realOrders:false,createsTrades:false,changesProductionRules:false,status:"CURRENT",currentShorts:1,nextShortWouldOverlap:true,actual:a,overlapping:a,nonOverlapping:a,oneAtATimeShadow:{kept:a,skipped:a}};
 c.renderV4Overlap(r);assert.match(nodes.v4OverlapCurrent.textContent,/would overlap/);c.authRequired=true;c.renderV4Overlap(r);assert.equal(nodes.v4OverlapHistory.textContent,"Sign in to view.");c.authRequired=false;c.renderV4Overlap({...r,createsTrades:true});assert.match(nodes.v4OverlapStatus.textContent,/Unavailable/);
});
