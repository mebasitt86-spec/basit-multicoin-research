// Paired exit research only. Identical eligible entries, fixed vs scaled exits.
// No ledger writes, no live orders, no automatic promotion.
import {activeRegimeV4Signals} from "./active-regime-v4-signals.js";
import {validateCandles} from "./market.js";
import {sizeObservedPaperPosition} from "./forward-risk.js";
import {evaluatePaperEntryQuality} from "./entry-quality.js";
export const PARTIAL_EXIT_SPEC=Object.freeze({fractions:[.3,.3,.4],levelsR:[.5,1,3.1/1.7],maxBars:32,feeBps:10,baseSlipBps:5,baseHalfSpreadBps:3,stressSlipBps:10,stressHalfSpreadBps:9});
export function replayExit(bars,start,entry,distance,qty,fee,slip,partial){
 const spec=PARTIAL_EXIT_SPEC,levels=partial?spec.levelsR:[3.1/1.7],weights=partial?spec.fractions:[1];
 let stop=entry+distance,remaining=1,index=0,pnl=-qty*entry*fee,peak=0;
 const legs=[];
 const close=(fraction,ref,reason,i)=>{
  const x=ref*(1+slip),q=qty*fraction;
  pnl+=q*(entry-x)-q*x*fee;remaining=Math.max(0,remaining-fraction);
  legs.push({fraction,price:x,reason,bar:i});
 };
 for(let i=start;i<start+spec.maxBars;i++){
  const b=bars[i];if(!b)throw Error("INCOMPLETE_EXIT_HORIZON");
  // If stop and target coexist in the same candle, stop first, never assume favorable ordering.
  if(b.high>=stop){close(remaining,Math.max(stop,b.open),"STOP",i);return {pnl,legs,end:i,peak};}
  while(index<levels.length&&b.low<=entry-levels[index]*distance){
   close(weights[index],entry-levels[index]*distance,"TP"+(index+1),i);index++;
  }
  peak=Math.max(peak,index);
  if(remaining<1e-9)return {pnl,legs,end:i,peak};
  // Remaining leg's own fee-adjusted breakeven, activated only next candle.
  if(partial&&index>=2)stop=Math.min(stop,entry*(1-fee)/((1+fee)*(1+slip)));
  if(i===start+spec.maxBars-1){close(remaining,b.close,"TIME",i);return {pnl,legs,end:i,peak};}
 }
 throw Error("UNREACHABLE");
}
export function comparePartialExits(bars,{from=170,to=bars.length,stress=false}={}){
 validateCandles(bars,"30m");const model=activeRegimeV4Signals(bars),spec=PARTIAL_EXIT_SPEC;
 const fee=spec.feeBps/10000,slipBps=stress?spec.stressSlipBps+spec.stressHalfSpreadBps:spec.baseSlipBps+spec.baseHalfSpreadBps,slip=slipBps/10000;
 const rows=[];let free=0,raw=0,rejected=0;
 for(let i=Math.max(170,from);i+spec.maxBars<to;i++){
  if(model.policies[i]!=="V4_TREND_RECLAIM_SHORT"||i<free)continue;
  raw++;const entry=bars[i+1].open*(1-slip),distance=1.7*model.atr[i];
  const size=sizeObservedPaperPosition({side:-1,entry,stopDistance:distance,equity:1000,riskPct:.15,maxExposurePct:5,feeBps:spec.feeBps,slippageBps:slipBps});
  if(!size){rejected++;continue;}
  const quality=evaluatePaperEntryQuality({side:-1,entry,qty:size.qty,entryFee:size.entryFee,referenceDistance:3.1*model.atr[i],plannedStopLossAtEntryUSDT:size.plannedStopLossAtEntryUSDT,feeBps:spec.feeBps,slippageBps:slipBps,referenceKind:"FIXED_TARGET"});
  if(!quality.eligible||quality.referenceRewardRisk<1.30){rejected++;continue;}
  const fixed=replayExit(bars,i+1,entry,distance,size.qty,fee,slip,false),
   partial=replayExit(bars,i+1,entry,distance,size.qty,fee,slip,true);
  rows.push({signalAt:bars[i].time,fixed,partial,notional:size.notional});
  // Identical sample: neither policy may re-enter until BOTH have exited.
  free=Math.max(fixed.end,partial.end)+1;
 }
 return {raw,rejected,rows};
}
export function summarizePartialExits(rows){
 const metrics=k=>{const p=rows.map(r=>r[k].pnl),wins=p.filter(v=>v>0),losses=p.filter(v=>v<0),w=wins.reduce((a,b)=>a+b,0),l=-losses.reduce((a,b)=>a+b,0);
 let equity=0,peak=0,dd=0;for(const v of p){equity+=v;peak=Math.max(peak,equity);dd=Math.max(dd,peak-equity);}
 return {n:p.length,wins:wins.length,losses:losses.length,net:w-l,pf:l?w/l:null,expectancy:p.length?(w-l)/p.length:null,drawdownUSDT:dd};};
 return {fixed:metrics("fixed"),partial:metrics("partial"),partialImproved:rows.filter(r=>r.partial.pnl>r.fixed.pnl).length,partialWorse:rows.filter(r=>r.partial.pnl<r.fixed.pnl).length,qualifiedForTrading:false};
}
