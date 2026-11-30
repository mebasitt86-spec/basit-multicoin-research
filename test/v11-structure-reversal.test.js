import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {v11StructureSignal,takerEvidence} from "../src/v11-structure-reversal.js";
import {V11ForwardShadow,V10ForwardShadow} from "../src/v8-forward-paper.js";
import {compareSavedExits,summarizeExitComparisons} from "../src/v11-exit-comparison.js";
const step=1800000,start=Date.UTC(2026,10,25);
function fixture(){
 const b=Array.from({length:180},(_,i)=>{const c=100-i*.12;return {time:start+i*step,open:c+.05,close:c,high:c+.3,low:c-.5,volume:100,takerBuyVolume:40};});
 Object.assign(b[177],{open:78.8,low:78.2,high:79.1,close:78.95});
 Object.assign(b[178],{open:78.95,low:78.8,high:79.85,close:79.7,volume:130,takerBuyVolume:80});
 Object.assign(b[179],{open:79.55,low:79.47,high:79.95,close:79.85,takerBuyVolume:65});
 const btc=b.map((x,i)=>({...x,open:100,close:100,high:100.5,low:99.5}));
 return {b,btc,at:b.at(-1).time+step};
}
const mirror=b=>b.map(x=>({...x,open:200-x.open,close:200-x.close,high:200-x.low,low:200-x.high}));
test("V11 requires sweep, break and retest; symmetric long and short, no unclosed inputs",()=>{
 const {b,btc,at}=fixture(),v=v11StructureSignal(b,btc,at);
 assert.equal(v.policy,"V11_STRUCTURE_REVERSAL_LONG",JSON.stringify(v));
 assert.equal(v11StructureSignal(mirror(b),mirror(btc),at).policy,"V11_STRUCTURE_REVERSAL_SHORT");
 const noRetest=b.map((x,i)=>i===179?{...x,open:80,low:79.95,high:80.3,close:80.1}:x);
 assert.equal(v11StructureSignal(noRetest,btc,at).reason,"WAIT_RETEST");
 const future={...b.at(-1),time:at,open:1,high:200,low:1,close:199};
 assert.deepEqual(v11StructureSignal([...b,future],[...btc,future],at),v);
 assert.equal(v11StructureSignal(b,btc.slice(0,-1),at).side,0);
});
test("aggressor evidence is real volume or unavailable, not fabricated",()=>{
 const {b}=fixture();const r=takerEvidence(b);assert.equal(r.netAggressorBaseVolume,40);assert.equal(r.bars,3);
 assert.equal(takerEvidence(b.map((x,i)=>i===179?{...x,takerBuyVolume:null}:x)),null);
});
test("V11 independent paper file persists with no historical entry",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v11-paper-"));try{
 const {b,btc,at}=fixture();let now=at;
 const v=await new V11ForwardShadow(dir,{clock:()=>now}).init(),old=await new V10ForwardShadow(dir,{clock:()=>now}).init();
 await v.scan("BTC",b,btc,now);assert.equal(v.snapshot(now).open,0);assert.equal(v.snapshot(now).coins[0].pending,0);
 assert.equal(old.snapshot(now).closed,0);
 assert.equal(JSON.parse(await readFile(join(dir,"v11-structure-forward.json"),"utf8")).id,"V11_STRUCTURE_FORWARD_20261130");
 assert.equal((await new V11ForwardShadow(dir,{clock:()=>now}).init()).snapshot(now).closed,0);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("exit study same saved entry, stop first, partial fee once, gap stop, no future bars",()=>{
 const t={side:"LONG",entryTime:start+1000,entryPrice:100,qty:1,entryFee:.1,savedStopAtExit:98,savedTargetAtExit:106,exitMode:"fixed"};
 const b=Array.from({length:12},(_,i)=>({time:start+(i+1)*step,open:100,high:101,low:99,close:100}));
 const both=b.map((x,i)=>i===0?{...x,open:97,low:96,high:107}:x);
 const r=compareSavedExits(t,both,start+13*step);
 assert.equal(r.state,"MATCHED");assert.equal(r.fixed.reason,"STOP");assert.equal(r.fixed.net,r.partial.net);assert.equal(r.fixed.net,r.trailing.net);assert.ok(r.fixed.net< -3);
 assert.ok(r.stressFixed.net<r.fixed.net);
 assert.equal(compareSavedExits(t,both,start+12*step).state,"PENDING");
 assert.equal(compareSavedExits(t,both.slice(1),start+13*step).state,"MISSING_BARS");
 const part=b.map((x,i)=>i===0?{...x,high:103,close:102.5}:i===1?{...x,open:102.5,high:107,low:102,close:106}:x);
 const p=compareSavedExits(t,part,start+13*step);assert.equal(p.partial.reason,"TARGET");assert.ok(p.partial.net>3&&p.partial.net<4);
 assert.equal(summarizeExitComparisons([r,p]).matched,2);
});
