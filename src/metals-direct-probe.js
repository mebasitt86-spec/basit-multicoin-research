// Public Binance USD-M market data only: no credentials, no orders, no paper fills.
// Keep quote observation separate from the unavailable archived metals lab.
const BASE="https://fapi.binance.com";
export const DIRECT_METALS=Object.freeze(["XAUUSDT","XAGUSDT"]);
const positive=x=>x!=null&&String(x).trim()!==""&&Number.isFinite(Number(x))&&Number(x)>0;
const number=x=>Number(x);
const stamp=(t,now,age)=>Number.isSafeInteger(t)&&t<=now+1000&&t>0&&now-t<=age;
async function get(path,query,fetcher){
 const url=new URL(path,BASE);
 for(const [k,v] of Object.entries(query))url.searchParams.set(k,String(v));
 const res=await fetcher(url,{method:"GET",headers:{Accept:"application/json"},signal:AbortSignal.timeout(8000)});
 if(!res.ok)throw Error("BINANCE_FUTURES_HTTP_"+res.status);
 return res.json();
}
export async function probeDirectMetals({fetcher=fetch,clock=Date.now}={}){
 const rows=await Promise.all(DIRECT_METALS.map(async symbol=>{
  try{
   const [q,m,k]=await Promise.all([
    get("/fapi/v1/ticker/bookTicker",{symbol},fetcher),
    get("/fapi/v1/premiumIndex",{symbol},fetcher),
    get("/fapi/v1/klines",{symbol,interval:"30m",limit:3},fetcher)]);
   const now=clock(),tf=1800000;
   if(q?.symbol!==symbol||m?.symbol!==symbol||
      ![q.bidPrice,q.askPrice,q.bidQty,q.askQty,m.markPrice].every(positive)||
      number(q.askPrice)<number(q.bidPrice))throw Error("INVALID_METALS_QUOTE");
   if(!stamp(q.time,now,30000)||!stamp(m.time,now,30000))
    throw Error("STALE_METALS_QUOTE_OR_MARK");
   if(!Array.isArray(k))throw Error("INVALID_METALS_CANDLES");
   const closed=k.filter(x=>Array.isArray(x)&&Number.isSafeInteger(x[0])&&
    x[6]===x[0]+tf-1&&x[6]<now&&[x[1],x[2],x[3],x[4]].every(positive)&&
    +x[2]>=Math.max(+x[1],+x[4])&&+x[3]<=Math.min(+x[1],+x[4])&&+x[2]>=+x[3]);
   const last=closed.at(-1);
   if(!last||now-last[6]>tf+120000)throw Error("CLOSED_METALS_CANDLE_STALE");
   const bid=number(q.bidPrice),ask=number(q.askPrice);
   return {symbol,state:"FEED_VERIFIED",bid,ask,bidQty:number(q.bidQty),
    askQty:number(q.askQty),spreadBps:1e4*(ask-bid)/((ask+bid)/2),
    mark:number(m.markPrice),quoteAt:new Date(q.time).toISOString(),
    lastClosedAt:new Date(last[6]+1).toISOString(),checkedAt:new Date(now).toISOString(),
    ordersEnabled:false,tradeLedgerAvailable:false};
  }catch(err){return {symbol,state:"UNAVAILABLE",error:String(err?.message??err).slice(0,120),
   checkedAt:new Date(clock()).toISOString(),ordersEnabled:false,tradeLedgerAvailable:false};}
 }));
 return {mode:"DIRECT_BINANCE_FUTURES_READ_ONLY",paperOnly:true,realOrders:false,
  tradeLedgerAvailable:false,asOf:new Date(clock()).toISOString(),rows,
  note:"Read-only public market data; not a metals trading strategy, not an imported ledger, no real orders. Stale or restricted feeds remain unavailable."};
}
