// Read-only Bitget USDT-futures context, never a Spot execution input.
// No credentials. Funding is the provider rate, not an annualized rate or paid funding.
import {mkdir,readFile,writeFile,rename} from "node:fs/promises";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
export const CONTEXT_SYMBOLS=Object.freeze(["BTC","ETH","SOL","UNI","FIL","ETC","AAVE","ICP","TAO","FET","XAU","XAG"].map(x=>x+"USDT"));
const INTERVAL=300000,MAX=288;
const num=x=>(typeof x==="number"||typeof x==="string"&&x.trim()!=="")&&Number.isFinite(Number(x))?Number(x):null;
export function parseDerivativeTicker(row,symbol,now){
 if(row?.symbol!==symbol||row.category!=="USDT-FUTURES")return null;
 const at=num(row.ts),mark=num(row.markPrice),index=num(row.indexPrice),funding=num(row.fundingRate),oi=num(row.openInterest);
 if(!Number.isSafeInteger(at)||at>now+1000||now-at>30000||!(mark>0&&index>0)||funding===null||Math.abs(funding)>1||!(oi>0))return null;
 return {at,mark,index,funding,oi,receivedAt:now};
}
export function contextRow(symbol,history,now){
 const x=history.at(-1);
 if(!x||now-x.at>INTERVAL+30000||x.at>now+1000)return {symbol,state:"UNAVAILABLE",samples:history.length};
 // Nearest prior observation to exactly 15m, within 60 seconds; no interpolation.
 const candidates=history.slice(0,-1).filter(y=>Math.abs(x.at-y.at-900000)<=60000).sort((a,b)=>Math.abs(x.at-a.at-900000)-Math.abs(x.at-b.at-900000));
 const prev=candidates[0],oiChange=prev?100*(x.oi/prev.oi-1):null,priceChange=prev?100*(x.mark/prev.mark-1):null;
 return {symbol,state:"CURRENT",samples:history.length,at:new Date(x.at).toISOString(),markPrice:x.mark,indexPrice:x.index,
 fundingRatePct:100*x.funding,openInterestProviderUnits:x.oi,basisBps:10000*(x.mark/x.index-1),
 oiChange15mPct:oiChange,priceChange15mPct:priceChange,comparisonAgeSeconds:prev?(x.at-prev.at)/1000:null,
 interpretation:!prev?"WARMUP":oiChange>0&&priceChange>0?"PRICE_UP_OI_UP":oiChange>0&&priceChange<0?"PRICE_DOWN_OI_UP":oiChange<0&&priceChange>0?"PRICE_UP_OI_DOWN":oiChange<0&&priceChange<0?"PRICE_DOWN_OI_DOWN":"FLAT_OR_MIXED"};
}
export class DerivativeContext{
 constructor(dir,{clock=Date.now,fetcher=fetch}={}){this.dir=dir;this.file=join(dir,"bitget-derivatives-context-v1.json");this.clock=clock;this.fetcher=fetcher;this.state=null;this.busy=false;this.error=null;this.errors={};}
 async init(){
  await mkdir(this.dir,{recursive:true});let d;try{d=JSON.parse(await readFile(this.file,"utf8"));}catch(e){if(e.code!=="ENOENT")throw e;}
  if(d){if(d.version!==1||d.mode!=="BITGET_DERIVATIVES_CONTEXT_ONLY"||!CONTEXT_SYMBOLS.every(s=>Array.isArray(d.rows?.[s])&&d.rows[s].length<=MAX&&d.rows[s].every((x,i,a)=>Number.isSafeInteger(x.at)&&x.at>0&&(!i||x.at>a[i-1].at)&&x.mark>0&&x.index>0&&x.oi>0&&Number.isFinite(x.funding))))throw Error("INVALID_DERIVATIVE_CONTEXT_FILE");this.state=d;}
  else this.state={version:1,mode:"BITGET_DERIVATIVES_CONTEXT_ONLY",rows:Object.fromEntries(CONTEXT_SYMBOLS.map(s=>[s,[]]))};
  return this;
 }
 async scan(){
  if(!this.state||this.busy)return;this.busy=true;
  try{
   // Fetch a bounded set of explicit symbols; max three concurrent requests.
   const next=structuredClone(this.state),errors={};
   for(let i=0;i<CONTEXT_SYMBOLS.length;i+=3)await Promise.all(CONTEXT_SYMBOLS.slice(i,i+3).map(async symbol=>{
    try{
     const url=new URL("https://api.bitget.com/api/v3/market/tickers");url.searchParams.set("category","USDT-FUTURES");url.searchParams.set("symbol",symbol);
     const r=await this.fetcher(url,{headers:{Accept:"application/json"},signal:AbortSignal.timeout(10000)});
     if(!r.ok)throw Error("HTTP_"+r.status);
     const j=await r.json(),now=this.clock();if(j?.code!=="00000"||!Array.isArray(j.data))throw Error("INVALID_RESPONSE");
     const matches=j.data.filter(x=>x.symbol===symbol&&x.category==="USDT-FUTURES");
     const x=matches.length===1?parseDerivativeTicker(matches[0],symbol,now):null;
     if(!x)throw Error("INVALID_OR_STALE_TICKER");
     const h=next.rows[symbol],prev=h.at(-1);
     if(prev&&x.at<prev.at)throw Error("OUT_OF_ORDER_TICKER");
     if(!prev||Math.floor(x.at/INTERVAL)>Math.floor(prev.at/INTERVAL))next.rows[symbol]=[...h,x].slice(-MAX);
    }catch(e){errors[symbol]=String(e?.message??e).slice(0,100);}
   }));
   const tmp=this.file+"."+randomUUID()+".tmp";await writeFile(tmp,JSON.stringify(next),{mode:0o600});await rename(tmp,this.file);
   this.state=next;this.errors=errors;this.error=null;
  }catch(e){this.error=String(e?.message??e).slice(0,100);throw e;}finally{this.busy=false;}
 }
 contextAt(symbol,cutoff){
  if(!CONTEXT_SYMBOLS.includes(symbol)||!Number.isSafeInteger(cutoff))return null;
  const h=(this.state?.rows?.[symbol]??[]).filter(x=>Number.isSafeInteger(x.receivedAt)&&x.receivedAt<=cutoff&&x.at<=cutoff);
  const r=contextRow(symbol,h,cutoff);return r.state==="CURRENT"?{...r,cutoff:new Date(cutoff).toISOString()}:null;
 }
 report(now=this.clock()){
  const rows=CONTEXT_SYMBOLS.map(s=>{const r=contextRow(s,this.state?.rows?.[s]??[],now);return this.errors[s]?{...r,state:"UNAVAILABLE",error:this.errors[s]}:r;});
  return {mode:"BITGET_DERIVATIVES_CONTEXT_ONLY",venue:"BITGET",asOf:new Date(now).toISOString(),symbols:rows.length,current:rows.filter(x=>x.state==="CURRENT").length,with15m:rows.filter(x=>x.state==="CURRENT"&&x.oiChange15mPct!==null).length,error:this.error,rows,realOrders:false,canChangeRisk:false,paperEntriesCreated:false,note:"Funding and open interest are Bitget futures observations, not Binance Spot or WEEX prices. OI is provider units; compare changes within the same symbol only. Funding is not actual fees paid. Price/OI quadrants are descriptive and cannot identify net buyers/sellers or prove predictability."};
 }
}
