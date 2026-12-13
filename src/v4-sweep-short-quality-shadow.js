// Forward-only quality cohort tags for saved V4 sweep shorts.
// The candidate is a stricter retest-volume rule only; it never changes active signals.
const median=values=>{
 const sorted=[...values].sort((a,b)=>a-b);
 return sorted[Math.floor(sorted.length/2)];
};
const finite=n=>typeof n==="number"&&Number.isFinite(n);

export const V4_SWEEP_SHORT_QUALITY_SHADOW=Object.freeze({
 id:"V4_SWEEP_SHORT_RETEST_VOLUME_075_SHADOW_20261213",
 policy:"V4_SWEEP_RECLAIM_SHORT",
 baselineMinimumRetestVolumeRatio:0.50,
 candidateMinimumRetestVolumeRatio:0.75,
 mode:"FORWARD_SAVED_TRADE_COHORT_ONLY",
 paperOnly:true,realOrders:false,
 changesActiveSignals:false,createsTrades:false,modifiesLedgers:false,
 historyReplay:false,autoPromotion:false
});

/**
 * Captures features for the latest actually-confirmed V4 sweep-short retest.
 * A 0.75x retest-volume threshold is only a candidate cohort label.
 * The live V4 rule remains the existing 0.50x retest-volume check.
 */
export function v4SweepShortQualityShadowEvidence(bars,result){
 if(!Array.isArray(bars)||bars.length<22||!result||
    !Array.isArray(result.signals)||!Array.isArray(result.policies)||
    result.signals.length!==bars.length||result.policies.length!==bars.length)
  return null;
 const i=bars.length-1,setup=bars[i-1],retest=bars[i];
 if(result.signals[i]!==-1||
    result.policies[i]!==V4_SWEEP_SHORT_QUALITY_SHADOW.policy||
    result.latestDecision?.priorSetupPolicy!==V4_SWEEP_SHORT_QUALITY_SHADOW.policy||
    result.latestDecision?.retestConfirmed!==true)
  return null;
 const level=result.latestDecision?.retestLevel,atr=result.atr?.[i-1];
 if(![level,atr,setup?.open,setup?.high,setup?.low,setup?.close,setup?.volume,
      retest?.open,retest?.high,retest?.low,retest?.close,retest?.volume].every(finite)||
    !(atr>0&&setup.high>=setup.low&&retest.high>=retest.low))
  return null;
 const setupMedian=median(bars.slice(i-21,i-1).map(row=>row.volume));
 const retestMedian=median(bars.slice(i-20,i).map(row=>row.volume));
 if(!(setupMedian>0&&retestMedian>0))return null;
 const setupRange=setup.high-setup.low,retestRange=retest.high-retest.low;
 const setupVolumeVsMedian=setup.volume/setupMedian;
 const retestVolumeVsMedian=retest.volume/retestMedian;
 const candidatePass=retestVolumeVsMedian>=
  V4_SWEEP_SHORT_QUALITY_SHADOW.candidateMinimumRetestVolumeRatio;
 return {
  ...V4_SWEEP_SHORT_QUALITY_SHADOW,
  setupCandleAt:new Date(setup.time).toISOString(),
  retestCandleAt:new Date(retest.time).toISOString(),
  retestLevel:level,atrAtSetup:atr,
  setupVolumeVsMedian:Number(setupVolumeVsMedian.toFixed(4)),
  retestVolumeVsMedian:Number(retestVolumeVsMedian.toFixed(4)),
  setupUpperWickFromCloseFraction:setupRange>0?
   Number(((setup.high-setup.close)/setupRange).toFixed(4)):null,
  setupUpperWickFraction:setupRange>0?
   Number(((setup.high-Math.max(setup.open,setup.close))/setupRange).toFixed(4)):null,
  retestCloseBelowLevelAtr:Number(((level-retest.close)/atr).toFixed(4)),
  retestHighOffsetFromLevelAtr:Number(((retest.high-level)/atr).toFixed(4)),
  retestRangeAtr:Number((retestRange/atr).toFixed(4)),
  retestBearish:retest.close<retest.open,
  candidatePass,
  candidateDecision:candidatePass?"WOULD_PASS_075_RETEST_VOLUME":"WOULD_FILTER_BELOW_075_RETEST_VOLUME",
  comparisonUsesOnlyClosedCandles:true,
  outcomeSource:"SAVED_FORWARD_V4_PAPER_TRADE_ONLY",
  note:"Tags the actual V4 sweep-short entry with one stricter retest-volume candidate for later outcome comparison. No candidate trade is created and the baseline entry remains unchanged."
 };
}
