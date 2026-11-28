// Daily published macro reference, NOT ICE DXY and not intraday US10Y.
import {readDailyTreasuryYield} from "./daily-treasury-yield.js";
const URL="https://fred.stlouisfed.org/graph/fredgraph.csv?id=DTWEXBGS";
export function parseBroadDollar(csv,now=Date.now()){
 if(typeof csv!=="string"||!Number.isSafeInteger(now))throw Error("INVALID_DOLLAR_CSV");
 const lines=csv.trim().split(/\r?\n/),head=lines.shift()?.replace(/^\uFEFF/,"").split(",").map(x=>x.trim().replace(/^"|"$/g,""));
 const di=head?.findIndex(x=>["DATE","observation_date"].includes(x)),vi=head?.indexOf("DTWEXBGS");
 if(!(di>=0&&vi>=0))throw Error("DOLLAR_COLUMNS_MISSING");
 const unique=new Map();
 for(const l of lines.slice(-90)){
  const a=l.split(","),d=a[di]?.replaceAll('"',"").trim(),v=a[vi]?.replaceAll('"',"").trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||!v||v===".")continue;
  const at=Date.parse(d+"T00:00:00Z"),value=Number(v);
  if(!Number.isFinite(at)||at>now||new Date(at).toISOString().slice(0,10)!==d||!Number.isFinite(value)||value<=0||value>1000)continue;
  unique.set(d,{date:d,value,at});
 }
 const rows=[...unique.values()].sort((a,b)=>a.at-b.at),x=rows.at(-1),p=rows.at(-2);
 if(!x)throw Error("NO_VALID_DOLLAR_OBSERVATION");
 const age=Math.floor((now-x.at)/86400000);
 return {symbol:"DTWEXBGS",source:"Federal Reserve H.10 via FRED",value:x.value,observationDate:x.date,previousObservationDate:p?.date??null,changePct:p?100*(x.value/p.value-1):null,ageCalendarDays:age,status:age>10?"STALE_DAILY_REFERENCE":"DELAYED_DAILY_REFERENCE",frequency:"DAILY_PUBLISHED_NOT_LIVE",isDXY:false,tradeSignal:false};
}
export async function readBroadDollar(fetcher=fetch,clock=Date.now){
 try{
  const r=await fetcher(URL,{headers:{Accept:"text/csv"},signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error("FRED_HTTP_"+r.status);
  return parseBroadDollar(await r.text(),clock());
 }catch(e){return {symbol:"DTWEXBGS",value:null,status:"DAILY_PROVIDER_NOT_AVAILABLE",isDXY:false,tradeSignal:false,error:String(e?.message??e).slice(0,100)};}
}
export async function readDailyMacro(){
 const [yieldDaily,dollar]=await Promise.all([readDailyTreasuryYield(),readBroadDollar()]);
 return {mode:"PUBLISHED_DAILY_MACRO_CONTEXT_ONLY",asOf:new Date().toISOString(),yieldDaily,dollar,dxy:{value:null,status:"NO_VERIFIED_LIVE_DXY_FEED"},intradaySynchronized:false,canMeasureFiveSecondLag:false,canChangeRisk:false,realOrders:false,warning:"Daily published values may be delayed or revised. Broad dollar index is not ICE DXY. No intraday causal relationship or synchronized trading signal is established."};
}
