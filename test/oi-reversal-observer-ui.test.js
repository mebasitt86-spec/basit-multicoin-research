import test from "node:test";import assert from "node:assert/strict";import fs from "node:fs";import vm from "node:vm";
test("dashboard renderer is a valid classic browser script and protects guest data",()=>{
 const source=fs.readFileSync(new URL("../public/active-v4.js",import.meta.url),"utf8");
 assert.doesNotThrow(()=>new vm.Script(source));
 const start=source.indexOf("function renderOIReversal("),end=source.indexOf("function renderNewResearch(",start);assert.ok(start>=0&&end>start);
 const nodes=Object.fromEntries(["oiReversalStatus","oiReversalCounts","oiReversalLatest"].map(x=>[x,{textContent:""}]));
 const context={authRequired:false,$:x=>nodes[x],riya:x=>String(x)};vm.createContext(context);vm.runInContext(source.slice(start,end),context);
 const evidence={mode:"READ_ONLY_RESEARCH",realOrders:false,createsTrades:false,changesProductionRules:false,pending:1,counts:{candidates:3,penetrated:1},latest:{coin:"BTC",kind:"PASSIVE_PENETRATION_OBSERVED",at:123}};
 context.renderOIReversal(evidence);assert.match(nodes.oiReversalCounts.textContent,/Candidates 3/);assert.match(nodes.oiReversalLatest.textContent,/BTC/);
 context.authRequired=true;context.renderOIReversal(evidence);assert.equal(nodes.oiReversalCounts.textContent,"Sign in to view.");assert.equal(nodes.oiReversalLatest.textContent,"Sign in to view.");
 context.authRequired=false;context.renderOIReversal({...evidence,createsTrades:true});assert.equal(nodes.oiReversalStatus.textContent,"Unavailable");
});
