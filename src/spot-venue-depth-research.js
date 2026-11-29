// Public spot-book comparison only. No credentials, orders, ledger writes or strategy routing.
export const COINS=Object.freeze(["LINK","OP","ETC","FIL"]);
export const VENUES=Object.freeze(["BINANCE","BITGET","BYBIT","OKX"]);
function request(venue,coin){
 if(!COINS.includes(coin)||!VENUES.includes(venue))throw Error("UNAPPROVED_MARKET");
 const symbol=coin+"USDT";
 switch(venue){
 case "BINANCE":return new URL("https://data-api.binance.vision/api/v3/depth?symbol="+symbol+"&limit=20");
 case "BITGET":return new URL("https://api.bitget.com/api/v2/spot/market/orderbook?symbol="+symbol+"&type=step0&limit=20");
 case "BYBIT":return new URL("https://api.bybit.com/v5/market/orderbook?category=spot&symbol="+symbol+"&limit=20");
 case "OKX":return new URL("https://www.okx.com/api/v5/market/books?instId="+coin+"-USDT&sz=20");
 }
}
const positive=x=>(typeof x==="number"||typeof x==="string"&&x.trim()!=="")&&Number.isFinite(Number(x))&&Number(x)>0;
function levels(raw,descending){
 if(!Array.isArray(raw)||raw.length<1||raw.length>1000)throw Error("INVALID_LEVELS");
 const a=raw.map(x=>{if(!Array.isArray(x)||!positive(x[0])||!positive(x[1]))throw Error("INVALID_LEVEL");return [Number(x[0]),Number(x[1])];});
 if(a.some((x,i)=>i>0&&(descending?x[0]>=a[i-1][0]:x[0]<=a[i-1][0])))throw Error("UNSORTED_OR_DUPLICATE_LEVELS");
 return a;
}
export function normalizeSpotBook(venue,coin,j,receivedAt){
 request(venue,coin);
 let bids,asks,ts=null;
 if(venue==="BINANCE"){({bids,asks}=j??{});}
 if(venue==="BITGET"){if(j?.code!=="00000")throw Error("BITGET_RESPONSE_ERROR");({bids,asks}=j.data??{});ts=j.data?.ts;}
 if(venue==="BYBIT"){if(j?.retCode!==0||j.result?.s!==coin+"USDT")throw Error("BYBIT_RESPONSE_ERROR");bids=j.result.b;asks=j.result.a;ts=j.result.ts;}
 if(venue==="OKX"){if(j?.code!=="0"||j.data?.length!==1)throw Error("OKX_RESPONSE_ERROR");({bids,asks,ts}=j.data[0]);}
 const b=levels(bids,true),a=levels(asks,false);
 if(b[0][0]>=a[0][0])throw Error("CROSSED_OR_LOCKED_BOOK");
 if(!Number.isSafeInteger(receivedAt)||receivedAt<=0)throw Error("INVALID_RECEIPT_TIME");
 const sourceAt=ts==null?null:Number(ts);
 if(sourceAt!==null&&(!Number.isSafeInteger(sourceAt)||sourceAt<=0))throw Error("INVALID_SOURCE_TIME");
 if(venue!=="BINANCE"&&sourceAt===null)throw Error("MISSING_SOURCE_TIME");
 return {venue,coin,marketType:"SPOT",bids:b,asks:a,sourceAt,receivedAt};
}
function walk(levels,quantity){
 let remaining=quantity,total=0;
 for(const [price,available] of levels){const take=Math.min(remaining,available);total+=take*price;remaining-=take;if(remaining<=quantity*1e-12)return {complete:true,vwap:total/quantity,quoteValue:total};}
 return {complete:false,vwap:null,quoteValue:null};
}
export function assessSpotBook(book,{now=Date.now(),referenceUSDT=50,feeBps=10,maxAgeMs=3000}={}){
 if(![now,referenceUSDT,feeBps,maxAgeMs].every(Number.isFinite)||referenceUSDT<=0||feeBps<0||feeBps>100||maxAgeMs<=0)throw Error("INVALID_ASSUMPTIONS");
 const bid=book.bids[0][0],ask=book.asks[0][0],mid=(bid+ask)/2,quantity=referenceUSDT/mid;
 const buy=walk(book.asks,quantity),sell=walk(book.bids,quantity);
 const receiptAgeMs=now-book.receivedAt,sourceAgeMs=book.sourceAt===null?null:now-book.sourceAt;
 const freshness=receiptAgeMs<0||receiptAgeMs>maxAgeMs||sourceAgeMs!==null&&(sourceAgeMs>maxAgeMs||sourceAgeMs<-1000)?"STALE_OR_CLOCK_ERROR":sourceAgeMs===null?"SOURCE_TIME_UNVERIFIED":"FRESH_SNAPSHOT";
 const cost=buy.complete&&sell.complete?10000*(buy.quoteValue*(1+feeBps/10000)-sell.quoteValue*(1-feeBps/10000))/referenceUSDT:null;
 return {venue:book.venue,coin:book.coin,marketType:"SPOT",bid,ask,spreadBps:10000*(ask-bid)/mid,bidTopUSDT:bid*book.bids[0][1],askTopUSDT:ask*book.asks[0][1],referenceUSDT,quantity,buy,sell,modeledFeeBpsPerSide:feeBps,modeledImmediateRoundTripBps:cost,freshness,receiptAgeMs,sourceAgeMs,depthComplete:buy.complete&&sell.complete,referenceOnly:true,realOrders:false};
}
export async function compareSpotVenues({coins=COINS,venues=VENUES,fetcher=fetch,clock=Date.now,referenceUSDT=50,feeBps=10}={}){
 const rows=[];
 for(const coin of coins){
  const snapshots=await Promise.all(venues.map(async venue=>{
   try{const url=request(venue,coin),started=clock(),response=await fetcher(url,{method:"GET",headers:{Accept:"application/json"},signal:AbortSignal.timeout(5000),redirect:"error"});
    if(!response.ok)throw Error("HTTP_"+response.status);
    const j=await response.json(),received=clock();
    return {book:normalizeSpotBook(venue,coin,j,received),latencyMs:received-started};
   }catch(e){return {venue,coin,error:String(e?.message??e).slice(0,100)};}
  }));
  const now=clock();
  for(const s of snapshots){rows.push(s.book?{...assessSpotBook(s.book,{now,referenceUSDT,feeBps}),latencyMs:s.latencyMs}:s);}
 }
 return {mode:"SPOT_LIQUIDITY_RESEARCH_ONLY",asOf:new Date(clock()).toISOString(),rows,realOrders:false,paperEntriesCreated:false,warning:"Public spot depth snapshots, not fills or verified short borrow. Fees assumed, not account-specific. Per-venue quantity uses its own midpoint. No futures, funding, routing, or profit inference."};
}

