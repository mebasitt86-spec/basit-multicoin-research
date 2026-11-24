// One-time, lossless strategy cutover archive on the SAME persistent /data volume.
// Never deletes/moves source books. Never rewrites archived originals.
import {mkdir,readFile,writeFile,copyFile,stat} from "node:fs/promises";
import {join,resolve} from "node:path";
import {createHash} from "node:crypto";
import {constants} from "node:fs";
const ROOT="archive/strategy-v4-cutover-2026-11-24";
const SOURCES=[
 "state.json","coin-challengers.json",
 "sui-4h-volume-canary.json","night-4h-volume-canary.json",
 "selective-reversal-v3-paper.json","short-regime-link-near-v1.json",
 "gold-sweep-forward-v1.json"];
const sha=b=>createHash("sha256").update(b).digest("hex");
export async function archivePriorPaperStrategies(dataDir){
 const data=resolve(dataDir),destination=join(data,ROOT),
  manifestPath=join(destination,"manifest.json");
 await mkdir(destination,{recursive:true,mode:0o700});
 try{
  const existing=JSON.parse(await readFile(manifestPath,"utf8"));
  if(existing.version!==1||existing.archiveId!=="V4_CUTOVER_20261124"||
     !Array.isArray(existing.files)||!existing.files.some(x=>x.name==="state.json"))
   throw Error("Old archive manifest incompatible: refusing V4 cutover");
  for(const entry of existing.files){
   if(!SOURCES.includes(entry.name)||!entry.sha256)throw Error("Invalid archive entry");
   const b=await readFile(join(destination,entry.name));
   if(sha(b)!==entry.sha256||b.length!==entry.bytes)
    throw Error("Archived paper state changed since cutover: "+entry.name);
  }
  return {archiveReady:true,existingArchive:true,files:existing.files.length,
   archivedAt:existing.archivedAt,archiveLocation:ROOT,
   oldDataDeleted:false,sourcesMutated:false,digestVerified:true};
 }catch(err){if(err.code!=="ENOENT")throw err;}
 const files=[];
 for(const name of SOURCES){
  let buf;
  try{buf=await readFile(join(data,name));}
  catch(err){if(err.code==="ENOENT"){if(name==="state.json"||
    name==="coin-challengers.json")throw Error("Cannot archive required live paper file: "+name);
    continue;}throw err;}
  // Write-once; if interrupted before manifest, identical bytes may already
  // exist. Never overwrite an archive from a different strategy state.
  try{await writeFile(join(destination,name),buf,{flag:"wx",mode:0o600});}
  catch(err){
   if(err.code!=="EEXIST")throw err;
   const prev=await readFile(join(destination,name));
   if(sha(prev)!==sha(buf))
    throw Error("Incomplete cutover archive conflicts with live state: "+name);
  }
  const saved=await readFile(join(destination,name));
  if(sha(saved)!==sha(buf))throw Error("Archive verification failed for "+name);
  files.push({name,bytes:buf.length,sha256:sha(buf)});
 }
 const manifest={version:1,archiveId:"V4_CUTOVER_20261124",
  archivedAt:new Date().toISOString(),files,
  readOnlyCopy:true,originalFilesRetained:true,
  sourcePathIsPersistentVolume:true,notVisibleInActiveTerminal:true,
  neverReusedAsV4TradeHistory:true};
 await writeFile(manifestPath,JSON.stringify(manifest,null,2),{mode:0o600,flag:"wx"});
 return {archiveReady:true,existingArchive:false,files:files.length,
  archivedAt:manifest.archivedAt,archiveLocation:ROOT,
  oldDataDeleted:false,sourcesMutated:false,digestVerified:true};
}
