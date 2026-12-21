import {auditDailyLiquidity,GOLD_RESEARCH_SPEC} from "../src/gold-opposing-level-audit-engine.js";
import {readFile} from "node:fs/promises";
const rows=JSON.parse(await readFile(process.argv[2],"utf8")).rows;
const cutoff=Date.parse("2026-12-14T00:00:00Z"); // only original earlier 14 sessions, not original holdout
const data=rows.filter(x=>x.t<cutoff);
for(const variant of ["two-line","reclaim","ema-zone","failed-breakout","daily-structure","double-rejection","range-edge","impulse-pullback"]){
 const base=["ema-zone","failed-breakout","range-edge","impulse-pullback"].includes(variant)?{...GOLD_RESEARCH_SPEC,partialFraction:1,runnerR:4}:GOLD_RESEARCH_SPEC;
 for(const executionBps of [3,7])for(const opposingRoomGate of [false,true]){
  const spec={...base,targetR:4,runnerR:base.partialFraction===1?4:6,maxStopPct:.0035,feeBps:6,opposingRoomGate};
  const {trades,...r}=auditDailyLiquidity(data,{variant,executionBps,spec});
  console.log(JSON.stringify({variant,executionBps,opposingRoomGate,bars:r.bars,closed:trades.length,netR:trades.reduce((s,t)=>s+t.netR,0),rejected:r.rejected,training:r.training,innerLater:r.holdout}));
 }
}
