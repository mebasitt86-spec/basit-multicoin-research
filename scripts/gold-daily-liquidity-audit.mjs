import {auditDailyLiquidity,GOLD_RESEARCH_SPEC} from "../src/gold-daily-liquidity-research.js";
import {readFile,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
const M=60000,D=86400000,days=21,end=process.env.GOLD_AUDIT_END_UTC?Date.parse(process.env.GOLD_AUDIT_END_UTC+"T00:00:00Z"):Math.floor(Date.now()/D)*D,start=end-days*D;
if(!Number.isSafeInteger(end)||end%D!==0||end>Math.floor(Date.now()/D)*D)throw Error("INVALID_COMPLETE_UTC_END_DATE");
const cache=join(tmpdir(),"bitget-gold-1m-"+new Date(end).toISOString().slice(0,10)+".json");
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function fetchBitget(){
 const out=new Map();let cursor=end-1,requests=0;const issues=[];
 while(cursor>=start&&requests<70){
  const from=Math.max(start,Math.floor(cursor/M)*M-999*M);
  const u=new URL("https://api.bitget.com/api/v3/market/candles");
  for(const [k,v] of Object.entries({category:"USDT-FUTURES",symbol:"XAUUSDT",interval:"1m",limit:1000,startTime:from,endTime:cursor}))u.searchParams.set(k,String(v));
  let j;requests++;
  try{
   const r=await fetch(u,{signal:AbortSignal.timeout(10000)});
   if(!r.ok)throw Error("HTTP_"+r.status);
   j=await r.json();if(j.code!=="00000"||!Array.isArray(j.data))throw Error("API_"+j.code);
  }catch(e){issues.push(String(e.message).slice(0,120));if(issues.length>=3)throw Error("Bitget feed unavailable: "+issues.join(","));cursor=from-1;continue;}
  const rows=j.data.map(a=>({t:Number(a[0]),o:Number(a[1]),h:Number(a[2]),l:Number(a[3]),c:Number(a[4])})).filter(x=>x.t>=from&&x.t<=cursor&&x.t+M<=end);
  for(const x of rows)out.set(x.t,x);
  cursor=rows.length?Math.min(...rows.map(x=>x.t))-1:from-1;
  await wait(180);
 }
 return {rows:[...out.values()].sort((a,b)=>a.t-b.t),requests,issues};
}
try{
 let data;try{data=JSON.parse(await readFile(cache,"utf8"));if(data.start!==start||data.end!==end)throw Error("STALE_CACHE");}catch{data={...(await fetchBitget()),start,end};await writeFile(cache,JSON.stringify(data));}
 const {rows,requests,issues}=data;
 if(rows.length<10000)throw Error("Insufficient verified Bitget 1m data: "+rows.length);
 console.log("GOLD_DATA "+JSON.stringify({venue:GOLD_RESEARCH_SPEC.venue,symbol:GOLD_RESEARCH_SPEC.symbol,rows:rows.length,from:new Date(rows[0].t).toISOString(),to:new Date(rows.at(-1).t).toISOString(),requests,issues}));
 for(const variant of ["two-line","reclaim","ema-zone","failed-breakout","daily-structure","double-rejection","range-edge","impulse-pullback"]){
  const base=["ema-zone","failed-breakout","range-edge","impulse-pullback"].includes(variant)?{...GOLD_RESEARCH_SPEC,partialFraction:1,runnerR:2}:GOLD_RESEARCH_SPEC;
  const scenarios=[
   ["FRICTIONLESS_DIAGNOSTIC",0,{...base,feeBps:0}],
   ["COST_DIAGNOSTIC_NO_R_FLOOR",3,{...base,minAfterCostR:0}],
   ["COST_GATED_2R_NORMAL",3,base],["COST_GATED_2R_STRESS",7,base],
   ["RESEARCH_4R_WIDER_STOP_NORMAL",3,{...base,targetR:4,runnerR:6,maxStopPct:.0035}],
   ["RESEARCH_4R_WIDER_STOP_STRESS",7,{...base,targetR:4,runnerR:6,maxStopPct:.0035}]];
  if(["ema-zone","failed-breakout","range-edge","impulse-pullback"].includes(variant))scenarios.push(
   ["SOURCE_15M_HOLD_DIAGNOSTIC",3,{...base,maxHoldMinutes:15,minAfterCostR:0}],
   ["SOURCE_15M_HOLD_4R",3,{...base,maxHoldMinutes:15,targetR:4,runnerR:4,maxStopPct:.0035}],
   ["SOURCE_15M_HOLD_4R_STRESS",7,{...base,maxHoldMinutes:15,targetR:4,runnerR:4,maxStopPct:.0035}]);
  for(const [label,executionBps,spec] of scenarios){
    const {trades,...r}=auditDailyLiquidity(rows,{variant,executionBps,spec});
    console.log("GOLD_LIQUIDITY_RESEARCH "+JSON.stringify({label,...r}));
  }
 }
}catch(e){console.error("GOLD_DATA_UNAVAILABLE",e.message);process.exitCode=1;}

