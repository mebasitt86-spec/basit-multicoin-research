// Published Federal Reserve 10Y Treasury H.15 yield via FRED DGS10 daily CSV.
// This is a dated DAILY reference, NOT real-time US10Y or proof of a 5-second signal.
const ENDPOINT="https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10";
const CACHE_MS=3600000;
export function parseDailyTreasuryYield(csv,now=Date.now()){
 if(typeof csv!=="string"||csv.length<18||!Number.isSafeInteger(now))throw Error("Invalid yield CSV");
 const lines=csv.trim().split(/\r?\n/);
 const head=lines.shift()?.replace(/^\uFEFF/,"").split(",").map(x=>x.trim().replace(/^"|"$/g,""));
 const dateIndex=head?.findIndex(x=>["DATE","observation_date"].includes(x));
 const valueIndex=head?.findIndex(x=>x==="DGS10");
 if(dateIndex<0||valueIndex<0)throw Error("DGS10 daily columns missing");
 const valid=[];
 for(const l of lines.slice(-65)){
  const values=l.split(",");
  const date=values[dateIndex]?.replaceAll('"',"").trim();
  const y=values[valueIndex]?.replaceAll('"',"").trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||y==="."||y===""||y==null)continue;
  const value=Number(y),at=Date.parse(date+"T00:00:00Z");
  if(!Number.isFinite(value)||value<0||value>20||!Number.isFinite(at)||at>now+86400000)continue;
  valid.push({date,value,at});
 }
 if(!valid.length)throw Error("No valid H15 yield observations");
 valid.sort((a,b)=>a.at-b.at);
 const newest=valid.at(-1),prior=valid.length>1?valid.at(-2):null;
 if(newest.at>now+86400000)throw Error("Treasury observation in future");
 const daysOld=Math.floor((now-newest.at)/86400000);
 return {symbol:"US10Y",source:"Federal Reserve H.15 via FRED DGS10",
  frequency:"DAILY_PUBLISHED_NOT_LIVE",value:newest.value,unit:"PERCENT_ANNUAL_YIELD",
  observationDate:newest.date,previousObservationDate:prior?.date??null,
  previousValue:prior?.value??null,
  lastChangeBps:prior?Math.round((newest.value-prior.value)*10000)/100:null,
  status:daysOld>7?"STALE_DAILY_REFERENCE":"DELAYED_DAILY_REFERENCE",
  ageCalendarDays:daysOld,
  tradeSignal:false,canMeasureFiveSecondLag:false,
  warning:"Published daily yield, not real-time 10-year Treasury futures or synchronized crypto reaction data."};
}
let cached=null,checkedAt=0,inFlight=null;
export async function readDailyTreasuryYield(fetcher=fetch,now=Date.now()){
 if(cached&&now-checkedAt<CACHE_MS)return cached;
 if(inFlight)return inFlight;
 inFlight=(async()=>{
  try{
   const r=await fetcher(ENDPOINT,{headers:{Accept:"text/csv"},signal:AbortSignal.timeout(8000)});
   if(!r.ok)throw Error("FRED daily CSV HTTP "+r.status);
   cached=parseDailyTreasuryYield(await r.text(),Date.now());
   checkedAt=Date.now();return cached;
  }catch(e){
   if(cached)return {...cached,status:"STALE_PROVIDER_CACHE",error:String(e?.message??e).slice(0,90)};
   return {symbol:"US10Y",value:null,status:"DAILY_PROVIDER_NOT_AVAILABLE",
    frequency:"DAILY_PUBLISHED_NOT_LIVE",tradeSignal:false,canMeasureFiveSecondLag:false,
    error:String(e?.message??e).slice(0,90)};
  }finally{inFlight=null;}
 })();
 return inFlight;
}
