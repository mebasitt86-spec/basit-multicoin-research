// Separate, unproven forward-only paper challenger. The existing Bitget
// 30-minute account and all other ledgers remain independent. No order routes.
import {BitgetGoldPaper,BITGET_GOLD_H1_ENGINE,validGoldQuote,BITGET_GOLD_MAX_CANDLE_LATENESS_MS} from "./bitget-gold-paper.js";
const HOUR=3600000,RETRY_MS=[5000,60000,180000],CANDLE_LIMIT=100;
const positive=x=>x!=null&&String(x).trim()!==""&&Number.isFinite(+x)&&+x>0;
export async function fetchGoldH1Bars({fetcher=fetch,clock=Date.now}={}){
 const url=new URL("https://api.bitget.com/api/v3/market/candles");
 for(const [k,v] of Object.entries({category:"USDT-FUTURES",symbol:"XAUUSDT",interval:"1H",type:"market",limit:String(CANDLE_LIMIT)}))url.searchParams.set(k,v);
 const r=await fetcher(url,{signal:AbortSignal.timeout(10000),headers:{Accept:"application/json"}});
 if(!r.ok)throw Error("BITGET_GOLD_H1_HTTP_"+r.status);
 const j=await r.json(),now=clock();
 if(j?.code!=="00000"||!Array.isArray(j.data))throw Error("BITGET_GOLD_H1_INVALID_RESPONSE");
 const bars=j.data.map(x=>({time:+x[0],open:+x[1],high:+x[2],low:+x[3],close:+x[4],volume:+x[5]}))
  .filter(x=>x.time+HOUR<=now).sort((a,b)=>a.time-b.time);
 if(bars.length<80||bars.length>CANDLE_LIMIT||bars.some((b,i)=>!Number.isSafeInteger(b.time)||b.time%HOUR!==0||
   ![b.open,b.high,b.low,b.close].every(positive)||!Number.isFinite(b.volume)||b.volume<0||
   b.high<Math.max(b.open,b.low,b.close)||b.low>Math.min(b.open,b.high,b.close)||i>0&&b.time-bars[i-1].time!==HOUR)||
   bars.at(-1).time!==Math.floor(now/HOUR)*HOUR-HOUR)throw Error("BITGET_GOLD_H1_INCOMPLETE_CLOSED_CANDLES");
 return bars;
}
export class GoldH1Forward {
 constructor(dir,{clock=Date.now,fetcher=fetch}={}){
  this.clock=clock;this.fetcher=fetcher;this.engine=new BitgetGoldPaper(dir,{timeframe:"1h"});
  this.fetchBusy=false;this.observeBusy=false;this.pendingBars=null;this.window=null;this.attempts=0;this.lastAttemptAt=null;this.candleError=null;this.observerError=null;this.fetchPromise=null;
 }
 async init(){await this.engine.init();return this;}
 async refresh(expected){
  this.fetchBusy=true;this.lastAttemptAt=this.clock();this.attempts++;
  try{const bars=await fetchGoldH1Bars({fetcher:this.fetcher,clock:this.clock});
   // Never allow a slow response for an earlier slot to backfill a setup.
   if(bars.at(-1).time===expected&&Math.floor(this.clock()/HOUR)*HOUR-HOUR===expected){this.pendingBars=bars;this.candleError=null;}
  }catch(e){this.candleError=String(e?.message??e).slice(0,120);}
  finally{this.fetchBusy=false;}
 }
 async tick(quote,instrument){
  if(this.engine.disabled||!this.engine.state)return;
  const now=this.clock(),boundary=Math.floor(now/HOUR)*HOUR,expected=boundary-HOUR,late=now-boundary;
  if(this.window!==expected){this.window=expected;this.attempts=0;this.pendingBars=null;}
  if(!this.fetchBusy&&this.engine.state.lastBar!==expected&&this.pendingBars?.at(-1)?.time!==expected&&this.attempts<RETRY_MS.length){
   // One baseline/catch-up observation outside the entry window is safe:
   // advanceBitgetGold skips a missed window, gaps, and initial history.
   if(late>=RETRY_MS[this.attempts]&&(late<=BITGET_GOLD_MAX_CANDLE_LATENESS_MS||this.attempts===0))
    this.fetchPromise=this.refresh(expected);
  }
  if(this.observeBusy)return;
  this.observeBusy=true;
  try{
   this.engine.instrument=instrument??null;
   const bars=this.pendingBars?.at(-1)?.time===expected?this.pendingBars:null;
   await this.engine.observe(bars,quote,now);
   if(bars&&this.engine.state.lastBar===expected)this.pendingBars=null;
   this.observerError=null;
  }catch(e){this.observerError=String(e?.message??e).slice(0,120);}
  finally{this.observeBusy=false;}
 }
 report(now=this.clock()){
  const r=this.engine.report(now);
  return {...r,engine:BITGET_GOLD_H1_ENGINE,timeframe:"1h",researchOnly:true,qualified:false,autoPromotion:false,
   candleAttempts:this.attempts,lastCandleAttemptAt:this.lastAttemptAt,candleError:this.candleError,observerError:this.observerError,
   sourceQuoteFresh:validGoldQuote(this.engine.quote,now),paperOnly:true,realOrders:false};
 }
}
