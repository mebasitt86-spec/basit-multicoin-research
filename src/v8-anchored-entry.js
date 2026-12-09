// Separate V8 execution challenger: retain the exact V8 signal, but anchor
// stop/target to the signal and preceding candle before waiting for a live quote.
// The plan never moves with the market and is invalidated permanently if its
// structural stop/target is crossed before entry. No exchange orders are sent.
import {V8_ANCHORED_ENTRY} from "./v4-anchored-entry.js";

const finite=Number.isFinite;
const STEP=30*60*1000;

export function v8AnchoredEntryPlan(bars,decision,book,profile,observedAt){
 const x=bars?.at(-1),prior=bars?.at(-2);
 const side=Number(book?.pendingSignal),atr=Number(book?.pendingSignalAtr);
 if(!x||!prior||![-1,1].includes(side)||
    decision?.reason!=="CONFIRMED_RETEST"||decision.side!==side||
    book.pendingSignalTime!==x.time||
    prior.time+STEP!==x.time||
    !Number.isSafeInteger(observedAt)||observedAt<x.time+STEP||
    ![atr,decision.atr,x.close,x.low,x.high,prior.low,prior.high,profile?.targetAtr].every(finite)||
    !(atr>0&&decision.atr>0&&x.close>0&&profile.targetAtr>0)||
    Math.abs(atr-decision.atr)>Math.max(1e-9,atr*1e-6))return null;
 const hist=bars.slice(-22,-2);
 if(hist.length!==20||hist.some(b=>
   ![b.low,b.high].every(finite)||b.low<=0||b.high<b.low))return null;
 const referenceClose=x.close;
 const stop=side===1?
   Math.min(x.low,prior.low)-.15*atr:
   Math.max(x.high,prior.high)+.15*atr;
 const projection=referenceClose+side*profile.targetAtr*atr;
 const edge=side===1?
   Math.max(...hist.map(b=>b.high)):
   Math.min(...hist.map(b=>b.low));
 const priorEdgeAhead=side*(edge-referenceClose)>0;
 const target=priorEdgeAhead?
   (side===1?Math.min(projection,edge):Math.max(projection,edge)):
   projection;
 if(!(stop>0&&target>0&&side*(referenceClose-stop)>0&&
      side*(target-referenceClose)>0))return null;
 return {
  revision:V8_ANCHORED_ENTRY,side,signalAt:x.time,observedAt,
  referenceClose,stop,target,atr,maxChase:.15*atr,
  targetKind:priorEdgeAhead?"PRIOR_RANGE_EDGE_CAPPED_BY_ATR":"MEASURED_ATR_PROJECTION",
  invalidatedAt:null
 };
}
