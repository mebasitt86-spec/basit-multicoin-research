import test from "node:test";
import assert from "node:assert/strict";
import {INTERVAL_MS,TIMEFRAMES} from "../src/config.js";
import {alignedRange,requestedBars,cropToRange,auditCoin,parseOptions} from "../scripts/research-audit.mjs";
import {summarize} from "../scripts/summarize-audit.mjs";

const fixed=Date.UTC(2026,10,11,12);
const range=alignedRange(fixed,60);
function bars(timeframe){
  const interval=INTERVAL_MS[timeframe],count=requestedBars(timeframe,60);
  const first=range.endExclusive-count*interval;
  return Array.from({length:count},(_,i)=>{
    const px=100+i*0.01+Math.sin(i/8)*1.5;
    return {time:first+i*interval,open:px,close:px+0.1,high:px+1,low:px-1,volume:1000};
  });
}
test("equal calendar windows have comparable starts and ends at all four timeframes",()=>{
  const begin=[],end=[];
  for(const tf of TIMEFRAMES){
    const subset=cropToRange(bars(tf),tf,range),interval=INTERVAL_MS[tf];
    assert.ok(subset.length>=300);
    begin.push(subset[0].time);end.push(subset.at(-1).time+interval);
  }
  assert.deepEqual(begin,[range.startInclusive,range.startInclusive,range.startInclusive,range.startInclusive]);
  assert.deepEqual(end,[range.endExclusive,range.endExclusive,range.endExclusive,range.endExclusive]);
});
test("option parsing rejects duplicate, unsupported and under-sampled configurations",()=>{
  assert.throws(()=>parseOptions(["--days=30"]));
  assert.throws(()=>parseOptions(["--coins=BTC,BTC"]));
  assert.throws(()=>parseOptions(["--coins=XAU"]));
  assert.equal(parseOptions(["--coins=BTC,ETH"]).symbols.length,2);
});
test("research audit compares all timeframes without promoting any to live trading",async()=>{
  const result=await auditCoin("BTC",range,60,async(coin,timeframe)=>bars(timeframe));
  assert.equal(Object.keys(result.timeframes).length,4);
  assert.equal(result.selectedFrom,"TRAIN ONLY");
  assert.ok(result.notice.includes("Research only"));
  for(const tf of TIMEFRAMES){
    assert.equal(result.timeframes[tf].period.start,new Date(range.startInclusive).toISOString());
    assert.equal(result.timeframes[tf].period.end,new Date(range.endExclusive-INTERVAL_MS[tf]).toISOString());
  }
});
test("audit summary marks non-qualifying candidates and missing data without promises",()=>{
  const csv=summarize({coins:[
    {coin:"BTC",selected:{timeframe:"1h",strategy:"trend_pullback",direction:"normal",qualification:"RESEARCH_ONLY",reasons:["Negative holdout"]},timeframes:{"1h":{winner:{train:{trades:10,netPnl:5},review:{trades:5,netPnl:-10},holdout:{trades:2,netPnl:-20,winRatePct:0,expectancy:-10,avgWin:0,avgLoss:10,profitFactor:0,maxClosedDrawdownPct:0.2}}}}},
    {coin:"TON",selected:null,timeframes:{},errors:{"4h":"Insufficient market history"}}
  ]});
  assert.match(csv,/Negative holdout/);
  assert.match(csv,/NO ELIGIBLE TRAINING CANDIDATE/);
  assert.match(csv,/Insufficient market history/);
  assert.equal(csv.trim().split("\n").length,3);
});
