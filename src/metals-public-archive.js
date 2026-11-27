// Binance's separately published historical datasets. Never a live price feed.
// No broker orders, no old trade ledger, no historical paper fills.
import {createHash} from "node:crypto";
import {inflateRawSync} from "node:zlib";
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join} from "node:path";
export const METALS_ARCHIVE_PROFILES=Object.freeze({
 XAUUSDT:Object.freeze({tf:"30m",step:1800000,strategy:"gold_trend_breakout"}),
 XAGUSDT:Object.freeze({tf:"15m",step:900000,strategy:"silver_trend_pullback"})
});
const DAY=86400000,MAX_ZIP=450000,MAX_CSV=2000000;
const sha=b=>createHash("sha256").update(b).digest("hex");
const iso=t=>new Date(t).toISOString();
const dayString=t=>iso(t).slice(0,10);
export function decodeMetalsArchive(bytes,checksum,expectedName){
 const b=Buffer.from(bytes);
 if(b.length<22||b.length>MAX_ZIP||!/^([a-fA-F0-9]{64})\s/.test(checksum))
  throw Error("METALS_ARCHIVE_INVALID_FILE");
 if(sha(b)!==checksum.trim().split(/\s+/)[0].toLowerCase())throw Error("METALS_ARCHIVE_CHECKSUM_MISMATCH");
 let e=-1;
 for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--){
  if(b.readUInt32LE(i)===0x06054b50&&i+22+b.readUInt16LE(i+20)===b.length){e=i;break;}
 }
 if(e<0||b.readUInt16LE(e+4)!==0||b.readUInt16LE(e+6)!==0||
    b.readUInt16LE(e+8)!==1||b.readUInt16LE(e+10)!==1)throw Error("METALS_ARCHIVE_ZIP_DIRECTORY");
 const cd=b.readUInt32LE(e+16),cdSize=b.readUInt32LE(e+12);
 if(cd+cdSize!==e||cd+46>e||b.readUInt32LE(cd)!==0x02014b50)
  throw Error("METALS_ARCHIVE_ZIP_HEADER");
 const flags=b.readUInt16LE(cd+8),method=b.readUInt16LE(cd+10),size=b.readUInt32LE(cd+20),
  expanded=b.readUInt32LE(cd+24),nameLen=b.readUInt16LE(cd+28),local=b.readUInt32LE(cd+42);
 if(flags&1||![0,8].includes(method)||expanded>MAX_CSV||cd+46+nameLen>e||
    b.toString("utf8",cd+46,cd+46+nameLen)!==expectedName||
    local+30>cd||b.readUInt32LE(local)!==0x04034b50)throw Error("METALS_ARCHIVE_ZIP_UNSUPPORTED");
 const offset=local+30+b.readUInt16LE(local+26)+b.readUInt16LE(local+28);
 if(offset+size>cd)throw Error("METALS_ARCHIVE_ZIP_BOUNDS");
 const data=b.subarray(offset,offset+size);
 const out=method===0?data:inflateRawSync(data,{maxOutputLength:MAX_CSV});
 if(out.length!==expanded)throw Error("METALS_ARCHIVE_ZIP_LENGTH");
 return out.toString("utf8");
}
export function parseMetalsArchive(csv,symbol,date){
 const p=METALS_ARCHIVE_PROFILES[symbol];if(!p||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error("METALS_ARCHIVE_ID");
 const start=Date.parse(date+"T00:00:00Z");
 if(!Number.isSafeInteger(start)||dayString(start)!==date)throw Error("METALS_ARCHIVE_DATE");
 const rows=[];
 for(const line of csv.trim().split(/\r?\n/)){
  const a=line.split(",");
  if(a[0]==="open_time"||a[0]==="open time")continue;
  if(a.length<7||a.slice(0,7).some(x=>x.trim()===""))throw Error("METALS_ARCHIVE_CSV");
  const [t,o,h,l,c,v,end]=a.slice(0,7).map(Number);
  if(!Number.isSafeInteger(t)||t<start||t>=start+DAY||t%p.step!==0||
     end!==t+p.step-1||![o,h,l,c,v].every(Number.isFinite)||
     Math.min(o,h,l,c)<=0||v<0||h<Math.max(o,l,c)||l>Math.min(o,h,c))
   throw Error("METALS_ARCHIVE_INVALID_CANDLE");
  if(rows.length&&t!==rows.at(-1).t+p.step)throw Error("METALS_ARCHIVE_GAP");
  rows.push({t,o,h,l,c,v});
 }
 if(rows.length!==DAY/p.step||rows[0]?.t!==start)throw Error("METALS_ARCHIVE_INCOMPLETE_DAY");
 return rows;
}
// The original lab's two models, preserved for research, not activated for trading.
export function originalMetalsResearchSignal(symbol,rows){
 const p=METALS_ARCHIVE_PROFILES[symbol],i=rows.length-1;
 if(!p||i<70)return null;
 const cur=rows[i],prev=rows[i-1],prior=rows.slice(i-25,i),look=rows.slice(i-16,i),closes=rows.map(x=>x.c);
 const ema=n=>closes.slice(1).reduce((v,c)=>v+(c-v)*2/(n+1),closes[0]);
 let atr=0;for(let j=i-13;j<=i;j++){const x=rows[j],q=rows[j-1];atr+=Math.max(x.h-x.l,Math.abs(x.h-q.c),Math.abs(x.l-q.c))/14;}
 if(!(atr>0&&cur.c>0)||atr/cur.c*100<.025||atr/cur.c*100>4.5)return null;
 let side=null;
 if(symbol==="XAUUSDT"){
  const high=Math.max(...look.map(x=>x.h)),low=Math.min(...look.map(x=>x.l));
  if(ema(20)>ema(50)&&cur.c>high&&cur.c>cur.o)side="LONG";
  if(ema(20)<ema(50)&&cur.c<low&&cur.c<cur.o)side="SHORT";
 }else{
  const avg=prior.reduce((s,x)=>s+x.v,0)/prior.length;
  if(ema(20)>ema(50)&&prev.c<=prev.o&&cur.c>prev.h&&cur.c>cur.o&&cur.v>avg*.65)side="LONG";
  if(ema(20)<ema(50)&&prev.c>=prev.o&&cur.c<prev.l&&cur.c<cur.o&&cur.v>avg*.65)side="SHORT";
 }
 return side?{side,strategy:p.strategy,closedAt:iso(cur.t+p.step),atr,historicalOnly:true}:null;
}
async function fetchBytes(url,fetcher,max){
 const r=await fetcher(url,{signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error("METALS_ARCHIVE_HTTP_"+r.status);
 const n=Number(r.headers?.get?.("content-length"));if(n>max)throw Error("METALS_ARCHIVE_OVERSIZE");
 const data=Buffer.from(await r.arrayBuffer());
 if(data.length>max)throw Error("METALS_ARCHIVE_OVERSIZE");
 return data;
}
async function archiveDay(symbol,date,dir,fetcher){
 const p=METALS_ARCHIVE_PROFILES[symbol],stem=symbol+"-"+p.tf+"-"+date;
 const url="https://data.binance.vision/data/futures/um/daily/klines/"+symbol+"/"+p.tf+"/"+stem+".zip";
 const zipFile=join(dir,stem+".zip"),checkFile=zipFile+".CHECKSUM";
 let data,checksum;
 try{
  data=await readFile(zipFile);checksum=await readFile(checkFile,"utf8");
  return {rows:parseMetalsArchive(decodeMetalsArchive(data,checksum,stem+".csv"),symbol,date),cached:true};
 }catch{}
 [data,checksum]=await Promise.all([fetchBytes(url,fetcher,MAX_ZIP),fetchBytes(url+".CHECKSUM",fetcher,2048).then(x=>x.toString("utf8"))]);
 const rows=parseMetalsArchive(decodeMetalsArchive(data,checksum,stem+".csv"),symbol,date);
 await writeFile(zipFile+".tmp",data,{mode:0o600});await rename(zipFile+".tmp",zipFile);
 await writeFile(checkFile+".tmp",checksum,{mode:0o600});await rename(checkFile+".tmp",checkFile);
 return {rows,cached:false};
}
export async function restoreMetalsArchive({dir,fetcher=fetch,clock=Date.now,days=7}){
 if(!Number.isInteger(days)||days<2||days>14)throw Error("METALS_ARCHIVE_DAY_LIMIT");
 const now=clock(),cache=join(dir,"metals-public-archive");
 await mkdir(cache,{recursive:true});
 const boundary=Math.floor(now/DAY)*DAY;
 const dates=Array.from({length:days},(_,i)=>dayString(boundary-(days-i)*DAY));
 const rows=await Promise.all(Object.entries(METALS_ARCHIVE_PROFILES).map(async([symbol,p])=>{
  const parts=[],errors=[];
  // Only one pair of downloads at a time per asset. Reuse verified local files.
  for(const date of dates){
   try{parts.push({date,...await archiveDay(symbol,date,cache,fetcher)});}
   catch(err){errors.push({date,error:String(err?.message??err).slice(0,100)});}
  }
  const all=parts.flatMap(x=>x.rows);let start=all.length-1;
  while(start>0&&all[start].t-all[start-1].t===p.step)start--;
  const contiguous=all.slice(Math.max(0,start));
  const last=contiguous.at(-1),ready=contiguous.length>=80;
  return {symbol,timeframe:p.tf,strategy:p.strategy,state:ready?"HISTORICAL_RESEARCH_READY":"HISTORICAL_DATA_INCOMPLETE",
   requestedDays:days,verifiedDays:parts.length,cachedDays:parts.filter(x=>x.cached).length,
   contiguousCandles:contiguous.length,firstAt:contiguous.length?iso(contiguous[0].t):null,
   lastClosedAt:last?iso(last.t+p.step):null,historicalClose:last?.c??null,
   latestPublishedDay:parts.at(-1)?.date??null,
   historicalSignal:ready?originalMetalsResearchSignal(symbol,contiguous):null,
   errors,historicalOnly:true,liveFeed:false,paperEntriesEnabled:false,
   oldTradesImported:false,realOrders:false};
 }));
 return {mode:"METALS_PUBLIC_ARCHIVE_RESEARCH",source:"BINANCE_DATA_VISION_DAILY_FUTURES",
  asOf:iso(clock()),historicalOnly:true,liveFeed:false,paperEntriesEnabled:false,realOrders:false,rows};
}
