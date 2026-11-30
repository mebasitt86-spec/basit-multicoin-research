// V11: three completed candles, sweep -> structure break -> successful retest.
// Distinct from V9's two-candle transition signal. Forward paper hypothesis only.
import {ema,atr} from "./indicators.js";
import {V8_STEP,v8Signal} from "./v8-market-retest.js";
const none=(reason,evidence={})=>({side:0,policy:null,reason,evidence});
export function takerEvidence(b){
 const rows=b.slice(-3);
 if(rows.length!==3||rows.some(x=>!Number.isFinite(x.takerBuyVolume)||x.takerBuyVolume<0||x.takerBuyVolume>x.volume||!Number.isFinite(x.volume)||x.volume<0))return null;
 const volume=rows.reduce((s,x)=>s+x.volume,0),buy=rows.reduce((s,x)=>s+x.takerBuyVolume,0);
 return volume>0?{bars:3,buyFraction:buy/volume,netAggressorBaseVolume:2*buy-volume}:null;
}
export function v11StructureSignal(b,btc,at){
 const v=v8Signal(b,btc,at);
 if(v.reason==="MISSING_CONTEXT"||v.reason==="MISSING_HOUR_CONTEXT")return none(v.reason);
 b=b.filter(x=>x.time+V8_STEP<=at);btc=btc.filter(x=>x.time+V8_STEP<=at);
 const i=b.length-1,x=b[i],br=b[i-1],sw=b[i-2],hist=b.slice(i-15,i-2);
 const a=atr(b,14)[i-3],f=ema(b.map(x=>x.close),20),s=ema(b.map(x=>x.close),50);
 const flow=takerEvidence(b),ev={takerFlow:flow};
 if(!(a>0&&a/x.close>=.001&&a/x.close<=.03)||[sw,br,x].some(t=>t.high-t.low>3*a))return none("VOLATILITY",ev);
 const lo=Math.min(...hist.map(t=>t.low)),hi=Math.max(...hist.map(t=>t.high));
 const minorHi=Math.max(...hist.slice(-4).map(t=>t.high)),minorLo=Math.min(...hist.slice(-4).map(t=>t.low));
 const median=hist.map(t=>t.volume).sort((a,b)=>a-b)[6];
 if(!(median>0&&br.volume>=median&&br.volume<=4*median&&x.volume>=.5*median&&x.volume<=4*median))return none("VOLUME",ev);
 const down=f[i-3]<s[i-3]&&f[i-3]<f[i-6],up=f[i-3]>s[i-3]&&f[i-3]>f[i-6];
 const sweepLong=down&&sw.low<lo-.05*a&&sw.close>lo;
 const sweepShort=up&&sw.high>hi+.05*a&&sw.close<hi;
 const levelLong=Math.max(minorHi,sw.high),levelShort=Math.min(minorLo,sw.low);
 const breakLong=br.close>levelLong+.05*a&&br.close>br.open;
 const breakShort=br.close<levelShort-.05*a&&br.close<br.open;
 const retestLong=x.low<=levelLong+.2*a&&x.low>=levelLong-.45*a&&x.close>levelLong+.05*a&&x.close>x.open&&x.close<=levelLong+1.2*a;
 const retestShort=x.high>=levelShort-.2*a&&x.high<=levelShort+.45*a&&x.close<levelShort-.05*a&&x.close<x.open&&x.close>=levelShort-1.2*a;
 const q=btc.at(-1),p=btc.at(-2),ba=atr(btc,14).at(-2);
 const marketLong=ba>0&&q.close>=p.close-.25*ba,marketShort=ba>0&&q.close<=p.close+.25*ba;
 Object.assign(ev,{sweepLong,sweepShort,breakLong,breakShort,retestLong,retestShort,marketLong,marketShort,levelLong,levelShort});
 const long=sweepLong&&breakLong&&retestLong&&marketLong,short=sweepShort&&breakShort&&retestShort&&marketShort;
 if(!long&&!short)return none(!sweepLong&&!sweepShort?"NO_PRIOR_TREND_SWEEP":!(sweepLong&&breakLong||sweepShort&&breakShort)?"WAIT_STRUCTURE_BREAK":!(sweepLong&&breakLong&&retestLong||sweepShort&&breakShort&&retestShort)?"WAIT_RETEST":"BTC_OPPOSING_IMPULSE",ev);
 return {side:long?1:-1,policy:"V11_STRUCTURE_REVERSAL_"+(long?"LONG":"SHORT"),reason:"CONFIRMED_STRUCTURE_RETEST",atr:a,evidence:ev};
}
export function v11SignalSeries(b,btc,at){
 const side=Array(b.length).fill(0),policies=Array(b.length).fill("");
 const decision=v11StructureSignal(b,btc,at);
 if(b.length){side[b.length-1]=decision.side;policies[b.length-1]=decision.policy??"";}
 return {side,policies,decision};
}
