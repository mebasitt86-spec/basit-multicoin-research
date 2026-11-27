import {INTERVAL_MS} from "./config.js";
export function expectedClosedStart(tf,now=Date.now()){
 const ms=INTERVAL_MS[tf];
 if(!ms||!Number.isSafeInteger(now)||now<ms)throw Error("INVALID_CANDLE_CLOCK");
 return Math.floor(now/ms)*ms-ms;
}
// Validate actual latest candle, not merely continuity within a stale response.
export function assertLatestClosedBars(bars,tf,now){
 const expected=expectedClosedStart(tf,now),last=bars?.at(-1)?.time,step=INTERVAL_MS[tf];
 if(!Number.isSafeInteger(last)||last%step!==0||last!==expected)
  throw Error("LATEST_CLOSED_CANDLE_MISMATCH "+tf+" expected="+new Date(expected).toISOString()+
   " received="+(Number.isSafeInteger(last)?new Date(last).toISOString():"NONE"));
 return bars;
}
export function candleCoverage(coins,books,tf,now,quotes=null,scanErrors={}){
 const expected=expectedClosedStart(tf,now),step=INTERVAL_MS[tf];
 const rows=coins.map(coin=>{
  const saved=books?.[coin]?.lastProcessedTime;
  const valid=Number.isSafeInteger(saved)&&saved>=0&&saved%step===0;
  const state=saved==null?"UNINITIALIZED":!valid||saved>expected?"INVALID_TIMESTAMP":
   saved<expected?"LAGGING":"CURRENT";
  const q=quotes?.get?.(coin),age=Number.isSafeInteger(q?.receivedAt)?now-q.receivedAt:null;
  return {coin,state,expectedClosedAt:new Date(expected+step).toISOString(),
   lastProcessedClosedAt:valid?new Date(saved+step).toISOString():null,
   missingCandles:valid&&saved<=expected?(expected-saved)/step:null,
   quoteFresh:age!==null&&age>=0&&age<=1500,
   pendingSignal:books?.[coin]?.pendingSignal??0,
   hasPosition:!!books?.[coin]?.position,scanError:scanErrors[coin]??null};
 });
 return {timeframe:tf,asOf:new Date(now).toISOString(),markets:rows.length,
  current:rows.filter(r=>r.state==="CURRENT").length,
  lagging:rows.filter(r=>r.state==="LAGGING").length,
  invalid:rows.filter(r=>r.state==="INVALID_TIMESTAMP").length,
  uninitialized:rows.filter(r=>r.state==="UNINITIALIZED").length,
  freshQuotes:rows.filter(r=>r.quoteFresh).length,rows};
}
