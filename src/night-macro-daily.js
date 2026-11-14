// Public FRED series are DAILY macro observations, NOT live Treasury ticks.
// DGS10 = 10-year nominal constant-maturity yield in percentage points.
// DTWEXBGS = Federal Reserve broad trade-weighted dollar index; NOT ICE DXY.
// Conservative 8-calendar-day delay prevents same-day/release-day hindsight.
// Historical revisions are still possible; never claim this is point-in-time tick data.
const LAG_DAYS=8,DAY=86400000, MAX_STALENESS=21*DAY;
export const NIGHT_MACRO_SOURCES=Object.freeze({
 yield:"https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10",
 dollar:"https://fred.stlouisfed.org/graph/fredgraph.csv?id=DTWEXBGS",
 yieldSymbol:"DGS10",dollarSymbol:"DTWEXBGS",dollarIsDxy:false,
 delayCalendarDays:LAG_DAYS,scope:"DAILY_DELAYED_EXPLORATORY"});
const midnight=x=>Date.parse(x+"T00:00:00.000Z");
export function parseMacroCsv(input,series){
 if(!["DGS10","DTWEXBGS"].includes(series)||typeof input!=="string")
  throw Error("Invalid macro series");
 const lines=input.trim().split(/\r?\n/),hdr=lines.shift()?.split(",").map(s=>s.trim().replaceAll('"',""));
 if(!hdr||!["DATE","observation_date"].includes(hdr[0])||hdr[1]!==series)
  throw Error("Unexpected FRED CSV headers for "+series);
 const observations=[];
 for(const raw of lines){
  const x=raw.split(",");if(x.length<2)continue;
  const d=x[0]?.replaceAll('"',"").trim(),v=x[1]?.replaceAll('"',"").trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(d))continue;
  const t=midnight(d),value=Number(v);
  if(!Number.isSafeInteger(t)||new Date(t).toISOString().slice(0,10)!==d||
     v==="."||v===""||!Number.isFinite(value)||value<=0)continue;
  observations.push({observedDate:d,observedAt:t,value,
    availableAfter:t+LAG_DAYS*DAY});
 }
 observations.sort((a,b)=>a.observedAt-b.observedAt);
 if(observations.length<20)throw Error("Too few valid "+series+" daily observations");
 for(let i=1;i<observations.length;i++)
  if(observations[i].observedAt===observations[i-1].observedAt)
   throw Error("Duplicate macro date "+series+" "+observations[i].observedDate);
 return observations;
}
export async function fetchFredMacroDaily(fetcher=fetch){
 const fetchSeries=async(url,series)=>{
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),15000);
  try{
   const res=await fetcher(url,{headers:{Accept:"text/csv"},signal:ctrl.signal});
   if(!res.ok)throw Error(series+" HTTP "+res.status);
   return parseMacroCsv(await res.text(),series);
  }finally{clearTimeout(timer);}
 };
 const [yield10y,dollarBroad]=await Promise.all([
  fetchSeries(NIGHT_MACRO_SOURCES.yield,"DGS10"),
  fetchSeries(NIGHT_MACRO_SOURCES.dollar,"DTWEXBGS")]);
 return {yield10y,dollarBroad,sources:NIGHT_MACRO_SOURCES};
}
// Signals are computed after fully closed crypto candles, but macro eligibility
// is evaluated strictly at that candle's OPEN (not later).
export function laggedMacroFactors(at,daily){
 const one=(records)=>{
  if(!Array.isArray(records)||records.length<7)return null;
  let lo=0,hi=records.length;
  while(lo<hi){const mid=(lo+hi)>>>1;
   if(records[mid].availableAfter<=at)lo=mid+1;else hi=mid;
  }
  const i=lo-1;
  if(i<5||at-records[i].observedAt>MAX_STALENESS+LAG_DAYS*DAY)return null;
  return {current:records[i].value,prior:records[i-5].value,
   observedAt:records[i].observedAt,availableAfter:records[i].availableAfter};
 };
 const y=one(daily?.yield10y),d=one(daily?.dollarBroad);
 return {yieldBp5:y?Number(((y.current-y.prior)*100).toFixed(5)):null,
  broadDollarPct5:d?Number(((d.current/d.prior-1)*100).toFixed(5)):null,
  yieldObservedAt:y?.observedAt??null,dollarObservedAt:d?.observedAt??null,
  yieldAvailableAfter:y?.availableAfter??null,dollarAvailableAfter:d?.availableAfter??null};
}
