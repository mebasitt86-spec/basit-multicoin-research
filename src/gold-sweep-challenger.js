// XAU research-only sweep -> next completed 30m candle confirmation.
// Never exposes hidden stop orders, places exchange orders, or alters ORIGINAL.
export function goldSweepConfirm(rows) {
  if (!Array.isArray(rows) || rows.length<80) return null;
  const i=rows.length-1,bar=rows[i],sweep=rows[i-1],ms=1800000;
  const needed=rows.slice(i-18);
  if(needed.some((v,j)=>!v||!Number.isSafeInteger(v.t)||!(v.o>0&&v.h>=Math.max(v.o,v.c)&&v.l>0&&v.l<=Math.min(v.o,v.c)&&v.v>=0)||
     (j>0&&v.t-needed[j-1].t!==ms)))return null;
  const prior=rows.slice(i-17,i-1),priorLow=Math.min(...prior.map(v=>v.l)),priorHigh=Math.max(...prior.map(v=>v.h));
  const range=sweep.h-sweep.l;if(!(range>0))return null;
  const lowWick=(Math.min(sweep.o,sweep.c)-sweep.l)/range;
  const highWick=(sweep.h-Math.max(sweep.o,sweep.c))/range;
  const location=(sweep.c-sweep.l)/range;
  let side=null;
  const lowerSweep=sweep.l<priorLow&&lowWick>=0.38&&location>=0.56;
  const upperSweep=sweep.h>priorHigh&&highWick>=0.38&&location<=0.44;
  if(lowerSweep&&bar.c>sweep.h&&bar.c>bar.o)side="LONG";
  else if(upperSweep&&bar.c<sweep.l&&bar.c<bar.o)side="SHORT";
  if(!side)return null;
  let atr=0;
  for(let j=i-13;j<=i;j++){const b=rows[j],p=rows[j-1];
    atr+=Math.max(b.h-b.l,Math.abs(b.h-p.c),Math.abs(b.l-p.c))/14;
  }
  if(!(atr>0&&atr/bar.c*100>=0.06&&atr/bar.c*100<=1.5))return null;
  const avgVol=rows.slice(i-25,i).reduce((a,v)=>a+v.v,0)/25;
  if(!(avgVol>0&&bar.v/avgVol>=0.8))return null;
  // A rejection is not sufficient: reject a confirmation that is already excessively extended.
  if(Math.abs(bar.c-sweep.c)>2.5*atr)return null;
  let fast=rows[0].c,slow=fast;
  for(let j=1;j<=i;j++){fast+=(rows[j].c-fast)*2/21;slow+=(rows[j].c-slow)*2/51;}
  // Do not countertrade a very strong established trend on this basic reversal research hypothesis.
  if(side==="LONG"&&(fast-slow)/atr< -1||side==="SHORT"&&(fast-slow)/atr>1)return null;
  const r=v=>Math.round(v*1e8)/1e8;
  return {side,strategy:"gold_sweep_confirmation_v1",timeframe:"30m",
   signalAt:bar.t,closeAt:bar.t+ms,sweepAt:sweep.t,
   sweepLevel:r(side==="LONG"?priorLow:priorHigh),
   sweepExtreme:r(side==="LONG"?sweep.l:sweep.h),
   confirmationClose:r(bar.c),atr:r(atr),
   volumeRatio:r(bar.v/avgVol),
   lowerWickPct:r(lowWick*100),upperWickPct:r(highWick*100),
   priceSource:"CLOSED_XAU_FUTURES_CANDLES",realOrders:false,experimental:true};
}
// Returns a plan for a live paper bid/ask fill; caller must verify freshness and spread.
export function planGoldSweepPaperEntry(signal,bid,ask,equity,options={}) {
  const feeRate=options.feeRate??0.0005,slippageRate=options.slippageRate??0.00025;
  const riskPct=options.riskPct??0.25,maxNotional=options.maxNotional??1200;
  const targetR=options.targetR??1.6;
  if(!signal||!["LONG","SHORT"].includes(signal.side)||signal.strategy!=="gold_sweep_confirmation_v1"||
     !(bid>0&&ask>=bid&&equity>0&&signal.atr>0&&signal.sweepExtreme>0))return null;
  const side=signal.side;
  const entry=(side==="LONG"?ask:bid)*(1+(side==="LONG"?1:-1)*slippageRate);
  const stop=signal.sweepExtreme+(side==="LONG"?-1:1)*signal.atr*0.10;
  const risk=(side==="LONG"?entry-stop:stop-entry);
  if(!(risk>=0.7*signal.atr&&risk<=3.0*signal.atr&&risk/entry<=0.012))return null;
  // Account for BOTH entry and a pessimistic stop exit. A 0.25% budget
  // based only on price distance understates loss after fees/slippage.
  const stopExitCost=stop*(feeRate+slippageRate),entryFeeUnit=entry*feeRate;
  const costAdjustedRiskPerUnit=risk+entryFeeUnit+stopExitCost;
  const qty=Math.floor(Math.min(maxNotional/entry,
    (equity*riskPct/100)/costAdjustedRiskPerUnit)*1000)/1000;
  if(!(qty>=0.001&&qty*entry>=5&&qty*entry*feeRate<equity*.05))return null;
  const target=entry+(side==="LONG"?1:-1)*targetR*risk,r=n=>Math.round(n*1e8)/1e8;
  return {side,qty,entry:r(entry),stop:r(stop),target:r(target),initialRisk:r(risk),
   atr:signal.atr,costAdjustedRiskPerUnit:r(costAdjustedRiskPerUnit),
   estimatedFullStopRisk:r(qty*costAdjustedRiskPerUnit),
   entryFee:r(qty*entry*feeRate),
   notional:r(qty*entry),initialMargin:r(qty*entry/2),riskPct,
   researchOnly:true,paperOnly:true};
}
