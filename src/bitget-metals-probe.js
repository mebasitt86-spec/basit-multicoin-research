// Independent exchange observation, never a Binance quote substitute.
// Public documented Bitget API only. No credentials or orders.
const BASE="https://api.bitget.com",CATEGORY="USDT-FUTURES";
const profiles={XAUUSDT:{tf:"30m",step:1800000},XAGUSDT:{tf:"15m",step:900000}};
const positive=x=>x!=null&&String(x).trim()!==""&&Number.isFinite(+x)&&+x>0;
async function get(path,params,fetcher){
 const u=new URL(path,BASE);for(const [k,v] of Object.entries(params))u.searchParams.set(k,String(v));
 const r=await fetcher(u,{method:"GET",headers:{Accept:"application/json"},signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error("BITGET_HTTP_"+r.status);
 const j=await r.json();
 if(j?.code!=="00000"||!Array.isArray(j.data))throw Error("BITGET_API_RESPONSE_UNAVAILABLE");
 return j;
}
export async function probeBitgetMetals({fetcher=fetch,clock=Date.now,onValidatedBars=null}={}){
 const rows=await Promise.all(Object.entries(profiles).map(async([symbol,p])=>{
  try{
   const args={category:CATEGORY,symbol};
   const [q,k]=await Promise.all([get("/api/v3/market/tickers",args,fetcher),
    get("/api/v3/market/candles",{...args,interval:p.tf,type:"market",limit:100},fetcher)]);
   const now=clock(),row=q.data.find(x=>x.symbol===symbol&&x.category===CATEGORY);
   if(!row||![row.bid1Price,row.ask1Price,row.bid1Size,row.ask1Size,row.markPrice].every(positive)||
      +row.ask1Price<+row.bid1Price)throw Error("BITGET_INVALID_QUOTE");
   const ts=Number(row.ts);
   if(!Number.isSafeInteger(ts)||ts>now+1000||now-ts>30000)throw Error("BITGET_STALE_QUOTE");
   const bars=k.data.map(x=>({t:+x[0],o:+x[1],h:+x[2],l:+x[3],c:+x[4],v:+x[5]}))
    .filter(x=>x.t+p.step<=now).sort((a,b)=>a.t-b.t);
   if(bars.length<80||bars.some((b,i)=>!Number.isSafeInteger(b.t)||b.t%p.step!==0||
      ![b.o,b.h,b.l,b.c].every(positive)||!Number.isFinite(b.v)||b.v<0||
      b.h<Math.max(b.o,b.l,b.c)||b.l>Math.min(b.o,b.h,b.c)||
      (i>0&&b.t-bars[i-1].t!==p.step)))throw Error("BITGET_CANDLE_HISTORY_INCOMPLETE");
   const last=bars.at(-1),expected=Math.floor(now/p.step)*p.step-p.step;
   if(last.t!==expected)throw Error("BITGET_LATEST_CLOSED_CANDLE_MISSING");
   if(typeof onValidatedBars==="function")onValidatedBars(symbol,bars.map(x=>({time:x.t,open:x.o,high:x.h,low:x.l,close:x.c,volume:x.v})),now);
   const bid=+row.bid1Price,ask=+row.ask1Price;
   return {symbol,venue:"BITGET",timeframe:p.tf,state:"SAMPLE_VERIFIED",
    bid,ask,mark:+row.markPrice,bidQty:+row.bid1Size,askQty:+row.ask1Size,
    spreadBps:10000*(ask-bid)/((ask+bid)/2),quoteAt:new Date(ts).toISOString(),
    completedCandles:bars.length,lastClosedAt:new Date(last.t+p.step).toISOString(),
    checkedAt:new Date(now).toISOString(),paperEntriesEnabled:false,realOrders:false};
  }catch(err){return {symbol,venue:"BITGET",timeframe:p.tf,state:"UNAVAILABLE",
   error:String(err?.message??err).slice(0,140),checkedAt:new Date(clock()).toISOString(),
   paperEntriesEnabled:false,realOrders:false};}
 }));
 return {mode:"BITGET_METALS_PUBLIC_READ_ONLY",venue:"BITGET",asOf:new Date(clock()).toISOString(),
  paperEntriesEnabled:false,realOrders:false,rows,note:"Independent Bitget contracts, periodic samples only, not Binance and not a live execution stream."};
}

// Gold-only ticker refresh independent of slow candle scans. Public endpoint only.
export async function sampleBitgetGoldQuote({fetcher=fetch,clock=Date.now}={}){
 const symbol="XAUUSDT",j=await get("/api/v3/market/tickers",{category:CATEGORY,symbol},fetcher),now=clock();
 const r=j.data.find(x=>x.symbol===symbol&&x.category===CATEGORY),ts=Number(r?.ts);
 if(!r||![r.bid1Price,r.ask1Price,r.bid1Size,r.ask1Size,r.markPrice].every(positive)||+r.ask1Price<+r.bid1Price||!Number.isSafeInteger(ts)||ts>now||now-ts>10000)throw Error("BITGET_GOLD_QUOTE_INVALID_OR_STALE");
 return {symbol,venue:"BITGET",state:"SAMPLE_VERIFIED",bid:+r.bid1Price,ask:+r.ask1Price,bidQty:+r.bid1Size,askQty:+r.ask1Size,mark:+r.markPrice,quoteAt:new Date(ts).toISOString()};
}
