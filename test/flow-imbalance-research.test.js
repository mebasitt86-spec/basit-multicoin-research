import test from "node:test";
import assert from "node:assert/strict";
import {parseFlowBars,flowSignal,replayFlow,summarizeFlow} from "../src/flow-imbalance-research.js";
const STEP=900000,START=Date.UTC(2026,10,1);
const rows=()=>Array.from({length:60},(_,i)=>[START+i*STEP,"100","100.4","99.6","100","10",START+(i+1)*STEP-1,"1000",100,"5","500"]);
test("flow data requires completed continuous bars and valid taker volume",()=>{
 const raw=rows();assert.equal(parseFlowBars(raw).length,60);
 raw[25][10]="1001";assert.throws(()=>parseFlowBars(raw),/FLOW_INVALID/);
 const gap=rows();gap.splice(25,1);assert.throws(()=>parseFlowBars(gap),/FLOW_INVALID/);
});
test("flow continuation uses only completed signal and earlier bars",()=>{
 const raw=rows();raw[25]=[raw[25][0],"100","101.5","99.9","101.4","20",raw[25][6],"2000",200,"14","1400"];
 const b=parseFlowBars(raw),s=flowSignal(b,25,"FLOW_CONTINUATION");
 assert.equal(s.side,1);assert.equal(s.signalAt,b[25].closedAt);
 assert.deepEqual(flowSignal(b.slice(0,26),25,"FLOW_CONTINUATION"),s);
 assert.equal(flowSignal(b,25,"FLOW_EXHAUSTION"),null);
});
test("flow replay enters next open and chooses stop on ambiguous candle",()=>{
 const raw=rows();raw[25]=[raw[25][0],"100","101.5","99.9","101.4","20",raw[25][6],"2000",200,"14","1400"];
 raw[26]=[raw[26][0],"101.4","105","98","101","10",raw[26][6],"1000",100,"5","500"];
 const b=parseFlowBars(raw),p={startAt:START,endAt:b.at(-1).closedAt};
 const base=replayFlow(b,"FLOW_CONTINUATION",p),stress=replayFlow(b,"FLOW_CONTINUATION",{...p,costBps:58});
 assert.equal(base.length,1);assert.equal(base[0].entryAt,b[26].time);assert.equal(base[0].reason,"STOP");
 assert.ok(base[0].netBps<0);assert.ok(Math.abs(base[0].netBps-stress[0].netBps-28)<1e-9);
 assert.equal(summarizeFlow(base).qualifiedForTrading,false);
 assert.equal(replayFlow(b,"FLOW_CONTINUATION",{...p,endAt:b[30].closedAt}).length,0);
});
test("failed aggressive buying requires price rejection to reverse",()=>{
 const raw=rows();raw[25]=[raw[25][0],"100.5","102","99.8","100","20",raw[25][6],"2000",200,"14","1400"];
 const b=parseFlowBars(raw);assert.equal(flowSignal(b,25,"FLOW_EXHAUSTION").side,-1);
 assert.equal(flowSignal(b,25,"FLOW_CONTINUATION"),null);
});
