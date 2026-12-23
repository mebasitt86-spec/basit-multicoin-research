import {readFile,writeFile} from "node:fs/promises";import {auditDailyLiquidity,GOLD_RESEARCH_SPEC} from "./gold-baseline.js";
const {rows}=JSON.parse(await readFile(process.argv[2],"utf8"));const from=Date.parse(process.env.GOLD_START_UTC??"2026-11-30T00:00Z"),to=Date.parse(process.env.GOLD_END_UTC??"2026-12-14T00:00Z");
const data=rows.filter(b=>b.t>=from&&b.t<to);if(data.length!==(to-from)/60000||!data.every((b,i)=>b.t===from+60000*i))throw Error("Noncontiguous requested research window");
const out=[];
for(const executionBps of [3,7])for(const gate of [false,true]){
 const spec={...GOLD_RESEARCH_SPEC,partialFraction:1,targetR:4,runnerR:4,maxStopPct:.0035,feeBps:6,trendEfficiencyGate:gate};
 const {trades,...r}=auditDailyLiquidity(data,{variant:"ema-zone",executionBps,spec});
 out.push({executionBps,gate,candidates:r.candidates,closed:trades.length,wins:trades.filter(x=>x.netR>0).length,netR:trades.reduce((a,x)=>a+x.netR,0),training:r.training,innerLater:r.holdout,rejected:r.rejected,censored:r.censoredPositions,trades});
}
await writeFile("results.json",JSON.stringify(out,null,2));console.log(JSON.stringify(out.map(({trades,...x})=>x),null,2));
