import {COINS,V4_EXPANSION_SPOT_COINS,INTERVAL_MS,NON_BINANCE,TIMEFRAMES} from "./config.js";

const cache=new Map();
const BASE="https://data-api.binance.vision/api/v3/klines";
const MAX_BARS=6000;
// 1m and 5m are internal execution-confirmation feeds, not selectable strategy timeframes.
const FETCH_TIMEFRAMES=new Set([...TIMEFRAMES,"1m","5m"]);

export function validateCandles(bars, tf) {
  if(!FETCH_TIMEFRAMES.has(tf))throw new Error("Invalid timeframe");
  if(!Array.isArray(bars)||bars.length<2)throw new Error("Not enough candles");
  let previous=-1;
  for(const [i,b] of bars.entries()) {
    if(!Number.isSafeInteger(b.time)||b.time<=previous)throw new Error(`Candle timestamps not strictly increasing at ${i}`);
    if([b.open,b.high,b.low,b.close,b.volume].some(v=>!Number.isFinite(v)) || b.open<=0||b.high<=0||b.low<=0||b.close<=0||b.volume<0||b.high<Math.max(b.open,b.close,b.low)||b.low>Math.min(b.open,b.close,b.high))throw new Error(`Invalid OHLC at ${i}`);
    if(previous>=0 && b.time-previous!==INTERVAL_MS[tf])throw new Error(`Missing ${tf} candle between ${new Date(previous).toISOString()} and ${new Date(b.time).toISOString()}; refusing misleading backtest`);
    previous=b.time;
  }
  return bars;
}

export async function fetchCandles(coin, timeframe, bars=1500, opts={}) {
  if((!COINS.includes(coin)&&!V4_EXPANSION_SPOT_COINS.includes(coin))||NON_BINANCE.has(coin))throw new Error(`${coin} unavailable on Binance spot; a verified data-provider adapter is required`);
  if(!FETCH_TIMEFRAMES.has(timeframe))throw new Error("Invalid timeframe");
  if(!Number.isInteger(bars)||bars<100||bars>MAX_BARS)throw new Error("bars must be 100–6000");
  const key=`${coin}_${timeframe}_${bars}`;
  const now=opts.now??Date.now();
  if(!opts.noCache && cache.has(key) && now-cache.get(key).cachedAt<90000)return cache.get(key).bars;
  const interval=INTERVAL_MS[timeframe];
  // End of last CLOSED candle, not the mutable current bar.
  let endTime=Math.floor(now/interval)*interval-1;
  const batches=[];
  let remaining=bars;
  while(remaining>0) {
    const limit=Math.min(remaining,1000);
    const url=new URL(BASE);
    url.searchParams.set("symbol",`${coin}USDT`);
    url.searchParams.set("interval",timeframe);
    url.searchParams.set("limit",String(limit));
    url.searchParams.set("endTime",String(endTime));
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),15000);
    let response;
    try{response=await (opts.fetcher??fetch)(url,{signal:controller.signal,headers:{"Accept":"application/json"}});}
    finally{clearTimeout(timer);}
    if(!response.ok)throw new Error(`Binance spot returned HTTP ${response.status} for ${coin}/${timeframe}`);
    const json=await response.json();
    if(!Array.isArray(json)||!json.length)break;
    const parsed=json.map(x=>({time:Number(x[0]),open:Number(x[1]),high:Number(x[2]),low:Number(x[3]),close:Number(x[4]),volume:Number(x[5]),takerBuyVolume:x[9]!=null&&x[9]!==""&&Number.isFinite(Number(x[9]))&&Number(x[9])>=0&&Number(x[9])<=Number(x[5])?Number(x[9]):null}));
    batches.unshift(...parsed);
    remaining-=parsed.length;
    endTime=parsed[0].time-1;
    if(parsed.length<limit)break;
  }
  const unique=[...new Map(batches.map(b=>[b.time,b])).values()].sort((a,b)=>a.time-b.time);
  if(unique.length<100)throw new Error(`Insufficient history from Binance: ${unique.length} candles`);
  // Binance klines may contain the still-forming candle if the provider's clock is ahead; exclude explicitly.
  const closed=unique.filter(b=>b.time+interval<=now);
  validateCandles(closed,timeframe);
  cache.set(key,{cachedAt:now,bars:closed});
  return closed;
}
