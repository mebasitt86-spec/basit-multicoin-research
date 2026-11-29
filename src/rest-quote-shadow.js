// Research-only fallback comparison of REST best bid/ask vs websocket bookTicker.
// Source: Binance Spot market-data-only REST /api/v3/ticker/bookTicker.
// This module NEVER inserts a quote into the trading WebSocket observer and NEVER
// creates, closes, or updates any paper position.
const URL="https://data-api.binance.vision/api/v3/ticker/bookTicker";
const age=(q,now)=>q?.receivedAt!=null?now-q.receivedAt:null;
export function parseRestBookTicker(data,coin,receivedAt){
 if(typeof coin!=="string"||!/^[A-Z0-9]{2,16}$/.test(coin)||data?.symbol!==coin+"USDT")return null;
 const bid=Number(data.bidPrice),ask=Number(data.askPrice),
  bidQty=Number(data.bidQty),askQty=Number(data.askQty);
 if(![bid,ask,bidQty,askQty].every(Number.isFinite)||
    !(bid>0&&ask>=bid&&bidQty>=0&&askQty>=0)||!Number.isSafeInteger(receivedAt))return null;
 return {coin,symbol:data.symbol,bid,ask,bidQty,askQty,receivedAt,
   spreadBps:(ask-bid)/((bid+ask)/2)*10000,source:"BINANCE_SPOT_REST_BOOK_TICKER"};
}
export class RestQuoteShadow{
 constructor({fetcher=fetch,clock=Date.now,maxPerSweep=6,minIntervalMs=10000,staleAfterMs=1500}={}){
  this.fetcher=fetcher;this.clock=clock;this.maxPerSweep=maxPerSweep;
  this.minIntervalMs=minIntervalMs;this.staleAfterMs=staleAfterMs;
  this.lastAttempts=new Map();this.latest=new Map();this.startedAt=null;
  this.attempts=0;this.successes=0;this.failures=0;this.rateLimitEvents=0;
  this.pausedUntil=0;this.active=false;this.lastError=null;
  // Process-local observational counters; no quote is promoted to execution.
  this.recoveryEvidence=new Map();
 }
 async sweep(coins,websocketQuotes,{openCoins=[]}={}){
  const at=this.clock();
  if(this.active||at<this.pausedUntil)return {requested:0,reason:this.active?"BUSY":"COOLDOWN"};
  const unique=[...new Set(coins)].filter(c=>/^[A-Z0-9]{2,16}$/.test(c));
  const priority=new Set(openCoins);
  const candidates=unique.filter(c=>{
   const q=websocketQuotes?.get?.(c),last=this.lastAttempts.get(c)??-Infinity;
   const interval=priority.has(c)?4000:this.minIntervalMs;
   return (!q||!Number.isSafeInteger(q.receivedAt)||at-q.receivedAt>this.staleAfterMs||q.receivedAt>at)&&at-last>=interval;
  }).sort((a,b)=>Number(priority.has(b))-Number(priority.has(a))||(this.lastAttempts.get(a)??-1)-(this.lastAttempts.get(b)??-1)).slice(0,this.maxPerSweep);
  if(!candidates.length)return {requested:0,reason:"NO_STALE_ELIGIBLE_SYMBOLS"};
  this.active=true;if(!this.startedAt)this.startedAt=new Date(at).toISOString();
  const results=[];
  try{
   await Promise.all(candidates.map(async coin=>{
    const start=this.clock();this.attempts++;this.lastAttempts.set(coin,start);
    try{
     const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),2300);
     let res;
     try{
      res=await this.fetcher(URL+"?symbol="+coin+"USDT",
       {headers:{"Accept":"application/json"},signal:controller.signal});
     if(res.status===429||res.status===418){
       this.rateLimitEvents++;this.pausedUntil=this.clock()+60000;
       throw Error("BINANCE_REST_RATE_LIMIT_"+res.status);
     }
     if(!res.ok)throw Error("BINANCE_REST_HTTP_"+res.status);
     const data=await res.json();
     const quote=parseRestBookTicker(data,coin,this.clock());
     if(!quote)throw Error("INVALID_OR_MISMATCHED_BOOK_TICKER");
     // Only collect READ-ONLY diagnostics; websocket observer quotes are untouched.
     const old=websocketQuotes?.get?.(coin);
     const oldMid=old?.bid>0&&old?.ask>=old.bid?(old.bid+old.ask)/2:null;
     const restMid=(quote.bid+quote.ask)/2;
     const deltaBps=oldMid==null?null:(restMid/oldMid-1)*10000;
     this.latest.set(coin,{...quote,restLatencyMs:quote.receivedAt-start,
      streamQuoteAgeMs:age(old,quote.receivedAt),
      midDifferenceFromLastStreamBps:deltaBps});
     const evidence=this.recoveryEvidence.get(coin)??{observations:0,restTimelyReceipts:0,wsStillStaleAtReceipt:0,timelyReceiptWhileWsStale:0,contemporaneousPairs:0,pairedMidWithin5Bps:0,pairedMidOutside5Bps:0};
     const latency=quote.receivedAt-start,wsAge=age(old,quote.receivedAt);
     const timely=latency>=0&&latency<=this.staleAfterMs;
     const wsFresh=Number.isSafeInteger(old?.receivedAt)&&wsAge>=0&&wsAge<=this.staleAfterMs;
     evidence.observations++;
     if(timely)evidence.restTimelyReceipts++;
     if(!wsFresh)evidence.wsStillStaleAtReceipt++;
     if(timely&&!wsFresh)evidence.timelyReceiptWhileWsStale++;
     if(timely&&wsFresh&&Number.isFinite(deltaBps)){
       evidence.contemporaneousPairs++;
       if(Math.abs(deltaBps)<=5)evidence.pairedMidWithin5Bps++;
       else evidence.pairedMidOutside5Bps++;
     }
     this.recoveryEvidence.set(coin,evidence);
     this.successes++;results.push({coin,ok:true,restLatencyMs:latency,deltaBps});
     }finally{clearTimeout(timeout);}
    }catch(err){this.failures++;this.lastError=String(err?.message||err).slice(0,120);
      results.push({coin,ok:false,error:this.lastError});}
   }));
  }finally{this.active=false;}
  return {requested:candidates.length,successes:results.filter(x=>x.ok).length,
   errors:results.filter(x=>!x.ok).length,results};
 }
 report(now=this.clock()){
  const rows=[...this.latest.values()].map(q=>({
   coin:q.coin,restQuoteAt:new Date(q.receivedAt).toISOString(),
   restAgeMs:now-q.receivedAt,restLatencyMs:q.restLatencyMs,
   streamQuoteAgeMsAtComparison:q.streamQuoteAgeMs,
   midDifferenceFromLastStreamBps:q.midDifferenceFromLastStreamBps,
   freshRestNow:now>=q.receivedAt&&now-q.receivedAt<=1500,
   recoveryEvidence:{...this.recoveryEvidence.get(q.coin)}
  })).sort((a,b)=>a.coin.localeCompare(b.coin));
  return {mode:"READ_ONLY_REST_QUOTE_FRESHNESS_COMPARISON",liveOrders:false,
   canWritePaperLedgers:false,canReplaceWebSocketQuotes:false,
   source:"Binance Spot market-data-only REST /api/v3/ticker/bookTicker",
   localReceiptTimestampOnly:true,startedAt:this.startedAt,attempts:this.attempts,
   successes:this.successes,failures:this.failures,rateLimitEvents:this.rateLimitEvents,
   pausedUntil:this.pausedUntil>now?new Date(this.pausedUntil).toISOString():null,
   lastError:this.lastError,comparedSymbols:rows.length,
   recoveryEvidence:{scope:"PROCESS_LOCAL_SINCE_START",timelyReceiptLimitMs:this.staleAfterMs,comparisonMidToleranceBps:5,sourceTimestampVerified:false,executionEligible:false,totals:[...this.recoveryEvidence.values()].reduce((out,x)=>{for(const [k,v] of Object.entries(x))out[k]=(out[k]??0)+v;return out;},{})},
   rows,warning:"Independent REST observations are not used for paper fills or trading until freshness, request limits and price discrepancies have been evaluated."};
 }
}

 // Prioritize currently open positions over pending signals. In V4 cutover
 // only current independent engines are watched, never retired paper books.
export function activeQuoteWatch({subscribed=[],books=[],legacyBooks=[],cutover=false}={}){
 const allowed=new Set(subscribed),positions=new Set(),pending=new Set();
 for(const group of [...books,...(cutover?[]:legacyBooks)]){
  for(const [coin,b] of Object.entries(group??{})){
   if(!allowed.has(coin))continue;
   if(b?.position)positions.add(coin);
   else if(b?.pendingSignal===1||b?.pendingSignal===-1)pending.add(coin);
  }
 }
 return [...positions,...[...pending].filter(c=>!positions.has(c))];
}
