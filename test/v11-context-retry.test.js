import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {V11ForwardShadow} from "../src/v8-forward-paper.js";
const STEP=1800000,START=Date.UTC(2026,11,22,0,0,0);
const bars=last=>Array.from({length:300},(_,i)=>{
 const close=100+i*.02;
 return {time:last-(299-i)*STEP,open:close-.01,high:close+.03,low:close-.04,close,volume:100,takerBuyVolume:50};
});
test("idle V11 missing BTC context retries the same closed candle rather than saving a false no-signal",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v11-context-retry-"));
 try{
  const b=bars(START-STEP),e=await new V11ForwardShadow(dir,{clock:()=>START-STEP-1000}).init();
  const initial=await e.scan("BTC",b,b,START+1000);
  assert.equal(initial.changed,true);
  const next=bars(START),now=START+STEP+1000;
  const file=e.file,before=await readFile(file,"utf8");
  assert.equal(e.needsScan("BTC",now),true);
  const missing=await e.scan("BTC",next,[],now);
  assert.equal(missing.changed,false);assert.equal(missing.contextDeferred,true);
  assert.match(missing.reason,/V11_CONTEXT_RETRY/);
  assert.equal(e.state.books.BTC.lastProcessedTime,START-STEP);
  assert.equal(await readFile(file,"utf8"),before);
  assert.equal(e.needsScan("BTC",now+30000),true);
  const recovered=await e.scan("BTC",next,next,now+30000);
  assert.equal(recovered.changed,true);
  assert.equal(e.state.books.BTC.lastProcessedTime,START);
  assert.notEqual(recovered.decision.reason,"MISSING_CONTEXT");
  assert.equal(e.errors.BTC,undefined);
  assert.equal(e.needsScan("BTC",now+30000),false);
  assert.equal(recovered.researchOnly,true);
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("V11 missing context does not hold an existing pending window past normal expiry scan",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"v11-context-retry-pending-"));
 try{
  const e=await new V11ForwardShadow(dir,{clock:()=>START-STEP-1000}).init();
  const b=bars(START-STEP);await e.scan("BTC",b,b,START+1000);
  const old=e.state.books.BTC;old.pendingSignal=-1;old.pendingSignalTime=START-STEP;
  old.pendingSignalPolicy="V11_STRUCTURE_REVERSAL_SHORT";old.pendingSignalAtr=.5;
  const next=bars(START),r=await e.scan("BTC",next,[],START+STEP+1000);
  assert.equal(r.changed,true);
  assert.equal(e.state.books.BTC.lastProcessedTime,START);
  assert.equal(e.state.books.BTC.pendingSignal,0);
  assert.equal(e.state.books.BTC.position,null);
 }finally{await rm(dir,{recursive:true,force:true});}
});
