import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {deflateRawSync} from "node:zlib";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {decodeMetalsArchive,parseMetalsArchive,restoreMetalsArchive,originalMetalsResearchSignal,METALS_ARCHIVE_PROFILES} from "../src/metals-public-archive.js";
const date="2026-11-26",DAY=86400000;
const sha=b=>createHash("sha256").update(b).digest("hex");
function zip(name,csv){
 const n=Buffer.from(name),raw=Buffer.from(csv),data=deflateRawSync(raw),local=Buffer.alloc(30);
 local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(8,8);local.writeUInt32LE(data.length,18);
 local.writeUInt32LE(raw.length,22);local.writeUInt16LE(n.length,26);
 const head=Buffer.concat([local,n,data]),cd=Buffer.alloc(46);
 cd.writeUInt32LE(0x02014b50,0);cd.writeUInt16LE(8,10);cd.writeUInt32LE(data.length,20);
 cd.writeUInt32LE(raw.length,24);cd.writeUInt16LE(n.length,28);
 const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(1,8);
 end.writeUInt16LE(1,10);end.writeUInt32LE(cd.length+n.length,12);end.writeUInt32LE(head.length,16);
 return Buffer.concat([head,cd,n,end]);
}
function candles(symbol,date){
 const step=METALS_ARCHIVE_PROFILES[symbol].step,start=Date.parse(date+"T00:00:00Z");
 return Array.from({length:DAY/step},(_,i)=>{
  const t=start+i*step,c=100+i*.02;return [t,c,c+.2,c-.2,c+.01,50,t+step-1].join(",");
 }).join("\n");
}
test("verified zip decoder rejects corrupt checksums and wrong instrument filename",()=>{
 const name="XAUUSDT-30m-"+date+".csv",csv=candles("XAUUSDT",date),bytes=zip(name,csv);
 const check=sha(bytes)+"  XAUUSDT.zip";
 assert.equal(decodeMetalsArchive(bytes,check,name),csv);
 assert.throws(()=>decodeMetalsArchive(bytes,"a".repeat(64)+"  file",name),/CHECKSUM/);
 assert.throws(()=>decodeMetalsArchive(bytes,check,"XAGUSDT.csv"),/ZIP_UNSUPPORTED/);
});
test("daily candle rows require exact instrument interval, UTC day and no gaps",()=>{
 const csv=candles("XAUUSDT",date);
 assert.equal(parseMetalsArchive(csv,"XAUUSDT",date).length,48);
 assert.equal(parseMetalsArchive(candles("XAGUSDT",date),"XAGUSDT",date).length,96);
 assert.throws(()=>parseMetalsArchive(csv.split("\n").slice(1).join("\n"),"XAUUSDT",date),/INCOMPLETE_DAY/);
 assert.throws(()=>parseMetalsArchive(csv,"XAGUSDT",date),/INVALID_CANDLE/);
 assert.throws(()=>parseMetalsArchive(csv,"XAUUSDT","2026-11-25"),/INVALID_CANDLE/);
 assert.throws(()=>parseMetalsArchive(csv.split("\n").filter((_,i)=>i!==10).join("\n"),"XAUUSDT",date),/GAP/);
});
test("historical restore caches verified daily files, never current day or simulated orders",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"metals-archive-"));let calls=0;
 const fetcher=async(url)=>{
  calls++;assert.match(url,/^https:\/\/data\.binance\.vision\/data\/futures\/um\/daily\/klines\//);
  const m=url.match(/(XAUUSDT|XAGUSDT)-(30m|15m)-(\d{4}-\d{2}-\d{2})\.zip/);
  assert.notEqual(m[3],"2026-11-27");
  const name=m[1]+"-"+m[2]+"-"+m[3]+".csv",bytes=zip(name,candles(m[1],m[3]));
  const data=url.endsWith(".CHECKSUM")?Buffer.from(sha(bytes)+"  "+name+".zip"):bytes;
  return {ok:true,arrayBuffer:async()=>data};
 };
 try{
  const args={dir,fetcher,clock:()=>Date.UTC(2026,10,27,12),days:2};
  const a=await restoreMetalsArchive(args);
  assert.equal(a.rows[0].contiguousCandles,96);assert.equal(a.rows[1].contiguousCandles,192);
  assert.ok(a.rows.every(x=>x.state==="HISTORICAL_RESEARCH_READY"&&x.paperEntriesEnabled===false));
  assert.equal(a.realOrders,false);assert.equal(a.liveFeed,false);
  assert.equal(calls,8);
  const b=await restoreMetalsArchive(args);
  assert.equal(calls,8);assert.ok(b.rows.every(x=>x.cachedDays===2));
 }finally{await rm(dir,{recursive:true,force:true});}
});
test("archive failure cannot fabricate prices, signals or paper entries",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"metals-archive-"));
 try{
  const a=await restoreMetalsArchive({dir,days:2,clock:()=>Date.UTC(2026,10,27,12),
   fetcher:async()=>({ok:false,status:404})});
  assert.ok(a.rows.every(x=>x.state==="HISTORICAL_DATA_INCOMPLETE"&&x.contiguousCandles===0&&
    x.historicalClose===null&&x.historicalSignal===null&&x.paperEntriesEnabled===false));
  assert.equal(originalMetalsResearchSignal("XAUUSDT",[]),null);
 }finally{await rm(dir,{recursive:true,force:true});}
});
