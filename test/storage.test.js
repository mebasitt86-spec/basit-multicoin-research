import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Store} from "../src/storage.js";

test("state is persisted, isolated and survives restart",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"basit-lab-test-"));
  try{
    const a=await new Store(dir).init();
    const oldEth=a.snapshot().coins.ETH;
    await a.update(s=>{s.coins.BTC.timeframe="4h";});
    const b=await new Store(dir).init();
    assert.equal(b.snapshot().coins.BTC.timeframe,"4h");
    assert.deepEqual(b.snapshot().coins.ETH,oldEth);
    const json=JSON.parse(await readFile(join(dir,"state.json"),"utf8"));
    assert.equal(json.coins.BTC.timeframe,"4h");
  }finally{await rm(dir,{recursive:true,force:true});}
});
