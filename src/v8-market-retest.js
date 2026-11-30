// V8: market-confirmed retest, bidirectional and independent of V4/V5.
import {ema,atr} from "./indicators.js";
export const V8_STEP=1800000;
const HOUR=2*V8_STEP;
export const V8_PROFILE=Object.freeze({timeframe:"30m",riskPct:.05,maxExposurePct:2.5,stopAtr:1.5,targetAtr:3.6,exitMode:"fixed",maxHoldingBars:12});
export const V8_COSTS=Object.freeze({feeBps:10,slippageBps:5});
const contiguous=(b,step)=>Array.isArray(b)&&b.length>=130&&b.every((x,i)=>Number.isSafeInteger(x.time)&&x.time%step===0&&(!i||x.time-b[i-1].time===step)&&Number.isFinite(x.close)&&x.close>0&&Number.isFinite(x.high)&&Number.isFinite(x.low)&&Number.isFinite(x.open)&&Number.isFinite(x.volume)&&x.high>=Math.max(x.open,x.close)&&x.low<=Math.min(x.open,x.close)&&x.low>0&&x.volume>=0);
function hourCloses(b,at){
 const h=[];for(let i=0;i+1<b.length;i++){const x=b[i],y=b[i+1];if(x.time%HOUR===0&&y.time===x.time+V8_STEP&&x.time+HOUR<=at){h.push({time:x.time,close:y.close});i++;}}return h;
}
function direction(h,at){
 if(h.length<60||h.at(-1).time+HOUR!==Math.floor(at/HOUR)*HOUR||h.some((x,i)=>i&&x.time-h[i-1].time!==HOUR))return null;
 const c=h.map(x=>x.close),f=ema(c,20),s=ema(c,50),i=c.length-1;
 return f[i]>s[i]&&s[i]>s[i-3]&&c[i]>f[i]?1:f[i]<s[i]&&s[i]<s[i-3]&&c[i]<f[i]?-1:0;
}
export function v8Signal(b,btc,at){
 const none=reason=>({side:0,policy:null,reason});
 if(!Number.isSafeInteger(at)||!Array.isArray(b)||!Array.isArray(btc))return none("MISSING_CONTEXT");
 // Slice away any bars not closed at signal time, including incomplete hours.
 b=b.filter(x=>x.time+V8_STEP<=at);btc=btc.filter(x=>x.time+V8_STEP<=at);
 if(!contiguous(b,V8_STEP)||!contiguous(btc,V8_STEP)||b.at(-1).time+V8_STEP!==at||btc.at(-1).time+V8_STEP!==at)return none("MISSING_CONTEXT");
 const market=direction(hourCloses(btc,at),at),own=direction(hourCloses(b,at),at);
 if(market===null||own===null)return none("MISSING_HOUR_CONTEXT");
 if(!market||market!==own)return none("MARKET_TRANSITION");
 const i=b.length-1,x=b[i],p=b[i-1],c=b.map(x=>x.close),f=ema(c,20),s=ema(c,50),a=atr(b,14)[i];
 const med=b.slice(i-20,i).map(x=>x.volume).sort((a,b)=>a-b)[10],vr=med>0?x.volume/med:null;
 if(!Number.isFinite(a)||a<=0||a/x.close<.001||a/x.close>.025||x.high-x.low>2.5*a||vr===null||vr<.75||vr>4)return none("ABNORMAL_OR_QUIET_MARKET");
 const up=market===1&&f[i]>s[i]&&s[i]>s[i-3],down=market===-1&&f[i]<s[i]&&s[i]<s[i-3];
 const near=Math.abs(x.close-f[i])<=1.5*a;
 // Retest then close beyond previous candle in direction of both hourly trends.
 const long=up&&near&&p.low<=f[i-1]+.2*a&&p.close>=s[i-1]-.25*a&&x.close>p.high+.03*a&&x.close>x.open;
 const short=down&&near&&p.high>=f[i-1]-.2*a&&p.close<=s[i-1]+.25*a&&x.close<p.low-.03*a&&x.close<x.open;
 if(!long&&!short)return none("WAIT_RETEST");
 return {side:long?1:-1,policy:long?"V8_MARKET_RETEST_LONG":"V8_MARKET_RETEST_SHORT",reason:"CONFIRMED_RETEST",atr:a,market,own,volumeRatio:vr};
}
export function v8SignalSeries(b,btc,at){
 const side=Array(b.length).fill(0),policies=Array(b.length).fill("");
 const decision=v8Signal(b,btc,at);side[side.length-1]=decision.side;policies[policies.length-1]=decision.policy??"";
 return {side,policies,decision};
}
