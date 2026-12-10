// One narrowly scoped V4 ENTRY-only guard, based on a PREVIOUSLY RUN,
// predeclared 28-coin chronological OHLC study (2026-11-24). Historical
// train/review/holdout were all negative for trend-reclaim LONG.
// This is a capital-preservation decision, NOT an OOS profitable strategy.
// In particular the earlier holdout is now development data for the modified
// V4 strategy. Any claims require a NEW untouched later period + forward fills.
export const V4_POLICY_EVIDENCE_RUN="https://github.com/mebasitt86-spec/basit-multicoin-research/actions/runs/45360253199";
export const V4_BLOCKED_POLICY="V4_TREND_RECLAIM_LONG";
export const V4_SWEEP_LONG_POLICY="V4_SWEEP_RECLAIM_LONG";
export const V4_SWEEP_SHORT_POLICY="V4_SWEEP_RECLAIM_SHORT";
// The saved forward sweep-short cohort is materially weaker than the trend-short
// cohort. Block only NEW sweep shorts until the evidence is reviewed again.
export const V4_BLOCKED_SWEEP_SHORT_POLICY=V4_SWEEP_SHORT_POLICY;
export const V4_BLOCKED_POLICIES=Object.freeze([
 V4_BLOCKED_POLICY,V4_SWEEP_LONG_POLICY,V4_BLOCKED_SWEEP_SHORT_POLICY
]);
const KNOWN=Object.freeze([
 "V4_TREND_RECLAIM_LONG","V4_TREND_RECLAIM_SHORT",
 "V4_SWEEP_RECLAIM_LONG","V4_SWEEP_RECLAIM_SHORT"
]);
export function v4PolicyEntryGate(direction,policy){
 const side=Number(direction);
 if(![-1,1].includes(side)||!KNOWN.includes(policy))
  return {allowed:false,reason:"UNKNOWN_V4_POLICY_FAIL_CLOSED"};
 if(policy===V4_BLOCKED_POLICY)
  return {allowed:false,reason:"V4_TREND_LONG_NEGATIVE_HISTORICAL_EVIDENCE",
   source:"28_COIN_CLOSED_OHLC_MODEL_2026_11_24"};
 if(policy===V4_SWEEP_LONG_POLICY)
  return {allowed:false,reason:"V4_SWEEP_LONG_NEGATIVE_HISTORICAL_AND_FORWARD_EVIDENCE",
   source:"28_COIN_CLOSED_OHLC_PLUS_FIRST_TWO_QUOTE_EXITS_2026_11_25"};
 if(policy===V4_BLOCKED_SWEEP_SHORT_POLICY)
  return {allowed:false,reason:"V4_SWEEP_SHORT_NEGATIVE_FORWARD_EVIDENCE",
   source:"SAVED_V4_FORWARD_POLICY_ATTRIBUTION_2026_12_10"};
 if(policy.endsWith("_LONG")&&side!==1||
    policy.endsWith("_SHORT")&&side!==-1)
  return {allowed:false,reason:"POLICY_SIDE_MISMATCH_FAIL_CLOSED"};
 return {allowed:true,reason:"V4_EXPERIMENTAL_PAPER_ONLY_NO_PROFIT_CLAIM"};
}
export function v4PolicyEntryGuardStatus(){
 return {version:"V4_TWO_LONG_ENTRY_LOSS_GUARD_20261125",
  source:V4_POLICY_EVIDENCE_RUN,
  disabledForNewEntries:[...V4_BLOCKED_POLICIES],
  blockedHistoricalModelNetUSDT:{
   train:-66.298,review:-22.255,holdout:-20.249},
  // Frozen evidence at decision time; not a live PnL feed or untouched holdout.
  sweepLongDecisionEvidence:{historical28CoinOHLC:{
   trainNetUSDT:-18.5975,reviewNetUSDT:5.9138,
   holdoutNetUSDT:-13.2197,stressedHoldoutNetUSDT:-7.5433},
   savedObservedQuoteExits:{sample:2,wins:0,losses:2,netUSDT:-1.8481},
   reviewWasPositive:true,smallForwardSample:true,
   allEarlierHistoricalPeriodsNowDevelopmentData:true},
  sweepShortForwardEvidence:{
   closed:8,wins:2,losses:6,netUSDT:-1.6813,
   profitFactor:0.281,expectancyUSDT:-0.21016,
   stopExits:5,targetExits:1,timeExits:2,
   quoteObservedExits:6,sampleQualifiedForProfitClaims:false,
   decision:"TEMPORARILY_BLOCK_NEW_SWEEP_SHORTS_PENDING_FRESH_FORWARD_REVIEW"},
  validForNewEntries:KNOWN.filter(x=>!V4_BLOCKED_POLICIES.includes(x)),
  onlyNewPaperEntries:true,existingStopsTargetsAndExitsUnchanged:true,
  noArchivedTradeDataImported:true,noRealOrders:true,
  researchDecision:"DEFENSIVELY_BLOCK_NEW_V4_TREND_LONG_AND_BOTH_SWEEP_DIRECTIONS",
  modifiedCandidateHoldoutNoLongerUntouched:true,
  profitabilityProven:false,
  warning:"Entry-only defensive gate: new trend LONG and both sweep directions are blocked; new trend SHORT remains experimental. Sweep SHORT is blocked after 8 saved forward closes (2 wins, 6 losses, -1.6813 USDT, PF 0.281), a small and unqualified sample. This is capital preservation, not proof of a profitable alternative. Existing positions, stops, targets and exits are unchanged. Review again only against fresh forward quote-observed evidence."};
}
