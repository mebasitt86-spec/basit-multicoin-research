import test from "node:test";
import assert from "node:assert/strict";
import {sharedEntryHealthLogLines} from "../src/shared-entry-health-log.js";
const parse=line=>JSON.parse(line.slice(line.indexOf("{")));
test("logs keep full structured payload beyond Railway truncation and preserve main counters",()=>{
 const report={mode:"SHARED_ENTRY_EXECUTION_FORWARD_RESEARCH",asOf:"2026-12-22T12:00:00.000Z",
  opportunities:31,waiting:2,open:1,completed:28,realOrders:false,
  byEngine:{V4:{opportunities:31}},goldConfirmationCohorts:{V2:{opportunities:2}},
  byEngineAndMarket:Object.fromEntries(Array.from({length:31},(_,i)=>["V4|"+i,{coin:String(i),data:"x".repeat(1900)}])),
  recentCases:Array.from({length:30},(_,i)=>({id:"case"+i,coin:String(i),status:"EXPIRED",data:"x".repeat(2600)}))};
 const feeds={collector:{asOf:report.asOf},binanceDepth:{markets:Object.fromEntries(Array.from({length:31},(_,i)=>["coin"+i,{x:"x".repeat(1500)}]))},bitget:{state:{ok:true}},lastError:null};
 const before=structuredClone({report,feeds});
 assert.ok(Buffer.byteLength(JSON.stringify({...report,...feeds}))>81920);
 const lines=sharedEntryHealthLogLines(report,feeds);
 assert.ok(lines.every(x=>Buffer.byteLength(x,"utf8")<=40000));
 const [summary,...records]=lines.map(parse);
 assert.equal(summary.opportunities,31);assert.equal(summary.waiting,2);assert.equal(summary.realOrders,false);
 assert.deepEqual(summary.goldConfirmationCohorts,report.goldConfirmationCohorts);
 assert.deepEqual(summary.recentCases,report.recentCases.slice(0,5));
 assert.equal(summary.detailSections.recentCases,30);
 assert.ok(records.every(x=>x.asOf===report.asOf));
 assert.deepEqual(Object.fromEntries(records.filter(x=>x.section==="recentCases").flatMap(x=>x.entries)),Object.fromEntries(report.recentCases.map(x=>[x.id,x])));
 assert.deepEqual(Object.fromEntries(records.filter(x=>x.section==="byEngineAndMarket").flatMap(x=>x.entries)),report.byEngineAndMarket);
 assert.deepEqual({report,feeds},before);
});
test("oversize individual detail is explicitly marked and every line is valid UTF-8 JSON",()=>{
 const lines=sharedEntryHealthLogLines({asOf:"now",recentCases:[{id:"巨",huge:"巨".repeat(50000)}]}, {bitget:{huge:"巨".repeat(50000)}});
 assert.ok(lines.every(x=>Buffer.byteLength(x,"utf8")<=40000));
 assert.ok(lines.some(x=>x.includes("ITEM_EXCEEDS_LOG_BUDGET")));
 for(const x of lines)parse(x);
});
