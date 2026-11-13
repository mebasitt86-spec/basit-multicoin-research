import test from "node:test";
import assert from "node:assert/strict";
import {summarizePaperBook} from "../src/paper-performance.js";
const trade=(pnl,i,reason="STOP")=>({netPnl:pnl,reason,
 entryTime:new Date(Date.UTC(2026,10,1,0,i*10)).toISOString(),
 exitTime:new Date(Date.UTC(2026,10,1,0,i*10+5)).toISOString()});
test("paper metrics use saved completed trades only; do not change ledger",()=>{
 const b={capital:1000,realizedEquity:1009,position:{entry:100},
   trades:[trade(10,0,"TARGET"),trade(-4,1,"TRAIL_STOP"),trade(3,2,"TIME_EXIT"),trade(-2,3,"STOP_BAR_CLOSE_FALLBACK"),trade(2,4,"OPPOSITE_SIGNAL"),{netPnl:100}]};
 const prior=JSON.stringify(b),m=summarizePaperBook(b,{strategy:"trend_pullback",timeframe:"30m",exitMode:"atr_trail"});
 assert.equal(m.trades,5);assert.equal(m.netPnl,9);assert.equal(m.wins,3);assert.equal(m.losses,2);
 assert.equal(m.avgWin,5);assert.equal(m.avgLoss,-3);assert.equal(m.profitFactor,2.5);
 assert.equal(m.winRatePct,60);assert.equal(m.expectancy,1.8);assert.equal(m.maxClosedDrawdownPct,0.4);
 assert.deepEqual(m.exits,{stops:1,trailStops:1,targets:1,timeExits:1,opposite:1,fallback:1});
 assert.equal(m.meanHoldMinutes,5);assert.equal(m.status,"INSUFFICIENT_FORWARD_TRADES");
 assert.equal(m.open,true);assert.equal(JSON.stringify(b),prior);
});
test("zero samples and loss-free samples never imply proven profit factor",()=>{
 const empty=summarizePaperBook({trades:[],capital:1000,realizedEquity:1000});
 assert.equal(empty.trades,0);assert.equal(empty.winRatePct,null);assert.equal(empty.profitFactor,null);
 const sample=summarizePaperBook({trades:[trade(5,0)]});
 assert.equal(sample.profitFactor,null);
 assert.equal(sample.status,"INSUFFICIENT_FORWARD_TRADES");
});
test("30 trade watch status is explicitly not strategy approval",()=>{
 const wins=Array.from({length:25},(_,i)=>trade(2,i,"TARGET"));
 const losses=Array.from({length:5},(_,i)=>trade(-3,25+i,"STOP"));
 const sample=summarizePaperBook({trades:[...wins,...losses],capital:1000});
 assert.equal(sample.trades,30);assert.equal(sample.netPnl,35);
 assert.equal(sample.status,"FORWARD_WATCH_ONLY");
 const losing=summarizePaperBook({trades:[...wins,...Array.from({length:5},(_,i)=>trade(-20,25+i))],capital:1000});
 assert.equal(losing.status,"NEGATIVE_OR_UNCERTAIN");
});

test("missing realized equity is unknown, never silently displayed as zero capital",()=>{
 for(const value of [undefined,null,"", "   "]) {
   const b={capital:1000,trades:[]};
   if(value!==undefined)b.realizedEquity=value;
   assert.equal(summarizePaperBook(b).realizedEquity,null);
 }
 assert.equal(summarizePaperBook({capital:1000,trades:[],realizedEquity:0}).realizedEquity,0);
 assert.equal(summarizePaperBook({capital:1000,trades:[],realizedEquity:"984.52"}).realizedEquity,984.52);
});

test("blank P&L does not count as a breakeven exit",()=>{
 const base=trade(2,0),blank={...trade(0,1),netPnl:" "},
   missing={...trade(0,2),netPnl:null};
 const r=summarizePaperBook({capital:1000,realizedEquity:1002,trades:[base,blank,missing]});
 assert.equal(r.trades,1);
 assert.equal(r.flat,0);
 assert.equal(r.netPnl,2);
});
