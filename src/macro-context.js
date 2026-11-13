// Read-only MARKET CONTEXT. CoinGecko global data is sampled about every 5 minutes.
// It is NOT intrabar order-flow, a causal signal, or an input to live paper entries.
const URL="https://api.coingecko.com/api/v3/global";
const CACHE_MS=5*60000;
const n=v=>typeof v==="number"&&Number.isFinite(v)?v:null;
const round=(v,d=3)=>v==null?null:Math.round(v*10**d)/10**d;
export function interpretCryptoMarketContext(raw,receivedAt=Date.now()){
 const d=raw?.data,dominance=d?.market_cap_percentage;
 if(!d||!dominance||!Number.isSafeInteger(receivedAt))throw Error("Invalid provider market context");
 const usdt=n(dominance.usdt),btc=n(dominance.btc),eth=n(dominance.eth),usdc=n(dominance.usdc);
 const total=n(d.total_market_cap?.usd),change24h=n(d.market_cap_change_percentage_24h_usd);
 const providerTime=Number(d.updated_at)*1000;
 if(usdt===null||usdt<0||usdt>100||btc===null||btc<0||btc>100||
    !(total>0)||!Number.isSafeInteger(providerTime)||providerTime>receivedAt+120000||
    receivedAt-providerTime>120*60000)throw Error("Stale or impossible CoinGecko context");
 return {mode:"READ_ONLY_COIN_DOMINANCE",source:"CoinGecko /api/v3/global",
  sourceStatus:receivedAt-providerTime>15*60000?"DELAYED_PROVIDER":"FRESH_PROVIDER",
  asOf:new Date(providerTime).toISOString(),receivedAt:new Date(receivedAt).toISOString(),
  usdtDominancePct:round(usdt),usdcDominancePct:round(usdc),
  btcDominancePct:round(btc),ethDominancePct:round(eth),
  totalCryptoMarketCapUSD:round(total,0),marketCap24hChangePct:round(change24h),
  dollarIndex:{symbol:"DXY",value:null,status:"NOT_CONNECTED_NO_LIVE_PROVIDER"},
  us10YearYield:{symbol:"US10Y",value:null,status:"NOT_CONNECTED_NO_SYNCHRONIZED_FEED"},
  tradesAuthorized:false,liveOrders:false,autoTradingSignal:false,
  interpretation:"USDT dominance is USDT market cap divided by total crypto market cap. Rising dominance may reflect falling crypto prices even without money entering USDT. Do not treat it as deposits, withdrawals, or an instant buy/sell instruction.",
  historicalWarning:"US10Y, DXY and USDT dominance have NOT been synchronized into an out-of-sample intraday lag backtest. No five-second predictive relationship is proven."};
}
let cached=null,cachedAt=0,inFlight=null,lastError=null;
export async function readCryptoMarketContext(fetcher=fetch,now=Date.now()){
 if(cached&&now-cachedAt<CACHE_MS)return {...cached,cacheAgeMs:now-cachedAt};
 if(inFlight)return inFlight;
 inFlight=(async()=>{
  try{
   const r=await fetcher(URL,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(7000)});
   if(!r.ok)throw Error("CoinGecko HTTP "+r.status);
   const data=interpretCryptoMarketContext(await r.json(),Date.now());
   cached=data;cachedAt=Date.now();lastError=null;
   return {...cached,cacheAgeMs:0};
  }catch(e){
   lastError=String(e?.message??e).slice(0,120);
   if(cached)return {...cached,sourceStatus:"STALE_PROVIDER_CACHE",cacheAgeMs:Date.now()-cachedAt,
     providerError:lastError,autoTradingSignal:false};
   return {mode:"READ_ONLY_COIN_DOMINANCE",source:"CoinGecko /api/v3/global",
    asOf:null,usdtDominancePct:null,btcDominancePct:null,
    dollarIndex:{value:null,status:"NOT_CONNECTED_NO_LIVE_PROVIDER"},
    us10YearYield:{value:null,status:"NOT_CONNECTED_NO_SYNCHRONIZED_FEED"},
    sourceStatus:"NOT_AVAILABLE",providerError:lastError,
    tradesAuthorized:false,liveOrders:false,autoTradingSignal:false};
  }finally{inFlight=null;}
 })();
 return inFlight;
}
