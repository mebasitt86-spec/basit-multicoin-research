// Keep Railway lines below its observed 80 KiB truncation boundary.
// The complete report returned by the dashboard API and the persisted ledger
// remain unchanged. All detailed records retain a shared observation timestamp.
const MAX_BYTES=40000;
const SUMMARY="SHARED_ENTRY_EXECUTION_HEALTH ";
const DETAIL="SHARED_ENTRY_EXECUTION_DETAIL ";
const bytes=value=>Buffer.byteLength(JSON.stringify(value),"utf8");

export function sharedEntryHealthLogLines(report,feeds={}){
 const {recentCases=[],byEngineAndMarket={},...overview}=report;
 const {binanceDepth,bitget,...feedOverview}=feeds;
 const sections={
  byEngineAndMarket:Object.entries(byEngineAndMarket),
  recentCases:recentCases.map((value,index)=>[value.id??String(index),value]),
  binanceDepth:Object.entries(binanceDepth??{}),
  bitget:Object.entries(bitget??{})
 };
 const details=[];
 for(const [section,entries] of Object.entries(sections)){
  const batches=[];let batch=[];
  // Reserve space for part counts and section metadata.
  const fits=items=>bytes({asOf:report.asOf,section,part:999999,parts:999999,entries:items})+DETAIL.length<=MAX_BYTES;
  for(const [key,value] of entries){
   // A very large single feed object can be split by its top-level keys.
   let items=[[key,value]];
   if(!fits(items)&&value&&typeof value==="object"&&!Array.isArray(value)){
    items=Object.entries(value).map(([subkey,subvalue])=>[[key,subkey],subvalue]);
   }
   for(let item of items){
    if(!fits([item]))item=[item[0],{logOmitted:true,reason:"ITEM_EXCEEDS_LOG_BUDGET",bytes:bytes(item[1])}];
    if(batch.length&&!fits([...batch,item])){batches.push(batch);batch=[];}
    batch.push(item);
   }
  }
  if(batch.length)batches.push(batch);
  for(let i=0;i<batches.length;i++)
   details.push(DETAIL+JSON.stringify({asOf:report.asOf,section,part:i+1,parts:batches.length,entries:batches[i]}));
 }
 const summary={...overview,...feedOverview,logRevision:"SHARED_ENTRY_HEALTH_CHUNKED_20261222",
  detailSections:Object.fromEntries(Object.entries(sections).map(([k,v])=>[k,v.length])),
  logDisclosure:"Full per-market, case and feed details are in correlated SHARED_ENTRY_EXECUTION_DETAIL records and the unchanged dashboard API.",
  recentCases:recentCases.slice(0,5)};
 while(summary.recentCases.length&&bytes(summary)+SUMMARY.length>MAX_BYTES)summary.recentCases.pop();
 if(bytes(summary)+SUMMARY.length>MAX_BYTES){
  // Defensive fallback; core totals remain visible even if future summary fields grow.
  const compact={mode:report.mode,asOf:report.asOf,opportunities:report.opportunities,
   waiting:report.waiting,open:report.open,completed:report.completed,realOrders:report.realOrders,
   logRevision:summary.logRevision,detailSections:summary.detailSections,logDisclosure:summary.logDisclosure,
   logSummaryOmitted:true};
  return [SUMMARY+JSON.stringify(compact),...details];
 }
 return [SUMMARY+JSON.stringify(summary),...details];
}
