// Causal reconstruction of the context immediately before saved V4 entry.
// No future candles used to classify the entry, no trade modification.
import {ema} from "./indicators.js";
const STEP=1800000,HOUR=2*STEP;
export function entryTrend(b,at){
 if(!Number.isSafeInteger(at)||!Array.isArray(b))return null;
 const rows=b.filter(x=>x.time+STEP<=at).slice(-132);
 if(rows.length<130||rows.at(-1).time+STEP!==Math.floor(at/STEP)*STEP||
 rows.some((x,i)=>!Number.isFinite(x.close)||x.close<=0||!Number.isSafeInteger(x.time)||x.time%STEP!==0||i&&x.time-rows[i-1].time!==STEP))return null;
 const h=rows.filter((x,i)=>x.time%HOUR===STEP&&i>0&&rows[i-1].time===x.time-STEP&&x.time+STEP<=at).map(x=>x.close);
 if(h.length<60)return null;
 const f=ema(h,20),s=ema(h,50),i=h.length-1;
 return f[i]>s[i]&&s[i]>s[i-3]&&h[i]>f[i]?1:f[i]<s[i]&&s[i]<s[i-3]&&h[i]<f[i]?-1:0;
}
export function classifyEntryContext(coin,t,b,btc){
 const at=typeof t.entryTime==="number"?t.entryTime:Date.parse(t.entryTime),side=t.side==="LONG"?1:t.side==="SHORT"?-1:0;
 const market=entryTrend(btc,at),own=entryTrend(b,at);
 const state=!side||market===null||own===null?"UNAVAILABLE":market===side&&own===side?"ALIGNED":market===-side||own===-side?"OPPOSED":"MIXED";
 return {coin,entryAt:t.entryTime,policy:t.signalPolicy??null,side:t.side,state,market,own,net:Number.isFinite(t.netPnl)?t.netPnl:null};
}
export function summarizeEntryContext(rows){
 const cohorts=Object.fromEntries(["ALIGNED","OPPOSED","MIXED","UNAVAILABLE"].map(k=>{
 const a=rows.filter(r=>r.state===k&&Number.isFinite(r.net)),gain=a.reduce((s,r)=>s+Math.max(0,r.net),0),loss=a.reduce((s,r)=>s+Math.max(0,-r.net),0);
 return [k,{closed:a.length,wins:a.filter(r=>r.net>0).length,net:gain-loss,profitFactor:loss>0?gain/loss:null,expectancy:a.length?(gain-loss)/a.length:null}];}));
 return {mode:"V4_SAVED_ENTRY_CONTEXT_REVIEW",cohorts,rows,realOrders:false,automaticPromotion:false,warning:"Reconstructed from completed 30m candles aggregated into 1h trends before saved entry. This is an observational split, not a new trade simulation or evidence of a profitable filter."};
}
