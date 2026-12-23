import {readFile,writeFile} from "node:fs/promises";
import {auditDailyLiquidity,GOLD_RESEARCH_SPEC} from "./baseline.js";
const {rows}=JSON.parse(await readFile(process.argv[2],"utf8"));
const start=Date.parse("2026-12-01T00:00Z"),end=Date.parse("2026-12-14T00:00Z"),M=60000;
const out=[];
for(const [session,offset] of [["UTC",0],["NY_17_WINTER",120*M]]){
  // Map NY winter 17:00 (22:00 UTC) to a synthetic midnight; same M1 order,
  // aligned 5m/15m bars, comparison exactly 13 complete session-date labels.
  const data=rows.filter(x=>x.t+offset>=start&&x.t+offset<end).map(x=>({...x,t:x.t+offset}));
  if(data.length!==18720||!data.every((b,i)=>b.t===start+i*M))throw Error("Noncontiguous matched sessions");
  for(const variant of ["two-line","reclaim"])for(const executionBps of [3,7]){
    const spec={...GOLD_RESEARCH_SPEC,session,partialFraction:1,targetR:4,runnerR:4,maxStopPct:.0035,feeBps:6};
    const {trades,...r}=auditDailyLiquidity(data,{variant,executionBps,spec});
    const actual=trades.map(t=>({...t,entryAt:t.entryAt-offset,exitAt:t.exitAt-offset}));
    out.push({session,variant,executionBps,bars:r.bars,completeSessions:r.completeSessions,eligibleSessions:r.eligibleSessions,rawCandidates:r.candidates,closed:trades.length,wins:trades.filter(x=>x.netR>0).length,netR:trades.reduce((a,x)=>a+x.netR,0),training:r.training,innerLater:r.holdout,rejected:r.rejected,censored:r.censoredPositions,trades:actual});
  }
}
await writeFile("results.json",JSON.stringify(out,null,2));console.log(JSON.stringify(out.map(({trades,...x})=>x)));
