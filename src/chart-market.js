// Binance Spot public OHLC including a explicitly labeled provisional current candle.
// Never computes synthetic market prices or inferred trade events.
const TF=new Set(["1m","5m","15m","30m","1h","4h","1d"]);
const duration={ "1m":60000,"5m":300000,"15m":900000,"30m":1800000,
  "1h":3600000,"4h":14400000,"1d":86400000};
export function validateChartQuery(coin,tf,bars){
 if(typeof coin!=="string"||!/^[A-Z0-9]{2,16}$/.test(coin)||
   !TF.has(tf)||!Number.isInteger(bars)||bars<100||bars>500)
   throw Error("Invalid chart coin, timeframe or number of candles");
 return {coin,timeframe:tf,bars};
}
export function parseChartBars(rows,timeframe,now=Date.now()){
 if(!TF.has(timeframe)||!Array.isArray(rows)||rows.length<2||rows.length>500)
   throw Error("Invalid provider chart candles");
 let prev=-1;
 const interval=duration[timeframe];
 return rows.map((raw,i)=>{
  const values=Array.isArray(raw)?raw:[raw.time,raw.open,raw.high,raw.low,raw.close,raw.volume];
  const [t,o,h,l,c,v]=values.map(Number);
  if(!Number.isSafeInteger(t)||t<=prev||t<=0||t%interval!==0||t>Math.floor(now/interval)*interval||!Number.isFinite(o)||!Number.isFinite(h)||
    !Number.isFinite(l)||!Number.isFinite(c)||!Number.isFinite(v)||
    !(o>0&&l>0&&h>=Math.max(o,c,l)&&l<=Math.min(o,c,h)&&v>=0))
   throw Error("Malformed or unordered exchange OHLC at "+i);
  if(prev>=0&&t-prev!==interval)throw Error("Market OHLC gap; chart is not safe to display");
  prev=t;
  return {time:t,open:o,high:h,low:l,close:c,volume:v,
    provisional:t+interval>now};
 });
}
const cache=new Map();
export async function fetchChartCandles(coin,timeframe,bars=400,opts={}){
 validateChartQuery(coin,timeframe,bars);
 const now=opts.now??Date.now();
 const endTime=opts.endTime??null;
 if(endTime!==null&&(!Number.isSafeInteger(endTime)||
   endTime<Date.UTC(2020,0,1)||endTime>now+60000))
  throw Error("Invalid bounded chart end time");
 const key=coin+"|"+timeframe+"|"+bars+"|"+(endTime??"LATEST");
 const cached=cache.get(key);
 if(!opts.noCache&&cached&&now-cached.stamp<8000)return cached.data;
 const url=new URL("https://data-api.binance.vision/api/v3/klines");
 url.searchParams.set("symbol",coin+"USDT");url.searchParams.set("interval",timeframe);
 url.searchParams.set("limit",String(bars));
 if(endTime!==null)url.searchParams.set("endTime",String(endTime));
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
 let response;
 try{response=await (opts.fetcher??fetch)(url,{signal:controller.signal,
   headers:{Accept:"application/json"}});}finally{clearTimeout(timeout);}
 if(!response.ok)throw Error("Binance OHLC HTTP "+response.status+" for "+coin+"/"+timeframe);
 const data=parseChartBars(await response.json(),timeframe,opts.now??Date.now());
 cache.set(key,{stamp:now,data});
 if(cache.size>120)cache.delete(cache.keys().next().value);
 return data;
}
export const chartTimeframes=Object.freeze([...TF]);

 // Report whether Spot chart prices actually cover the current exchange-time window.
 // Never substitute a futures mark, quote midpoint or invented candle.
export function spotChartProvenance(coin,timeframe,bars,now=Date.now(),historical=false){
 validateChartQuery(coin,timeframe,100);
 const interval=duration[timeframe],currentOpen=Math.floor(now/interval)*interval;
 const last=bars.at(-1),closed=[...bars].reverse().find(b=>b.time+interval<=now);
 if(!last||last.time>currentOpen)throw Error("Invalid Spot chart time");
 const state=historical?"HISTORICAL":last.time===currentOpen?"CURRENT_PROVISIONAL":
  last.time===currentOpen-interval?"LATEST_CLOSED_ONLY":"STALE";
 return {venue:"BINANCE",marketType:"SPOT",symbol:coin+"USDT",
  source:"BINANCE_SPOT_PUBLIC_OHLC",timeframe,checkedAt:new Date(now).toISOString(),
  lastOpenAt:new Date(last.time).toISOString(),
  latestClosedAt:closed?new Date(closed.time+interval).toISOString():null,
  expectedClosedAt:new Date(currentOpen).toISOString(),state,
  liveExecution:false,usesFutures:false};
}
