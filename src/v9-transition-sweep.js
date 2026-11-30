// Independent forward hypothesis: trade a confirmed range sweep during a
// market transition, instead of forcing continuation or reversing every loss.
import {ema,atr} from "./indicators.js";
import {v8Signal,V8_STEP} from "./v8-market-retest.js";
export function v9TransitionSignal(b,btc,at){
 const none=reason=>({side:0,policy:null,reason});
 if(!Array.isArray(b)||!Array.isArray(btc)||!Number.isSafeInteger(at))return none("MISSING_CONTEXT");
 b=b.filter(x=>x.time+V8_STEP<=at);btc=btc.filter(x=>x.time+V8_STEP<=at);
 // V8 also validates complete contiguous data and aligned timestamps.
 if(v8Signal(b,btc,at).reason!=="MARKET_TRANSITION")return none("NOT_TRANSITION");
 const i=b.length-1,x=b[i],p=b[i-1],a=atr(b,14)[i-1],hist=b.slice(i-13,i-1);
 if(!(a>0&&a/x.close>=.001&&a/x.close<=.025)||x.high-x.low>2.5*a||p.high-p.low>3*a)return none("VOLATILITY");
 const median=hist.map(v=>v.volume).sort((a,b)=>a-b)[6];
 if(!(median>0)||p.volume>4*median||x.volume<.75*median||x.volume>4*median)return none("VOLUME");
 const lo=Math.min(...hist.map(v=>v.low)),hi=Math.max(...hist.map(v=>v.high));
 const sweepLong=p.low<lo-.08*a&&p.close>lo+.05*a&&p.close>p.open;
 const sweepShort=p.high>hi+.08*a&&p.close<hi-.05*a&&p.close<p.open;
 const j=btc.length-1,q=btc[j],prev=btc[j-1],f=ema(btc.map(v=>v.close),20);
 const marketLong=q.close>f[j]&&q.close>prev.high&&q.close>q.open;
 const marketShort=q.close<f[j]&&q.close<prev.low&&q.close<q.open;
 const long=sweepLong&&x.close>p.high+.03*a&&x.close>x.open&&marketLong;
 const short=sweepShort&&x.close<p.low-.03*a&&x.close<x.open&&marketShort;
 // Log the three separate requirements rather than attributing all missed
 // entries to one generic confirmation gate. This does not change admission.
 const confirmationLong=x.close>p.high+.03*a&&x.close>x.open;
 const confirmationShort=x.close<p.low-.03*a&&x.close<x.open;
 const evidence={sweepLong,sweepShort,confirmationLong,confirmationShort,marketLong,marketShort,
  atrPct:a/x.close*100,volumeRatio:x.volume/median,
  stage:long||short?"CONFIRMED":!sweepLong&&!sweepShort?"NO_SWEEP":
   !(sweepLong&&confirmationLong||sweepShort&&confirmationShort)?"WAIT_LOCAL_CONFIRMATION":"WAIT_BTC_CONFIRMATION"};
 if(!long&&!short)return {...none("WAIT_SWEEP_CONFIRMATION"),evidence};
 return {side:long?1:-1,policy:long?"V9_TRANSITION_SWEEP_LONG":"V9_TRANSITION_SWEEP_SHORT",reason:"CONFIRMED_TRANSITION_SWEEP",atr:a,market:long?1:-1,evidence};
}
export function v9SignalSeries(b,btc,at){
 const side=Array(b.length).fill(0),policies=Array(b.length).fill("");
 const decision=v9TransitionSignal(b,btc,at);side[side.length-1]=decision.side;policies[policies.length-1]=decision.policy??"";
 return {side,policies,decision};
}
