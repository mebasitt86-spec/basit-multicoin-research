// Preregistered prospective comparison of expired V4 shorts; no fills or routing.
import {ema} from "./indicators.js";
const STEP=1800000,HOUR=2*STEP;
export const CONTEXT_START=Date.parse("2026-11-30T09:00:00Z");
function bearish(bars,at,step,fastPeriod,slowPeriod){
 const b=bars.filter(x=>x.time+step<=at);
 if(b.length<slowPeriod+10||b.at(-1)?.time+step!==Math.floor(at/step)*step)return null;
 if(b.slice(1).some((x,i)=>x.time-b[i].time!==step)||b.some(x=>!Number.isFinite(x.close)||x.close<=0))return null;
 const closes=b.map(x=>x.close),f=ema(closes,fastPeriod),s=ema(closes,slowPeriod),i=b.length-1;
 if(![f[i],s[i],s[i-3]].every(Number.isFinite))return null;
 return f[i]<s[i]&&s[i]<s[i-3]&&closes[i]<f[i];
}
function hours(bars,at){
 const out=[];
 for(let i=0;i+1<bars.length;i++){
  const a=bars[i],b=bars[i+1];
  if(a.time%HOUR===0&&b.time===a.time+STEP&&a.time+HOUR<=at){out.push({time:a.time,close:b.close});i++;}
 }
 return out;
}
export function contextForShort(bars,btc,at){
 const btcBearish=bearish(btc,at,STEP,21,55),ownHourBearish=bearish(hours(bars,at),at,HOUR,21,55);
 return {btcBearish,ownHourBearish,confirmed:btcBearish===null||ownHourBearish===null?null:btcBearish&&ownHourBearish};
}
export function summarizeContextResearch(results,now){
 const all=results.flatMap(r=>r.contextRows??[]).filter(r=>Date.parse(r.at)>=CONTEXT_START);
 const metric=rows=>{const p=rows.filter(r=>r.state==="COMPARED").map(r=>r.normal.pnlUSDT),s=rows.filter(r=>r.state==="COMPARED").map(r=>r.stress.pnlUSDT);const stats=a=>{const win=a.filter(x=>x>0).reduce((n,x)=>n+x,0),loss=-a.filter(x=>x<0).reduce((n,x)=>n+x,0);return {n:a.length,net:a.length?win-loss:null,wins:a.filter(x=>x>0).length,profitFactor:loss>0?win/loss:null};};return {recorded:rows.length,base:stats(p),stress:stats(s)};};
 return {mode:"V4_PROSPECTIVE_CONTEXT_RESEARCH_ONLY",asOf:new Date(now).toISOString(),startedAt:new Date(CONTEXT_START).toISOString(),all:metric(all),confirmed:metric(all.filter(r=>r.context?.confirmed===true)),notConfirmed:metric(all.filter(r=>r.context?.confirmed===false)),missingContext:metric(all.filter(r=>r.context?.confirmed==null)),realOrders:false,automaticPromotion:false,qualified:false,warning:"Expired saved SHORT windows only; six-bar hypothetical next-open comparisons, not broker fills, overlapping signals or full portfolio simulation. BTC 30m and own 1h direction use only completed candles at signal close. Rolling retained seven-day sample."};
}
