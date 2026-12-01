// Separate causal adaptive hypothesis; no automatic promotion or broker orders.
import {ema,atr} from "./indicators.js";
import {v8Signal,V8_STEP} from "./v8-market-retest.js";
import {v9TransitionSignal} from "./v9-transition-sweep.js";
export function v10AdaptiveSignal(b,btc,at){
 const v8=v8Signal(b,btc,at);
 const none=(reason,regime=null)=>({side:0,policy:null,reason,regime});
 if(v8.side)return {...v8,policy:"V10_TREND_RETEST_"+(v8.side===1?"LONG":"SHORT"),regime:"ALIGNED_TREND"};
 if(v8.reason==="MARKET_TRANSITION"){
  const v9=v9TransitionSignal(b,btc,at);
  return {...v9,policy:v9.side?"V10_TRANSITION_SWEEP_"+(v9.side===1?"LONG":"SHORT"):null,regime:"TRANSITION"};
 }
 // Only when V8 already validated contiguous, aligned hourly context and
 // normal volatility/volume. A distinct setup, not a relaxed retest gate.
 if(v8.reason!=="WAIT_RETEST")return none(v8.reason);
 b=b.filter(x=>x.time+V8_STEP<=at);btc=btc.filter(x=>x.time+V8_STEP<=at);
 const i=b.length-1,x=b[i],p=b[i-1],hist=b.slice(i-8,i),older=b.slice(i-28,i-8);
 const a=atr(b,14)[i-1],f=ema(b.map(x=>x.close),20),s=ema(b.map(x=>x.close),50);
 const q=btc.at(-1),bf=ema(btc.map(x=>x.close),20).at(-1);
 const width=Math.max(...hist.map(v=>v.high))-Math.min(...hist.map(v=>v.low));
 const avg=older.reduce((sum,v)=>sum+v.high-v.low,0)/older.length;
 const vol=hist.map(v=>v.volume).sort((a,b)=>a-b)[4];
 if(!(a>0&&avg>0&&vol>0&&width<=2.5*avg&&x.volume>=1.35*vol&&x.volume<=4*vol))
  return none("WAIT_COMPRESSION","ALIGNED_TREND");
 const hi=Math.max(...hist.map(v=>v.high)),lo=Math.min(...hist.map(v=>v.low));
 const long=f[i]>s[i]&&s[i]>s[i-3]&&q.close>bf&&q.close>q.open&&x.close>hi+.05*a&&x.close<=hi+.6*a&&x.close>x.open;
 const short=f[i]<s[i]&&s[i]<s[i-3]&&q.close<bf&&q.close<q.open&&x.close<lo-.05*a&&x.close>=lo-.6*a&&x.close<x.open;
 if(!long&&!short)return none("WAIT_COMPRESSION_BREAKOUT","ALIGNED_TREND");
 return {side:long?1:-1,policy:"V10_COMPRESSION_BREAKOUT_"+(long?"LONG":"SHORT"),reason:"CONFIRMED_COMPRESSION_BREAKOUT",regime:"ALIGNED_TREND",atr:a};
}
export function v10SignalSeries(b,btc,at){
 const side=Array(b.length).fill(0),policies=Array(b.length).fill("");
 const decision=v10AdaptiveSignal(b,btc,at);
 if(b.length){side[b.length-1]=decision.side;policies[b.length-1]=decision.policy??"";}
 return {side,policies,decision};
}

// Production V10's next prospective cohort is intentionally distinct from V8/V9.
// Retain all old positions and policy tags; only future signals use this model.
export function v10IndependentSignal(b,btc,at){
 const original=v10AdaptiveSignal(b,btc,at),base=v8Signal(b,btc,at);
 const none=(reason,evidence={})=>({side:0,policy:null,reason,regime:original.regime,evidence});
 if(original.policy?.startsWith("V10_COMPRESSION_BREAKOUT"))return original;
 if(base.side||original.policy?.startsWith("V10_TRANSITION_SWEEP"))return none("SHARED_SETUP_OBSERVED",{sharedPolicy:original.policy});
 if(base.reason!=="WAIT_RETEST")return none(base.reason);
 b=b.filter(x=>x.time+V8_STEP<=at);btc=btc.filter(x=>x.time+V8_STEP<=at);
 // Align by timestamp, not array offset. This tests rotation in relative performance,
 // not the same EMA retest as V8. BTC itself has no relative-rotation signal.
 const m=new Map(btc.map(x=>[x.time,x.close])),rows=b.slice(-30);
 if(rows.some(x=>!(m.get(x.time)>0)))return none("MISSING_RELATIVE_CONTEXT");
 const ratio=rows.map(x=>Math.log(x.close/m.get(x.time))),i=b.length-1,x=b[i],p=b[i-1],q=btc.at(-1);
 const a=atr(b,14)[i-1],f=ema(b.map(x=>x.close),20),s=ema(b.map(x=>x.close),50);
 const hist=b.slice(i-9,i-1),hi=Math.max(...hist.map(t=>t.high)),lo=Math.min(...hist.map(t=>t.low));
 const relNow=ratio.at(-1),relPrev=ratio.at(-2),relHist=ratio.slice(-10,-2),rel4h=relNow-ratio.at(-9);
 const vol=hist.map(t=>t.volume).sort((a,b)=>a-b)[4];
 const evidence={relative4hPct:100*Math.expm1(rel4h),relativeMomentumPct:100*Math.expm1(relNow-relPrev)};
 if(!(a>0&&vol>0&&p.volume>=1.2*vol&&p.volume<=4*vol&&x.volume>=.5*vol))return none("ROTATION_VOLUME",evidence);
 const long=f[i]>s[i]&&s[i]>s[i-3]&&relPrev>Math.max(...relHist)&&rel4h>0&&relNow>=relPrev-.0005&&
  p.close>hi+.05*a&&x.low<=hi+.25*a&&x.low>=hi-.4*a&&x.close>hi+.05*a&&x.close>x.open&&x.close<=hi+1.2*a&&q.close>=q.open;
 const short=f[i]<s[i]&&s[i]<s[i-3]&&relPrev<Math.min(...relHist)&&rel4h<0&&relNow<=relPrev+.0005&&
  p.close<lo-.05*a&&x.high>=lo-.25*a&&x.high<=lo+.4*a&&x.close<lo-.05*a&&x.close<x.open&&x.close>=lo-1.2*a&&q.close<=q.open;
 if(!long&&!short)return none("WAIT_RELATIVE_ROTATION_RETEST",evidence);
 return {side:long?1:-1,policy:"V10_RELATIVE_ROTATION_RETEST_"+(long?"LONG":"SHORT"),reason:"CONFIRMED_RELATIVE_ROTATION_RETEST",regime:"ALIGNED_TREND",atr:a,evidence};
}
export function v10IndependentSignalSeries(b,btc,at){
 const side=Array(b.length).fill(0),policies=Array(b.length).fill("");
 const decision=v10IndependentSignal(b,btc,at);
 if(b.length){side[b.length-1]=decision.side;policies[b.length-1]=decision.policy??"";}
 return {side,policies,decision};
}