// Bounded public market observations only. One coin per tick; no account credentials,
// execution routes, ledger mutation, or cross-venue stop/entry substitution.
export class SpotVenueObserver{
 constructor({clock=Date.now,fetcher=fetch,intervalMs=15000,evidence=null}={}){
  if(!Number.isFinite(intervalMs)||intervalMs<15000)throw Error("INVALID_SCAN_INTERVAL");
  this.clock=clock;this.fetcher=fetcher;this.intervalMs=intervalMs;this.nextAt=0;this.index=0;this.busy=false;
  this.rows=new Map();this.pause=new Map();this.failures=new Map();this.sweeps=0;this.evidence=evidence;this.evidenceError=null;
 }
 async scan(){
  const now=this.clock();
  if(this.busy||now<this.nextAt)return false;
  this.busy=true;this.nextAt=now+this.intervalMs;
  const coin=COINS[this.index++%COINS.length];
  try{
   const venues=VENUES.filter(v=>(this.pause.get(v)??0)<=now);
   if(!venues.length)return false;
   const r=await compareSpotVenues({coins:[coin],venues,fetcher:this.fetcher,clock:this.clock});
   for(const x of r.rows){
    this.rows.set(coin+":"+x.venue,{...x,observedAt:new Date(this.clock()).toISOString()});
    if(x.error){
     const n=(this.failures.get(x.venue)??0)+1;this.failures.set(x.venue,n);
     if(x.error==="HTTP_429"||x.error==="HTTP_418"||x.error==="HTTP_403"||n>=3)
      this.pause.set(x.venue,this.clock()+Math.min(900000,60000*2**Math.min(n-1,4)));
    }else{this.failures.set(x.venue,0);this.pause.delete(x.venue);}
   }
   if(this.evidence){try{await this.evidence.observe(coin,r.rows);this.evidenceError=null;}catch(e){this.evidenceError=String(e?.message??e).slice(0,120);}}
   this.sweeps++;return true;
  }finally{this.busy=false;}
 }
 report(){
  const now=this.clock(),rows=[...this.rows.values()].map(x=>({...x,sampleAgeMs:now-Date.parse(x.observedAt),
   // An earlier fresh snapshot is evidence at sampling time, not a live quote.
   liveExecutable:false}));
  return {mode:"SPOT_VENUE_OBSERVER_RESEARCH_ONLY",asOf:new Date(now).toISOString(),
   sweeps:this.sweeps,coverage:rows.length,expected:COINS.length*VENUES.length,
   venueCooldowns:VENUES.filter(v=>(this.pause.get(v)??0)>now).map(venue=>({venue,until:new Date(this.pause.get(venue)).toISOString()})),
   rows,pairedEvidence:this.evidence?.report()??null,pairedEvidenceError:this.evidenceError,realOrders:false,paperEntriesCreated:false,automaticRouting:false,
   warning:"Historical snapshots at observation time; not live executable quotes, short borrow, futures, actual fills or account-specific fees."};
 }
}
