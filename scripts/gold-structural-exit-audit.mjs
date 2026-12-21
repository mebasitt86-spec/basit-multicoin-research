import {auditDailyLiquidity,GOLD_RESEARCH_SPEC} from "../src/gold-structural-exit-audit-engine.js";
import {readFile} from "node:fs/promises";
const {rows}=JSON.parse(await readFile(process.argv[2],"utf8"));
const start=Date.parse(process.env.GOLD_EXIT_START_UTC??"2026-11-30"),end=Date.parse(process.env.GOLD_EXIT_END_UTC??"2026-12-14");
const data=rows.filter(x=>x.t>=start&&x.t<end);
for(const variant of ["ema-zone","failed-breakout","reclaim","daily-structure"]){
 const base=["ema-zone","failed-breakout"].includes(variant)?{...GOLD_RESEARCH_SPEC,partialFraction:1,runnerR:4}:GOLD_RESEARCH_SPEC;
 for(const executionBps of [3,7])for(const trailMode of ["STATIC","IMMEDIATE_1R","CONFIRMED_M5_SWING"]){
 const spec={...base,targetR:4,runnerR:base.partialFraction===1?4:6,maxStopPct:.0035,feeBps:6,trailMode};
 const {trades,...r}=auditDailyLiquidity(data,{variant,executionBps,spec});
 console.log(JSON.stringify({variant,executionBps,trailMode,bars:r.bars,closed:trades.length,netR:trades.reduce((s,t)=>s+t.netR,0),protectedStops:trades.filter(t=>t.reason==="PROTECTED_STOP").length,fullStops:trades.filter(t=>t.reason==="FULL_STOP").length,training:r.training,innerLater:r.holdout}));
 }
}
